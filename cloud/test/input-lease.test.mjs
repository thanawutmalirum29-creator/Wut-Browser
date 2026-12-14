import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { setImmediate as turn } from 'node:timers/promises'
import vm from 'node:vm'
import test from 'node:test'
import { gameInput } from '../host.mjs'
import { orderedControl } from '../control.mjs'
import { config, createHost } from '../server.mjs'
import { agentRuntime } from '../agent.mjs'
import { gateway } from '../gateway.mjs'
import { fingerprint } from '../devices.mjs'

const lease = 15000
const deferred = () => {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}
function clock(t) {
  let now = 0
  const timers = new Set()
  t.mock.method(performance, 'now', () => now)
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => {
    const timer = { at: now + ms, callback, unref() { return this } }
    timers.add(timer)
    return timer
  })
  t.mock.method(globalThis, 'clearTimeout', timer => timers.delete(timer))
  return {
    timers,
    async advance(at) {
      now = at
      for (const timer of [...timers]) if (timer.at <= now) {
        timers.delete(timer)
        timer.callback()
      }
      await turn()
    }
  }
}
function nativeLog() {
  const events = []
  const page = {
    viewportSize: () => ({ width: 640, height: 360 }),
    keyboard: { down: key => events.push(['down', key]), up: key => events.push(['up', key]) },
    mouse: { move: (x, y) => events.push(['move', x, y]), down: () => events.push(['pointerDown']), up: () => events.push(['pointerUp']) },
    touchscreen: { tap: () => events.push(['tap']) },
    close: async () => events.push(['closed'])
  }
  return { page, events, input: gameInput(page) }
}

test('held native keys and pointer expire without frame renewal and late releases stay idempotent', async t => {
  const time = clock(t)
  const { input, events } = nativeLog()
  await input.dispatch({ id: 1, type: 'key', key: 'ArrowRight', down: true })
  await input.dispatch({ id: 2, type: 'down', x: 0.5, y: 0.5 })
  await time.advance(lease - 1)
  assert.equal(events.some(e => ['up', 'pointerUp'].includes(e[0])), false)
  for (const command of [{ id: 0, type: 'keep' }, { id: 3, type: 'key', key: 'Control+W', down: true },
    { id: 4, type: 'move', x: 3, y: 0 }]) assert.equal(await input.dispatch(command), false)
  await time.advance(lease)
  assert.deepEqual(events.slice(-2), [['pointerUp'], ['up', 'ArrowRight']])
  const count = events.length
  assert.equal(await input.dispatch({ id: 5, type: 'key', key: 'ArrowRight', down: false }), true)
  assert.equal(await input.dispatch({ id: 6, type: 'up', x: 0.5, y: 0.5 }), true)
  assert.equal(events.length, count)
  assert.equal(time.timers.size, 0)
})

test('a native down completing after expiry is released after completion without a fresh lease', async t => {
  const time = clock(t)
  const { page, input, events } = nativeLog()
  const gate = deferred()
  page.keyboard.down = async key => { events.push(['begin', key]); await gate.promise; events.push(['down', key]) }
  const pending = input.dispatch({ id: 1, type: 'key', key: 'Space', down: true })
  await turn()
  await time.advance(lease + 1)
  assert.deepEqual(events, [['begin', 'Space']])
  gate.resolve()
  await pending
  await turn()
  assert.deepEqual(events, [['begin', 'Space'], ['down', 'Space'], ['up', 'Space']])
  assert.equal(time.timers.size, 0)
})

test('an accepted keep before queued expiry protects the new lease from stale cleanup', async t => {
  const time = clock(t)
  const { input, events } = nativeLog()
  await input.dispatch({ id: 1, type: 'key', key: 'Space', down: true })
  // The command owns the queue position before the old timer fires.
  const keep = input.dispatch({ id: 2, type: 'keep' })
  await time.advance(lease)
  assert.equal(await keep, true)
  assert.deepEqual(events, [['down', 'Space']])
  await time.advance(lease * 2 - 1)
  assert.deepEqual(events, [['down', 'Space']])
  await time.advance(lease * 2)
  assert.deepEqual(events, [['down', 'Space'], ['up', 'Space']])
})

test('same sequence retries acknowledge the original down without reapplying or renewing it', async t => {
  const time = clock(t)
  const { input, events } = nativeLog()
  let id = 0
  const control = orderedControl('session', async command => ({ ok: await input.dispatch({ ...command, id: ++id }) }))
  const down = { sessionId: 'session', seq: 1, commands: [{ op: 'game', type: 'key', key: 'Space', down: true }] }
  const first = await control(down)
  await time.advance(10000)
  assert.deepEqual(await control(down), first)
  assert.equal(id, 1)
  await time.advance(lease)
  assert.deepEqual(events, [['down', 'Space'], ['up', 'Space']])
  assert.deepEqual((await control({ sessionId: 'session', seq: 2,
    commands: [{ op: 'game', type: 'key', key: 'Space', down: false }] })).results, [{ ok: true }])
  assert.equal(events.length, 2)
})

test('close drains accepted native input, cancels its lease and rejects queued or later commands', async t => {
  const time = clock(t)
  const { page, input, events } = nativeLog()
  const gate = deferred()
  page.keyboard.down = async key => { await gate.promise; events.push(['down', key]) }
  const first = input.dispatch({ id: 1, type: 'key', key: 'Space', down: true })
  await turn()
  const queued = input.dispatch({ id: 2, type: 'key', key: 'KeyA', down: true })
  const closing = input.close()
  assert.equal(time.timers.size, 0)
  assert.equal(await input.dispatch({ id: 3, type: 'keep' }), false)
  gate.resolve()
  assert.equal(await first, true)
  assert.equal(await queued, false)
  assert.equal(await closing, true)
  assert.deepEqual(events, [['down', 'Space'], ['up', 'Space']])
  await input.close()
  assert.equal(events.length, 2)
})

test('queued native commands own their input and cleanup attempts every held control', async t => {
  clock(t)
  const { page, input, events } = nativeLog()
  const gate = deferred()
  page.keyboard.down = async key => { if (key === 'Space') await gate.promise; events.push(['down', key]) }
  const first = input.dispatch({ id: 1, type: 'key', key: 'Space', down: true })
  await turn()
  const command = { id: 2, type: 'key', key: 'KeyA', down: true }
  const second = input.dispatch(command)
  command.key = 'KeyB'
  gate.resolve()
  await Promise.all([first, second])
  page.keyboard.up = key => { events.push(['up', key]); if (key === 'Space') throw Error('native failure') }
  await assert.rejects(input.release(), { message: 'input-release' })
  assert.deepEqual(events, [['down', 'Space'], ['down', 'KeyA'], ['up', 'Space'], ['up', 'KeyA'], ['closed']])
  assert.equal(await input.dispatch({ id: 3, type: 'keep' }), false)
})

test('only an opted-in controller advertises the lease on initial, duplicate and resumed sessions', async t => {
  const key = randomBytes(32).toString('base64url')
  for (const capability of [undefined, { inputLeaseMs: '15000' }, { inputLeaseMs: 1 }, { inputLeaseMs: lease }]) {
    const options = config({ WUT_KEYS: key })
    const launch = async ({ onControl, onFrame, onResume, connected }) => {
      onControl(async () => ({ ok: true }), capability)
      if (onResume) onResume(async () => ({ type: 'answer', sdp: 'fixture' }))
      if (onFrame) onFrame(async () => null)
      connected()
      return { type: 'answer', sdp: 'fixture' }
    }
    // RTC launch has an onFrame hook too; this fixture only calls it for Snapshot.
    options.launchSnapshot = launch
    const host = createHost(options, args => launch({ ...args, onFrame: undefined }))
    t.after(() => { host.shutdown(); host.server.closeAllConnections() })
    host.server.listen(0, '127.0.0.1')
    await once(host.server, 'listening')
    const origin = 'http://127.0.0.1:' + host.server.address().port
    const api = async (path, token, body) => {
      const response = await fetch(origin + '/api/' + path, { method: 'POST',
        headers: { Origin: origin, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      assert.equal(response.status, 200)
      return response.json()
    }
    const expected = capability?.inputLeaseMs === lease ? lease : undefined
    const request = { game: 'orbit-catch', requestId: randomUUID() }
    const first = await api('snapshot', key, request)
    const duplicate = await api('snapshot', key, request)
    assert.equal(first.inputLeaseMs, expected)
    assert.equal(duplicate.inputLeaseMs, expected)
    assert.equal(duplicate.sessionId, first.sessionId)
    const rtc = await api('play', key, { game: 'orbit-catch', sdp: 'v=0\r\n' })
    assert.equal(rtc.inputLeaseMs, expected)
    const resumed = await api('resume', rtc.stopKey, { sdp: 'v=0\r\n' })
    assert.equal(resumed.inputLeaseMs, expected)
    assert.equal(resumed.sessionId, rtc.sessionId)
    assert.equal((await api('config', key, {})).inputLeaseMs, undefined)
    host.shutdown()
    host.server.closeAllConnections()
  }
})

test('one pending keep preserves command order and never changes user ACK, focus or frame dirtiness', async () => {
  const source = await readFile(new URL('../../app/src/main/assets/cloud/remote.js', import.meta.url), 'utf8')
  const calls = [], gates = [], state = { focus: 0, ack: 77, snapshot: true, frames: { dirty() { dirties++ } } }
  let dirties = 0, focused = 0
  const context = vm.createContext({ window: {}, location: { origin: 'http://owned.invalid' }, performance, setTimeout,
    active: state, WutKeyboard: { target: null, hide() { focused++ } },
    refresh() {}, stop() {}, t: x => x, $: () => ({}),
    post: async (_origin, _op, _key, body) => {
      calls.push(structuredClone(body))
      const gate = deferred(); gates.push(gate)
      await gate.promise
      return { sessionId: body.sessionId, seq: body.seq,
        results: body.commands.map(() => ({ ok: true, focus: '', caret: { length: 9 } })) }
    }
  })
  Object.assign(state, { origin: 'http://owned.invalid', stopKey: 'fixture', sessionId: 'session' })
  vm.runInContext(source, context)
  const lane = context.controlLane(state)
  const first = lane.send({ op: 'game', type: 'keep' }, () => { focused++ })
  for (let i = 0; i < 50; i++) assert.equal(lane.send({ op: 'game', type: 'keep' }), first)
  const down = lane.send({ op: 'game', type: 'key', key: 'Space', down: true })
  const up = lane.send({ op: 'game', type: 'key', key: 'Space', down: false })
  assert.equal(calls.length, 1)
  gates[0].resolve()
  assert.equal(await first, true)
  await turn()
  assert.equal(state.ack, 77)
  assert.equal(dirties, 0)
  assert.equal(focused, 0)
  assert.equal(calls.length, 2)
  assert.deepEqual(calls.map(c => c.seq), [1, 2])
  assert.deepEqual(calls[1].commands.map(c => c.down), [true, false])
  gates[1].resolve()
  assert.deepEqual(await Promise.all([down, up]), [true, true])
  assert.equal(dirties, 1)
  lane.close()
  assert.equal(await lane.send({ op: 'game', type: 'keep' }), false)
})

test('the client only renews a negotiated visible active hold and replaces its timer on resume', async () => {
  const source = await readFile(new URL('../../app/src/main/assets/cloud/player.js', import.meta.url), 'utf8')
  const start = source.indexOf('function startInputLease(s) {')
  assert.ok(start >= 0)
  const end = source.indexOf('\nfunction send(s, command)', start)
  assert.ok(end > start)
  const timers = new Set(), calls = [], held = new Map()
  const s = { inputLeaseMs: 15000, tile: { hidden: false }, control: { send: c => calls.push(c) } }
  const context = vm.createContext({ held, disposed: false, document: { hidden: false }, active: s,
    setInterval(callback, ms) { assert.equal(ms, 5000); const timer = { callback }; timers.add(timer); return timer },
    clearInterval(timer) { timers.delete(timer) }
  })
  vm.runInContext(source.slice(start, end), context)
  for (const capability of [undefined, 0, '15000', 1000]) {
    s.inputLeaseMs = capability
    context.startInputLease(s)
    assert.equal(timers.size, 0)
  }
  s.inputLeaseMs = 15000
  context.startInputLease(s)
  const original = s.inputKeep
  context.startInputLease(s)
  assert.equal(timers.size, 1)
  assert.equal(timers.has(original), false)
  const tick = () => s.inputKeep.callback()
  tick(); assert.equal(calls.length, 0)
  held.set('Space', {})
  tick(); assert.equal(calls.length, 0)
  held.set('Space', s)
  tick(); assert.equal(calls.length, 1)
  for (const [object, key, value] of [[context, 'disposed', true], [context.document, 'hidden', true],
    [context, 'active', null], [s, 'ended', true], [s, 'reconnecting', true], [s.tile, 'hidden', true], [s, 'inputLeaseMs', 0]]) {
    const previous = object[key]; object[key] = value
    tick(); assert.equal(calls.length, 1)
    object[key] = previous
  }
  held.clear(); s.drag = { id: 1 }
  tick(); assert.equal(calls.length, 2)
  s.drag = null
  tick(); assert.equal(calls.length, 2)
  assert.ok(calls.every(command => command.op === 'game' && command.type === 'keep'))
})

test('Agent open and gateway forwarding retain old booleans and only advertise an explicit supported lease', async () => {
  for (const capability of [undefined, { inputLeaseMs: '15000' }, { inputLeaseMs: 1 }, { inputLeaseMs: lease }]) {
    const key = randomBytes(32).toString('base64url'), player = fingerprint(randomBytes(32).toString('base64url'))
    const registry = gateway(() => ({ agents: [{ id: 'machine', apps: ['app'], keyHash: fingerprint(key), players: [player] }] }))
    const apps = [{ id: 'app', title: 'App', runtime: 'browser' }]
    const runtime = agentRuntime(apps, new Map([['browser', async ({ onFrame, onControl }) => {
      onFrame(async () => null)
      onControl(async () => ({ ok: true }), capability)
    }]]))
    const report = data => registry.report(key, { id: 'machine', version: 1, ...data })
    report({ hello: { capture: true, input: true, apps } })
    const controller = new AbortController()
    let forwarded
    const launch = registry.launch({ game: registry.directory(player).games[0], snapshot: { height: 360 },
      signal: controller.signal, end: () => controller.abort(), connected() {}, onFrame() {},
      onControl(_apply, value) { forwarded = value } })
    try {
      const task = await report({ lane: 'session' })
      const result = await runtime.handle(task)
      const expected = capability?.inputLeaseMs === lease ? { inputLeaseMs: lease } : true
      assert.deepEqual(result.value, expected)
      assert.deepEqual(await runtime.handle(task), result, 'Agent redelivery returns the same open result')
      report({ result })
      await launch
      assert.deepEqual(forwarded, expected === true ? undefined : expected)
      controller.abort()
      const close = await report({ lane: 'session' })
      report({ result: await runtime.handle(close) })
    } finally { runtime.close(); controller.abort() }
  }
})
