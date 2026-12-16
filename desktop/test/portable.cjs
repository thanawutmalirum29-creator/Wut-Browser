'use strict'
// The NSIS portable wrapper does not forward Electron's stderr to Playwright.
// Launch the real wrapper and attach only to the browser endpoint recorded
// in this run's private profile. Neither the package nor its main process
// needs a test bridge or Node debugging.
const {spawn} = require('node:child_process')
const {readFile} = require('node:fs/promises')
const {join} = require('node:path')
const {setTimeout:delay} = require('node:timers/promises')
const assert = require('node:assert/strict')
const {chromium} = require('playwright-core')
const {closeApp, cleanupSmoke} = require('./close-app.cjs')

async function launchPortable(executable, directory, nativeClose = false) {
  const child = spawn(executable, ['--user-data-dir=' + directory,
    '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0'], {stdio:'ignore'})
  let browser, page, ended
  child.once('exit', () => { ended = true })
  child.once('error', error => { ended = error })
  async function wait(read, name, timeout) {
    const deadline = Date.now() + timeout
    do {
      if (ended) throw Error('Portable exited before ' + name, {cause:ended})
      const value = await read()
      if (value) return value
      await delay(100)
    } while (Date.now() < deadline)
    throw Error('Timed out waiting for portable ' + name)
  }
  function close() {
    return closeApp(child, async () => {
      // Closing the CDP connection alone only detaches Playwright.
      try {
        if (!nativeClose || !page) return await page?.close()
        // Close the native window, not a CDP target with attached tab views.
        // Only address the browser process reported by this disposable profile.
        const session = await browser.newBrowserCDPSession()
        const {processInfo} = await session.send('SystemInfo.getProcessInfo')
        const pid = processInfo.find(p => p.type === 'browser')?.id
        assert.ok(Number.isSafeInteger(pid) && pid > 1)
        await session.detach()
        await browser.close()
        console.log('Detached from the test shell before requesting a native close')
        const powershell = [
          '$ErrorActionPreference = "Stop"',
          '$app = Get-Process -Id ' + pid,
          'if (!$app.CloseMainWindow()) { throw "Cannot close the test window" }'
        ].join('\n')
        await require('node:util').promisify(require('node:child_process').execFile)(
          'pwsh.exe', ['-NonInteractive', '-NoProfile', '-Command', powershell], {timeout:45000})
        console.log('Windows accepted the native close request')
      } finally { await browser?.close() }
    }, 'Portable wrapper', nativeClose ? 90000 : 15000)
  }
  try {
    const endpoint = await wait(async () => {
      const text = await readFile(join(directory, 'DevToolsActivePort'), 'utf8').catch(error => {
        if (!['ENOENT','EBUSY','EPERM'].includes(error.code)) throw error
        return ''
      })
      const [port, path] = text.trim().split(/\r?\n/)
      if (/^\d{1,5}$/.test(port) && /^\/devtools\/browser\/[a-f0-9-]{36}$/i.test(path)) {
        return 'ws://127.0.0.1:' + port + path
      }
    }, 'profile endpoint', 90000)
    browser = await chromium.connectOverCDP(endpoint, {timeout:15000})
    const pages = () => browser.contexts().flatMap(context => context.pages())
    page = await wait(() => pages().find(p => p.url() === 'wut://app/'), 'shell', 20000)
    page.setDefaultTimeout(20000)
    await page.waitForSelector('#compute-source')
    assert.equal(await page.evaluate(async () => (await wutDesktop.hostStatus()).enabled), false)
    const ua = await page.evaluate(() => navigator.userAgent)
    const versions = {electron:/Electron\/([\d.]+)/.exec(ua)?.[1], chrome:/Chrome\/([\d.]+)/.exec(ua)?.[1]}
    assert.equal(versions.electron, require('../package.json').devDependencies.electron)
    assert.ok(versions.chrome)
    const views = []
    return {
      page, versions, close,
      async track(url) {
        views.push(await wait(() => pages().find(p => p.url() === url && !views.includes(p)), 'tab', 20000))
      },
      read: (index, expression) => views[index].evaluate(expression)
    }
  } catch (error) {
    await cleanupSmoke(error, close)
  }
}
module.exports = {launchPortable}
