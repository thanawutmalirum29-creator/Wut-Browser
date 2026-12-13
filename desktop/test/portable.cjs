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

async function launchPortable(executable, directory) {
  const child = spawn(executable, ['--user-data-dir=' + directory,
    '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0'], {stdio:'ignore'})
  let browser, page, ended
  const exit = new Promise(resolve => {
    child.once('exit', code => { ended = true; resolve(code) })
    child.once('error', error => { ended = error; resolve(-1) })
  })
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
  async function close() {
    await page?.close().catch(() => {})
    await browser?.close().catch(() => {})
    const code = await Promise.race([exit, delay(15000, 'timeout', {ref:false})])
    if (code === 'timeout') child.kill()
    assert.equal(code, 0, 'Portable did not exit cleanly')
  }
  try {
    const endpoint = await wait(async () => {
      const text = await readFile(join(directory, 'DevToolsActivePort'), 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error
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
    await close().catch(() => {})
    throw error
  }
}
module.exports = {launchPortable}
