import { chromium } from 'playwright-core'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { config, createHost } from '../server.mjs'
import { launchGame } from '../host.mjs'

export async function fixture() {
  const keys = [0, 1].map(() => randomBytes(32).toString('base64url'))
  const options = config({ WUT_KEYS: keys.join(','), WUT_CHROMIUM: process.env.WUT_CHROMIUM,
    WUT_TURN: process.env.WUT_TURN, WUT_TURN_SECRET: process.env.WUT_TURN_SECRET,
    WUT_RELAY_ONLY: process.env.WUT_RELAY_ONLY })
  // Only the local, self-contained Orbit fixture runs on constrained CI machines.
  options.sandbox = process.env.WUT_TEST_NO_SANDBOX !== '1'
  const host = createHost(options, async args => {
    try { return await launchGame(args) }
    catch (e) { console.error(e.message.slice(0, 700)); throw e }
  })
  host.server.listen(0, '127.0.0.1')
  await once(host.server, 'listening')
  const origin = 'http://127.0.0.1:' + host.server.address().port
  const browser = await chromium.launch({ executablePath: options.executablePath, chromiumSandbox: options.sandbox })
    .catch(error => { host.shutdown(); throw error })
  async function receive(index = 0, viewport = { width: 1024, height: 768 }) {
    const page = await browser.newPage({ viewport, hasTouch: true, locale: index ? 'th-TH' : 'en-US' })
    page.on('pageerror', e => console.error(e.message))
    page.on('console', e => { if (e.type() === 'error') console.error(e.text()) })
    await page.addInitScript(() => {
      window.peers = []
      window.RTCPeerConnection = class extends RTCPeerConnection {
        constructor(rtc) {
          super(rtc)
          window.peers.push(this)
        }
      }
    })
    await page.goto(origin)
    await page.fill('#key', keys[index])
    await page.click('#login button.primary')
    await page.waitForSelector('#games button')
    return page
  }
  async function start(page) {
    await page.click('#games button')
    await page.waitForFunction(() => !document.querySelector('#play').hidden ||
      (!document.querySelector('#games button').disabled && document.querySelector('#status').textContent),
    null, { timeout: 66000 })
    const failure = await page.locator('#status').textContent()
    if (failure) throw new Error(failure)
  }
  return {
    origin, keys, receive, start,
    async close() { host.shutdown(); await browser.close() }
  }
}
