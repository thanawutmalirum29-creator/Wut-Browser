import assert from 'node:assert/strict'
import { randomBytes, randomInt } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import { chromium } from 'playwright-core'
import { config, createHost } from '../server.mjs'

test('private pairing UI exchanges a six-digit value for a grant and stores neither', async t => {
  const pin = randomInt(100000).toString().padStart(6, '0')
  const options = config({
    WUT_CHROMIUM: process.env.WUT_CHROMIUM,
    WUT_KEYS: randomBytes(32).toString('base64url'), WUT_PRIVATE_PAIRING: '1', WUT_PAIRING_PIN: pin
  })
  const host = createHost(options)
  t.after(host.shutdown)
  host.server.listen(0, '127.0.0.1')
  await once(host.server, 'listening')
  const browser = await chromium.launch({ executablePath: options.executablePath,
    chromiumSandbox: process.env.WUT_TEST_NO_SANDBOX !== '1' })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 320, height: 568 } })
  const origin = 'http://127.0.0.1:' + host.server.address().port
  const paths = []
  page.on('request', request => {
    if (request.method() === 'POST') paths.push(new URL(request.url()).pathname)
  })
  await page.goto(origin)
  await page.check('#usePin')
  assert.equal(await page.evaluate(() => {
    const field = document.querySelector('#key')
    field.value = 'short'
    return field.type === 'password' && field.inputMode === 'numeric' && !field.checkValidity()
  }), true)
  // Do not put a credential in Playwright action traces.
  await page.evaluate(value => { document.querySelector('#key').value = value }, pin)
  await page.click('#login button.primary')
  await page.waitForSelector('#games button')
  assert.deepEqual(paths, ['/api/pair', '/api/config'])
  assert.equal(await page.evaluate(() =>
    document.querySelector('#key').value === '' && localStorage.length === 0 && sessionStorage.length === 0 &&
    document.documentElement.scrollWidth <= innerWidth && account.key.length === 43 &&
    !document.body.textContent.includes(account.key)), true)
  await page.click('#change')
  assert.equal(await page.evaluate(() => account === null), true)
  assert.equal(page.url(), origin + '/')
})
