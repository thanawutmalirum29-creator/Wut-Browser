import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const source = await readFile(new URL('../../app/src/main/assets/cloud/stream-controls.js', import.meta.url), 'utf8')
const start = source.indexOf('function adjust(')
const end = source.indexOf('async function permit(', start)
assert.ok(start >= 0 && end > start)

function plan(budget, overrides = {}) {
  const env = vm.createContext({
    joined: true, managed: false, secondary: false, adaptiveFps: true, id: 'b', max: 1080, view: {}, latest: false, sharp: false,
    shared: { budget: { config: { preferActive: true, focus: 'touch' }, usage: () => ({}), yieldToInput: () => false } },
    session: () => ({ mode: 'auto' }), active: () => true, delivery: () => 'adaptive',
    captureHeight: height => height, targetPeriod: 0, ...overrides
  })
  vm.runInContext(source.slice(start, end), env)
  return { ...env.adjust({ height: 720, jpeg: 60, period: 1000 }, 100, 0, budget) }
}

test('native split hint reduces only automatic secondary snapshots', () => {
  assert.deepEqual(plan(0), { height: 720, jpeg: 60, period: 100 })
  assert.deepEqual(plan(1), { height: 360, jpeg: 52, period: 500 })
  assert.deepEqual(plan(2), { height: 240, jpeg: 42, period: 1000 })
  assert.deepEqual(plan(2, { view: { height: 480, jpeg: 67 } }), { height: 480, jpeg: 67, period: 1000 })
})

test('manual controls, explicit refresh, background and fixed focus take precedence', () => {
  for (const options of [{ latest: true }, { sharp: true }, { active: () => false }, { view: { limit: 4 } },
    { delivery: () => 'manual' }, { session: () => ({ mode: 'high' }) },
    { shared: { budget: { config: { preferActive: true, focus: 'lock' }, usage: () => ({}), yieldToInput: () => false } } }]) {
    assert.deepEqual(plan(2, options), plan(0, options))
  }
})

test('managed Web panes keep text clear and preserve explicit per-pane choices', () => {
  assert.deepEqual(plan(0, { managed: true }), { height: 720, jpeg: 72, period: 100 })
  assert.deepEqual(plan(0, { managed: true, secondary: true }), { height: 480, jpeg: 72, period: 1000 })
  assert.deepEqual(plan(0, { managed: true, secondary: true, view: { height: 360, jpeg: 65 } }),
    { height: 360, jpeg: 65, period: 1000 })
})
