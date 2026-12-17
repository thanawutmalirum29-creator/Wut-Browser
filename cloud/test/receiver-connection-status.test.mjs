import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../../app/src/main/assets/cloud/unified.js', import.meta.url), 'utf8')
const policy = source.indexOf('  const nativePeer =')
const request = source.indexOf('  async function request(', policy)
const start = source.indexOf('  async function unavailable(')
const end = source.indexOf('  async function poll(', start)
assert.ok(policy >= 0 && request > policy && start > request && end > start)

async function explain(error, {direct = true, online = true, failures = 0, thai = false, streaming = null} = {}) {
  const scheduled = [], directories = [], initial = {host:'d'.repeat(64), token:'a'.repeat(64), opened:true}
  const retry = {hidden:true}
  const context = vm.createContext({
    closed:false, retired:false, failures, state:'Online', session:structuredClone(initial), direct, streaming,
    navigator:{onLine:online}, location:{hostname:'receiver.wut.invalid'}, alternate:null, reason:null,
    tr:(en,th) => thai ? th : en,
    status(value, reason) { context.state = value; context.reason = reason },
    schedule:delay => scheduled.push(delay), validHost:() => false,
    request:async path => { directories.push(path); return {hosts:[]} },
    $:selector => selector === '#retry' ? retry : {hidden:true}
  })
  vm.runInContext(source.slice(policy,request) + source.slice(start,end), context)
  await context.unavailable(error)
  assert.deepEqual(context.session,initial,'status wording cannot replace the retained capability')
  assert.ok(directories.every(path => path === '/v1/hosts'),'status lookup cannot open a replacement session')
  return {retired:context.retired, state:context.state, reason:context.reason, scheduled, retryVisible:!retry.hidden}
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
  const busy = await explain({status:429})
  assert.equal(busy.reason,'Host busy. Retrying this tab with the saved pairing…')
  assert.equal(busy.retryVisible,true)
  assert.deepEqual(busy.scheduled,[1000])
})

test('only a paired per-start tab limit stops automatic retries', async () => {
  const error = {status:429,reason:'peer',error:'single'}
  const limit = await explain(error)
  assert.match(limit.reason,/one tab per start/)
  assert.equal(limit.retryVisible,true)
  assert.deepEqual(limit.scheduled,[])
  assert.equal(limit.retired,true)
  const full = await explain({...error,error:'guestFull'},{thai:true})
  assert.match(full.reason,/ครบ 2 แท็บ/)
  assert.equal(full.retired,true)
  assert.deepEqual(full.scheduled,[])
  const textHost = await explain({...error,error:'occupied'})
  assert.match(textHost.reason,/Close that tab/)
  assert.deepEqual(textHost.scheduled,[1000])
  const gateway = await explain(error,{direct:false})
  assert.doesNotMatch(gateway.reason,/one tab per start/)
  assert.deepEqual(gateway.scheduled,[1000])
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
