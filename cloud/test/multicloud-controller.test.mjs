import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import { fleet } from '../controller/fleet.mjs'
import { publicDestination } from '../controller/guard.mjs'
import { controller } from '../controller/server.mjs'
import { quote } from '../controller/cost.mjs'
import { Failure } from '../controller/providers/http.mjs'

const now = Date.parse('2026-11-02T10:15:20Z')
const asOf = new Date(now).toISOString()
const base = { account: 'a', provider: 'fixture', owner: 'example' }
const region = 'test'
const cmd = (action, id = 'one') => ({ ...base, region, id, action, confirm: 'fixture/example/a/test/' + id + '/' + action })
function setup() {
  const effects = []
  const account = {
    id: 'a', owner: 'example', provider: 'fixture', reserveHours: 2, maxRunning: 4,
    hosts: ['one', 'two'].map(id => ({ id, region, pool: 'demo', allow: ['start', 'stop', 'restart', 'delete'],
      origin: 'https://runtime.example.org', drainKeyFile: '/fixture', rate: { cpu: 0.5, network: 0.1, asOf } })),
    templates: [{ id: 'tpl', region, pool: 'new', name: 'fresh', allowCreate: true, rate: { compute: 0.5, asOf } }]
  }
  const machines = account.hosts.map(h => ({ id: h.id, region, status: 'stopped', actions: ['start', 'delete'] }))
  const available = { asOf, daily: 2, monthly: 20, spentDay: 0, spentMonth: 1, remainingStarts: 5 }
  const config = { accounts: [account], budgets: { fixture: { ...available }, 'fixture/a': { ...available } } }
  const registry = new Map([['fixture', () => adapter]])
  const adapter = {
    capabilities: ['start', 'stop', 'restart', 'delete', 'create'],
    verify: async () => {}, list: async () => machines,
    mutate: async (action, m) => { effects.push(action); return { id: m?.id ?? 'new' } }
  }
  const journal = { data: { holds: [], limits: {} }, save: () => { effects.push('persist') } }
  const probe = { run: async (_, min) => { effects.push(['drain', min]); return { playing: 0, reserved: 0, limit: 2 } } }
  const service = fleet({ registry, settings: () => config, journal, credentials: () => ({}), now: () => now,
    probe: (...args) => probe.run(...args) })
  return { ...service, effects, account, config, adapter, journal, machines, probe }
}

test('control endpoint requires exact origin, independent key, correct host and JSON. No SDK error disclosure', async t => {
  const key = randomBytes(32).toString('base64url')
  const server = controller({ address: 'https://controller.example.org', players: ['https://wut-cloud.invalid'],
    managerKey: () => key, execute: () => { throw new Error(key) } })
  t.after(() => server.close())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { request } = await import('node:http')
  const send = headers => new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port: server.address().port, method: 'POST', path: '/api/manage',
      headers: { Host: 'controller.example.org', Origin: 'https://wut-cloud.invalid',
        Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', ...headers } }, res => {
      let body = ''
      res.on('data', part => { body += part })
      res.on('end', () => resolve([res.statusCode, body]))
    })
    req.on('error', reject)
    req.end(JSON.stringify({ action: 'list' }))
  })
  assert.equal((await send({ Host: 'other.example.org' }))[0], 403)
  assert.equal((await send({ Origin: 'https://attacker.invalid' }))[0], 403)
  assert.equal((await send({ Authorization: 'Bearer ' + randomBytes(32).toString('base64url') }))[0], 401)
  assert.equal((await send({ 'Content-Type': 'text/plain' }))[0], 400)
  assert.deepEqual(await send({}), [503, '{"error":"unavailable"}'])
})

test('custom management connections fail closed on metadata, private, alternate IP formats and mixed DNS answers', async () => {
  const dns = async () => [{ address: '93.184.216.34', family: 4 }]
  for (const url of ['https://metadata.google.internal', 'http://example.org', 'https://example.org/redirect',
    'https://127.1', 'https://[::1]', 'https://user@example.org', 'https://0xa9fea9fe']) {
    await assert.rejects(publicDestination(url, dns))
  }
  for (const address of ['169.254.169.254', '168.63.129.16', '10.0.0.1', '::ffff:127.0.0.1', 'fc00::1', '100.100.100.200']) {
    await assert.rejects(publicDestination('https://host.example.org', async () => [...await dns(), { address }]))
  }
  assert.equal((await publicDestination('https://host.example.org', dns)).address, '93.184.216.34')
})

test('denies wrong account, region, mismatched approval, unapproved or busy resources', async () => {
  const f = setup()
  await assert.rejects(f.execute({ ...cmd('start'), owner: 'other' }), /identity/)
  await assert.rejects(f.execute({ ...cmd('start'), region: 'other' }), /denied/)
  await assert.rejects(f.execute({ ...cmd('delete'), confirm: cmd('start').confirm }), /confirm/)
  await assert.rejects(f.execute(cmd('start', 'other')), /denied/)
  f.machines[0].actions = ['stop']
  f.probe.run = async () => { throw new Failure('busy') }
  await assert.rejects(f.execute(cmd('stop')), /busy/)
  assert.deepEqual(f.effects, [])
})

test('commit budget before mutation. Serialize concurrent writes and reserve against both budgets', async () => {
  const f = setup()
  const result = await Promise.allSettled([f.execute(cmd('start')), f.execute(cmd('start'))])
  assert.equal(result.filter(r => r.status === 'fulfilled').length, 1)
  assert.deepEqual(f.effects, ['persist', 'start', 'persist'])
  await assert.rejects(f.execute(cmd('start')), /duplicate/)
  await assert.rejects(f.execute(cmd('start', 'two')), /budget/)
  const { budgets } = await f.execute({ ...base, action: 'list' })
  assert.deepEqual(budgets.map(b => b.reserved), [1.2, 1.2])
  assert.equal(quote({ hourly: 2 }, { rate: { compute: 7, storage: 1, asOf } }, now).hourly, 3)
})

test('stale estimates, missing quota, zero daily limit, and quota-bound creation fail closed', async () => {
  const f = setup()
  f.account.hosts[0].rate.asOf = undefined
  await assert.rejects(f.execute(cmd('start')), /price/)
  f.config.budgets.fixture.remainingStarts = 0
  await assert.rejects(f.execute(cmd('create', 'tpl')), /quota/)
  f.config.budgets.fixture.remainingStarts = 3
  await f.execute({ ...base, action: 'limits', scope: 'fixture/a', daily: 0, monthly: 5 })
  await assert.rejects(f.execute(cmd('create', 'tpl')), /budget/)
  assert.deepEqual(f.effects, ['persist'])
})

test('ambiguous writes remain pending, create is single-use, idle policy is explicitly enabled', async () => {
  const f = setup()
  f.adapter.mutate = async () => { throw new Error('timeout') }
  await assert.rejects(f.execute(cmd('create', 'tpl')), /timeout/)
  await assert.rejects(f.execute(cmd('create', 'tpl')), /duplicate/)
  assert.equal(f.journal.data.holds[0].pending, true)
  const g = setup()
  g.machines[0].actions = ['stop']
  g.account.hosts[0].idleMinutes = 10
  await g.tick()
  assert.deepEqual(g.effects, [])
  g.account.hosts[0].automation = true
  await g.tick()
  assert.deepEqual(g.effects, [['drain', 600], 'persist', 'stop', 'persist'])
})

test('on-demand policy prefers available capacity and only wakes an authorized host when full', async () => {
  const f = setup()
  const request = { ...base, action: 'demand', pool: 'demo' }
  await assert.rejects(f.execute(request), /denied/)
  f.machines[0].actions = ['stop']
  Object.assign(f.account.hosts[1], { onDemand: true, automation: true })
  assert.deepEqual(await f.execute(request), { available: 'one' })
  f.probe.run = async () => ({ playing: 2, reserved: 0, limit: 2 })
  assert.equal((await f.execute(request)).id, 'two')
  assert.deepEqual(f.effects.slice(-3), ['persist', 'start', 'persist'])
})
