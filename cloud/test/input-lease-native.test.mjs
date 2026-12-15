import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { chromium } from 'playwright-core'
import { config, createHost } from '../server.mjs'
import { agentRuntime } from '../agent.mjs'
import { gateway } from '../gateway.mjs'
import { fingerprint } from '../devices.mjs'
import { launchSnapshot } from '../snapshot.mjs'

const now = () => performance.timeOrigin + performance.now()
async function poll(read, label, timeout = 8000) {
  const until = performance.now() + timeout
  while (performance.now() < until) {
    const value = await read()
    if (value) return value
    await delay(30)
  }
  throw Error('Timed out: ' + label)
}

async function nativeLease(t, viaAgent = false) {
    const executablePath = process.env.WUT_CHROMIUM || '/usr/bin/chromium'
    const key = randomBytes(32).toString('base64url')
    const launch = chromium.launch.bind(chromium)
    const uiBrowser = await launch({ executablePath, chromiumSandbox: true, timeout: 12000 })
    const hosted = [], controls = [], frames = [], pageErrors = []
    let hostPage, blocked = false, host, runtime
    const agentStop = new AbortController(), agentTasks = [], agentPolls = []
    // Observe native DOM events before the real launcher creates its page.
    // Do not replace gameInput, browserControls, frames or the session lifetime.
    t.mock.method(chromium, 'launch', async options => {
      const browser = await launch(options)
      hosted.push(browser)
      const newContext = browser.newContext.bind(browser)
      browser.newContext = async options => {
        const context = await newContext(options)
        await context.addInitScript(() => {
          window.nativeLeaseObservation = { keys: [], pointer: false, events: [] }
          for (const type of ['keydown', 'keyup', 'mousedown', 'mouseup']) window.addEventListener(type, event => {
            const record = window.nativeLeaseObservation
            if (type === 'keydown' && !record.keys.includes(event.code)) record.keys.push(event.code)
            if (type === 'keyup') record.keys = record.keys.filter(code => code !== event.code)
            if (type === 'mousedown') record.pointer = true
            if (type === 'mouseup') record.pointer = false
            record.events.push({ type, code: event.code ?? '', trusted: event.isTrusted,
              at: performance.timeOrigin + performance.now() })
          }, true)
        })
        context.on('page', page => { hostPage ??= page })
        return context
      }
      return browser
    })
    t.after(async () => {
      blocked = false
      agentStop.abort()
      runtime?.close()
      host?.shutdown()
      host?.server.closeAllConnections()
      await Promise.allSettled([...agentPolls, ...[uiBrowser, ...hosted].map(browser => browser.close())])
    })
    const options = config({ WUT_KEYS: key, WUT_CHROMIUM: executablePath })
    const agentKey = randomBytes(32).toString('base64url')
    if (viaAgent) options.registry = gateway(() => ({ agents: [{ id: 'leased-browser', name: 'Leased Browser',
      keyHash: fingerprint(agentKey), players: [fingerprint(key)], apps: ['orbit-catch'] }] }))
    host = createHost(options)
    const handler = host.server.listeners('request')[0]
    host.server.removeListener('request', handler)
    host.server.on('request', (request, response) => {
      // This fixture owns both endpoints. Only control intake is unavailable;
      // original frame polling continues renewing the same live session.
      if (blocked && request.url === '/api/control') {
        request.resume()
        response.writeHead(503, { 'content-type': 'application/json' }).end('{}')
        return
      }
      if (request.url === '/api/frame') response.once('finish', () => frames.push({ at: now(), status: response.statusCode,
        type: response.getHeader('content-type') ?? null }))
      handler(request, response)
    })
    host.server.listen(0, '127.0.0.1')
    await once(host.server, 'listening')
    const origin = 'http://127.0.0.1:' + host.server.address().port
    if (viaAgent) {
      const apps = [{ id: 'orbit-catch', title: 'Orbit Catch', runtime: 'browser' }]
      runtime = agentRuntime(apps, new Map([['browser', args => launchSnapshot({ ...args, executablePath, sandbox: true })]]))
      const hello = { capture: true, input: true, apps }
      const agentPost = async data => {
        const response = await fetch(origin + '/internal/agent', { method: 'POST', signal: agentStop.signal,
          headers: { Authorization: 'Bearer ' + agentKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ version: 1, id: 'leased-browser', hello, ...data }) })
        assert.equal(response.status, 200)
        return response.json()
      }
      await agentPost({})
      for (const lane of ['session', 'input', 'capture']) agentPolls.push((async () => {
        try {
          while (!agentStop.signal.aborted) {
            const task = await agentPost({ lane })
            if (!task.id) continue
            agentTasks.push({ op: task.op, session: task.session, type: task.command?.type })
            const result = await runtime.handle(task)
            if ((await agentPost({ result })).received) runtime.received(task.id)
          }
        } catch (error) { if (!agentStop.signal.aborted) pageErrors.push(error.message) }
      })())
    }
    const ui = await uiBrowser.newPage({ viewport: { width: 900, height: 720 }, locale: 'en-US' })
    ui.setDefaultTimeout(8000)
    await ui.addInitScript(() => {
      const schedule = window.setInterval, clear = window.clearInterval
      window.observedLeaseTimers = new Set()
      window.setInterval = (callback, ms, ...args) => {
        const id = schedule(callback, ms, ...args)
        if (ms === 5000) window.observedLeaseTimers.add(id)
        return id
      }
      window.clearInterval = id => { window.observedLeaseTimers.delete(id); return clear(id) }
    })
    ui.on('pageerror', error => pageErrors.push(error.message))
    ui.on('response', response => {
      if (response.url() !== origin + '/api/control') return
      void (async () => {
        const request = JSON.parse(response.request().postData())
        const row = { at: now(), status: response.status(), seq: request.seq ?? request.sync, sync: request.sync, commands: request.commands ?? [] }
        if (row.status === 200) {
          const body = await response.json()
          row.accepted = body.seq === row.seq && body.sessionId === request.sessionId && (request.sync ? true : body.results.every(result => result.ok))
        }
        controls.push(row)
      })().catch(error => pageErrors.push(error.message))
    })
    await ui.goto(origin)
    await ui.locator('#key').fill(key)
    await ui.locator('#login .primary').click()
    await ui.selectOption('#transport', 'snapshot')
    if (viaAgent) await ui.locator('#games button').filter({ hasText: 'Leased Browser' }).click()
    else await ui.locator('#games button').first().click()
    await ui.locator('.tile canvas').waitFor()
    await poll(() => hostPage?.evaluate(() => Boolean(window.nativeLeaseObservation)), 'native observer')
    assert.equal(await ui.evaluate(() => [...sessions][0].inputLeaseMs), 15000)
    const identity = await ui.evaluate(() => [...sessions][0].sessionId)
    const native = () => hostPage.evaluate(() => window.nativeLeaseObservation)
    await ui.evaluate(() => document.activeElement?.blur())
    await ui.keyboard.down('ArrowRight')
    const bounds = await ui.locator('.tile canvas').boundingBox()
    await ui.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
    await ui.mouse.down()
    await poll(async () => { const value = await native(); return value.keys.includes('ArrowRight') && value.pointer }, 'native key and stationary drag')
    await poll(() => controls.some(row => row.accepted && row.commands.some(command => command.type === 'down')), 'complete down ACK')
    const holdStarted = now()
    const acknowledgement = await ui.evaluate(() => {
      const s = [...sessions][0], dirty = s.frames.dirty
      window.leaseDirtyCalls = 0
      s.frames.dirty = () => { window.leaseDirtyCalls++; return dirty() }
      return s.ack
    })
    await delay(16200)
    const held = await native()
    assert.deepEqual(held.keys, ['ArrowRight'])
    assert.equal(held.pointer, true)
    assert.equal(held.events.some(event => ['keyup', 'mouseup'].includes(event.type)), false)
    const keeps = controls.filter(row => row.accepted && row.commands.some(command => command.type === 'keep'))
    assert.ok(keeps.length >= 3, 'the original client keeps a legitimate stationary hold alive beyond 15 seconds')
    assert.equal(await ui.evaluate(() => [...sessions][0].ack), acknowledgement, 'keep is not user-input ACK latency')
    assert.equal(await ui.evaluate(() => window.leaseDirtyCalls), 0, 'keep does not request dirty snapshots')
    assert.ok(now() - holdStarted > 15000)

    blocked = true
    const outageStarted = now()
    await ui.keyboard.up('ArrowRight')
    await ui.mouse.up()
    await poll(() => controls.some(row => row.status === 503), 'control-only outage')
    assert.deepEqual(await ui.evaluate(() => ({ keys: held.size, drag: Boolean([...sessions][0].drag) })), { keys: 0, drag: false })
    await poll(async () => { const value = await native(); return !value.keys.length && !value.pointer }, 'Host lease expiry', 18000)
    const expired = await native()
    const releases = expired.events.filter(event => ['keyup', 'mouseup'].includes(event.type))
    assert.deepEqual(releases.map(event => event.type).sort(), ['keyup', 'mouseup'])
    const lastKeep = keeps.at(-1).at
    assert.ok(releases.every(event => event.at - lastKeep >= 14500 && event.at - lastKeep <= 18500),
      'both native releases follow the unchanged 15-second lease, allowing bounded runner scheduling')
    const denied = controls.filter(row => row.status === 503)
    assert.ok(denied.length >= 3)
    assert.equal(new Set(denied.map(row => row.seq)).size, 1)
    assert.equal(denied.filter(row => row.commands.length).length, 1, 'only the first request carries input')
    assert.ok(denied.slice(1).every(row => row.sync === denied[0].seq && !row.commands.length))
    const liveFrames = frames.filter(row => row.at > outageStarted && row.status === 200 && row.type === 'image/webp')
    assert.ok(liveFrames.length >= 5, 'original native images continue while input expires')
    blocked = false
    const recoveredAt = now()
    await poll(() => controls.some(row => row.at > recoveredAt && row.accepted &&
      row.commands.some(command => command.type === 'release')), 'retire sequence and release all holds', 8000)
    assert.equal(controls.filter(row => row.at > recoveredAt && row.commands.length).length, 1)
    const after = await native()
    assert.deepEqual(after.events, expired.events, 'late confirmed releases do not inject duplicate native events')
    assert.ok(after.events.every(event => event.trusted))
    assert.equal(await ui.evaluate(() => [...sessions][0].sessionId), identity)
    assert.deepEqual(pageErrors, [])
    const keepCount = controls.filter(row => row.commands.some(command => command.type === 'keep')).length
    await delay(5100)
    assert.equal(controls.filter(row => row.commands.some(command => command.type === 'keep')).length, keepCount,
      'releasing all input stops heartbeat requests even while ordinary frame polling continues')
    if (viaAgent) {
      assert.equal(agentTasks.filter(task => task.op === 'open').length, 1)
      assert.ok(agentTasks.filter(task => task.op === 'input' && task.type === 'keep').length >= 3)
      assert.equal(new Set(agentTasks.map(task => task.session)).size, 1)
    }
    t.diagnostic(JSON.stringify({ scope: 'real legacy Snapshot on owned loopback, native keys/pointer, Chromium sandbox enabled',
      viaAuthenticatedGatewayAndAgentRuntime: viaAgent,
      browser: uiBrowser.version(), legitimateHoldMs: outageStarted - holdStarted, acceptedKeeps: keeps.length,
      deniedSyncProbes: denied.length - 1, liveWebPFramesDuringOutage: liveFrames.length,
      leaseReleaseMsAfterLastKeep: releases.map(event => event.at - lastKeep), nativeEvents: after.events.map(event => event.type) }))
    const leaseTimer = await ui.evaluate(() => {
      const id = [...sessions][0].inputKeep
      if (!window.observedLeaseTimers.has(id)) throw Error('lease timer was not installed')
      return id
    })
    await ui.locator('#stop').click()
    await poll(() => hosted.every(browser => !browser.isConnected()), 'stopped native process')
    assert.equal(await ui.evaluate(() => sessions.size), 0)
    assert.equal(await ui.evaluate(id => window.observedLeaseTimers.has(id), leaseTimer), false)
}

test('real Snapshot holds survive negotiated keep and expire during a control-only outage with live frames',
  { timeout: 55000 }, t => nativeLease(t))

test('a real browser Agent preserves negotiated holds and bounded expiry through the authenticated gateway',
  { timeout: 55000 }, t => nativeLease(t, true))
