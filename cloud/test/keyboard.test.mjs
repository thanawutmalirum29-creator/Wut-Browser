import { randomBytes, randomUUID, randomInt } from 'node:crypto'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright-core'
import { config, createHost } from '../server.mjs'
import { deviceAuth, pinVerifier } from '../devices.mjs'
import { orderedControl, browserControls } from '../control.mjs'
import { gameInput } from '../host.mjs'
import { captureLatest } from '../snapshot.mjs'
import { poll } from './poll.mjs'

const secret = () => randomBytes(32).toString('base64url')
const key = secret()
function settings() {
  return { ...config({ WUT_KEYS: key, WUT_CHROMIUM: process.env.WUT_CHROMIUM }),
    sandbox: process.env.WUT_TEST_NO_SANDBOX !== '1' }
}
async function fixture(t, options) {
  const host = createHost(options)
  t.after(host.shutdown)
  host.server.listen(0, '127.0.0.1')
  await once(host.server, 'listening')
  const origin = 'http://127.0.0.1:' + host.server.address().port
  function api(path, token, body) {
    return fetch(origin + '/api/' + path, { method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin, Authorization: 'Bearer ' + token },
      body: JSON.stringify(body) })
  }
  return { api, origin }
}

test('in-flight, replay and gap handling are isolated by session', async () => {
  let calls = 0
  const control = orderedControl('a', async () => { calls++; return { ok: true } })
  const batch = { sessionId: 'a', seq: 1, commands: [{ op: 'insert', text: 'กุ้ง' }, { op: 'key', key: 'Enter' }] }
  const [first, retry] = await Promise.all([control(batch), control(batch)])
  assert.deepEqual(first, retry)
  assert.deepEqual(await control(batch), first)
  assert.equal(calls, 2)
  assert.deepEqual(await control({ sessionId: 'a', sync: 1 }), first)
  assert.equal(await control({ sessionId: 'b', sync: 2 }), null)
  assert.equal(await control({ ...batch, sync: 1 }), null)
  assert.equal(await control({ sessionId: 'a', sync: 3 }), null)
  for (const invalid of [{ sessionId: 'b' }, { seq: 3 }, { commands: [{ op: 'copy' }] },
    { seq: 2, commands: [{ op: 'key', key: 'Control+w' }] }, { seq: 2, commands: [{ op: 'insert', text: 'a'.repeat(32769) }] }]) {
    assert.equal(await control({ ...batch, ...invalid }), null)
  }
  assert.deepEqual(await control({ sessionId: 'a', sync: 2 }), { sessionId: 'a', seq: 2 })
  assert.equal(await control({ ...batch, seq: 2 }), null)
  assert.equal(calls, 2, 'late input was retired')
  assert.equal((await control({ ...batch, seq: 3 })).seq, 3)
  assert.equal(calls, 4)
})

test('real Snapshot Orbit Catch sends WebP and JPEG, one reservation per reconnect', { timeout: 65000 }, async t => {
  const options = settings()
  const { api } = await fixture(t, options)
  const decoder = await chromium.launch({ executablePath: options.executablePath, chromiumSandbox: options.sandbox })
  t.after(() => decoder.close())
  const viewer = await decoder.newPage()
  for (const format of ['webp','jpeg']) {
    const request = { game: 'orbit-catch', requestId: randomUUID(), format }
    const start = await api('snapshot', key, request)
    assert.equal(start.status, 200)
    const { stopKey, sessionId, controlSync } = await start.json()
    assert.equal(controlSync, true)
    const resume = await api('snapshot', key, request)
    assert.ok((await resume.json()).sessionId === sessionId)
    assert.equal((await api('frame', key, { sessionId })).status, 401)
    assert.equal((await api('frame', stopKey, { sessionId: randomUUID() })).status, 409)
    const frame = await api('frame', stopKey, { sessionId })
    assert.equal(frame.headers.get('content-type'), 'image/' + format)
    assert.ok((await frame.arrayBuffer()).byteLength > 1000)
    const capture = { height: 180, quality: 55, fps: 10 }
    for (const invalid of [null, { height: 63 }, { height: 8000 }, { quality: 130 }, { fps: 11 }]) {
      assert.equal((await api('frame', stopKey, { sessionId, capture: invalid && { ...capture, ...invalid } })).status, 400)
    }
    await new Promise(resolve => setTimeout(resolve, 110))
    const scaled = await api('frame', stopKey, { sessionId, capture })
    assert.equal(scaled.status, 200)
    assert.match(scaled.headers.get('x-wut-capture-ms'), /^\d+$/)
    const bytes = Buffer.from(await scaled.arrayBuffer())
    const size = await viewer.evaluate(async url => {
      const image = new Image()
      image.src = url
      await image.decode()
      return [image.naturalWidth, image.naturalHeight]
    }, 'data:image/' + format + ';base64,' + bytes.toString('base64'))
    assert.deepEqual(size, [320, 180])
    const ctl = { sessionId, seq: 1, commands: [{ op: 'game', type: 'tap', x: 0.4, y: 0.7 }] }
    assert.ok((await (await api('control', stopKey, ctl)).json()).results[0].ok)
    assert.equal((await api('stop', stopKey, {})).status, 204)
    assert.equal((await api('control', stopKey, ctl)).status, 401)
  }
})

test('same picture and overlapping reads never enqueue stale frames', async () => {
  let at = 1000, calls = 0
  const frame = captureLatest(async () => { calls++; return Buffer.from('image') }, 'jpeg', () => at)
  const [first, second] = await Promise.all([frame(), frame()])
  assert.equal(first, second)
  assert.equal(calls, 1)
  at += 1000
  assert.equal(await frame(first.hash), null)
  assert.equal(calls, 2)
})

test('two live tiles, actual clipboard, Unicode paste, focus, lost response and profile isolation', { timeout: 45000 }, async t => {
  const opt = settings()
  const browser = await chromium.launch({ executablePath: opt.executablePath, chromiumSandbox: opt.sandbox })
  t.after(() => browser.close())
  const games = []
  let inserts = 0
  opt.launchSnapshot = async ({ onControl, onFrame, signal, connected }) => {
    const game = await browser.newPage({ viewport: { width: 640, height: 360 }, hasTouch: true })
    await game.route('https://chat.wut.invalid/', r => r.fulfill({
      contentType: 'text/html', body: '<body style="margin:0"><textarea style="width:100%;height:100%"></textarea><input type="password">'
    }))
    await game.goto('https://chat.wut.invalid/')
    games.push(game)
    assert.ok(await game.evaluate(() => !localStorage.marker))
    await game.evaluate(() => { localStorage.marker = 'present' })
    const control = browserControls(game, gameInput(game))
    onControl(async command => {
      if (command.op === 'insert') inserts++
      return control(command)
    })
    onFrame(captureLatest(() => game.screenshot({ type: 'jpeg' }), 'jpeg'))
    signal.addEventListener('abort', () => game.close().catch(() => {}))
    connected()
  }
  const { origin } = await fixture(t, opt)
  const ui = await browser.newPage({ hasTouch: true, viewport: { width: 480, height: 900 },
    permissions: ['clipboard-read', 'clipboard-write'], locale: 'en-US' })
  ui.setDefaultTimeout(6500)
  await ui.goto(origin)
  await ui.evaluate(value => { document.querySelector('#key').value = value }, key)
  await ui.tap('#login .primary')
  await ui.selectOption('#transport', 'snapshot')
  await ui.tap('#games button')
  await ui.tap('#tabs button:last-child')
  await ui.tap('#games button')
  const tiles = ui.locator('.tile canvas')
  await tiles.nth(0).tap()
  const keyTap = label => ui.locator('wut-keyboard').getByRole('button', { name: label, exact: true }).tap()
  // The deck uses the same layout and timing as the local player. Appearance
  // changes and dismissed choices must never be forwarded to the active tile.
  assert.match(await ui.evaluate(() => WutKeyboard.version), /^\d+\.\d+\.\d+$/)
  await keyTap('Settings')
  await keyTap('AMOLED')
  await keyTap('Compact')
  await keyTap('Done')
  const base = await ui.locator('wut-keyboard').getByRole('button', { name: 'a', exact: true }).boundingBox()
  await ui.mouse.move(base.x + base.width / 2, base.y + base.height / 2)
  await ui.mouse.down()
  await ui.locator('wut-keyboard .choices').waitFor()
  await ui.mouse.up()
  await keyTap('Dismiss choices')
  assert.equal(inserts, 0)
  let lost = false
  await ui.route('**/api/control', async route => {
    if (lost) return route.continue()
    lost = true
    await route.fetch()
    await route.abort()
  })
  await keyTap('a')
  assert.equal(await ui.locator('wut-keyboard .preview').textContent(), 'a', 'pending edit appears before retry')
  await keyTap('b')
  await keyTap('c')
  const matches = (i, text) => poll(() => games[i].evaluate(expected =>
    document.querySelector('textarea').value === expected, text), Boolean, 'confirmed edits', 6000)
  await matches(0, 'abc')
  await ui.waitForFunction(() => document.querySelector('wut-keyboard').shadowRoot.querySelector('.preview:not(.pending)')?.textContent === 'abc')
  await matches(1, '')
  assert.equal(inserts, 3)
  const external = 'ไทย กุ้ง\nABC 0123?'
  // Put text on the device clipboard from a separate origin and page.
  const source = await browser.newPage({ permissions: ['clipboard-write'] })
  await source.route('https://writer.wut.invalid/', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }))
  await source.goto('https://writer.wut.invalid/')
  await source.evaluate(text => navigator.clipboard.writeText(text), external)
  await source.close()
  await ui.bringToFront()
  await keyTap('Paste')
  await matches(0, 'abc' + external)
  assert.equal(await ui.locator('wut-keyboard .preview').textContent(), 'abc' + external.replace('\n', '↵'))
  assert.equal(inserts, 4)
  await keyTap('Select all')
  await keyTap('Cut')
  await matches(0, '')
  await ui.waitForFunction(() => document.querySelector('wut-keyboard').shadowRoot.querySelector('.preview:not(.pending)')?.textContent === '')
  await keyTap('Hide')
  await tiles.nth(1).tap()
  await keyTap('Paste')
  await matches(1, 'abc' + external)
  await matches(0, '')
  assert.equal(await ui.locator('wut-keyboard').count(), 1)
  const field = games[1].locator('input')
  await field.focus()
  await games[1].keyboard.insertText('fixture')
  await field.selectText()
  const guarded = await browserControls(games[1], null)({ op: 'copy' })
  assert.ok(!guarded.ok && !guarded.text)
  // Even an invalid token list, which a browser may normalize to an empty
  // .autocomplete property, must not reveal selected verification codes.
  await field.evaluate(el => {
    el.type = 'text'
    el.setAttribute('autocomplete', 'custom\tone-time-code')
    el.select()
  })
  const protectedInput = browserControls(games[1], null)
  assert.deepEqual(await protectedInput({ op:'copy' }), {ok:false})
  assert.deepEqual(await protectedInput({ op:'insert', text:'fixture' }), {ok:true, caret:{masked:true}})
  await ui.evaluate(() => window.onpagehide())
})

test('private WebCrypto key survives reload, owner approval and revocation cover HTTP API', { timeout: 32000 }, async t => {
  const options = settings()
  const { origin } = await fixture(t, options)
  const pin = randomInt(1000000).toString().padStart(6, '0')
  const verifier = await pinVerifier(pin)
  const approved = []
  // Loopback is a trusted browser context. Production config requires HTTPS.
  options.devices = deviceAuth(origin, () => ({ verifier, approved }))
  const browser = await chromium.launch({ executablePath: options.executablePath, chromiumSandbox: options.sandbox })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.goto(origin)
  const id = await page.evaluate(() => registerDevice(location.origin))
  assert.ok(await page.evaluate(async () => !(await deviceKey(location.origin)).privateKey.extractable))
  assert.ok(await page.evaluate(pin => deviceLogin(location.origin, pin).then(() => false, () => true), pin))
  approved.push(id)
  await page.reload()
  assert.ok(await page.evaluate(async id => await registerDevice(location.origin) === id, id))
  const connected = () => page.evaluate(async () => {
    try { return (await post(location.origin, 'config', window.authHandle)).serverId === location.origin }
    catch { return false }
  })
  await page.evaluate(async value => { window.authHandle = await deviceLogin(location.origin, value) }, pin)
  assert.ok(await connected())
  await page.evaluate(() => { deviceGrants.get(window.authHandle).expiresAt = 0 })
  assert.ok(await connected())
  approved.length = 0
  assert.ok(!await connected())
})
