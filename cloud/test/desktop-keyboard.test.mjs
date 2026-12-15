import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { randomUUID, createHash } from 'node:crypto'
import { chromium } from 'playwright-core'
import { browserControls, orderedControl } from '../control.mjs'
import { gameInput } from '../host.mjs'
import { poll } from './poll.mjs'

const host = 'd'.repeat(64), token = 'a'.repeat(64), website = 'https://owned-keyboard.invalid/'
const assets = new Set(['unified.html', 'unified.css', 'unified.js', 'editor.js', 'keyboard.js',
  'direct-client.js', 'direct-worker.js', 'smart-network.js', 'stream-budget.js', 'stream-controls.js'])

// Real Chromium input, shipped receiver/keyboard and ordered native browser
// controls. The loopback shell declares the packaged Desktop policy; the
// Electron smoke separately proves its actual bridge and native Local view.
// CDP composition is a browser observation, not a physical Windows IME claim.
async function fixture(t, desktop = true) {
  const browser = await chromium.launch({executablePath: process.env.WUT_CHROMIUM, chromiumSandbox: true})
  const rows = [], errors = [], requests = [], holds = new Set()
  t.after(async () => {
    for (const hold of holds) hold.release()
    for (const row of rows) await row.input.close()
    await browser.close()
  })
  t.diagnostic('Chromium ' + browser.version())
  for (let index = 0; index < 2; index++) {
    const game = await browser.newPage({viewport: {width: 640, height: 480}, hasTouch: true})
    await game.route(website, route => route.fulfill({contentType: 'text/html', body:
      '<!doctype html><textarea style="position:fixed;inset:0;width:100%;height:100%;box-sizing:border-box"></textarea>'}))
    await game.goto(website)
    const input = gameInput(game), execute = browserControls(game, input)
    const row = {id: randomUUID(), game, input, seq: 0, native: []}
    row.control = orderedControl(row.id, command => {
      row.native.push(structuredClone(command))
      return execute(command)
    })
    rows.push(row)
  }
  const context = await browser.newContext({viewport: {width: 1000, height: 650}, hasTouch: !desktop,
    permissions: ['clipboard-read', 'clipboard-write']})
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  page.on('pageerror', error => errors.push(error.message))
  const server = createServer((request, response) => {
    const reply = (status, type, value) => {
      response.writeHead(status, {'content-type': type, 'cache-control': 'no-store'})
      response.end(value)
    }
    const json = value => reply(200, 'application/json', JSON.stringify(value))
    void (async () => {
      const path = new URL(request.url, 'http://127.0.0.1').pathname.slice(1)
      if (!path) return reply(200, 'text/html', '<!doctype html><body style="margin:0;display:flex">' +
        (desktop ? '<script>window.wutDesktop={}</script>' : '') + rows.map(row =>
          '<iframe style="width:490px;height:600px;border:0" src="/unified.html#' +
          new URLSearchParams({id: row.id, host, url: website, lang: 'en'}) + '"></iframe>').join(''))
      if (path === 'network.json') return json({sameOrigin: true})
      if (path === 'v1/hosts') return json({recommended: host,
        hosts: [{id: host, name: 'Owned keyboard fixture', status: 'Online', unbounded: true, rtc: false}]})
      if (path === 'v1/session') {
        const chunks = []
        for await (const chunk of request) chunks.push(chunk)
        const body = JSON.parse(Buffer.concat(chunks).toString())
        requests.push(structuredClone(body))
        const row = rows.find(row => row.id === body.id)
        assert.ok(row, 'only the two original sessions may receive input')
        assert.equal(body.host, host)
        assert.equal(body.token, token)
        if (body.op === 'control') {
          const hold = row.hold
          row.hold = undefined
          const result = await row.control({...body, sessionId: row.id})
          assert.ok(result, 'the receiver sends a valid ordered command batch')
          row.seq = result.seq
          if (hold) { hold.received.resolve(body); await hold.gate.promise }
          return json(result)
        }
        let image = {}
        if (body.op === 'frame' && !body.metadataOnly) {
          const bytes = await row.game.screenshot({type: 'jpeg'})
          image = {data: bytes.toString('base64'), hash: createHash('sha256').update(bytes).digest('hex')}
        }
        return json({seq: row.seq, url: website, title: 'Owned input', autoFit: false, ...image})
      }
      if (!assets.has(path)) return reply(404, 'text/plain', 'Missing fixture resource')
      return reply(200, path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html',
        await readFile(new URL('../../app/src/main/assets/cloud/' + path, import.meta.url)))
    })().catch(error => { errors.push(error.stack); reply(500, 'text/plain', 'Owned fixture failed') })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections() }))
  await page.addInitScript(({ids, host, token}) => {
    for (const id of ids) sessionStorage.setItem('wut.network.tab.v1.' + id, JSON.stringify({
      token, host, requested: host, direct: false, opened: false, height: 480, hostHeight: 480,
      fps: 1, snapshotRate: 1, mode: 'custom', jpeg: 67, stream: {delivery: 'manual'}
    }))
  }, {ids: rows.map(row => row.id), host, token})
  await page.goto('http://127.0.0.1:' + server.address().port)
  const frames = page.frames().filter(frame => frame.parentFrame())
  assert.equal(frames.length, 2)
  for (const frame of frames) {
    await frame.waitForFunction(() => window.wutTab?.info().status === 'Online')
    await frame.locator('#signal').click()
    await frame.locator('#stream-refresh').click()
    await frame.waitForFunction(() => Number(document.querySelector('#snapshot').dataset.frame) > 0)
    await frame.locator('#signal').click()
  }
  async function activate(index) {
    // The canvas is display-only. Its parent owns pointer capture for both media types.
    const stage = frames[index].locator('main')
    if (desktop) await stage.click()
    else await stage.tap()
    if (desktop) await frames[index].waitForFunction(() => !!document.activeElement?.hasAttribute('data-wut-proxy'))
    else await frames[index].locator('wut-keyboard:not([hidden])').waitFor()
  }
  const value = index => rows[index].game.locator('textarea').inputValue()
  const matches = (index, expected) => poll(() => value(index), actual => actual === expected, 'native field value', 5000)
  const holdNext = index => {
    assert.equal(rows[index].hold, undefined)
    const hold = {received: Promise.withResolvers(), gate: Promise.withResolvers(),
      release() { hold.gate.resolve(); holds.delete(hold) }}
    rows[index].hold = hold
    holds.add(hold)
    return hold
  }
  return {page, frames, rows, activate, value, matches, errors, requests, context, holdNext}
}

test('Desktop Cloud defaults to hardware text, composition and semantic shortcuts without duplicate edits', {timeout: 45000}, async t => {
  const r = await fixture(t)
  await r.activate(0)
  const [first, second] = r.frames
  assert.equal(await first.locator('wut-keyboard:not([hidden])').count(), 0)
  await r.page.keyboard.type('Wut')
  await r.matches(0, 'Wut')
  await r.page.keyboard.press('ArrowLeft')
  await r.page.keyboard.press('Backspace')
  await r.page.keyboard.press('Enter')
  await r.matches(0, 'W\nt')
  const cdp = await r.context.newCDPSession(r.page)
  await cdp.send('Input.imeSetComposition', {text: 'ไท', selectionStart: 2, selectionEnd: 2})
  await cdp.send('Input.imeSetComposition', {text: 'ไทย', selectionStart: 3, selectionEnd: 3})
  assert.equal(await r.value(0), 'W\nt', 'uncommitted composition stays on the receiving device')
  await cdp.send('Input.insertText', {text: 'ไทย'})
  await r.matches(0, 'W\nไทยt')
  assert.equal(r.rows[0].native.filter(command => command.op === 'insert' && command.text === 'ไทย').length, 1)
  await r.page.keyboard.press('Control+a')
  await r.page.keyboard.press('Control+c')
  await poll(() => r.page.evaluate(() => navigator.clipboard.readText()), text => text === 'W\nไทยt', 'explicit copy', 5000)
  await r.page.keyboard.press('Control+x')
  await r.matches(0, '')
  await r.page.keyboard.press('Control+v')
  await r.matches(0, 'W\nไทยt')
  assert.ok(r.rows[0].native.every(command => !command.ctrl && !command.alt), 'clipboard chords use explicit semantic operations')
  await r.matches(1, '')
  const old = await first.locator('[data-wut-proxy]').elementHandle()
  await first.evaluate(() => {
    const target = WutKeyboard.target, send = target.send
    // Observe the real receiver promise without altering its commands,
    // response or focus handling. Awaiting it is the late-ACK barrier.
    target.send = (...args) => window.ownedLastControl = send(...args)
  })
  const held = r.holdNext(0)
  await r.page.keyboard.press('Enter')
  const oldRequest = await held.received.promise
  assert.deepEqual(oldRequest.commands, [{op:'key',key:'Enter'}])
  await r.activate(1)
  held.release()
  assert.equal(await first.evaluate(() => window.ownedLastControl), true)
  await first.waitForFunction(() => document.querySelector('wut-keyboard')?.hidden === true &&
    !document.querySelector('[data-wut-proxy]'))
  assert.equal(await first.evaluate(() => document.hasFocus()), false)
  assert.equal(await second.evaluate(() => document.hasFocus() && document.activeElement.hasAttribute('data-wut-proxy')), true,
    'a late focus-bearing ACK cannot reclaim the old visible pane')
  await old.evaluate(input => {
    input.value = 'late old composition'
    input.dispatchEvent(new CompositionEvent('compositionend', {data: input.value}))
    input.dispatchEvent(new InputEvent('input', {data: input.value, inputType: 'insertCompositionText'}))
  })
  await r.page.keyboard.type('B')
  await r.matches(1, 'B')
  await r.matches(0, 'W\nไทยt\n')
  assert.ok(r.rows.every(row => row.native.every(command => command.text !== 'late old composition')))
  await r.page.setViewportSize({width: 980, height: 620})
  await r.page.keyboard.type('2')
  await r.matches(1, 'B2')
  assert.equal(await second.locator('wut-keyboard:not([hidden])').count(), 0)
  await second.locator('#keys').click()
  await second.locator('wut-keyboard:not([hidden])').waitFor()
  await second.locator('wut-keyboard').getByRole('button', {name: 'Space', exact: true}).click()
  await r.matches(1, 'B2 ')
  assert.equal(r.requests.filter(body => body.op === 'open').length, 2, 'editing never allocates a replacement session')
  assert.deepEqual(r.errors, [])
})

test('touch receiver keeps automatic Wut Keyboard without the packaged Desktop bridge', {timeout: 30000}, async t => {
  const r = await fixture(t, false)
  await r.activate(0)
  assert.equal(await r.frames[0].evaluate(() => WutKeyboard.hardwareDefault), false)
  await r.frames[0].locator('wut-keyboard').getByRole('button', {name: 'a', exact: true}).click()
  await r.matches(0, 'a')
  await r.matches(1, '')
  assert.deepEqual(r.errors, [])
})
