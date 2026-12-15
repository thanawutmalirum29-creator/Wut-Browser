import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

// Reproduce a session timer expiring between the first down and its release.
// This is the same sequence the Cloud multi-screen gate checks after real ACKs.
test('a short press or drag straddling the session timer never emits a keep', async () => {
  const source = await readFile(new URL('../../app/src/main/assets/cloud/player.js', import.meta.url), 'utf8')
  const timers = new Map(), held = new Map(), commands = []
  let now = 0, sequence = 0
  const s = { inputLeaseMs: 15000, tile: { hidden: false }, control: { send: c => commands.push(c.type) } }
  const context = vm.createContext({ held, disposed: false, document: { hidden: false }, active: s,
    setInterval(callback, ms) {
      assert.equal(ms, 5000)
      timers.set(++sequence, { callback, ms, due: now + ms })
      return sequence
    },
    clearInterval(id) { timers.delete(id) }
  })
  function advance(ms) {
    now += ms
    for (const timer of timers.values()) {
      while (timer.due <= now) { timer.due += timer.ms; timer.callback() }
    }
    assert.equal(timers.size, 1)
  }
  vm.runInContext(source.slice(source.indexOf('function startInputLease('), source.indexOf('function bindPointer(')), context)
  context.startInputLease(s)
  const send = (type, rest) => context.send(s, { type, ...rest })
  advance(4999)
  send('tap')
  held.set('Space', s)
  send('key', { key: 'Space', down: true })
  advance(2)
  held.clear()
  send('key', { key: 'Space', down: false })
  advance(4997)
  s.drag = { id: 1 }
  send('down')
  advance(3)
  send('move')
  send('up')
  s.drag = null
  advance(5000)
  assert.deepEqual(commands, ['tap', 'key', 'key', 'down', 'move', 'up'])
  s.drag = { id: 2 }
  send('down')
  advance(4999)
  assert.equal(commands.at(-1), 'down')
  advance(10001)
  assert.deepEqual(commands.slice(6), ['down', 'keep', 'keep', 'keep'])
})
