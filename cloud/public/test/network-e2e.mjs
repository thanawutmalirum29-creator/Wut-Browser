// Web Edition, the actual gateway, outbound host and sandboxed Chromium.
// Only the game origin and the poor network are fixtures. Never write tokens,
// request bodies, screenshots or user-entered text to a CI artifact.
import { webTools } from '../../../web/tests/helpers/web-tools.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createGateway } from '../server.mjs'
import { startHost } from '../../../desktop/host/index.mjs'
import { engines, frozenBuild, staticOrigin, wait } from '../../../web/tests/local-runtime-support.mjs'

const website = 'https://wut-game.example.test/'
const halfRTT = 200
const kbps = { down: 64, up: 24 }
async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port
}

// Two shared token clocks across all tabs. Delay the request before it
// reaches the gateway and pace response chunks. Drop a post-apply ACK,
// then interrupt two snapshot requests without killing the game process.
function slowConnection(gateway) {
  const stats = { lost: 0, cut: 0, resumed: 0, controls: [], frames: [], frameRequests: [] }
  let block = 0, target
  const next = { up: 0, down: 0 }
  async function transfer(direction, bytes) {
    next[direction] = Math.max(performance.now(), next[direction]) + bytes * 8 / kbps[direction]
    await sleep(Math.ceil(next[direction] - performance.now()))
  }
  const server = createServer(async (req, res) => {
    try {
      if (!/^\/v1\/(?:hosts(?:\?.*)?|session)$/.test(req.url)) return res.writeHead(404).end()
      const parts = []
      for await (const part of req) parts.push(part)
      const body = Buffer.concat(parts)
      const cmd = body.length ? JSON.parse(body) : {}
      const at = performance.now()
      if (cmd.op === 'frame') stats.frameRequests.push({ id: cmd.id, at })
      await transfer('up', body.length)
      await sleep(halfRTT)
      const headers = {}
      if (req.headers.origin) headers.origin = req.headers.origin
      if (body.length) headers['content-type'] = 'application/json'
      const reply = await fetch(gateway + req.url, {
        method: req.method, headers, body: body.length ? body : undefined, redirect: 'error'
      })
      const data = Buffer.from(await reply.arrayBuffer())
      await sleep(halfRTT)
      for (const [name, value] of reply.headers) {
        if (name.startsWith('access-control-') || ['content-type', 'cache-control'].includes(name)) res.setHeader(name, value)
      }
      // Send the headers and interrupt a real response body. Closing a reused
      // socket before headers can trigger an invisible retry inside Chromium.
      const truncate = () => {
        res.writeHead(reply.status, { 'Content-Length': data.length })
        res.write(data.subarray(0, 1), () => res.destroy())
      }
      if (cmd.op === 'frame' && reply.ok && !cmd.metadataOnly && cmd.id === target && block > 0) {
        block--
        stats.cut++
        return truncate()
      }
      if (cmd.op === 'control' && reply.ok) {
        stats.controls.push({ seq: cmd.seq, digest: createHash('sha256').update(body).digest('hex') })
        if (!stats.lost) { stats.lost++; return truncate() }
      }
      if (cmd.op === 'frame' && reply.ok) {
        const response = JSON.parse(data)
        stats.frames.push({ at, id: cmd.id, hidden: !!cmd.suspend, metadata: !!cmd.metadataOnly,
          compressed: !!response.data, bytes: data.length, seq: response.seq })
        if (stats.cut === 2 && cmd.id === target && !cmd.metadataOnly) stats.resumed++
      }
      res.writeHead(reply.status)
      for (let offset = 0; offset < data.length && !res.destroyed; offset += 512) {
        const chunk = data.subarray(offset, offset + 512)
        await transfer('down', chunk.length)
        res.write(chunk)
      }
      res.end()
    } catch { res.destroy() }
  })
  return { stats, server, interrupt(id) { target = id; block = 2 } }
}

test('Web auto discovery, retained tabs and one applied edit on 64/24 kbit/s with 400 ms RTT and lost replies',
  { timeout: 155000 }, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'wut-slow-'))
    const gateway = createGateway()
    const origin = await listen(gateway)
    const link = slowConnection(origin)
    const address = await listen(link.server)
    const { stats } = link
    const pages = new Map()
    let app, browser, stop
    t.after(async () => {
      await browser?.close()
      await stop?.()
      link.server.close()
      link.server.closeAllConnections()
      await app?.stop()
      await gateway.shutdown()
      await rm(dir, { recursive: true, force: true, maxRetries: 5 })
    })
    const hosts = async () => (await (await fetch(origin + '/v1/hosts')).json()).hosts
    assert.deepEqual(await hosts(), [])
    const networkFile = join(dir, 'network.json')
    await writeFile(networkFile, JSON.stringify({ gateway: origin }))
    stop = await startHost({
      directory: dir, networkFile, signal: new AbortController().signal, report() {},
      onPage: async (page, profile) => {
        pages.set(profile, page)
        await page.context().route(website + '**', route => {
          if (route.request().url().endsWith('/sw.js')) return route.fulfill({
            contentType: 'application/javascript', body: 'self.addEventListener("install", () => self.skipWaiting())'
          })
          return route.fulfill({ contentType: 'text/html', body: `<!doctype html>
            <title>Owned fixture</title><style>input { caret-color: transparent }</style>
            <input autofocus><script>
              window.instance = crypto.randomUUID()
              window.edits = 0
              document.querySelector('input').oninput = () => window.edits++
            </script>` })
        })
      }
    })
    await wait(async () => (await hosts()).length === 1, 'automatic signed registration')
    const [machine] = await hosts()
    assert.equal(machine.unbounded, true)
    const build = await frozenBuild(resolve(import.meta.dirname, '../../../web/dist'), join(dir, 'ui'))
    // Only the ephemeral copy uses loopback. Skip PWA registration since this
    // test injects the gateway after the build manifest has been hashed.
    await writeFile(join(build.snapshot, 'network/network.json'), JSON.stringify({ gateway: address }))
    for (const rule of build.rules) {
      const csp = rule.headers['Content-Security-Policy']
      if (csp) rule.headers['Content-Security-Policy'] = csp.replace("connect-src 'self';", "connect-src 'self' " + address + ";")
    }
    app = await staticOrigin(build)
    const executablePath = process.env.WUT_CHROMIUM || process.env.WUT_CHROMIUM_EXECUTABLE || '/usr/bin/chromium'
    browser = await engines.chromium.launch({ executablePath, chromiumSandbox: true })
    const client = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1280, height: 780 } })
    client.setDefaultTimeout(35000)
    const errors = []
    client.on('pageerror', e => errors.push(e.message))
    await client.goto(app.origin)
    await webTools(client, true)
    await client.waitForSelector('#compute-source option[data-device]', { state: 'attached' })
    assert.equal(await client.locator('#compute-source option[data-device]').getAttribute('value'), machine.id)
    async function open(target, count) {
      await client.selectOption('#compute-source', target)
      await client.fill('#address', website)
      await client.click('#address-form button[type=submit]')
      await client.waitForFunction(n => [...document.querySelectorAll('.pane[data-kind=cloud] iframe')].filter(
        f => f.contentWindow.wutTab?.info().status === 'Online' && f.contentDocument.querySelector('#snapshot').height === 360
      ).length === n, count)
      assert.equal(pages.size, count)
      return client.frames().filter(f => f.url().includes('/network/unified.html'))[count - 1]
    }
    const first = await open('auto', 1)
    const firstId = new URLSearchParams(new URL(first.url()).hash.slice(1)).get('id')
    const frames = () => stats.frames.filter(f => f.id === firstId)
    await wait(() => frames().some(f => f.compressed) && frames().some(f => !f.compressed && !f.metadata),
      'a real snapshot followed by an unchanged response')
    assert.ok(frames().find(f => !f.compressed).bytes < frames().find(f => f.compressed).bytes)
    assert.ok(await first.evaluate(() => document.querySelector('video').muted && document.querySelector('#rate').value === '1'))
    const measured = await first.locator('output').evaluate(output => ({ ...output.dataset }))
    assert.ok(+measured.rtt >= halfRTT * 2 && +measured.inbound >= frames()[0].bytes && +measured.outbound > 0)
    const [game] = pages.values()
    const original = await game.evaluate(() => window.instance)
    await client.locator('.pane[data-kind=cloud]:visible [data-keys]').first().click()
    assert.equal(await first.evaluate(() => WutKeyboard.target.send({ op: 'insert', text: 'ไทย ABC 123!' })), true)
    await first.evaluate(() => WutKeyboard.hide())
    assert.equal(stats.controls.length, 2)
    assert.deepEqual(stats.controls[0], stats.controls[1])
    assert.deepEqual(await game.evaluate(() => [document.querySelector('input').value, window.edits]), ['ไทย ABC 123!', 1])
    await game.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js', { scope: '/private/' })
      history.pushState({ tab: 'first' }, '', '/private/history')
    })
    // Auto may downshift the retained pane before the second connection
    // completes. Verify that downshift, then explicitly hold its 360p target
    // for the simultaneous 360p check. The new pane still starts in Auto.
    assert.equal(await first.inputValue('#mode'), 'auto')
    await first.waitForFunction(() => document.querySelector('#snapshot').height === 240)
    assert.deepEqual(game.viewportSize(), await first.locator('main').evaluate(stage => ({
      width: stage.clientWidth, height: stage.clientHeight
    })))
    await client.locator('.pane[data-kind=cloud]:visible [data-connection]').first().click()
    await first.selectOption('#mode', 'balanced')
    await client.locator('.pane[data-kind=cloud]:visible [data-connection]').first().click()
    await first.waitForFunction(() => document.querySelector('#snapshot').height === 360)
    // Opening the address view also hides the first game. Deliberately
    // observe this earlier suspension so it cannot satisfy the later one.
    const suspendedAfter = start => frames().find(f => f.at >= start && f.hidden && f.metadata && !f.compressed)
    const homeAt = performance.now()
    await client.click('#new-tab')
    await wait(() => suspendedAfter(homeAt), 'first tab suspended on the address view')
    const splitAt = performance.now()
    const second = await open(machine.id, 2)
    assert.equal(await second.inputValue('#mode'), 'auto')
    await wait(() => frames().some(f => f.at >= splitAt && !f.metadata && !f.hidden),
      'first game resumed in the two-pane view')
    const [, other] = pages.values()
    assert.deepEqual(await other.evaluate(async () => [
      (await navigator.serviceWorker.getRegistrations()).length, history.state, document.querySelector('input').value
    ]), [0, null, ''])
    assert.equal(await game.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 1)
    const buttons = client.locator('#pane-tabs button')
    const switchAt = performance.now()
    await buttons.nth(2).click()
    const pane = client.locator('.pane[data-kind=cloud]').first()
    assert.ok(await pane.isHidden())
    await wait(() => suspendedAfter(switchAt), 'new suspension after selecting only the second pane')
    const suspended = suspendedAfter(switchAt)
    const before = frames().length
    await sleep(2100)
    assert.ok(await pane.isHidden())
    assert.equal(frames().length, before, 'hidden game did not receive the normal snapshot stream')
    assert.equal(stats.frameRequests.filter(r => r.id === firstId && r.at > suspended.at).length, 0,
      'no in-flight or completed requests after the new suspension')
    await buttons.nth(1).click()
    await wait(() => frames().length > before && !frames().at(-1).metadata, 'visible snapshot resumed')
    await client.locator('.pane[data-kind=cloud]:visible [data-connection]').first().click()
    await first.selectOption('#mode', 'auto')
    await client.locator('.pane[data-kind=cloud]:visible [data-connection]').first().click()
    await first.waitForFunction(() => document.querySelector('#snapshot').height < 360 &&
      document.querySelector('#snapshot').height > 0)
    // Observe the affected session before cutting its transfers. Record even
    // short-lived state changes when a background frame has no animation ticks.
    await first.evaluate(() => {
      window.transitions = []
      window.addEventListener('wut-location', event => window.transitions.push(event.detail.status))
    })
    link.interrupt(firstId)
    await wait(() => stats.cut === 2, 'two dropped snapshots from the selected tab')
    await wait(() => stats.resumed > 0, 'automatic reconnect after two broken transfers')
    await first.waitForFunction(() => window.transitions.includes('Recovering') &&
      window.transitions.at(-1) === 'Online', undefined, { polling: 100 })
    assert.equal(await game.evaluate(() => window.instance), original)
    assert.equal(await game.evaluate(() => history.state.tab), 'first')
    const snapshots = frames().filter(f => !f.metadata)
    for (let i = 1; i < snapshots.length; i++) assert.ok(snapshots[i].at - snapshots[i - 1].at >= 900, 'at most 1 FPS with scheduling tolerance')
    const close = async remote => {
      await client.click('.pane[data-kind=cloud]:visible [data-close-pane]')
      await client.click('#dialog-form button[type=submit]')
      await wait(() => remote.isClosed(), 'scoped remote close')
    }
    await close(game)
    assert.equal(other.isClosed(), false)
    await close(other)
    assert.equal(pages.size, 2)
    await stop()
    await wait(async () => !(await hosts()).length, 'owner stop removed discovery record')
    assert.deepEqual(errors, [])
    t.diagnostic(JSON.stringify({ kbps, minRTT: 2 * halfRTT, measured, profiles: pages.size,
      repliesLost: stats.cut + 1, appliedEdits: 1, frames: snapshots.length,
      unchanged: snapshots.filter(f => !f.compressed).length }))
  })
