import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const source = await readFile(new URL('../../app/src/main/assets/cloud/player.js', import.meta.url), 'utf8')
const start = source.indexOf('function waitForResume(')
const end = source.indexOf('function startInputLease(', start)
assert.ok(start >= 0 && end > start)

function fixture(failures = []) {
  const timers = new Map(), listeners = new Set(), attempts = []
  const session = { sessionId: 'same', stopKey: 'resume', pc: { close() {} } }
  let now = 0
  const context = vm.createContext({
    navigator: { onLine: false }, performance: { now: () => now },
    window: {
      addEventListener(name, fn) { assert.equal(name, 'online'); listeners.add(fn) },
      removeEventListener(name, fn) { assert.equal(name, 'online'); listeners.delete(fn) }
    },
    setTimeout(fn, ms) { timers.set(fn, ms); return fn },
    clearTimeout(fn) { timers.delete(fn) },
    releaseInput() {}, refresh() {}, startInputLease() {}, audioState() {}, quality() {},
    t: en => en, stop(s) { s.ended = true },
    async connect(s, key, deadline) {
      assert.equal(key, undefined)
      assert.equal(s, session)
      assert.equal(deadline, 55000)
      attempts.push(now)
      if (failures.length) throw Error(failures.shift())
    }
  })
  vm.runInContext(source.slice(start, end), context)
  return {
    session, attempts, timers, listeners,
    reconnect: () => context.reconnect(session),
    async tick(ms) {
      assert.equal(timers.size, 1)
      const [[fn, delay]] = timers
      assert.equal(delay, ms)
      timers.delete(fn)
      now += delay
      fn()
      await new Promise(resolve => setImmediate(resolve))
    },
    online() {
      context.navigator.onLine = true
      for (const fn of listeners) fn()
    }
  }
}

test('offline waits for online once and resumes the original session without duplicate peers', async () => {
  const f = fixture()
  const done = f.reconnect()
  await f.reconnect()
  await f.tick(400)
  assert.deepEqual(f.attempts, [])
  assert.equal(f.listeners.size, 1)
  f.online()
  f.online()
  await done
  assert.deepEqual(f.attempts, [400])
  assert.equal(f.session.reconnecting, false)
  assert.equal(f.timers.size + f.listeners.size, 0)
})

test('close and timeout both release the offline waiter without retrying', async () => {
  for (const close of [true, false]) {
    const f = fixture()
    const done = f.reconnect()
    await f.tick(400)
    if (close) {
      f.session.ended = true
      f.session.cancelResumeWait()
    } else await f.tick(54600)
    await done
    f.online()
    assert.equal(f.session.ended, true)
    assert.deepEqual(f.attempts, [])
    assert.equal(f.timers.size + f.listeners.size, 0)
  }
})

test('online retries retain backoff, stop on refusal and never relaunch without a resume key', async () => {
  const f = fixture(['transport', '403'])
  f.online()
  const done = f.reconnect()
  await f.tick(400)
  await f.tick(800)
  await done
  assert.deepEqual(f.attempts, [400, 1200])
  assert.equal(f.session.ended, true)
  assert.equal(f.timers.size + f.listeners.size, 0)
  const missing = fixture()
  delete missing.session.stopKey
  await missing.reconnect()
  assert.equal(missing.session.ended, true)
  assert.deepEqual(missing.attempts, [])
})
