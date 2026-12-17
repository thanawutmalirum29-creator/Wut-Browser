// Executes shipped receiver functions and the actual Host sequence/digest gate.
// DOM effects and native application are controlled fixtures; this does not replace browser/device gates.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { setImmediate as tick } from 'node:timers/promises'
import { orderedControl } from '../control.mjs'

const source = await readFile(new URL('../../app/src/main/assets/cloud/unified.js',import.meta.url),'utf8')
const extract = (start,end) => {
  const a = source.indexOf(start),b = source.indexOf(end,a)
  assert.ok(a >= 0 && b > a)
  return source.slice(a,b)
}
const functions = extract('  function status(', '  let direct') + extract('  function ordered(fn)', '  const keyboard =')
const pollStart = source.indexOf('  async function poll()')
const frameStart = source.indexOf("      if (state !== 'Online') status('Online')",pollStart)
const frameEnd = source.indexOf('      emit(result)',frameStart)
assert.ok(pollStart >= 0 && frameStart > pollStart && frameEnd > frameStart)
const frameTransition = source.slice(frameStart,frameEnd)
const clone = x => JSON.parse(JSON.stringify(x))
const key = down => ({op:'game',type:'key',key:'ArrowRight',down})

function fixture(modern, scenario) {
  const requests=[], events=[], hostKeys=new Set(), firstDownGate=Promise.withResolvers(),
    cleanupGate=Promise.withResolvers(), elements=new Map()
  let hostSeq=0,intakeSeq=0,firstDown=true,firstCleanup=true,hostPointer=false
  const isRelease = c => c.type === 'release' || c.type === 'key' && !c.down
  const protocol = orderedControl('qa-owned-session',async command => {
    hostSeq=intakeSeq
    if (isRelease(command) && scenario === 'negative-cleanup-ack' && firstCleanup) return {ok:false}
    if (command.type === 'key' && command.down) {
      if (!hostKeys.has(command.key)) {hostKeys.add(command.key);events.push('down')}
    } else if (isRelease(command)) {
      if (hostKeys.has('ArrowRight')) {hostKeys.clear();events.push('up')}
    }
    if (command.type === 'down') { hostPointer=true;events.push('pointer-down') }
    if (command.type === 'release' && hostPointer) { hostPointer=false;events.push('pointer-up') }
    return {ok:true}
  })
  const context=vm.createContext({performance,TextEncoder,setTimeout,clearTimeout,
    tr:x=>x,label:x=>x,emit(){},invalidate(){},advance(){},schedule(){},diagnostic(){},cancelIntent(){},
    visible:()=>true,keyboard(){},modern,$:selector=>{
      if(!elements.has(selector))elements.set(selector,{})
      return elements.get(selector)
    },stage:{hasPointerCapture:()=>false,releasePointerCapture(){}},
    window:{WutKeyboard:{hide(){},target:null}},smart:{interact(){},forced:()=>false},network:{interact(){}},
    rpc:async(op,body)=>{
      assert.equal(op,'control')
      const request={seq:body.seq,commands:clone(body.commands)};requests.push(request)
      const down=body.commands.some(c=>c.type==='key'&&c.down), cleanup=body.commands.some(isRelease)
      if(down&&firstDown&&scenario==='lost-down-ack-after-old-frame')await firstDownGate.promise
      if(cleanup&&firstCleanup&&scenario==='pre-intake-cleanup-rejection') {
        firstCleanup=false;request.status=409;throw Object.assign(Error('pre-intake'),{status:409})
      }
      intakeSeq=body.seq
      const result=await protocol({...body,sessionId:'qa-owned-session'})
      if(!result) {request.status=409;throw Object.assign(Error('sequence conflict'),{status:409})}
      request.status=200;request.results=clone(result.results)
      if(down&&firstDown&&scenario==='lost-down-ack-after-old-frame') {
        firstDown=false;request.status=503;throw Object.assign(Error('lost down ACK'),{status:503})
      }
      firstDown=false
      if(cleanup&&firstCleanup&&scenario==='lost-cleanup-ack') {
        firstCleanup=false;request.status=503;throw Object.assign(Error('lost cleanup ACK'),{status:503})
      }
      if(cleanup&&firstCleanup&&scenario==='legacy-pointer-cleanup-ack') await cleanupGate.promise
      if(cleanup)firstCleanup=false
      return result
    }
  })
  const api=vm.runInContext(`
    let state='Online',connected=true,closed=false,seq=0,inputEpoch=0,queue=Promise.resolve(),held,alternate,inputDelay;
    let currentSnapshotReady=true,videoAtWake=0; const video={currentTime:1};
    const pressed=new Set(),encoder=new TextEncoder();let touchScroll=modern;
    ${functions}
    ({control,status,idle:()=>queue,frame:value=>{acknowledge(value);${frameTransition}},
      support:value=>{touchScroll=value},
      inspect:()=>({state,seq,keys:[...remoteKeys],pointer:remotePointer,paused:inputPaused,currentSnapshotReady,videoAtWake,
        pending:pendingCleanup&&{seq:pendingCleanup.seq,commands:pendingCleanup.commands}})})
  `,context)
  return {api,requests,events,hostKeys,elements,hostPointer:()=>hostPointer,hostSeq:()=>hostSeq,
    releaseDown:()=>firstDownGate.resolve(),releaseCleanup:()=>cleanupGate.resolve()}
}

test('an unsupported interrupted pointer pauses new input until a supported cleanup ACK', {timeout:5000}, async () => {
  const r = fixture(false,'legacy-pointer-cleanup-ack')
  await r.api.control({op:'game',type:'down',x:0.4,y:0.3})
  r.api.status('Offline');r.api.frame(r.hostSeq());await r.api.idle()
  assert.equal(r.api.inspect().state,'Online','the same reachable session remains available for viewing')
  assert.equal(r.api.inspect().currentSnapshotReady,false,'No room tap from a pre-recovery snapshot')
  assert.equal(r.api.inspect().videoAtWake,1)
  assert.equal(r.api.inspect().paused,true)
  assert.equal(r.elements.get('#status').textContent,'Input paused')
  assert.match(r.elements.get('#reason').textContent,/Stop this tab and reopen it to resume controls/)
  assert.equal(await r.api.control(key(true)),false)
  assert.equal(await r.api.control({op:'game',type:'down',x:0.7,y:0.7}),false)
  r.api.frame(r.hostSeq());await r.api.idle()
  assert.deepEqual(r.events,['pointer-down'],'no up, tap, click or extra press is synthesized')
  assert.equal(r.requests.length,1)
  assert.equal(r.hostPointer(),true)
  r.api.support(true)
  r.api.frame(r.hostSeq());await tick()
  assert.equal(r.hostPointer(),false,'the supported cleanup reaches the owned Host model')
  assert.equal(r.api.inspect().paused,true,'capability and sequence reservation alone do not prove release')
  r.api.frame(r.hostSeq())
  assert.equal(await r.api.control(key(true)),false,'new input still waits for the actual cleanup ACK')
  r.releaseCleanup();await r.api.idle()
  assert.equal(r.api.inspect().paused,false)
  assert.equal(r.elements.get('section').hidden,true)
  assert.equal(await r.api.control(key(true)),true)
  assert.equal(await r.api.control(key(false)),true)
  assert.deepEqual(r.events,['pointer-down','pointer-up','down','up'])
})

const cases = ['lost-down-ack-after-old-frame','lost-cleanup-ack','negative-cleanup-ack',
  'pre-intake-cleanup-rejection','healthy-frame']
for (const modern of [true,false]) for (const scenario of cases) {
  test(`receiver ${modern ? 'current' : 'legacy'} ordered lifecycle: ${scenario}`, {timeout:5000}, async () => {
    const r = fixture(modern,scenario)

    const down=r.api.control(key(true));await tick()
    if(scenario==='lost-down-ack-after-old-frame') {
      r.api.status('Offline');r.api.frame(0);await tick();r.releaseDown()
    } else {
      await down
      if(scenario==='healthy-frame') {
        r.api.frame(r.hostSeq());await r.api.idle();r.api.frame(r.hostSeq());await r.api.idle()
        assert.deepEqual(r.events,['down'],'healthy frames must retain the original hold')
        assert.equal(r.requests.length,1)
        await r.api.control(key(false))
      } else {r.api.status('Offline');r.api.frame(r.hostSeq())}
    }
    await down;await r.api.idle();await tick()
    if(r.api.inspect().state!=='Online') {r.api.frame(r.hostSeq());await r.api.idle();await tick()}
    assert.deepEqual(r.events,['down','up'],'one physical-model down and one release despite unknown or rejected acknowledgements')
    assert.equal(r.hostKeys.size,0)
    assert.deepEqual(clone(r.api.inspect().keys),[])
    assert.equal(r.api.inspect().pending,undefined)
    assert.equal(r.requests.filter(q=>q.commands.some(c=>c.type==='key'&&c.down)).length,1,'never replay an old down')
    if(scenario==='lost-cleanup-ack') {
      const cleanups=r.requests.filter(q=>q.commands.some(c=>c.type==='release'||c.type==='key'&&!c.down))
      assert.equal(cleanups.length,2)
      assert.deepEqual({seq:cleanups[0].seq,commands:cleanups[0].commands},{seq:cleanups[1].seq,commands:cleanups[1].commands},'unknown cleanup retries retain their exact sequence and body')
    }

  })
}
