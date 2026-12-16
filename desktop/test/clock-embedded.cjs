'use strict'
// Exercise the mobile documents in a disposable desktop Chromium context.
// This covers the chart transfer, not Android lifecycle or MediaProjection.
const {chromium} = require('playwright-core')
const assert = require('node:assert/strict')
const {join} = require('node:path')

async function check() {
  const browser = await chromium.launch({executablePath:process.env.WUT_CHROMIUM, chromiumSandbox:true})
  try {
    const page = await browser.newPage({viewport:{width:360, height:740}, isMobile:true, hasTouch:true})
    const unexpected = []
    page.on('pageerror', error => unexpected.push(error.message))
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin !== 'https://clock.wut.invalid' ||
          !/^\/(?:(source|viewer)\.(html|js)|style\.css)$/.test(url.pathname)) {
        unexpected.push(url.pathname)
        return route.abort()
      }
      return route.fulfill({path:join(__dirname, '../clock', url.pathname), headers:{
        'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"
      }})
    })
    await page.goto('https://clock.wut.invalid/viewer.html?lang=th')
    const clock = page.frameLocator('iframe')
    for (const stopInSource of [true, false]) {
      await page.tap('#open')
      await clock.locator('#share').waitFor()
      assert.ok(await page.locator('canvas').isHidden())
      await clock.locator('#share').tap()
      await page.waitForSelector('[data-state=live]')
      const chart = await page.locator('canvas').evaluate(c => {
        const copy = document.createElement('canvas')
        const ctx = copy.getContext('2d')
        ctx.drawImage(c, 0, 0)
        return [c.width, c.height, ...ctx.getImageData(180, 50, 1, 1).data]
      })
      assert.deepEqual(chart, [960, 540, 255, 227, 75, 255])
      if (stopInSource) await clock.locator('#share').tap()
      else await page.tap('#stop')
      await page.waitForSelector('[data-state=idle]')
      assert.equal(await page.locator('iframe').count(), 0)
      assert.equal(await page.locator('canvas').evaluate(c => c.width), 0)
    }
    assert.deepEqual(unexpected, [])
    console.log('Mobile clock documents passed in Chromium')
  } finally { await browser.close() }
}
check().catch(error => { console.error(error); process.exitCode = 1 })
