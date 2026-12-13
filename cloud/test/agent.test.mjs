import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { buildPackage, unpack } from '../deploy/agent-package.mjs'
import { agentRuntime, detect, providerAdapter } from '../agent.mjs'
import { gateway } from '../gateway.mjs'
import { fingerprint } from '../devices.mjs'

const token = () => randomBytes(32).toString('base64url')
test('outbound registry binds an approved machine to a player across IP changes, discovery and revocation', async () => {
  let time = 0
  const player = fingerprint(token()), key = token()
  const agent = { id: 'windows', name: 'Host', apps: ['editor'], keyHash: fingerprint(key), players: [player] }
  const agents = [agent]
  const gatewayHost = gateway(() => ({ agents }), () => time)
  const hello = { platform: 'win32', arch: 'x64', capture: true, input: true,
    apps: [{ id: 'editor', title: 'Editor', runtime: 'application' }, { id: 'other', title: 'Other', runtime: 'desktop' }] }
  const send = data => gatewayHost.report(key, { version: 1, id: 'windows', ...data })
  assert.equal(gatewayHost.directory(player).hosts[0].state, 'discovered')
  assert.ok(!gatewayHost.report(token(), { id: agent.id, version: 1, hello }))
  send({ hello, ip: '192.0.2.1' })
  assert.equal(gatewayHost.directory(token()).hosts.length, 0)
  assert.equal(gatewayHost.directory(player).games.length, 1)
  const game = gatewayHost.directory(player).games[0]
  let input, frame
  const lifecycle = new AbortController()
  const started = gatewayHost.launch({ game, snapshot: { height: 360 }, connected() {}, signal: lifecycle.signal,
    onFrame: value => { frame = value }, onControl: value => { input = value }, end: () => lifecycle.abort() })
  const open = await send({ lane: 'session' })
  assert.equal(open.app, 'editor')
  send({ result: { id: open.id, ok: true } })
  await started
  send({ hello, ip: '198.51.100.5' })
  assert.equal(gatewayHost.directory(player).hosts.length, 1)
  assert.equal(gatewayHost.directory(player).hosts[0].state, 'running')
  const a = input({ op: 'insert', text: 'ก' })
  const b = frame()
  const [control, picture] = await Promise.all([send({ lane: 'input' }), send({ lane: 'capture' })])
  assert.ok(open.session === control.session && open.session === picture.session)
  send({ result: { id: control.id, ok: true, value: { ok: true } } })
  send({ result: { id: picture.id, ok: true, value: null } })
  assert.ok((await a).ok && (await b) === null)
  agents.push({ ...agent, keyHash: fingerprint(token()), id: 'another' })
  assert.equal(gatewayHost.directory(player).hosts.length, 2)
  lifecycle.abort()
  const close = await send({ lane: 'session' })
  assert.equal(close.op, 'close')
  send({ result: { id: close.id, ok: true } })
  time += 36000
  assert.equal(gatewayHost.directory(player).hosts[0].state, 'offline')
  agent.players = []
  assert.equal(gatewayHost.directory(player).hosts.length, 1)
})

test('agent only opens configured resources and suppresses duplicate deliveries', async () => {
  let started = 0, inputs = 0
  const apps = [{ id: 'local', runtime: 'android' }]
  const runtime = agentRuntime(apps, new Map([['android', async ({ onFrame, onControl }) => {
    started++
    onControl(() => { inputs++; return { ok: true } })
    onFrame(async () => null)
  }]]))
  try {
    assert.ok(!(await runtime.handle({ id: 'bad', op: 'open', session: 'a', app: 'other' })).ok)
    for (let i = 0; i < 2; i++) {
      assert.ok((await runtime.handle({ id: 'one', op: 'open', session: 'a', app: 'local' })).ok)
      assert.ok((await runtime.handle({ id: 'two', op: 'input', session: 'a', command: { op: 'all' } })).ok)
    }
    assert.equal(started, 1)
    assert.equal(inputs, 1)
    assert.ok(!(await runtime.handle({ id: 'three', op: 'input', session: 'b' })).ok)
    assert.throws(() => providerAdapter({ origin: 'http://example.org' }))
  } finally { runtime.close() }
})

test('local capability probe and pinned Ed25519 package validation', async () => {
  const { facts } = await detect({ browser: process.execPath })
  assert.ok(facts.cores > 0 && facts.totalMiB > 0 && facts.platform === process.platform)
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const pin = publicKey.export({ format: 'pem', type: 'spki' })
  const { payload, signature } = await buildPackage(privateKey)
  const bundle = unpack(payload, signature, pin)
  assert.ok(bundle.files['cloud/snapshot.mjs'] && bundle.files['web/public/runtime/orbit-core.wasm'])
  assert.throws(() => unpack(Buffer.from('invalid'), signature, pin), /Signature rejected/)
  signature[0] ^= 1
  assert.throws(() => unpack(payload, signature, pin), /Signature rejected/)
})

test('external resource must approve that exact session before any control or capture', async () => {
  const controller = new AbortController()
  let authorized = false, command, capture
  const calls = []
  const adapter = providerAdapter({ origin: 'https://provider.invalid', key: token() }, async (url, init) => {
    assert.equal(url, 'https://provider.invalid/wut/v1/session')
    assert.equal(init.redirect, 'error')
    const data = JSON.parse(init.body)
    calls.push(data.action)
    if (data.action === 'frame') return new Response(null, { status: 204 })
    return Response.json({ session: data.session, authorized, ok: true })
  })
  const config = { session: 'session1', app: { id: 'approved', runtime: 'desktop' }, signal: controller.signal,
    onControl: c => { command = c }, onFrame: f => { capture = f } }
  await assert.rejects(adapter(config), /Permission required/)
  assert.ok(!command && !capture)
  controller.abort()
  authorized = true
  const approved = new AbortController()
  await adapter({ ...config, session: 'session2', signal: approved.signal })
  assert.ok((await command({ op: 'all' })).ok)
  assert.equal(await capture(), null)
  approved.abort()
  assert.deepEqual(calls, ['open','close','open','input','frame','close'])
})

test('one gateway receives two hosts and sends each frame and input only to the chosen machine', { timeout: 18000 }, async t => {
  const { once } = await import('node:events')
  const { config, createHost } = await import('../server.mjs')
  const player = token(), other = token()
  const keys = [token(), token()]
  const entries = keys.map((key, i) => ({ id: 'agent-' + i, name: 'Host ' + i, keyHash: fingerprint(key),
    players: [fingerprint(player)], apps: ['wut-tab'], maxSessions: 1 }))
  const options = config({ WUT_KEYS: [player, other].join(',') })
  const enrolled = []
  options.registry = gateway(() => ({ agents: enrolled }))
  const host = createHost(options)
  t.after(host.shutdown)
  host.server.listen(0, '127.0.0.1')
  await once(host.server, 'listening')
  const origin = 'http://127.0.0.1:' + host.server.address().port
  const send = (path, key, data, browser = false) => fetch(origin + path, { method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', ...(browser ? { Origin: origin } : {}) },
    body: JSON.stringify(data), signal: AbortSignal.timeout(8000) })
  const api = (path, key, body) => send('/api/' + path, key, body, true)
  const agent = async (i, data) => {
    const response = await send('/internal/agent', keys[i], { id: entries[i].id, version: 1, ...data })
    assert.equal(response.status, 200)
    return response.json()
  }
  const result = (i, task, value) => agent(i, { result: { id: task.id, ok: true, value } })
  assert.equal((await send('/internal/agent', player, {})).status, 403)
  assert.equal((await send('/internal/agent', keys[0], {}, true)).status, 403)
  const sessions = []
  for (let i = 0; i < 2; i++) {
    enrolled.push(entries[i])
    await agent(i, { hello: { platform: 'Android', capture: true, input: true,
      apps: [{ id: 'wut-tab', title: 'Wut', runtime: 'android' }] } })
    const config = await (await api('config', player, {})).json()
    assert.equal(config.hosts.length, i + 1)
    assert.equal((await (await api('config', other, {})).json()).hosts.length, 0)
    const game = config.games.find(g => g.agent === entries[i].id)
    const start = api('snapshot', player, { game: game.id, requestId: crypto.randomUUID() })
    const open = await agent(i, { lane: 'session' })
    assert.equal(open.op, 'open')
    await result(i, open, true)
    const session = await (await start).json()
    sessions.push({ ...session, remote: open.session })
  }
  assert.ok(sessions[0].remote !== sessions[1].remote)
  const first = sessions[0], second = sessions[1]
  const control = api('control', first.stopKey, { sessionId: first.sessionId, seq: 1, commands: [{ op: 'all' }] })
  const frame = api('frame', second.stopKey, { sessionId: second.sessionId })
  const [edit, image] = await Promise.all([agent(0, { lane: 'input' }), agent(1, { lane: 'capture' })])
  assert.ok(edit.session === first.remote && image.session === second.remote)
  await result(1, edit, { ok: false })
  await result(0, edit, { ok: true })
  await result(1, image, null)
  assert.ok((await (await control).json()).results[0].ok)
  assert.equal((await frame).status, 204)
  for (const [i, s] of sessions.entries()) {
    assert.equal((await api('stop', s.stopKey, {})).status, 204)
    const close = await agent(i, { lane: 'session' })
    assert.ok(close.session === s.remote && close.op === 'close')
    await result(i, close, true)
  }
})
