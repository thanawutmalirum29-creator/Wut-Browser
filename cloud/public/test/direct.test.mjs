import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer, request } from 'node:https'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocket } from 'ws'
import { state } from '../../../desktop/supervisor/state.cjs'
import { digest } from '../protocol.mjs'
import { operatorMessage, terminalInvitation } from '../direct-cli.mjs'
import { directServer, endpoint, pairing } from '../direct.mjs'
import { rateLimit } from '../server.mjs'

test('eight Direct renewals plus discovery stay bounded without exhausting WSS', () => {
  let clock = 0
  const rate = rateLimit(() => clock, { agentPerSecond: 1 })
  const gateway = rateLimit(() => clock)
  for (let n = 0; n < 16; n++) assert(gateway.allow('client', 'agent'))
  clock += 1000
  assert(!gateway.allow('client', 'agent'))
  for (let tick = 0; tick < 180; tick++) {
    clock += 20000
    for (let tab = 0; tab < 10; tab++) assert(rate.allow('client', 'agent'))
  }
  for (let n = 0; n < 6; n++) assert(rate.allow('client', 'agent'))
  assert(!rate.allow('client', 'agent'))
})

const origin = 'https://wut.example.test'
const id = digest('test-machine')
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'wut-direct-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const store = state(dir)
  store.set(true)
  let clock = Date.now()
  const now = () => clock
  const opts = { state: store, origin, id, revision: store.intent(), now }
  const pairs = pairing(opts)
  const invite = () => JSON.parse(Buffer.from(pairs.issue().slice(5), 'base64url').toString())
  return { dir, now, opts, store, pairs, invite, advance(ms) { clock += ms } }
}

test('terminal QR has a four-module quiet zone and never embeds terminal commands from its payload', t => {
  const { pairs } = setup(t)
  const code = pairs.issue()
  const output = terminalInvitation(code)
  assert(!output.includes(code))
  const lines = output.split('\n').map(line => {
    assert.match(line, /^\x1b\[30;107m[ ▀▄█]+\x1b\[0m$/)
    return line.slice(9, -4)
  })
  assert.equal(lines.length, Math.ceil(lines[0].length / 2))
  assert(lines.slice(0, 2).every(line => !line.trim()))
  assert(lines.every(line => line.startsWith('    ') && line.endsWith('    ')))
  assert(lines.some(line => line.includes('█')))
})

test('direct codes expire, rotate, bind the machine and survive restart only while authorized', t => {
  const { store, pairs, opts, invite, advance } = setup(t)
  for (const input of ['http://localhost', 'https://user@host.com', 'https://example.com/path',
    'https://127.0.0.1', 'https://h.local', 'https://host.com:8080']) assert.throws(() => endpoint(input))
  const old = invite()
  assert.equal(old.scope, 'tabs')
  assert.equal(old.protocol, 'wut-direct-v1')
  assert.equal(old.id, id)
  assert(!JSON.stringify(store.read('direct-invite')).includes(old.token))
  advance(600001)
  assert(!pairs.redeem(old.token))
  const replaced = invite()
  const current = invite()
  assert(!pairs.redeem(replaced.token))
  assert(!pairing({ ...opts, id: digest('other') }).redeem(current.token))
  const { grant } = pairs.redeem(current.token)
  assert(!pairs.redeem(current.token))
  assert(pairing(opts).authorized(grant))
  assert(!pairing({ ...opts, origin: 'https://other.example.test' }).authorized(grant))
  pairs.revoke()
  assert(!pairing(opts).authorized(grant))
  const other = pairs.redeem(invite().token)
  store.set(false)
  assert(!pairs.authorized(other.grant))
  store.set(true)
  assert(!pairing({ ...opts, revision: store.intent() }).authorized(other.grant))
})

test('a lost pair response is recoverable only with the device seed, without replay', t => {
  const { pairs, opts, invite } = setup(t)
  const { token } = invite()
  const seed = digest(randomUUID())
  const derive = secret => digest(['wut-direct-v1', 'grant', origin, id, token, secret].join('|'))
  assert(!pairs.redeem(token, 'bad'))
  assert(pairs.redeem(token, seed))
  const restarted = pairing(opts)
  assert(!restarted.redeem(token, seed))
  assert(!restarted.redeem(token))
  assert(!restarted.authorized(token))
  assert(!restarted.authorized(derive(digest(randomUUID()))))
  assert(restarted.authorized(derive(seed)))
  assert.equal(restarted.devices().length, 1)
  restarted.revoke()
  assert(!restarted.authorized(derive(seed)))
})

test('only canonical public IPv4 and HTTPS names are accepted', () => {
  for (const site of ['https://8.8.8.8', origin]) assert.equal(endpoint(site), site)
  for (const host of ['127.1', '127.0.0.1', '0177.0.0.1', '0x7f000001', '10.2.3.4', '192.168.1.4',
    '172.31.0.1', '100.64.0.1', '0.0.0.0', '168.63.129.16', '169.254.169.254', '203.0.113.1',
    '198.18.0.1', '224.0.0.1', '255.255.255.255', '[::1]', '8.8.8.8:80', '8.8.8.8#fragment']) {
    assert.throws(() => endpoint('https://' + host))
  }
})

test('installer probes cannot pair or displace an invitation and revocation is selective across restarts', t => {
  const { pairs, invite, opts, advance } = setup(t)
  const pending = invite()
  const token = pairs.probe()
  const request = { id, nonce: digest('test'), handle: digest(digest(token)) }
  assert.ok(pairs.proof('https', request))
  assert.ok(!pairs.authorized(token) && !pairs.redeem(token))
  advance(15001)
  assert.ok(!pairs.proof('wss', request))
  const first = pairs.redeem(pending.token)
  const second = pairs.redeem(invite().token)
  const devices = pairing(opts).devices()
  assert.equal(devices.length, 2)
  assert.deepEqual(Object.keys(devices[0]).sort(), ['device', 'pairedAt'])
  assert.throws(() => pairs.revoke(''))
  assert.throws(() => pairs.revoke('../intent'))
  pairs.revoke(digest(digest(first.grant)).slice(0, 16))
  assert.equal(pairs.devices().length, 1)
  assert.ok(!pairing(opts).authorized(first.grant))
  assert.ok(pairing(opts).authorized(second.grant))
})

test('direct TLS and WSS challenge gates discovery and isolates tab commands', async t => {
  const { pairs, invite, now, advance, dir } = setup(t)
  const commands = []
  const app = directServer({ origin, id, pairs, now, report() {}, metrics: () => ({ capacity: 3, sessions: 0 }),
    pool: { async execute(cmd) { commands.push(cmd); return { title: 'test', private: true } } } })
  // Isolated TLS terminator. Trust this certificate only in the two test clients.
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=wut.example.test', '-addext', 'subjectAltName=DNS:wut.example.test',
    '-keyout', 'key', '-out', 'cert'], { cwd: dir, stdio: 'ignore' })
  const cert = readFileSync(join(dir, 'cert'))
  const tls = createServer({ cert, key: readFileSync(join(dir, 'key')) })
  for (const event of ['request', 'upgrade']) tls.on(event, (req, ...args) => {
    req.headers['x-forwarded-for'] = req.socket.remoteAddress
    req.headers['x-forwarded-proto'] = 'https'
    app.emit(event, req, ...args)
  })
  tls.listen(0, '127.0.0.1')
  await once(tls, 'listening')
  t.after(() => { app.shutdown(); tls.close(); tls.closeAllConnections() })
  const port = tls.address().port
  const servername = 'wut.example.test'
  const options = { ca: cert, servername, agent: false, headers: { Host: servername } }
  const send = (path, body, token, extra = {}) => new Promise((resolve, reject) => {
    const req = request({ ...options, hostname: '127.0.0.1', port, method: body ? 'POST' : 'GET', path,
      headers: { Host: servername, 'content-type': 'application/json',
        ...(token && { Authorization: 'Bearer ' + token }), ...extra } }, res => {
      let data = ''
      res.on('data', chunk => { data += chunk })
      res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }))
    })
    req.on('error', reject)
    req.end(body && JSON.stringify(body))
  })
  const challenge = async token => {
    const key = digest(token)
    const body = { id, handle: digest(key), nonce: digest(randomUUID()) }
    function check(channel, value) {
      const text = ['wut-direct-v1', channel, origin, id, body.nonce].join('|')
      assert.deepEqual(value, { id, proof: createHmac('sha256', key).update(text).digest('hex') })
    }
    check('https', (await send('/v1/direct/probe', body)).data)
    const ws = new WebSocket('wss://127.0.0.1:' + port + '/v1/direct/probe', options)
    await once(ws, 'open')
    ws.send(JSON.stringify(body))
    check('wss', JSON.parse((await once(ws, 'message'))[0].toString()))
    ws.close()
  }
  const connect = async () => {
    const { token } = invite()
    const pair = () => send('/v1/direct/pair', { id }, token)
    assert.equal((await pair()).status, 403)
    await challenge(token)
    const { grant } = (await pair()).data
    assert(grant)
    assert.equal((await pair()).status, 403)
    assert.equal((await send('/v1/hosts', null, grant)).status, 503)
    await challenge(grant)
    assert.equal((await send('/v1/hosts', null, grant)).data.hosts[0].status, 'Online')
    return grant
  }
  const a = await connect(), b = await connect()
  assert.equal((await send('/v1/hosts', null, a, { Origin: 'https://other.test' })).status, 403)
  assert.equal((await send('/v1/agent', { id }, a)).status, 404)
  const tab = { host: id, op: 'open', url: 'https://example.com/', id: randomUUID(), token: digest('tab') }
  const session = (grant, body) => send('/v1/session', body, grant)
  assert.equal((await session(a, { ...tab, op: 'shell' })).status, 400)
  assert.equal((await session(a, { ...tab, url: 'file:///etc/hosts' })).status, 400)
  const update = (grant, body = {id, action:'update'}) => send('/v1/direct/update', body, grant)
  assert.equal((await update(a)).status, 403)
  const handle = digest(digest(a))
  pairs.delegate(handle.slice(0, 16))
  assert.equal((await update(b)).status, 403)
  assert.equal((await update(a, {id, action:'update', url:'other'})).status, 400)
  assert.equal((await update(a)).status, 200)
  assert.equal((await session(b, tab)).status, 409)
  const {nonce} = pairs.pending()
  assert.equal(pairs.finishUpdate(digest('stale'), 'installed'), false)
  assert.equal(pairs.finishUpdate(nonce, 'current'), true)
  assert.equal((await send('/v1/hosts', null, a)).data.hosts[0].updateState, 'current')
  assert.equal((await send('/v1/hosts', null, b)).data.hosts[0].updateAllowed, undefined)
  assert.deepEqual((await session(a, tab)).data, { title: 'test' })
  assert.equal((await update(a)).status, 409)
  assert.equal((await session(b, tab)).status, 200)
  assert.notEqual(commands[0].session, commands[1].session)
  assert(!JSON.stringify(commands).includes(tab.token))
  advance(46000)
  assert.equal((await session(a, tab)).status, 503)
  await challenge(a)
  assert.equal((await session(a, tab)).status, 200)
  assert.equal(commands[0].session, commands[2].session)
  pairs.delegate('off')
  assert.equal((await update(a)).status, 403)
  pairs.delegate(handle.slice(0, 16))
  assert(pairs.requestUpdate(handle))
  advance(900001)
  assert.equal(pairs.pending(), null)
  assert(pairs.requestUpdate(handle))
  pairs.revoke()
  assert.equal(pairs.pending(), null)
  pairs.revoke()
  assert.equal((await session(a, tab)).status, 403)
  assert.equal((await session(b, tab)).status, 403)
})

test('operator diagnostics use fixed text and compact terminal QR stays private', t => {
  const { pairs } = setup(t)
  const code = pairs.issue()
  const qr = terminalInvitation(code, true)
  assert(!qr.includes(code))
  assert(qr.split('\n')[0].slice(9, -4).length <= 80)
  assert.match(operatorMessage({ cause: { code: 'CERT_HAS_EXPIRED' } }), /TLS/)
  assert.match(operatorMessage({ message: 'WSS timeout' }), /WebSocket/)
  assert.match(operatorMessage({ message: 'Direct CORS preflight failed' }), /CORS/)
  assert(!operatorMessage({ message: code }).includes(code))
})
