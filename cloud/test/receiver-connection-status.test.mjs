import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../../app/src/main/assets/cloud/unified.js', import.meta.url), 'utf8')
const start = source.indexOf('  async function unavailable(')
const end = source.indexOf('  async function poll(', start)
assert.ok(start >= 0 && end > start)

async function explain(error, {direct = true, online = true, failures = 0, thai = false, streaming = null} = {}) {
  const scheduled = [], directories = [], initial = {host:'d'.repeat(64), token:'a'.repeat(64), opened:true}
  const context = vm.createContext({
    closed:false, retired:false, failures, state:'Online', session:structuredClone(initial), direct, streaming,
    navigator:{onLine:online}, alternate:null, reason:null,
    tr:(en,th) => thai ? th : en,
    status(value, reason) { context.state = value; context.reason = reason },
    schedule:delay => scheduled.push(delay), validHost:() => false,
    request:async path => { directories.push(path); return {hosts:[]} },
    $:() => ({hidden:true})
  })
  vm.runInContext(source.slice(start,end), context)
  await context.unavailable(error)
  assert.deepEqual(context.session,initial,'status wording cannot replace the retained capability')
  assert.ok(directories.every(path => path === '/v1/hosts'),'status lookup cannot open a replacement session')
  return {state:context.state, reason:context.reason, scheduled}
}

test('only an authenticated recovery marker describes Host restoration', async () => {
  const error = {status:503, reason:'peer', error:'recovering'}
  const peer = await explain(error)
  assert.equal(peer.reason,'Host is restoring this tab. Retrying the same session…')
  assert.equal(peer.state,'Recovering')
  assert.deepEqual(peer.scheduled,[1000])
  const gateway = await explain(error,{direct:false})
  assert.match(gateway.reason,/has not confirmed its state/)
  assert.equal(gateway.state,'Recovering')
})

test('refusal and busy messages do not invent revocation, low memory or session loss', async () => {
  for (const status of [401,403]) {
    const result = await explain({status,reason:'peer'})
    assert.equal(result.reason,'Connection refused. Check access on the Host. Keeping this tab…')
    assert.deepEqual(result.scheduled,[1000])
  }
  assert.equal((await explain({status:429})).reason,'Connection busy. Retrying the same tab…')
})

test('transport silence remains unconfirmed and preserves the existing bounded retry schedule', async () => {
  for (const error of [{status:503,reason:'peer'}, {reason:'network'}, {reason:'timeout'}, {reason:'wss'}]) {
    const result = await explain(error,{failures:2})
    assert.equal(result.reason,'Connection unavailable. Retrying the same tab; the Host has not confirmed its state yet…')
    assert.equal(result.state,'Unreachable')
    assert.deepEqual(result.scheduled,[4000])
  }
  assert.deepEqual((await explain({reason:'network'},{online:false})).scheduled,[])
  const ended = await explain({status:410})
  assert.match(ended.reason,/Session ended/)
  assert.equal(ended.state,'Unreachable')
  assert.deepEqual(ended.scheduled,[])
})

test('paired video cleanup leaves the retry decision to the failed request', async () => {
  const fallback = []
  const streaming = {videoId:'b'.repeat(64), fallback:options=>fallback.push(options.transportFailed)}
  assert.deepEqual((await explain({status:503},{failures:2,streaming})).scheduled,[4000])
  assert.deepEqual((await explain({status:410},{streaming})).scheduled,[])
  assert.deepEqual(fallback,[true,true])
})

test('Thai connection text preserves uncertainty without exposing internal reason codes', async () => {
  const result = await explain({status:503,reason:'peer'},{thai:true})
  assert.equal(result.reason,'ยังเชื่อมต่อไม่ได้ กำลังลองแท็บเดิม โดย Host ยังไม่ได้ยืนยันสถานะเซสชัน…')
  assert.deepEqual(result.scheduled,[1000])
})
