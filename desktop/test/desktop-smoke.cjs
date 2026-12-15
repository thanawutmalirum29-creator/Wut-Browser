'use strict'
// Loopback only. Exercise the real shell, native Chromium views and persistent
// partitions in a temporary application directory on both desktop runners.
const { _electron } = require('playwright-core')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const {createServer} = require('node:http')
const {once} = require('node:events')
const {closeApp, cleanupSmoke} = require('./close-app.cjs')
const os = require('node:os')
const path = require('node:path')

const fixture = `<!doctype html><title>Owned site</title><meta name="wut-local-performance" content="1"><input id="target" style="position:fixed;bottom:8px">
<script>
window.documentId = crypto.randomUUID()
window.addEventListener('message', event => {
  if (event.source !== window || event.origin !== location.origin) return
  const hint = JSON.parse(event.data)
  if (hint.type === 'wut-local-performance') window.qualityHint = hint
})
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
  BrowserWindow.getAllWindows()[0].contentView.children[index].children[0].webContents.executeJavaScript(code), [index, code])
async function launch(executable, directory) {
  const app = await _electron.launch({
    executablePath:executable || require('electron'),
    args:[...(executable ? [] : [path.join(__dirname, '..')]), '--user-data-dir=' + directory],
    chromiumSandbox:true, timeout:90000
  })
  const close = () => process.platform === 'win32' && executable
    ? closeApp(app.process(), () => app.close(), 'Installed Electron')
    : app.close()
  try {
    assert.equal(await app.evaluate(({app}) => app.getPath('userData')), directory)
    const page = await app.firstWindow()
    page.setDefaultTimeout(20000)
    await page.waitForSelector('#compute-source')
    assert.equal(await page.evaluate(() => location.href), 'wut://app/')
    const version = await app.evaluate(({app}) => app.getVersion())
    assert.equal(await page.locator('.top-actions .version').textContent(), version + ' · Desktop')
    assert.equal(await page.evaluate(async () => (await wutDesktop.hostStatus()).enabled), false)
    return {app, page, close}
  } catch (error) {
    await cleanupSmoke(error, close)
  }
}
async function smoke(executable, {quick = false, launcher = launch} = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wut-browser-smoke-'))
  const requested = []
  const server = createServer((req, res) => {
    if (req.url.startsWith('/sample-')) {
      requested.push([req.url, req.headers['save-data']])
      res.setHeader('Content-Type','image/svg+xml')
      // This owned server selects the representation before transfer.
      return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1">' +
        (req.headers['save-data'] === 'on' ? '' : ' '.repeat(4096)) + '</svg>')
    }
    const worker = req.url === '/worker.js'
    res.setHeader('Content-Type', worker ? 'text/javascript' : 'text/html')
    // A non-participating navigation must not inherit the first document's opt-in.
    const page = req.url === '/next' ? fixture.replace('<meta name="wut-local-performance" content="1">', '') : fixture
    res.end(worker ? 'self.addEventListener("install", () => self.skipWaiting())' : page)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/'
  let running, failure, proof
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
      await page.click('[data-nav=settings]')
      await page.click('#desktop-quality summary')
      await page.selectOption('#quality-tab', rows[0].id)
      await page.selectOption('#local-preset', 'ultra')
      await page.check('#local-data')
      await page.check('#local-mute')
      await page.waitForFunction(async id => (await wutDesktop.quality(id)).tab?.muteBackground, rows[0].id)
      assert.equal(await app.evaluate(({BrowserWindow}) =>
        BrowserWindow.getAllWindows()[0].contentView.children[0].children[0].webContents.isAudioMuted()), true)
      await page.click('[data-nav=workspace]')
      await page.waitForFunction(() => document.querySelector('.pane:not([hidden])')?.dataset.status === 'online')
      const hint = await exec(app, 0, `new Promise((resolve, reject) => {
        if (window.qualityHint?.saveData) return resolve(window.qualityHint)
        const until = setTimeout(() => reject(Error('No quality hint received')), 5000)
        window.addEventListener('message', () => {
          if (window.qualityHint?.saveData) { clearTimeout(until); resolve(window.qualityHint) }
        })
      })`)
      assert.deepEqual(hint, {type:'wut-local-performance', schema:1, height:144, fps:5, reduceEffects:true, saveData:true})
      assert.equal(await exec(app, 1, 'window.qualityHint'), undefined)
      const mediaBytes = []
      for (const index of [0, 1]) {
        await exec(app, index, `new Promise((resolve, reject) => {
          const image = new Image()
          image.onload = () => resolve(true)
          image.onerror = reject
          image.src = '/sample-${index}'
        })`)
        mediaBytes.push(await exec(app, index, `performance.getEntriesByName(location.origin + '/sample-${index}')[0].encodedBodySize`))
      }
      assert.ok(mediaBytes[0] > 0 && mediaBytes[1] - mediaBytes[0] === 4096)
      console.log('Loopback image body bytes with and without Save-Data', mediaBytes)
      await exec(app, 0, "fetch('/sample-api').then(r => r.text()).then(s => s.length)")
      assert.deepEqual(requested, [['/sample-0','on'],['/sample-1',undefined],['/sample-api',undefined]])
      assert.equal(await exec(app, 0, 'documentId'), documentId)
      // A script on a visited site cannot invoke the shell or display a
      // keyboard. Native fields retain hardware/IME input by default.
      assert.equal(await exec(app, 0, 'target.focus(); target.click(); typeof window.WutEditor'), 'undefined')
      assert.equal(await exec(app, 0, 'target.inputMode'), '')
      assert.equal(await page.locator('wut-keyboard:visible').count(), 0)
      // The shell schedules native layout in requestAnimationFrame after a
      // tab switch. A DOM click alone does not mean the first view is visible.
      const viewport = await app.evaluate(async ({BrowserWindow}) => {
        const win = BrowserWindow.getAllWindows()[0]
        const [view, other] = win.contentView.children.map(frame => frame.children[0])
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
        const size = await wc.executeJavaScript('[innerWidth, innerHeight, target.getBoundingClientRect().top]')
        for (const type of ['mouseDown','mouseUp']) wc.sendInputEvent({type,...point,button:'left',clickCount:1})
        return size
      })
      await page.waitForFunction(() => document.querySelector('.pane:not([hidden])')?.dataset.keyboardKind === 'text')
      assert.equal(await page.locator('wut-keyboard:visible').count(), 0)
      assert.equal(await exec(app, 0, 'target.inputMode'), '')
      await page.locator('.pane:not([hidden]) [data-keys]').click()
      await page.waitForSelector('wut-keyboard:not([hidden])')
      await page.locator('wut-keyboard button[aria-label="Space"]').click()
      assert.equal(await exec(app, 0, 'target.value'), ' ')
      await page.waitForFunction(() => document.querySelector('wut-keyboard').shadowRoot.querySelector('.preview').textContent === ' ')
      assert.deepEqual(await exec(app, 0, '[innerWidth, innerHeight, target.getBoundingClientRect().top]'), viewport)
      assert.ok(await app.evaluate(({BrowserWindow}) => {
        const frame = BrowserWindow.getAllWindows()[0].contentView.children[0]
        return frame.getBounds().height < frame.children[0].getBounds().height
      }), 'keyboard clips the parent without resizing the site')
      await page.locator('wut-keyboard button[aria-label="Hide"]').click()
      await exec(app, 0, 'target.select()')
      assert.deepEqual(await page.evaluate(id => wutDesktop.control(id, {op:'insert',text:'ไทย Wut'}), rows[0].id), {ok:true})
      assert.equal(await exec(app, 0, 'target.value'), 'ไทย Wut')
      await exec(app, 0, 'target.select()')
      assert.deepEqual(await page.evaluate(id => wutDesktop.control(id, {op:'copy'}), rows[0].id), {ok:true,text:'ไทย Wut'})
      const normalBounds = await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].getBounds())
      await page.click('#floating-screen')
      await page.waitForSelector('body.floating-tabs')
      assert.equal(await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].isFullScreen()), true)
      const tapBall = async expected => {
        await app.evaluate(async ({BrowserWindow}, number) => {
          const win = BrowserWindow.getAllWindows()[0]
          const until = Date.now() + 8000
          // Electron 45 omits additionalArguments from getLastWebPreferences().
          // Only inspect the shell's direct about:blank controls, never a game.
          let ball
          while (Date.now() < until) {
            for (const view of win.contentView.children) {
              const wc = view.webContents
              if (!view.getVisible() || wc?.getURL() !== 'about:blank' || wc.isLoading()) continue
              const label = await wc.executeJavaScript('document.querySelector(\'body[role="button"][aria-label="Next tab"]\')?.textContent')
              if (label == null) continue
              ball = view
              if (label === String(number)) {
                for (const type of ['mouseDown','mouseUp']) wc.sendInputEvent({type,x:20,y:20,button:'left',clickCount:1})
                return
              }
            }
            await new Promise(resolve => setTimeout(resolve, 40))
          }
          throw Error('Floating control missing ' + JSON.stringify([number, win.contentView.children.length,
            ball?.getBounds(), ball?.getVisible()]))
        }, expected)
      }
      await tapBall(1)
      await page.waitForFunction(id => document.querySelector('.pane:not([hidden])').dataset.tabId === id, rows[1].id)
      await tapBall(2)
      await page.waitForFunction(id => document.querySelector('.pane:not([hidden])').dataset.tabId === id, rows[0].id)
      await app.evaluate(({BrowserWindow}) => {
        const wc = BrowserWindow.getAllWindows()[0].contentView.children[0].children[0].webContents
        wc.focus()
        for (const type of ['keyDown','keyUp']) wc.sendInputEvent({type, keyCode:'Escape'})
      })
      await page.waitForSelector('body:not(.floating-tabs)')
      assert.deepEqual(await app.evaluate(({BrowserWindow}) => {
        const win = BrowserWindow.getAllWindows()[0]
        return {fullscreen:win.isFullScreen(), bounds:win.getBounds()}
      }), {fullscreen:false, bounds:normalBounds})
      assert.equal(await exec(app, 0, 'documentId'), documentId)
      // Losing keyUp while switching out of fullscreen must not suppress
      // the next physical press. Keep held repeats consumed in both states.
      for (const entering of [true, false]) {
        await app.evaluate(({BrowserWindow}) => {
          const wc = BrowserWindow.getAllWindows()[0].contentView.children[0].children[0].webContents
          wc.focus()
          for (const isAutoRepeat of [false, true]) {
            let handled = false
            wc.emit('before-input-event', {preventDefault() { handled = true }}, {type:'keyDown', key:'F11', isAutoRepeat})
            if (!handled) throw Error('F11 leaked to the focused game')
          }
        })
        await page.waitForFunction(async expected => (await wutDesktop.fullscreen('get')).window === expected, entering)
      }
      assert.equal(await exec(app, 0, 'documentId'), documentId)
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
        const wc = BrowserWindow.getAllWindows()[0].contentView.children[0].children[0].webContents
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
      const quality = await running.page.evaluate(id => wutDesktop.quality(id), rows[0].id)
      assert.equal(quality.tab?.saveData, true)
      assert.equal(quality.tab?.preset, 'ultra')
      assert.equal(quality.optedIn, false)
      assert.equal(await exec(running.app, 0, 'window.qualityHint'), undefined)
      const reopened = running.page
      await reopened.click('[data-nav=settings]')
      await reopened.locator('#desktop-quality').evaluate(panel => { panel.open = true })
      await reopened.selectOption('#quality-tab', rows[0].id)
      await reopened.click('#local-original')
      await reopened.waitForFunction(async id => {
        const q = await wutDesktop.quality(id)
        return q.tab?.preset === 'original' && !q.tab.saveData && !q.tab.muteBackground
      }, rows[0].id)
      await reopened.click('#local-inherit')
      await reopened.waitForFunction(async id => !(await wutDesktop.quality(id)).tab, rows[0].id)
      assert.equal(await exec(running.app, 0, 'localStorage.user'), 'one')
      assert.equal(await exec(running.app, 1, 'localStorage.user'), undefined)
    }
    await running.page.evaluate(id => wutDesktop.close(id), rows[0].id)
    assert.equal((await running.page.evaluate(() => wutDesktop.load()))[0].id, rows[1].id)
    proof = {status:'passed', executable:executable && path.basename(executable),
      platform:process.platform, scope:quick?'installer-launch-and-isolation':'isolation-navigation-recovery-and-reopen',
      versions:running.versions ?? await running.app.evaluate(() => ({electron:process.versions.electron, chrome:process.versions.chrome}))}
  } catch (error) {
    failure = error
  }
  await cleanupSmoke(failure, () => running?.close(), async () => {
    server.close()
    await fs.rm(directory, {recursive:true, force:true, maxRetries:10})
  })
  console.log(JSON.stringify(proof))
}
module.exports = {smoke, launch}
if (require.main === module) smoke(process.env.WUT_DESKTOP_EXE).catch(error => { console.error(error); process.exitCode = 1 })
