import assert from 'node:assert/strict'
import test from 'node:test'
import { fleet } from './fleet.mjs'

function fixture() {
  const writes = []
  let time = Date.parse('2026-12-13T11:20:00Z')
  const asOf = new Date(time).toISOString()
  const account = { id: 'private', provider: 'owned', owner: 'owner', reserveHours: 1, maxRunning: 1 }
  const host = { id: 'a', region: 'test', allow: ['start'], automation: true, autoRecover: true,
    rate: { compute: 0.75, asOf }, recoveryFile: '/private/incident.json' }
  account.hosts = [host]
  const event = { ...host, ...{ account: account.id, provider: account.provider, owner: account.owner },
    enabled: true, incident: 'outage-1', cause: 'provider-interruption', detectedAt: asOf }
  const funds = { daily: 10, monthly: 20, spentDay: 2, spentMonth: 5, remainingStarts: 2, asOf }
  const config = { accounts: [account], budgets: { owned: funds, 'owned/private': funds } }
  const machine = { id: 'a', region: 'test', status: 'stopped', actions: ['start'] }
  const adapter = { capabilities: ['start'], verify: async () => {}, list: async () => [machine],
    mutate: async (action, target) => { writes.push([action, target.id]); return target } }
  const journal = { data: { holds: [], limits: {} }, save() {} }
  const service = fleet({ journal, now: () => time, credentials: () => ({}), settings: () => config,
    registry: new Map([['owned', () => adapter]]), recoveryEvent: () => event })
  return { ...service, writes, funds, host, machine, event, adapter, journal, advance(ms) { time += ms } }
}

test('private recovery respects existing quotas and reserves cost once across polling ticks', async () => {
  const f = fixture()
  await f.tick()
  assert.deepEqual(f.writes, [['start', 'a']])
  assert.equal(f.journal.data.holds[0].amount, 0.75)
  f.advance(130000)
  f.event.incident = 'outage-2'
  await f.tick()
  assert.equal(f.writes.length, 1)
  await assert.rejects(f.execute({ ...f.event, action: 'recover' }))
})

test('disabled, revoked, wrong provider, stale, unaffordable and deliberate stops are not recovered', async () => {
  for (const change of [
    f => { f.host.autoRecover = false }, f => { f.host.allow = [] }, f => { f.host.automation = false },
    f => { f.event.enabled = false }, f => { f.event.cause = 'network-loss' }, f => { f.event.provider = 'other' },
    f => { f.advance(310000) }, f => { f.funds.remainingStarts = 0 }, f => { f.funds.daily = 2.5 },
    f => { f.machine.status = 'running' }, f => { f.host.stopUTC = '11:20' },
    f => { f.journal.data.holds.push({ key: 'owned/owner/test/a', action: 'stop', at: Date.parse(f.event.detectedAt), scopes: [] })
      f.advance(130000) },
    f => { let calls = 0; f.adapter.list = async () => { if (++calls === 2) f.event.enabled = false; return [f.machine] } }
  ]) {
    const f = fixture()
    change(f)
    await f.tick()
    assert.deepEqual(f.writes, [])
    assert.equal(f.journal.data.holds.some(h => h.action === 'start'), false)
  }
})

test('an owner stop, removed automation grant or reduced budget during provider I/O wins', async () => {
  for (const change of [
    f => { f.host.allow = [] },
    f => { f.host.automation = false },
    f => { f.host.startUTC = '11:21' },
    f => { f.funds.remainingStarts = 0 },
    f => { f.host.stopUTC = '11:20' }
  ]) {
    for (const when of [1, 2]) {
      const f = fixture()
      f.host.startUTC = '11:20'
      let calls = 0
      f.adapter.list = async () => {
        if (++calls === when) change(f)
        return [f.machine]
      }
      await f.tick()
      assert.deepEqual(f.writes, [])
      assert.deepEqual(f.journal.data.holds, [])
    }
  }
})

test('simultaneous scheduled stop and start never wake a stopped machine', async () => {
  const f = fixture()
  f.host.startUTC = f.host.stopUTC = '11:20'
  await f.tick()
  assert.deepEqual(f.writes, [])
  assert.deepEqual(f.journal.data.holds, [])
})
