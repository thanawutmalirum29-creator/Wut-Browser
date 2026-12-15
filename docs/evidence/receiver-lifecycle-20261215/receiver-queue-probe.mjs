// Executes the shipped queue, status and frame transition with DOM effects stubbed.
// This is a deterministic queue probe, not browser or native input qualification.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import vm from 'node:vm'
import { setImmediate as tick } from 'node:timers/promises'

const source = await readFile(process.argv[2], 'utf8')
const extract = (start, end) => {
  const a = source.indexOf(start), b = source.indexOf(end, a)
  assert.ok(a >= 0 && b > a, 'the actual product function boundaries must exist')
  return source.slice(a, b)
}
const functions = extract('  function status(', '  let direct') +
  extract('  function ordered(fn)', '  const keyboard =')
const poll = source.slice(source.indexOf('  async function poll()'))
const receipt = poll.match(/^\s*(acknowledge\(result\.seq\)|if \(Number\.isSafeInteger\(result\.seq\)\) seq = Math\.max\(seq, result\.seq\))\s*$/m)?.[1]
const online = poll.match(/^\s*(if \(state !== 'Online'\) status\('Online'\))\s*$/m)?.[1]
assert.ok(receipt && online, 'the actual frame receipt and transition guards must exist')
const key = (name, down) => ({ op:'game', type:'key', key:name, down })
const copy = value => JSON.parse(JSON.stringify(value))

function lane(modern) {
  const requests = [], gates = []
  let hold = false
  const context = vm.createContext({
    performance, TextEncoder, setTimeout, clearTimeout,
    tr:value=>value, label:value=>value, emit(){}, invalidate(){},
    advance(){}, schedule(){}, diagnostic(){}, cancelIntent(){},
    visible:()=>true, keyboard(){}, modern,
    $:()=>({}), stage:{hasPointerCapture:()=>false, releasePointerCapture(){}},
    window:{WutKeyboard:{hide(){},target:null}},
    smart:{interact(){},forced:()=>false},network:{interact(){}},
    rpc:async (op,body)=>{
      requests.push({op,...copy(body)})
      const answer = {seq:body.seq,results:body.commands.map(()=>({ok:true}))}
      if (!hold) return answer
      hold = false
      const pending = Promise.withResolvers()
      gates.push(()=>pending.resolve(answer))
      return pending.promise
    }
  })
  const api = vm.runInContext(`
    let state='Online',connected=true,closed=false,seq=0,inputEpoch=0,
      queue=Promise.resolve(),held,alternate,inputDelay;
    const pressed=new Set(),touchScroll=modern,encoder=new TextEncoder();
    ${functions}
    ({control,status,frame:value=>{
      const result={seq:value};
      ${receipt};
      ${online};
    }})
  `,context)
  return {api,requests,hold:()=>{hold=true},release:()=>gates.shift()()}
}

const reports = []
for (const modern of [true,false]) {
  for (const scenario of ['late-ack-after-reconnect','uninterrupted-frame']) {
    const r = lane(modern)
    let failure
    try {
      if (scenario === 'late-ack-after-reconnect') {
        r.hold()
        const first = r.api.control(key('ArrowRight',true))
        await tick()
        const stale = [r.api.control(key('ArrowLeft',true)),r.api.control(key('ArrowLeft',false))]
        r.api.status('Offline')
        r.api.frame(1)
        r.release()
        await Promise.all([first,...stale])
        await tick()
        assert.equal(r.requests.flatMap(r=>r.commands).some(c=>c.key==='ArrowLeft'),false,
          'queued pre-disconnect input must never start after reconnect')
      } else {
        await r.api.control(key('ArrowRight',true))
        r.api.frame(1)
        await tick()
        assert.deepEqual(r.requests.flatMap(r=>r.commands),[key('ArrowRight',true)],
          'ordinary Online frame receipts must preserve a legitimate hold')
      }
    } catch (error) { failure = error.message }
    reports.push({scenario,modern,pass:!failure,failure,requests:r.requests})
  }
}
console.log(JSON.stringify({scope:'actual queue/status functions and frame transition guard; DOM effects stubbed; no browser/native proof',
  source:process.argv[2],sha256:createHash('sha256').update(source).digest('hex'),reports},null,2))
process.exitCode = reports.some(r=>!r.pass) ? 1 : 0
