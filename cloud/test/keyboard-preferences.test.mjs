import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

async function keyboard(t, website = false) {
  const browser = await chromium.launch({ executablePath: process.env.WUT_CHROMIUM, chromiumSandbox: true })
  t.after(() => browser.close())
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 360, height: 680 } })
  page.setDefaultTimeout(4000)
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.hostname !== 'wut-cloud.invalid') return route.abort()
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: website
      ? '<html><body style="height:2400px"><input id="field" inputmode="numeric"><script src="editor.js"></script></body></html>'
      : '<html lang="en"><body><input id="field"><script src="editor.js"></script><script src="keyboard.js"></script></body></html>' })
    if (!['/editor.js', '/keyboard.js'].includes(url.pathname)) return route.abort()
    return route.fulfill({ contentType: 'text/javascript; charset=utf-8',
      body: await readFile(new URL('../../app/src/main/assets/cloud' + url.pathname, import.meta.url)) })
  })
  await page.goto('https://wut-cloud.invalid/')
  return page
}

test('Wut language persists across reload and numeric mode without changing page language', async t => {
  const page = await keyboard(t)
  const key = name => page.locator('wut-keyboard [aria-label="' + name + '"]')
  await page.tap('#field')
  assert.equal(await key('Space').innerText(), 'English')
  await key('Language').tap()
  await key('Numbers').tap()
  await page.reload()
  await page.tap('#field')
  assert.equal(await key('Space').innerText(), 'ไทย')
  assert.equal(await key('ก').count(), 1)
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'en')
  await key('Language').tap()
  await page.reload()
  await page.tap('#field')
  assert.equal(await key('Space').innerText(), 'English')
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('wut.keyboard.v1'))),
    { language: 'en', theme: 'system', height: 'standard', sound: false, haptics: false })
})

test('Android receiver accepts the saved IME choice and keeps preferences outside remote edits', async t => {
  const page = await keyboard(t)
  await page.evaluate(() => {
    window.events = []
    window.heights = []
    window.WutDeck = { postMessage: value => heights.push(Number(value)) }
    window.WutIme = { postMessage: op => events.push(op) }
    window.openField = () => WutKeyboard.open({ kind: 'text', send: () => events.push('edit') })
    WutKeyboard.configure(true, 'th')
    openField()
  })
  assert.equal(await page.locator('wut-keyboard .deck').isVisible(), false)
  assert.equal(await page.locator('wut-keyboard .proxy').count(), 1)
  assert.equal(await page.evaluate(() => heights.every(v => v === 0)), true)
  await page.locator('wut-keyboard .back').tap()
  assert.equal(await page.locator('[aria-label="Space"]').innerText(), 'ไทย')
  await page.evaluate(() => { WutKeyboard.hide(); WutKeyboard.configure(false, 'th'); openField() })
  assert.equal(await page.locator('[aria-label="Space"]').innerText(), 'ไทย')
  await page.locator('[aria-label="Language"]').tap()
  assert.deepEqual(await page.evaluate(() => events), ['show', 'hide', 'en'])
  assert.equal(await page.locator('wut-keyboard .proxy').count(), 0)
})

test('web settings retain system input across a reload and can switch back to Wut', async t => {
  const page = await keyboard(t)
  await page.evaluate(()=>window.WutKeyboard.selectSystem(true))
  await page.reload()
  await page.tap('#field')
  assert.equal(await page.evaluate(()=>WutKeyboard.useSystem), true)
  assert.notEqual(await page.locator('#field').getAttribute('inputmode'), 'none')
  assert.equal(await page.locator('wut-keyboard .deck').isVisible(), false)
  await page.evaluate(()=>{ document.activeElement.blur(); window.WutKeyboard.selectSystem(false) })
  await page.tap('#field')
  assert.equal(await page.locator('wut-keyboard .deck').isVisible(), true)
})

test('Website system mode restores the original input mode and scrolling never refocuses the field', async t => {
  const page = await keyboard(t, true)
  await page.evaluate(() => {
    window.focusCount = 0
    WutEditor.install()
    document.querySelector('#field').onfocus = () => { focusCount++ }
  })
  await page.tap('#field')
  assert.equal(await page.getAttribute('#field', 'inputmode'), 'none')
  await page.evaluate(() => WutEditor.preferSystem(true))
  assert.equal(await page.getAttribute('#field', 'inputmode'), 'numeric')
  await page.mouse.wheel(0, 2200)
  await page.waitForFunction(() => window.scrollY > 500)
  assert.equal(await page.evaluate(() => window.focusCount), 1)
  await page.evaluate(() => WutEditor.preferSystem(false))
  assert.equal(await page.getAttribute('#field', 'inputmode'), 'none')
  assert.equal(await page.evaluate(() => window.focusCount), 1)
})
