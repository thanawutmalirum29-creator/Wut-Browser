'use strict'
const { _electron } = require('playwright-core')
const assert = require('node:assert/strict')
const {mkdtemp, rm} = require('node:fs/promises')
const {tmpdir} = require('node:os')
const {join} = require('node:path')

async function check() {
  const directory = await mkdtemp(join(tmpdir(), 'wut-clock-'))
  const app = await _electron.launch({executablePath:require('electron'), chromiumSandbox:true,
    args:[join(__dirname, '..'), '--user-data-dir=' + directory]})
  try {
    const shell = await app.firstWindow()
    shell.setDefaultTimeout(15000)
    const errors = []
    await shell.click('[data-nav=settings]')
    assert.equal(app.windows().length, 1)
    await assert.rejects(shell.evaluate(() => wutDesktop.windowShare('screen', 'en')))
    const open = async (page, button, id) => {
      const [child] = await Promise.all([app.waitForEvent('window', {timeout:15000}), page.click(button)])
      child.setDefaultTimeout(15000)
      child.on('pageerror', e => errors.push(e.message))
      child.on('crash', () => errors.push('Clock renderer crashed'))
      await child.waitForSelector(id)
      assert.equal(await child.evaluate(() => typeof window.wutDesktop + ':' + typeof window.require), 'undefined:undefined')
      return child
    }
    const viewer = await open(shell, '#share-sample', '#open')
    const state = name => viewer.waitForSelector('#status[data-state=' + name + ']')
    const blank = async () => assert.deepEqual(await viewer.locator('canvas').evaluate(c =>
      [c.hidden, c.width, c.height]), [true, 0, 0])
    await state('idle')
    await blank()
    const openClock = async () => {
      const clock = await open(viewer, '#open', '#share')
      await state('waiting')
      await blank()
      assert.equal(await clock.locator('#share.stop').count(), 0)
      return clock
    }
    const stopped = async (clock, action) => {
      await Promise.all([clock.waitForEvent('close'), action()])
      await state('idle')
      await blank()
      assert.equal(await viewer.textContent('#last'), '')
      assert.equal(await viewer.textContent('#stats'), '')
    }
    const cancelled = await openClock()
    await stopped(cancelled, () => viewer.click('#stop'))
    const source = await openClock()
    await source.waitForFunction(() => parseInt(document.querySelector('#fps').textContent) > 0)
    console.log('Standalone clock:', await source.textContent('#fps'))
    await source.click('#share')
    await state('live')
    await viewer.waitForFunction(() => document.querySelector('#stats').textContent.includes('p95'))
    console.log('Clock preview:', await viewer.textContent('#stats'))
    await source.click('#pause')
    await state('stalled')
    assert.ok(await viewer.textContent('#last'))
    await blank()
    await source.click('#pause')
    await state('live')
    // Stop closes its own renderer before Playwright can finish a page.click.
    // Check actionability there, then send the real click from Electron's main process.
    const button = source.locator('#share.stop')
    await button.click({trial:true})
    const {x, y, width, height} = await button.boundingBox()
    const win = await app.browserWindow(source)
    await stopped(source, () => win.evaluate((window, point) => {
      for (const type of ['mouseDown', 'mouseUp']) {
        window.webContents.sendInputEvent({type, ...point, button:'left', clickCount:1})
      }
    }, {x:Math.floor(x + width/2), y:Math.floor(y + height/2)}))
    await win.dispose()
    const again = await openClock()
    await again.click('#share')
    await state('live')
    await stopped(again, () => viewer.click('#stop'))
    const closing = await openClock()
    await closing.click('#share')
    await state('live')
    await stopped(closing, () => closing.close())
    await viewer.close()
    assert.deepEqual(errors, [])
    assert.equal((await shell.evaluate(() => wutDesktop.hostStatus())).enabled, false)
    console.log('Owned window consent, stall, revocation, reopen and stop passed')
  } finally {
    await app.close()
    await rm(directory, {recursive:true, force:true, maxRetries:5})
  }
}
check().catch(error => { console.error(error); process.exitCode = 1 })
