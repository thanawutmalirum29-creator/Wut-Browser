import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomInt } from 'node:crypto'
import { once } from 'node:events'
import { config, createHost } from '../server.mjs'

const key = randomBytes(32).toString('base64url')
const pin = randomInt(1e5).toString().padStart(6, '0') // Exercise a leading zero.
const env = { WUT_KEYS: key, WUT_PAIRING_PIN: pin, WUT_PRIVATE_PAIRING: '1' }
const player = 'https://receiver.example.test:8443'
const sdp = 'v=0\r\n'
const initial = { game: 'orbit-catch', sdp }

async function host(t, options, resume) {
  const calls = []
  const { server, shutdown } = createHost(options, async launch => {
    calls.push(launch)
    launch.connected()
    launch.onResume(args => resume(launch, args))
    return { type: 'answer', sdp }
  })
  t.after(shutdown)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  function post(path, token, body = {}, headers = {}, method = 'POST') {
    return fetch(origin + '/api/' + path, {
      method, body: method === 'POST' ? JSON.stringify(body) : undefined,
      headers: {
        origin, 'content-type': 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}), ...headers
      }
    })
  }
  return { post, calls, origin }
}

test('no pairing on public endpoints or by default; restrict origins and encoder ceilings', async t => {
  for (const update of [
    { WUT_PRIVATE_PAIRING: undefined }, { WUT_KEYS: undefined }, { WUT_PAIRING_PIN: undefined },
    { WUT_PAIRING_PIN: pin.slice(1) }, { WUT_PAIRING_PIN: pin + ' ' }, { WUT_PAIRING_PIN: 'x' + pin.slice(1) },
    { WUT_ORIGIN: 'https://play.example.test' }, { WUT_ORIGIN: 'https://203.0.113.7' },
    { WUT_ORIGIN: 'https://[2001:db8::1]' }, { WUT_ORIGIN: 'https://[fd::1]' },
    { WUT_MAX_HEIGHT: '480' }, { WUT_MAX_FPS: '120' }
  ]) assert.throws(() => config({ ...env, ...update }), error => !error.message.includes(pin) && !error.message.includes(key))
  for (const invalid of ['*', 'https://*.example.test', 'http://example.test', player + '/', player + '?key',
    player + ',*', 'https://user@example.test', 'https://example.test:0']) {
    assert.throws(() => config({ ...env, WUT_PLAYER_ORIGINS: invalid }))
  }
  const { post } = await host(t, config({ WUT_KEYS: key }))
  assert.equal((await post('pair', null, { pin })).status, 403)
  assert.equal((await post('config', key)).status, 200)
})

test('PIN grants are bounded, origin and listener scoped, while the long-key path stays available', async t => {
  const options = config({ ...env, WUT_PLAYER_ORIGINS: player })
  const { post, origin, calls } = await host(t, options)
  const other = await host(t, options)
  const from = { origin: player }
  const preflight = await post('pair', null, {}, from, 'OPTIONS')
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), player)
  assert.equal((await post('pair', null, { pin }, { origin: player + '0' })).status, 403)
  assert.equal((await post('pair', null, { pin }, { 'x-forwarded-for': '10.0.0.1' })).status, 403)
  assert.equal((await post('pair', null, { pin }, { via: 'proxy' })).status, 403)
  const first = await post('pair', null, { pin }, from)
  assert.equal(first.status, 200)
  assert.equal(first.headers.get('cache-control'), 'no-store')
  const { token, expiresAt } = await first.json()
  assert.ok(/^[\w-]{43}$/.test(token) && token !== key && expiresAt > Date.now())
  assert.equal((await post('config', token)).status, 401)
  assert.equal((await post('config', pin, {}, from)).status, 401)
  assert.equal((await other.post('config', token, {}, from)).status, 401)
  const data = await (await post('config', token, {}, from)).json()
  assert.equal(data.serverId, origin)
  assert.deepEqual([data.maxHeight, data.maxFps], [720, 30])
  assert.equal((await post('play', token, initial, from)).status, 200)
  assert.equal(calls.length, 1)
  for (const bad of [{ pin: Number(pin) }, { pin, other: true }, { pin: 'a'.repeat(257) }, { pin: pin.slice(1) }]) {
    assert.equal((await post('pair', null, bad)).status, 401)
  }
  const locked = await post('pair', null, { pin }, from)
  assert.equal(locked.status, 429)
  assert.ok(Number(locked.headers.get('retry-after')) > 0)
  assert.equal((await post('config', key)).status, 200)
  const pairedAgain = await other.post('pair', null, { pin }, from)
  assert.equal(pairedAgain.status, 200)
  assert.ok((await pairedAgain.json()).token !== token)
})

test('private TLS proxy needs distinct client evidence, token expiry and rolling lockout', () => {
  let time = Date.now()
  const origin = 'https://192.168.0.2'
  const auth = config({ ...env, WUT_ORIGIN: origin }).createAuth(() => time)
  function request(address, headers) {
    return {
      socket: { remoteAddress: '127.0.0.1' },
      headers: { origin, 'x-forwarded-proto': 'https', 'x-forwarded-for': address, ...headers }
    }
  }
  for (const req of [request(undefined), request('203.0.113.7'), request('10.0.0.1, 10.0.0.2'),
    request('10.0.0.1', { 'x-forwarded-proto': 'http' }), request('::1', { forwarded: 'for=::1' }),
    { ...request('10.0.0.2'), socket: { remoteAddress: '10.0.0.1' } }]) {
    assert.equal(auth.pair(req, { pin }).status, 403)
  }
  const req = request('10.0.0.2')
  const { token, expiresAt } = auth.pair(req, { pin }).body
  assert.equal(expiresAt, time + 15 * 60_000)
  assert.equal(auth.authorize(req, token), 'paired')
  assert.equal(auth.authorize(request('10.0.0.3'), token), null)
  for (let i = 1; i < 30; i++) {
    if (i % 5 === 0) time += 5 * 60_000
    assert.equal(auth.pair(request('fd00::1'), { pin: 'invalid' }).status, 401)
  }
  assert.equal(auth.authorize(req, token), null)
  time += 5 * 60_000
  assert.equal(auth.pair(req, { pin }).status, 429)
  time += 30 * 60_000
  assert.equal(auth.pair(req, { pin }).status, 200)
})

test('resume is bound to a single host, session, receiver origin and original audio policy', async t => {
  const options = config({ ...env, WUT_PLAYER_ORIGINS: player, WUT_MAX_HEIGHT: '1080', WUT_MAX_FPS: '60' })
  const seen = []
  const { post, origin, calls } = await host(t, options, (launch, args) => {
    seen.push(launch)
    assert.equal(args.offer.type, 'offer')
    return { type: 'answer', sdp }
  })
  const other = await host(t, options)
  const a = await (await post('play', key, initial)).json()
  const b = await (await post('play', key, initial)).json()
  assert.equal(a.serverId, origin)
  assert.ok(a.sessionId && a.sessionId !== b.sessionId && a.stopKey !== b.stopKey)
  assert.deepEqual([calls[0].maxHeight, calls[0].maxFps], [1080, 60])
  assert.equal((await other.post('resume', a.stopKey, { sdp })).status, 401)
  assert.equal((await post('resume', key, { sdp })).status, 401)
  assert.equal((await post('resume', a.stopKey, { sdp }, { origin: player })).status, 401)
  for (const body of [null, {}, initial, { sdp, sessionId: b.sessionId }, { sdp: sdp + 'm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n' }]) {
    assert.equal((await post('resume', a.stopKey, body)).status, 400)
  }
  const resumed = await (await post('resume', a.stopKey, { sdp })).json()
  assert.deepEqual(resumed, { answer: a.answer, serverId: origin, sessionId: a.sessionId })
  assert.equal(calls.length, 2)
  assert.deepEqual(seen, [calls[0]])
  assert.equal((await post('stop', a.stopKey)).status, 204)
  assert.equal((await post('resume', a.stopKey, { sdp })).status, 401)
  assert.equal((await post('resume', b.stopKey, { sdp })).status, 200)
  assert.ok(calls[0].signal.aborted && !calls[1].signal.aborted)
})

test('a second negotiation cannot race a pending resume; stopping takes precedence', async t => {
  const started = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const { post } = await host(t, config(env), () => {
    started.resolve()
    return finish.promise
  })
  const { stopKey } = await (await post('play', key, initial)).json()
  const pending = post('resume', stopKey, { sdp })
  await started.promise
  assert.equal((await post('resume', stopKey, { sdp })).status, 409)
  assert.equal((await post('stop', stopKey)).status, 204)
  finish.resolve({ type: 'answer', sdp })
  assert.equal((await pending).status, 410)
})
