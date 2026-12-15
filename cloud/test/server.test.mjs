import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { config, createHost } from '../server.mjs'
import { dispatchInput } from '../host.mjs'

const keyA = 'a'.repeat(40)
const keyB = 'b'.repeat(40)
const env = { WUT_KEYS: keyA + ',' + keyB }
const games = [{ id: 'my-game', title: 'Private Game', url: 'https://example.org/owned/' }]
const offer = { game: 'orbit-catch', sdp: 'v=0\r\n' }
async function setup(t) {
  const calls = []
  const options = config({ ...env, WUT_GAMES: JSON.stringify(games) })
  const { server, shutdown } = createHost(options, async input => {
    calls.push(input)
    input.connected()
    return { type: 'answer', sdp: 'fixture' }
  })
  t.after(shutdown)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const post = (path, key, body, source = origin) => fetch(origin + '/api/' + path, {
    method: 'POST', headers: { Origin: source, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  return { calls, post, origin }
}

test('no built-in access key, no duplicate games, no cleartext games or credential URLs', () => {
  for (const invalid of [{}, { WUT_KEYS: 'demo' }, { WUT_KEYS: keyA + ',' + keyA },
    { ...env, WUT_ORIGIN: 'http://example.org' }, { ...env, WUT_RELAY_ONLY: '1' },
    { ...env, WUT_GAMES: JSON.stringify([...games, ...games]) }]) assert.throws(() => config(invalid))
  for (const url of ['http://example.org', 'https://user:pass@example.org/', 'file:///etc/hosts']) {
    assert.throws(() => config({ ...env, WUT_GAMES: JSON.stringify([{ ...games[0], url }]) }))
  }
})

test('CORS, authentication, game IDs and strict body checks run before Chromium launch', async t => {
  const { calls, post, origin } = await setup(t)
  assert.equal((await post('play', 'bad', offer)).status, 401)
  assert.equal((await post('play', keyA, offer, 'https://another.example')).status, 403)
  const android = 'https://wut-cloud.invalid'
  const list = await post('config', keyB, {}, android)
  assert.equal(list.headers.get('access-control-allow-origin'), android)
  assert.deepEqual((await list.json()).games, [
    { id: 'orbit-catch', title: 'Orbit Catch' }, { id: 'my-game', title: 'Private Game' }
  ])
  for (const invalid of [{ ...offer, url: 'https://bad.example' }, { ...offer, game: '__proto__' },
    { ...offer, audio: true, sdp: offer.sdp + 'm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n' },
    { ...offer, audio: 'yes' }, { ...offer, audio: true },
    { ...offer, sdp: offer.sdp + 'm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n' },
    { ...offer, game: games[0].url }, { ...offer, game: 'missing' }, { ...offer, sdp: 'x' }, null]) {
    assert.equal((await post('play', keyA, invalid)).status, 400)
  }
  assert.equal((await fetch(origin + '/?key=x')).status, 404)
  assert.equal(calls.length, 0)
  assert.equal((await post('play', keyB, { ...offer, audio: false, game: 'my-game' })).status, 200)
  assert.deepEqual(calls[0].game, games[0])
  assert.equal(calls[0].audio, undefined)
})

test('concurrent reservations use independent capabilities and survive unrelated shutdowns', async t => {
  const { calls, post } = await setup(t)
  const responses = await Promise.all([keyA, keyB, keyA].map(key => post('play', key, offer)))
  const keys = await Promise.all(responses.map(async r => (await r.json()).stopKey))
  assert.equal(new Set(keys).size, 3)
  assert.equal(calls.length, 3)
  assert.equal((await post('stop', keyA, {})).status, 401)
  assert.equal((await post('stop', keys[1], {})).status, 204)
  assert.equal((await post('stop', keys[1], {})).status, 204)
  assert.equal(calls.filter(call => call.signal.aborted).length, 1)
  for (const call of calls) call.end()
  assert.ok(calls.every(call => call.signal.aborted))
})

test('per-peer TURN credentials do not disclose the shared secret', () => {
  const secret = 'x'.repeat(32)
  const options = config({ ...env, WUT_TURN: 'turns:turn.example.org:443?transport=tcp',
    WUT_TURN_SECRET: secret, WUT_RELAY_ONLY: '1' })
  const a = options.rtc()
  assert.equal(a.iceTransportPolicy, 'relay')
  assert.notDeepEqual(a.iceServers, options.rtc().iceServers)
  assert.ok(!JSON.stringify(a).includes(secret))
})

test('only bounded game input reaches the selected tab', async () => {
  const events = []
  const page = { touchscreen: { tap: (x, y) => events.push([x, y]) }, keyboard: { down: k => events.push(k) } }
  for (const msg of [{ type: 'tap', x: 2, y: 0 }, { type: 'tap', x: null, y: 0 },
    { type: 'key', key: 'Control+L', down: true }, { type: 'navigate' }, { type: 'key', key: 'Space' }]) {
    assert.equal(await dispatchInput(page, { id: 1, ...msg }), false)
  }
  await dispatchInput(page, { id: 2, type: 'tap', x: 0, y: 1 })
  await dispatchInput(page, { id: 3, type: 'key', key: 'KeyP', down: true })
  assert.deepEqual(events, [[0, 719], 'KeyP'])
})
