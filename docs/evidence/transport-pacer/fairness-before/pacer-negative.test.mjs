import test from 'node:test'
import assert from 'node:assert/strict'
import { createConnection, createServer } from 'node:net'
import { once } from 'node:events'
import { performance } from 'node:perf_hooks'
import { setTimeout as delay } from 'node:timers/promises'
import { writeFile } from 'node:fs/promises'
import { loopbackPacer } from './pacer-reviewed.mjs'

const observations = []
const persist = () => writeFile(new URL('./before-rst-observations.json', import.meta.url), JSON.stringify(observations,null,2)+'\n')
async function until(fn, milliseconds=500) {
  const end=performance.now()+milliseconds
  while (!fn() && performance.now()<end) await delay(5)
  assert.ok(fn(), 'owned sockets reached the intended precondition within the bounded wait')
}
async function fixture(t, accept, rate) {
  const sockets=new Set(), clients=new Set()
  const server=createServer({allowHalfOpen:true},socket=>{
    sockets.add(socket); socket.on('close',()=>sockets.delete(socket)); socket.on('error',()=>{})
    accept(socket)
  })
  server.listen(0,'127.0.0.1'); await once(server,'listening')
  const pacer=await loopbackPacer({upstreamPort:server.address().port,kbps:rate})
  async function client() {
    const socket=createConnection({host:'127.0.0.1',port:pacer.port,allowHalfOpen:true})
    clients.add(socket);socket.on('close',()=>clients.delete(socket));socket.on('error',()=>{})
    await once(socket,'connect'); return socket
  }
  t.after(async()=>{
    for(const socket of clients)socket.destroy()
    await pacer.stop()
    for(const socket of sockets)socket.destroy()
    await new Promise(resolve=>server.close(resolve))
  })
  return {pacer,client}
}

test('an abandoned slow epoch cannot delay a fresh unqueued fast measurement', {timeout:4000}, async t=>{
  const {pacer,client}=await fixture(t,s=>s.pipe(s),0.008)
  const old=await client();old.write(Buffer.alloc(128,41))
  await until(()=>pacer.snapshot().queuedBytes>0)
  old.resetAndDestroy();await until(()=>pacer.snapshot().activeConnections===0)
  const abandoned=pacer.snapshot()
  assert.equal(abandoned.queuedBytes,0)
  assert.equal(abandoned.inFlight,0)
  pacer.start(1024)
  const started=performance.now()
  const reply=(async()=>{
    const socket=await client();socket.end(Buffer.from('new epoch'))
    const chunks=[]
    for await(const chunk of socket.iterator({destroyOnReturn:false}))chunks.push(chunk)
    socket.destroy()
    return {kind:'reply',body:Buffer.concat(chunks).toString()}
  })().catch(error=>({kind:'error',message:error.message}))
  const result=await Promise.race([reply,delay(350).then(()=>({kind:'deadline'}))])
  observations.push({case:'abandoned-timer-at-epoch-reset',abandoned,result,
    elapsedMs:performance.now()-started,snapshot:pacer.snapshot()})
  await persist()
  assert.equal(result.kind,'reply','the discarded one-second timer must not delay new 1024-kbps traffic')
  assert.equal(result.body,'new epoch')
})

test('three simultaneously ready connections all receive a pacing turn', {timeout:4000}, async t=>{
  const seen=new Map(), first=[]
  const {pacer,client}=await fixture(t,socket=>{
    socket.on('data',chunk=>{
      if(!seen.has(socket)){
        seen.set(socket,chunk[0]);first.push({marker:chunk[0],at:performance.now()})
      }
    })
  },64)
  const senders=await Promise.all([client(),client(),client()])
  senders.forEach((socket,i)=>socket.write(Buffer.alloc(4096,i+1)))
  await until(()=>pacer.snapshot().read.up===3*4096)
  const atReady=performance.now(), ready=pacer.snapshot()
  await delay(250)
  observations.push({case:'three-ready-fairness',ready,
    first:first.map(row=>({...row,msFromAllReady:row.at-atReady})),snapshot:pacer.snapshot()})
  await persist()
  assert.deepEqual([...seen.values()].sort(),[1,2,3],
    'a continuously ready middle connection must receive a turn before the others finish their entire chunks')
})
