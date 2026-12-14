import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import vm from 'node:vm'
import { setImmediate as tick } from 'node:timers/promises'
const source = await readFile(process.argv[2], 'utf8')
const extract = (start, end) => {
  const a = source.indexOf(start), b = source.indexOf(end,a)
  assert.ok(a >= 0 && b > a)
  return source.slice(a,b)
}
const functions = extract('  function status(', '  let direct') + extract('  function ordered(fn)', '  const keyboard =')
const reports = []
for (const modern of [true,false]) {
  const calls = [], pending = Promise.withResolvers()
  let first = true
  const context = vm.createContext({performance,TextEncoder,setTimeout,clearTimeout,
    tr:x=>x,label:x=>x,emit(){},invalidate(){},advance(){},schedule(){},diagnostic(){},cancelIntent(){},
    visible:()=>true,keyboard(){},modern,$:()=>({}),stage:{hasPointerCapture:()=>false,releasePointerCapture(){}},
    window:{WutKeyboard:{hide(){},target:null}},smart:{interact(){},forced:()=>false},network:{interact(){}},
    rpc:async(op,body)=>{
      calls.push({op,...JSON.parse(JSON.stringify(body))})
      if (first) { first=false; return pending.promise }
      return {seq:body.seq,results:body.commands.map(()=>({ok:true}))}
    }
  })
  const api = vm.runInContext(`
    let state='Online',connected=true,closed=false,seq=0,inputEpoch=0,queue=Promise.resolve(),held,alternate,inputDelay;
    const pressed=new Set(),touchScroll=modern,encoder=new TextEncoder();
    ${functions}
    ({control,status,frame:value=>{acknowledge(value);if(state!=='Online')status('Online')},
      inspect:()=>({state,seq,keys:[...remoteKeys],pointer:remotePointer,pending:pendingHolds&&{seq:pendingHolds.seq,keys:[...pendingHolds.keys]}})})
  `,context)
  const original = api.control({op:'game',type:'key',key:'ArrowRight',down:true})
  await tick()
  api.status('Offline')
  // A concurrently requested frame can precede intake of the delayed down.
  api.frame(0)
  await tick()
  const before = api.inspect()
  // The old down is applied after that frame, but its ACK is lost.
  pending.reject(Object.assign(Error('lost response'),{status:503}))
  await original
  await tick()
  const afterLostAck = api.inspect()
  // The next ordinary frame finally confirms the applied down sequence.
  api.frame(1)
  await tick()
  const afterFreshFrame = api.inspect()
  const commands = calls.flatMap(x=>x.commands)
  const released = commands.some(c=>c.type==='release'||c.type==='key'&&!c.down)
  reports.push({modern,before,afterLostAck,afterFreshFrame,commands,released,
    pass:released})
}
console.log(JSON.stringify({scope:'actual queue/status/acknowledgement functions with owned synthetic RPC timing; not native qualification',
  source:process.argv[2],sha256:createHash('sha256').update(source).digest('hex'),reports},null,2))
process.exitCode = reports.every(r=>r.pass) ? 0 : 1
