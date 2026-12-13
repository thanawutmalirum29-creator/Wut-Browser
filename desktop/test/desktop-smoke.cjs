'use strict'
// Loopback only. Exercise the real shell, native Chromium views and persistent
// partitions in a temporary application directory on both desktop runners.
const { _electron } = require('playwright-core')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const {createServer} = require('node:http')
const {once} = require('node:events')
const os = require('node:os')
const path = require('node:path')

const fixture = `<!doctype html><title>Owned site</title><input id="target">
<script>
window.documentId = crypto.randomUUID()
window.seed = async value => {
  document.cookie = 'user=' + value + '; Max-Age=600; Path=/'
  localStorage.user = sessionStorage.user = value
  await (await caches.open('account')).put('/user', new Response(value))
  await new Promise((resolve, reject) => {
    const db = indexedDB.open(value)
    db.onsuccess = () => { db.result.close(); resolve() }
    db.onerror = reject
  })
  await navigator.serviceWorker.register('/worker.js')
  await navigator.serviceWorker.ready
}
window.report = async () => [
  document.cookie, localStorage.user, sessionStorage.user,
  (await indexedDB.databases()).map(db => db.name),
  await (await caches.match('/user'))?.text(),
  (await navigator.serviceWorker.getRegistrations()).length,
  typeof window.wutDesktop, typeof window.require
]
</script>`
const exec = (app, index, code) => app.evaluate(({BrowserWindow}, [index, code]) =>
  BrowserWindow.getAllWindows()[0].contentView.children[index].webContents.executeJavaScript(code), [index, code])
async function launch(executable, directory) {
  const app = await _electron.launch({
    executablePath:executable || require('electron'),
    args:[...(executable ? [] : [path.join(__dirname, '..')]), '--user-data-dir=' + directory],
    chromiumSandbox:true, timeout:90000
  })
  try {
    assert.equal(await app.evaluate(({app}) => app.getPath('userData')), directory)
    const page = await app.firstWindow()
    page.setDefaultTimeout(20000)
    await page.waitForSelector('#compute-source')
    assert.equal(await page.evaluate(() => location.href), 'wut://app/')
    assert.equal(await page.evaluate(async () => (await wutDesktop.hostStatus()).enabled), false)
    return {app, page}
  } catch (error) { await app.close(); throw error }
}
async function smoke(executable, {quick = false, launcher = launch} = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wut-browser-smoke-'))
  const server = createServer((req, res) => {
    const worker = req.url === '/worker.js'
    res.setHeader('Content-Type', worker ? 'text/javascript' : 'text/html')
    res.end(worker ? 'self.addEventListener("install", () => self.skipWaiting())' : fixture)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/'
  let running
  try {
    running = await launcher(executable, directory)
    const {app,page} = running
    const read = running.read ?? ((index, code) => exec(app, index, code))
    for (const count of [1, 2]) {
      if (count === 2) await page.click('#new-tab')
      await page.selectOption('#compute-source','local')
      await page.fill('#address', url)
      await page.press('#address','Enter')
      await page.waitForFunction(count => document.querySelectorAll('.pane[data-status=online]').length === count, count)
      await running.track?.(url)
    }
    const rows = await page.evaluate(() => wutDesktop.load())
    assert.equal(rows.length, 2)
    assert.notEqual(rows[0].id, rows[1].id)
    assert.notEqual(rows[0].profileId, rows[1].profileId)
    assert.notEqual(rows[0].sessionId, rows[1].sessionId)
    await read(0, 'seed("one")')
    const full = ['user=one','one','one',['one'],'one',1,'undefined','undefined']
    assert.deepEqual(await read(0, 'report()'), full)
    assert.deepEqual(await read(1, 'report()'), ['',undefined,undefined,[],undefined,0,'undefined','undefined'])
    if (!quick) {
      const documentId = await exec(app, 0, 'documentId')
      await page.locator('#pane-tabs button').nth(2).click()
      await page.locator('#pane-tabs button').nth(1).click()
      assert.equal(await exec(app, 0, 'documentId'), documentId)
      // A script on a visited site cannot invoke the shell or display a
      // keyboard by simulating a click. Only a genuine activation can.
      assert.equal(await exec(app, 0, 'target.focus(); target.click(); typeof window.WutEditor'), 'undefined')
      assert.equal(await exec(app, 0, 'target.inputMode'), 'none')
      assert.equal(await page.locator('wut-keyboard:visible').count(), 0)
      // The shell schedules native layout in requestAnimationFrame after a
      // tab switch. A DOM click alone does not mean the first view is visible.
      await app.evaluate(async ({BrowserWindow}) => {
        const win = BrowserWindow.getAllWindows()[0]
        const [view, other] = win.contentView.children
        const wc = view.webContents
        const deadline = Date.now() + 10000
        let point
        while (Date.now() < deadline) {
          if (!win.isFocused()) win.focus()
          if (view.getVisible() && !other.getVisible() && view.getBounds().width && view.getBounds().height) {
            if (!wc.isFocused()) wc.focus()
            point = await wc.executeJavaScript(`(() => {
              const {left, top, width, height} = target.getBoundingClientRect()
              const x = Math.floor(left + width / 2), y = Math.floor(top + height / 2)
              return document.hasFocus() && document.elementFromPoint(x,y) === target ? {x,y} : null
            })()`)
            if (point && wc.isFocused() && view.getVisible() && !other.getVisible()) break
          }
          point = null
          await new Promise(resolve => setTimeout(resolve, 25))
        }
        if (!point) throw Error('No focused input in the active view: ' + JSON.stringify({
          visible:view.getVisible(), other:other.getVisible(), focused:wc.isFocused(), window:win.isFocused()
        }))
        for (const type of ['mouseDown','mouseUp']) wc.sendInputEvent({type,...point,button:'left',clickCount:1})
      })
      await page.waitForSelector('wut-keyboard:not([hidden])')
      await page.locator('wut-keyboard button[aria-label="Space"]').click()
      assert.equal(await exec(app, 0, 'target.value'), ' ')
      await page.locator('wut-keyboard button[aria-label="Hide"]').click()
      await exec(app, 0, 'target.select()')
      assert.deepEqual(await page.evaluate(id => wutDesktop.control(id, {op:'insert',text:'ไทย Wut'}), rows[0].id), {ok:true})
      assert.equal(await exec(app, 0, 'target.value'), 'ไทย Wut')
      await exec(app, 0, 'target.select()')
      assert.deepEqual(await page.evaluate(id => wutDesktop.control(id, {op:'copy'}), rows[0].id), {ok:true,text:'ไทย Wut'})
      await page.fill('#address', url + 'next')
      await page.press('#address','Enter')
      await page.waitForFunction(url => document.querySelector('.pane:not([hidden])')?.dataset.url === url, url+'next')
      await page.click('[data-page=back]')
      await page.waitForFunction(url => document.querySelector('.pane:not([hidden])')?.dataset.url === url, url)
      await page.click('[data-page=forward]')
      await page.waitForFunction(url => document.querySelector('.pane:not([hidden])')?.dataset.url === url, url+'next')
      // Navigation commits before did-finish-load. Observe the actual pane
      // before inducing a crash so a fast restart cannot hide the transition.
      await page.waitForFunction(([id, url]) => {
        const pane = document.querySelector('.pane[data-tab-id="' + id + '"]')
        return pane?.dataset.url === url && pane.dataset.status === 'online'
      }, [rows[0].id, url + 'next'])
      const beforeCrash = await exec(app, 0, 'documentId')
      const other = await exec(app, 1, 'documentId')
      await page.evaluate(id => {
        const pane = document.querySelector('.pane[data-tab-id="' + id + '"]')
        const states = window.recoveryStates = []
        const observer = new MutationObserver(records => {
          // oldValue also covers multiple transitions within one frame.
          states.push(...records.map(record => record.oldValue), pane.dataset.status)
          if (states.includes('recovering') && pane.dataset.status === 'online') observer.disconnect()
        })
        observer.observe(pane, {attributes:true, attributeFilter:['data-status'], attributeOldValue:true})
      }, rows[0].id)
      await app.evaluate(({BrowserWindow, app, webContents}, target) => {
        const wc = BrowserWindow.getAllWindows()[0].contentView.children[0].webContents
        const pid = wc.getOSProcessId()
        if (wc.getURL() !== target || !Number.isInteger(pid) || pid <= 1 || pid === process.pid ||
            !app.getAppMetrics().some(item => item.type === 'Tab' && item.pid === pid) ||
            webContents.getAllWebContents().some(other => other.id !== wc.id && other.getOSProcessId() === pid)) {
          throw Error('Expected a dedicated renderer for the owned test tab')
        }
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('No render-process-gone event for owned tab')), 12000)
          wc.once('render-process-gone', () => {
            clearTimeout(timer)
            resolve()
          })
          // Simulate abrupt process loss on Linux without waiting for a
          // system crash reporter to handle a deliberate renderer fault.
          if (process.platform === 'linux') process.kill(pid, 'SIGKILL')
          else wc.forcefullyCrashRenderer()
        })
      }, url + 'next')
      await page.waitForFunction(() => window.recoveryStates.includes('recovering') &&
        document.querySelectorAll('.pane[data-status=online]').length === 2).catch(async error => {
        throw Error('Renderer state transitions ' + JSON.stringify(await page.evaluate(() => window.recoveryStates)),
          {cause:error})
      })
      assert.notEqual(await exec(app, 0, 'documentId'), beforeCrash)
      assert.equal(await exec(app, 1, 'documentId'), other)
      assert.equal(await exec(app, 0, 'localStorage.user'), 'one')
      await app.close()
      running = await launch(executable, directory)
      await running.page.waitForFunction(() => document.querySelectorAll('.pane[data-status=online]').length === 2)
      const restored = await running.page.evaluate(() => wutDesktop.load())
      const identities = list => list.map(t => [t.id,t.profileId,t.sessionId])
      assert.deepEqual(identities(restored), identities(rows))
      assert.equal(restored[0].url, url+'next')
      assert.equal(await exec(running.app, 0, 'localStorage.user'), 'one')
      assert.equal(await exec(running.app, 1, 'localStorage.user'), undefined)
    }
    await running.page.evaluate(id => wutDesktop.close(id), rows[0].id)
    assert.equal((await running.page.evaluate(() => wutDesktop.load()))[0].id, rows[1].id)
    console.log(JSON.stringify({status:'passed', executable:executable && path.basename(executable),
      platform:process.platform, scope:quick?'installer-launch-and-isolation':'isolation-navigation-recovery-and-reopen',
      versions:running.versions ?? await running.app.evaluate(() => ({electron:process.versions.electron, chrome:process.versions.chrome}))}))
  } finally {
    try {
      if (running?.close) await running.close()
      else if (running) await running.app.close()
    } finally {
      server.close()
      await fs.rm(directory, {recursive:true, force:true, maxRetries:10})
    }
  }
}
module.exports = {smoke, launch}
if (require.main === module) smoke(process.env.WUT_DESKTOP_EXE).catch(error => { console.error(error); process.exitCode = 1 })
