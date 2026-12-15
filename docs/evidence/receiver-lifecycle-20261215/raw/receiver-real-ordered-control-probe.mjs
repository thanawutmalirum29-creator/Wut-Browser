import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import vm from 'node:vm'
import { setImmediate as tick } from 'node:timers/promises'

const source = await readFile(process.argv[2], 'utf8')
const moduleSource = await readFile(process.argv[3], 'utf8')
const { orderedControl } = await import(pathToFileURL(process.argv[3]).href)
const extract = (start,end) => {
  const a = source.indexOf(start),b = source.indexOf(end,a)
  assert.ok(a >= 0 && b > a)
  return source.slice(a,b)
}
const functions = extract('  function status(', '  let direct') + extract('  function ordered(fn)', '  const keyboard =')
const clone = x => JSON.parse(JSON.stringify(x))
const key = down => ({op:'game',type:'key',key:'ArrowRight',down})

function fixture(modern, scenario) {
  const requests=[], events=[], hostKeys=new Set(), firstDownGate=Promise.withResolvers()
  let hostSeq=0,intakeSeq=0,firstDown=true,firstCleanup=true
  const isRelease = c => c.type === 'release' || c.type === 'key' && !c.down
  const protocol = orderedControl('qa-owned-session',async command => {
    hostSeq=intakeSeq
    if (isRelease(command) && scenario === 'negative-cleanup-ack' && firstCleanup) return {ok:false}
    if (command.type === 'key' && command.down) {
      if (!hostKeys.has(command.key)) {hostKeys.add(command.key);events.push('down')}
    } else if (isRelease(command)) {
      if (hostKeys.has('ArrowRight')) {hostKeys.clear();events.push('up')}
    }
    return {ok:true}
  })
  const context=vm.createContext({performance,TextEncoder,setTimeout,clearTimeout,
    tr:x=>x,label:x=>x,emit(){},invalidate(){},advance(){},schedule(){},diagnostic(){},cancelIntent(){},
    visible:()=>true,keyboard(){},modern,$:()=>({}),stage:{hasPointerCapture:()=>false,releasePointerCapture(){}},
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
      if(cleanup)firstCleanup=false
      return result
    }
  })
  const api=vm.runInContext(`
    let state='Online',connected=true,closed=false,seq=0,inputEpoch=0,queue=Promise.resolve(),held,alternate,inputDelay;
    const pressed=new Set(),touchScroll=modern,encoder=new TextEncoder();
    ${functions}
    ({control,status,idle:()=>queue,frame:value=>{acknowledge(value);if(state!=='Online')status('Online')},
      inspect:()=>({state,seq,keys:[...remoteKeys],pointer:remotePointer,pending:pendingCleanup&&{seq:pendingCleanup.seq,commands:pendingCleanup.commands}})})
  `,context)
  return {api,requests,events,hostKeys,hostSeq:()=>hostSeq,releaseDown:()=>firstDownGate.resolve()}
}

const reports=[]
for(const modern of [true,false])for(const scenario of ['lost-down-ack-after-old-frame','lost-cleanup-ack','negative-cleanup-ack','pre-intake-cleanup-rejection','healthy-frame']) {
  const r=fixture(modern,scenario)
  let failure
  try {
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
  } catch(error) {failure=error.message}
  reports.push({modern,scenario,pass:!failure,failure,hostSeq:r.hostSeq(),events:r.events,receiver:clone(r.api.inspect()),requests:r.requests})
}
console.log(JSON.stringify({scope:'actual receiver functions and repository orderedControl, synthetic native apply; no browser/device proof',
  receiverSha256:createHash('sha256').update(source).digest('hex'),orderedControlSha256:createHash('sha256').update(moduleSource).digest('hex'),reports},null,2))
process.exitCode=reports.every(r=>r.pass)?0:1
