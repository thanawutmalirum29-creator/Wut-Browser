import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { createGateway } from '../server.mjs'
import { digest, score } from '../protocol.mjs'

const token = () => randomBytes(32).toString('hex')
const open = (host = 'auto') => ({ op: 'open', id: randomUUID(), host, token: token(), url: 'https://example.com/' })
const post = (origin, body) => fetch(origin + '/v1/session', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
})
const hosts = async (origin, query = '') => (await fetch(origin + '/v1/hosts' + query)).json()
const json = bytes => JSON.parse(bytes.toString())
const keys = () => generateKeyPairSync('ed25519')

async function listen(t, options) {
  const server = createGateway(options)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.shutdown())
  return 'http://127.0.0.1:' + server.address().port
}

// A loopback protocol peer for deterministic tests of routing and recovery.
// No application browser, service credentials or production measurements.
async function agent(origin, { pair = keys(), sessions = new Map(), metrics, onTask, replay } = {}) {
  const ws = new WebSocket(origin.replace('http:', 'ws:') + '/v1/agent')
  const [challenge] = await once(ws, 'message')
  const key = pair.publicKey.export({ type: 'spki', format: 'der' }).toString('hex')
  const message = Buffer.from('wut-host-v1:' + origin + ':' + json(challenge).nonce)
  const hello = { op: 'hello', key, name: 'Loopback', platform: 'linux', capacity: 2, cores: 4, cpuPercent: 20,
    totalMiB: 8192, freeMiB: 4096, sessions: sessions.size, ...metrics,
    signature: replay ?? sign(null, message, pair.privateKey).toString('hex') }
  ws.send(JSON.stringify(hello))
  if (replay) return once(ws, 'close')
  const [response] = await once(ws, 'message')
  const { id } = json(response)
  assert.equal(id, digest(key))
  const tasks = []
  ws.on('message', raw => {
    const task = json(raw)
    if (task.op === 'heartbeat') return
    tasks.push(task)
    if (onTask?.(task, ws)) return
    const parts = { op: 'result', request: task.request }
    if (task.op === 'open' && !sessions.has(task.session)) {
      sessions.set(task.session, { title: 'Fixture', url: task.url, seq: 0 })
    }
    const tab = sessions.get(task.session)
    if (!tab) return ws.send(JSON.stringify({ ...parts, ok: false, error: 'gone' }))
    if (task.op === 'close') sessions.delete(task.session)
    if (task.op === 'navigate') tab.url = task.url
    if (task.op === 'control') tab.seq = task.seq
    const value = { ...tab, secret: 'never expose me', results: [{ ok: true, text: 'only when explicitly requested' }] }
    ws.send(JSON.stringify({ ...parts, ok: true, value }))
  })
  return { id, ws, tasks, sessions, hello }
}

test('signed registration is origin/nonce bound and self-revokes on disconnect', async t => {
  const primary = await listen(t)
  const backup = await listen(t)
  const pair = keys()
  const first = await agent(primary, { pair })
  await agent(primary, { pair, replay: first.hello.signature })
  await agent(backup, { pair, replay: first.hello.signature })
  const directory = await hosts(primary)
  assert.deepEqual(directory.hosts.map(h => h.id), [first.id])
  assert.equal(directory.hosts[0].key, undefined)
  assert.deepEqual((await hosts(backup)).hosts, [])
  const reconnect = await agent(primary, { pair })
  assert.equal(reconnect.id, first.id)
  reconnect.ws.close()
  await once(reconnect.ws, 'close')
  assert.equal((await hosts(primary, '?id=' + first.id)).status, 'Offline')
  assert.deepEqual((await hosts(primary)).hosts, [])
})

test('same site opens independent sessions, private capabilities and scoped cleanup', async t => {
  const origin = await listen(t)
  const host = await agent(origin)
  const a = open(host.id)
  const b = open(host.id)
  const [one, duplicate, two] = await Promise.all([post(origin, a), post(origin, a), post(origin, b)])
  assert.deepEqual([one.status, duplicate.status, two.status], [200, 200, 200])
  const receipt = await one.json()
  assert.equal(receipt.id, a.id)
  assert.equal(receipt.host.id, host.id)
  assert.equal(receipt.token, a.token)
  assert.equal(receipt.secret, undefined)
  assert.equal(host.sessions.size, 2)
  assert.equal((await post(origin, open(host.id))).status, 429)
  assert.equal((await post(origin, { ...a, op: 'frame', token: b.token })).status, 410)
  assert.ok(!JSON.stringify(host.tasks).includes(a.token))
  assert.ok(!JSON.stringify(host.tasks).includes(a.id))
  const nav = 'https://example.com/game'
  await post(origin, { ...a, op: 'navigate', url: nav })
  assert.equal((await (await post(origin, { ...a, op: 'frame' })).json()).url, nav)
  assert.equal((await (await post(origin, { ...b, op: 'frame' })).json()).url, b.url)
  const reply = await (await post(origin, { ...a, op: 'control', seq: 1, commands: [{ op: 'all' }] })).json()
  assert.deepEqual(reply.results, [{ ok: true }])
  assert.equal((await post(origin, { ...b, op: 'close' })).status, 200)
  assert.equal(host.sessions.size, 1)
  assert.equal((await post(origin, { ...b, op: 'frame' })).status, 410)
  assert.equal((await post(origin, { ...a, op: 'frame' })).status, 200)
})

test('stale heartbeat, gateway outage and reconnect preserve host and tab identity', async t => {
  let clock = 100
  const primary = await listen(t, { now: () => clock })
  const backup = await listen(t)
  const opts = { pair: keys(), sessions: new Map() }
  const host = await agent(primary, opts)
  const other = await agent(backup, opts)
  assert.equal(host.id, other.id)
  const tab = open(host.id)
  assert.equal((await post(primary, tab)).status, 200)
  const frame = { ...tab, op: 'frame' }
  clock += 40000
  assert.equal((await post(primary, frame)).status, 503)
  assert.equal((await hosts(primary)).hosts.length, 0)
  assert.equal((await post(backup, frame)).status, 200)
  assert.equal(host.tasks[0].session, other.tasks[0].session)
  const fresh = await agent(primary, opts)
  assert.equal((await post(primary, frame)).status, 200)
  assert.equal(fresh.tasks[0].session, host.tasks[0].session)
  assert.equal(opts.sessions.size, 1)
})

test('Auto Cloud accounts for available performance, latency and atomic reservations', async t => {
  const origin = await listen(t)
  const slow = await agent(origin, { metrics: { name: 'Limited', cores: 1, cpuPercent: 98, freeMiB: 15 } })
  const fast = await agent(origin, { metrics: { name: 'Free', capacity: 1, cores: 32, freeMiB: 24576 } })
  const ping = { capacity: 2, sessions: 1, ping: 10 }
  assert.ok(score(ping) > score({ ...ping, ping: 1000 }))
  const directory = await hosts(origin, '?auto=1')
  assert.equal(directory.recommended, fast.id)
  const tab = open()
  const [a, b] = await Promise.all([post(origin, tab), post(origin, open())])
  const opened = await a.json()
  assert.equal(opened.host.id, fast.id)
  assert.equal(opened.host.sessions, 1)
  assert.equal((await b.json()).host.id, slow.id)
  assert.equal((await (await post(origin, tab)).json()).host.id, fast.id)
  assert.equal(fast.sessions.size, 1)
  fast.ws.close()
  await once(fast.ws, 'close')
  assert.equal((await post(origin, tab)).status, 503)
  assert.equal(slow.sessions.size, 1)
})

test('only explicit browser operations and allowed origins enter the relay', async t => {
  const origin = await listen(t)
  const host = await agent(origin)
  for (const patch of [
    { op: 'restart' }, { op: 'shutdown' }, { op: 'shell' }, { url: 'file:///home/' },
    { url: 'https://127.0.0.1/' }, { url: 'https://[::1]/' }, { url: 'https://169.254.169.254/' },
    { url: 'https://x:y@example.com/' }, { url: 'javascript:42' }, { height: 50000 }, { token: undefined }
  ]) assert.equal((await post(origin, { ...open(host.id), ...patch })).status, 400)
  assert.equal(host.tasks.length, 0)
  for (const caller of ['wut://app', 'https://wut-cloud.invalid', 'https://wut-browser-web.pages.dev', 'http://localhost:5173']) {
    const response = await fetch(origin + '/v1/session', { method: 'OPTIONS', headers: { Origin: caller } })
    assert.equal(response.status, 204)
    assert.equal(response.headers.get('access-control-allow-origin'), caller)
  }
  for (const headers of [{ Origin: 'https://unrelated.example' }, { 'X-Forwarded-For': '203.0.113.5' }]) {
    assert.equal((await fetch(origin + '/v1/hosts', { headers })).status, 403)
  }
  assert.equal((await fetch(origin + '/v1/provider')).status, 404)
})

test('malformed host values and uncertain in-flight commands fail closed', async t => {
  const origin = await listen(t)
  const host = await agent(origin, { onTask(task, ws) {
    if (task.op === 'frame') ws.send(JSON.stringify({ op: 'result', request: task.request, ok: true,
      value: { url: 'file:///home/', data: 'not-a-frame' } }))
    else if (task.op === 'reload') ws.terminate()
    else return false
    return true
  } })
  const tab = open(host.id)
  assert.equal((await post(origin, tab)).status, 200)
  assert.equal((await post(origin, { ...tab, op: 'frame' })).status, 502)
  assert.equal((await post(origin, { ...tab, op: 'reload' })).status, 503)
})

test('TLS proxy mode rejects cleartext, untrusted forwarding and invalid deployment config', async t => {
  assert.throws(() => createGateway({ publicOrigin: 'https://gateway.example/' }))
  assert.throws(() => createGateway({ publicOrigin: 'http://gateway.example' }))
  const origin = await listen(t, { publicOrigin: 'https://gateway.example' })
  assert.equal((await fetch(origin + '/v1/hosts')).status, 403)
})

test('a full host behind a fresh gateway resumes an existing tab without another launch', async t => {
  const primary = await listen(t)
  const fallback = await listen(t)
  const options = { pair: keys(), metrics: { capacity: 1 }, sessions: new Map() }
  const host = await agent(primary, options)
  const tab = open(host.id)
  assert.equal((await post(primary, tab)).status, 200)
  const backup = await agent(fallback, options)
  const repeat = await post(fallback, tab)
  assert.equal(repeat.status, 200)
  assert.equal((await repeat.json()).host.sessions, 1)
  assert.equal(backup.tasks[0].op, 'frame')
  assert.equal((await post(fallback, open(host.id))).status, 429)
  assert.equal(options.sessions.size, 1)
})

test('admission attempts are rate limited even when no hosts are available', async t => {
  let at = 100000
  const origin = await listen(t, { now: () => at })
  for (let i = 0; i < 32; i++) assert.equal((await post(origin, open())).status, 503)
  assert.equal((await post(origin, open())).status, 429)
  at += 2100
  assert.equal((await post(origin, open())).status, 503)
})
