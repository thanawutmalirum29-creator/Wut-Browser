import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { capacity, memoryBudget, parseGPU } from '../runtime.mjs'
import { catalog, channel } from '../updates.mjs'
import { config, createHost } from '../server.mjs'

const key = () => randomBytes(32).toString('base64url')
const script = await readFile(new URL('../../app/src/main/assets/cloud/pool.js', import.meta.url), 'utf8')
const { rankHosts, playerUpdate } = vm.runInNewContext(script + '\n;({ rankHosts, playerUpdate })')

test('container admission uses reclaimable file cache without exceeding host or cgroup limits', () => {
  const stat = 'anon 90\ninactive_file 700\nactive_file 150\n'
  assert.deepEqual(memoryBudget('1000\n', '940\n', stat, 2000, 1300), { total: 1000, free: 760 })
  assert.equal(memoryBudget('1000', '940', stat, 2000, 80).free, 80)
  assert.equal(memoryBudget('1000', '940', 'inactive_file 5000', 2000, 1000).free, 60)
  assert.equal(memoryBudget('1000', '1010', '', 2000, 1000).free, 0)
  assert.deepEqual(memoryBudget('max\n', '940', stat, 2000, 1300), { total: 2000, free: 1300 })
  assert.deepEqual(memoryBudget('', '', '', 2000, 1300), { total: 2000, free: 1300 })
})

test('one atomic update per revision with fallback and a safe public data schema', async () => {
  let data = { schema: 1, revision: 1, mode: 'battery', notice: 'One', providers: ['A', 'A'],
    games: [{ title: 'Manual', id: 'new', url: 'https://example.org/' }] }
  const read = channel(catalog([]), 'fixture', async () => JSON.stringify(data))
  const good = await read()
  assert.equal(good.games.size, 2)
  assert.deepEqual(good.update.providers, ['A'])
  assert.equal(playerUpdate(good).mode, 'battery')
  assert.equal(playerUpdate({ update: { ...data, mode: 'invalid' } }), null)
  for (const invalid of [{ script: 'js' }, { revision: 0 }, { schema: 2 }, { providers: [{}] },
    { games: [{ id: 'new', title: 'Wrong', url: 'http://example.org' }] }]) {
    data = { ...good.update, ...invalid }
    const result = await read()
    assert.equal(result.update.stale, true)
    assert.equal(result.games, good.games)
  }
  data = { schema: 1, revision: 2 }
  assert.equal((await read()).games.size, 1)
})

test('leases expire, bind key, origin and game and cannot be consumed twice', () => {
  let time = 0
  const slots = capacity({ limit: 1 }, new Map(), () => time)
  const id = slots.reserve('one', 'source', 'game')
  assert.ok(id)
  assert.ok(slots.reserve('two', 'source', 'game'))
  assert.equal(slots.admit(id, 'one', 'source', 'other'), false)
  assert.equal(slots.admit(id, 'one', 'other', 'game'), false)
  assert.equal(slots.admit(id, 'wrong', 'source', 'game'), false)
  assert.equal(slots.admit(id, 'one', 'source', 'game'), true)
  assert.equal(slots.admit(id, 'one', 'source', 'game'), false)
  const second = slots.reserve('two', 'source', 'game')
  time += 25001
  assert.equal(slots.admit(second, 'two', 'source', 'game'), false)
  assert.equal(slots.drain(30), false)
  assert.equal(slots.drain(0), true)
  assert.equal(slots.admit(undefined), false)
})

test('two receivers can reserve independently under memory pressure. Active and reserved games block drain', async t => {
  const token = key()
  const drainKey = key()
  const other = key()
  const options = config({ WUT_KEYS: [token, other].join(','), WUT_MACHINE_ID: 'vm1', WUT_DRAIN_KEY: drainKey, WUT_SESSION_LIMIT: '1' })
  options.measure = async () => ({ installed: true, measuredAt: Date.now(), freeMiB: 0 })
  const host = createHost(options, async ({ connected }) => { connected(); return { type: 'answer' } })
  t.after(host.shutdown)
  host.server.listen(0, '127.0.0.1')
  await once(host.server, 'listening')
  const url = 'http://127.0.0.1:' + host.server.address().port
  const send = (path, data, auth = token, source = url) => fetch(url + path, { method: 'POST',
    body: JSON.stringify(data), headers: { Authorization: 'Bearer ' + auth, 'Content-Type': 'application/json',
      ...(source ? { Origin: source } : {}) } })
  const drain = () => send('/internal/drain', { id: 'vm1', minIdle: 0 }, drainKey, null)
  assert.equal((await send('/api/health', {}, drainKey)).status, 401)
  assert.equal((await send('/internal/drain', {}, token, null)).status, 403)
  assert.equal((await send('/internal/drain', { id: 'vm2', minIdle: 0 }, drainKey, null)).status, 403)
  const game = 'orbit-catch'
  const res = await Promise.all([send('/api/reserve', { game }), send('/api/reserve', { game })])
  assert.deepEqual(res.map(r => r.status).sort(), [200, 200])
  const { lease } = await res.find(r => r.ok).json()
  assert.equal((await drain()).status, 409)
  const offer = { game, sdp: 'v=0\r\nm=video test\r\n' }
  const { lease: secondLease } = await res[1].json()
  const second = await (await send('/api/play', { ...offer, lease: secondLease }, other)).status
  assert.equal(second, 409)
  const peerSession = await (await send('/api/play', { ...offer, lease: secondLease })).json()
  assert.equal((await send('/api/stop', {}, peerSession.stopKey)).status, 204)
  const session = await (await send('/api/play', { ...offer, lease })).json()
  const health = await (await send('/api/health', {})).json()
  assert.equal(health.playing, 1)
  assert.equal(health.reserved, 0)
  assert.equal(health.running[0].game, game)
  const peer = await (await send('/api/health', {}, other)).json()
  assert.equal(peer.playing, 1)
  assert.deepEqual(peer.running, [])
  assert.ok(!JSON.stringify(health).includes(session.stopKey))
  assert.equal((await drain()).status, 409)
  assert.equal((await send('/api/stop', {}, session.stopKey)).status, 204)
  assert.equal((await drain()).status, 200)
  assert.equal((await send('/api/play', offer)).status, 409)
})

test('automatic placement excludes stale, unknown-capacity, unhealthy, full and incompatible hosts', () => {
  const now = Date.now()
  const make = (id, hourly, ping, change = {}) => ({ origin: id, checked: now, pool: 'home', ping,
    cost: { hourly, asOf: new Date(now).toISOString() },
    health: { ready: true, serverId: id, limit: 2, playing: 0, reserved: 0, ageMs: 0,
      machine: { cores: 4, cpuPercent: 30, freeMiB: 1200, gpus: [] }, maxFps: 30, maxHeight: 720,
      games: [{ id: 'g' }], running: [], ...change } })
  const expensive = make('fast', 2, 10)
  const cheap = make('cheap', 0.4, 60)
  const unknown = make('unknown', null, 70)
  const hosts = [expensive, cheap, unknown, make('old', 0, 2, { ageMs: 16000 }),
    make('bad', 0, 1, { ready: false }), make('full', 0, 1, { reserved: 2 }),
    make('unbounded', 0, 5, { limit: null }), make('switched', 0, 0, { serverId: 'other' })]
  const rank = (mode, params) => rankHosts(hosts, { game: 'g', mode, height: 480, fps: 20, ...params }, now)
  assert.equal(rank('auto').length, 3)
  assert.equal(rank('latency')[0], expensive)
  assert.equal(rank('economy')[0], cheap)
  assert.equal(rank('manual', { manual: 'unknown' })[0], unknown)
  assert.equal(rank('cpu', { height: 1080 }).length, 0)
  assert.equal(rank('auto', { pool: 'other' }).length, 0)
  unknown.cost = { ...unknown.cost, hourly: 0, verifiedFree: true }
  assert.equal(rank('free')[0], unknown)
  cheap.health.running = [{ game: 'g', stream: { gpuActive: true } }]
  assert.equal(rank('gpu')[0], cheap)
  assert.equal(rank('performance').length, 3)
  assert.equal(parseGPU('Model, 4096, 2048, 20, [N/A]')[0].encoding, null)
})

test('Runpod exposure requires an explicit relay, matching proxy origin and no PIN', () => {
  const env = { WUT_KEYS: key(), WUT_TURN_SECRET: key(), WUT_RUNPOD_HTTP: '1',
    RUNPOD_POD_ID: 'abc123', WUT_TURN: 'turns:relay.example.org:443', WUT_RELAY_ONLY: '1' }
  const pod = config(env)
  assert.equal(pod.publicOrigin, 'https://abc123-3000.proxy.runpod.net')
  assert.equal(pod.rtc().iceTransportPolicy, 'relay')
  assert.equal(pod.runtime.machineId, 'abc123')
  assert.equal(config({ WUT_KEYS: key() }).bind, '127.0.0.1')
  for (const override of [{ WUT_ORIGIN: 'https://not-the-pod.example.org' }, { WUT_PAIRING_PIN: 'invalid' },
    { WUT_RELAY_ONLY: '0' }, { WUT_TURN: 'turn:relay.example.org:3478' }, { RUNPOD_POD_ID: '' }]) {
    assert.throws(() => config({ ...env, ...override }))
  }
  for (const host of ['localhost','127.0.0.1','[::ffff:169.254.169.254]', '10.0.0.1', 'metadata.google.internal', '169.254.169.254', '[fd00:ec2::254]', '100.100.100.200']) {
    assert.throws(() => catalog([{ title: 'Game', id: 'test', url: 'https://' + host }]))
  }
})
