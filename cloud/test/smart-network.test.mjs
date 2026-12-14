import test from 'node:test'
import assert from 'node:assert/strict'
import '../../app/src/main/assets/cloud/smart-network.js'

const settings = { mode: 'auto', height: 1080 }
test('Auto requires repeated evidence, cooldown and fresh full images for promotion', () => {
  const n = new WutNetwork()
  const at = (now, elapsed, bytes = 12000) => n.sample({ now, elapsed, bytes })
  assert.equal(n.goodput, undefined)
  at(0, 1200)
  assert.equal(n.level, 2)
  at(1500, 1200)
  assert.equal(n.plan(1500, settings).height, 240)
  for (let i = 0; i < 6; i++) at(2000 + i * 1000, 100)
  assert.equal(n.level, 1)
  at(10500, 100)
  assert.equal(n.level, 2)
  for (let i = 0; i < 10; i++) at(12000 + i * 3000, 65, 0)
  assert.equal(n.level, 2)
  assert.equal(n.plan(43000, settings).period, 3000)
  assert.ok(n.plan(43000, settings, {sessions: 2}).period > 3000)
  n.interact(43000)
  assert.equal(n.plan(43100, settings).period, 400)
  assert.equal(n.plan(46000, settings).period, 1000)
})

test('Slow or missing replies, device pressure and manual settings', () => {
  const n = new WutNetwork()
  n.sample({now:0, failed:true})
  n.sample({now:1000, failed:true})
  assert.equal(n.level, 1)
  assert.equal(n.goodput, undefined)
  for (const now of [10000,11000]) n.sample({ now, elapsed: 120, bytes: 80000, host: { freeMiB: 120 } })
  assert.equal(n.level, 0)
  for (const [mode, height, jpeg] of [['saver',144,38],['balanced',360,67],['high',720,82],['custom',1080,90]]) {
    const plan = n.plan(12000, { mode, height: 1080, jpeg: 90 })
    assert.equal(plan.height, height)
    assert.equal(plan.jpeg, jpeg)
  }
  assert.equal(n.plan(12000, { mode:'high', height:240 }).height, 240)
})

test('Five shaped payload rates with deterministic latency variation', () => {
  for (const kbps of [64, 128, 256, 512, 10000]) {
    const n = new WutNetwork()
    for (let i = 0; i < 16; i++) {
      n.sample({ now:i * 2000, elapsed:12000 * 8 / kbps + 40 + i % 2 * 20, bytes:12000 })
    }
    assert.equal(n.level, kbps < 160 ? 0 : kbps < 1000 ? 2 : 3)
    assert.ok(n.variation > 0)
  }
})
