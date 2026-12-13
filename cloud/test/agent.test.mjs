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
