'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {randomUUID} = require('node:crypto')

const uuid = id => typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)
const validLauncher = id => id === 'main' || uuid(id)
function site(value) {
  if (typeof value !== 'string' || value.length > 8192) throw Error('Invalid address')
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw Error('Web address required')
  return url.href
}

// Store only identifiers and the last committed location. Chromium exclusively
// manages the cookies, history and other site data of each permanent partition.
class TabStore {
  constructor(directory) {
    this.file = path.join(directory, 'desktop-tabs.json')
    this.rows = new Map()
    if (!fs.existsSync(this.file)) return
    const data = JSON.parse(fs.readFileSync(this.file, 'utf8'))
    if (data.version !== 1 || !Array.isArray(data.tabs)) throw Error('Unsupported tab store')
    const profiles = new Set()
    const sessions = new Set()
    let migrated = false
    for (const {id, profileId, launcherId, url, title, sessionId} of data.tabs) {
      if (!uuid(id) || !uuid(profileId) || !validLauncher(launcherId) || profiles.has(profileId) ||
          this.rows.has(id) || typeof title !== 'string') throw Error('Invalid saved tab mapping')
      // Earlier 0.1.7 checkouts persisted just the partition and tab ID.
      // Keep their partition and assign the session once, after validating every row.
      const session = sessionId === undefined ? randomUUID() : sessionId
      if (!uuid(session) || sessions.has(session)) throw Error('Invalid saved session mapping')
      if (sessionId === undefined) migrated = true
      profiles.add(profileId)
      sessions.add(session)
      this.rows.set(id, {id, profileId, sessionId:session, launcherId, url:site(url), title:title.slice(0,160)})
    }
    if (migrated) this.save()
  }
  create(id, url, launcherId = 'main') {
    if (!uuid(id) || !validLauncher(launcherId) || this.rows.has(id)) throw Error('Invalid or existing tab')
    const row = {id, profileId:randomUUID(), sessionId:randomUUID(), launcherId, url:site(url), title:new URL(url).hostname}
    this.rows.set(id, row)
    try { this.save() }
    catch (error) { this.rows.delete(id); throw error }
    return row
  }
  save() {
    const temp = this.file + '.tmp'
    fs.writeFileSync(temp, JSON.stringify({version:1, tabs:[...this.rows.values()]}), {mode:0o600, flush:true})
    fs.renameSync(temp, this.file)
  }
}

function applyBounds(view, box, window) {
  if (box === null) return view.setVisible(false)
  if (!['x','y','width','height'].every(k => Number.isFinite(box[k]))) throw Error('Invalid bounds')
  const zoom = window.webContents.getZoomFactor()
  const {width, height} = window.getContentBounds()
  const x = Math.max(0, Math.round(box.x * zoom))
  const y = Math.max(0, Math.round(box.y * zoom))
  const w = Math.min(width - x, Math.round(box.width * zoom))
  const h = Math.min(height - y, Math.round(box.height * zoom))
  if (w <= 0 || h <= 0) return view.setVisible(false)
  view.setBounds({x, y, width:w, height:h})
  view.setVisible(true)
}

// Read selected text only on an explicit keyboard action, without writing to
// the system clipboard or evaluating a script supplied by a renderer.
const selection = `(() => {
  let el = document.activeElement
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
  if (el?.type === 'password') return ''
  const text = el?.selectionStart == null ? getSelection().toString()
    : el.value.substring(el.selectionStart, el.selectionEnd)
  return text.length <= 32768 ? text : ''
})()`
async function control(wc, cmd) {
  const failed = {ok:false}
  if (cmd?.op === 'insert' && typeof cmd.text === 'string' && cmd.text.length <= 32768) {
    await wc.insertText(cmd.text)
  } else if (cmd?.op === 'copy' || cmd?.op === 'cut') {
    const text = await wc.executeJavaScriptInIsolatedWorld(1004, [{code:selection}])
    if (!text || (cmd.op === 'cut' && cmd.text !== text)) return failed
    if (cmd.op === 'copy') return {ok:true, text}
    wc.delete()
  } else if (cmd?.op === 'all') {
    wc.selectAll()
  } else if (cmd?.op === 'key' && typeof cmd.key === 'string' &&
      /^(?:Arrow(?:Left|Up|Down|Right)|Tab|Escape|Enter|Backspace|[a-zA-Z0-9])$/.test(cmd.key)) {
    const modifiers = ['shift', 'ctrl', 'alt'].filter(key => cmd[key] === true)
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({type, keyCode:cmd.key, modifiers})
  } else return failed
  return {ok:true}
}

function createTabs(window, directory) {
  const { WebContentsView, session } = require('electron')
  const store = new TabStore(directory)
  const live = new Map()
  function state(tab) {
    const history = tab.view.webContents.navigationHistory
    return {...tab.row, status:tab.status, canGoBack:history.canGoBack(), canGoForward:history.canGoForward()}
  }
  function notify(tab, status) {
    if (!live.has(tab.row.id) || window.isDestroyed()) return
    if (status) tab.status = status
    window.webContents.send('wut:state', state(tab))
  }
  function materialize(row) {
    if (live.has(row.id)) return live.get(row.id)
    const storage = session.fromPartition('persist:wut-tab-' + row.profileId)
    storage.setPermissionCheckHandler(() => false)
    storage.setPermissionRequestHandler((_wc, _permission, done) => done(false))
    // Share the editor's inputmode handling with Android. Both preloads run
    // in the sandboxed isolated world. The visited site gets no bridge.
    storage.registerPreloadScript({type:'frame', filePath:path.join(__dirname, 'app-ui/network/editor.js')})
    storage.on('will-download', event => event.preventDefault())
    storage.webRequest.onBeforeRequest((details, done) => {
      const protocol = new URL(details.url).protocol
      done({cancel: details.resourceType === 'mainFrame' ? !['http:', 'https:'].includes(protocol)
        : !['https:', 'http:', 'wss:', 'ws:', 'blob:', 'data:', 'about:'].includes(protocol)})
    })
    const view = new WebContentsView({webPreferences:{
      sandbox:true, contextIsolation:true, nodeIntegration:false, webSecurity:true,
      session:storage, navigateOnDragDrop:false, disableDialogs:true,
      preload:path.join(__dirname, 'local-preload.cjs')
    }})
    const wc = view.webContents
    const tab = {row, view, status:'loading', failures:0}
    live.set(row.id, tab)
    view.setVisible(false)
    window.contentView.addChildView(view)
    wc.ipc.on('wut:field', (event, kind) => {
      if (event.senderFrame !== wc.mainFrame || !view.getVisible() || live.get(row.id) !== tab ||
          !['', 'number', 'text', 'password', 'pin'].includes(kind) || window.isDestroyed()) return
      window.webContents.send('wut:keyboard', row.id, kind)
    })
    wc.setWindowOpenHandler(() => ({action:'deny'}))
    function restrict(event, value) {
      try { site(value) } catch { event.preventDefault() }
    }
    wc.on('will-navigate', restrict)
    wc.on('will-redirect', (event, url, _inPlace, main) => { if (main) restrict(event, url) })
    wc.on('will-prevent-unload', event => event.preventDefault())
    function update() {
      if (live.get(row.id) !== tab) return
      let url
      try { url = site(wc.getURL()) } catch { return }
      const title = (wc.getTitle() || new URL(url).hostname).slice(0,160)
      if (row.url === url && row.title === title) return
      Object.assign(row, {url, title})
      store.save()
      notify(tab)
    }
    wc.on('did-navigate', update)
    wc.on('did-navigate-in-page', update)
    wc.on('page-title-updated', update)
    wc.on('did-start-loading', () => notify(tab, 'loading'))
    wc.on('did-finish-load', () => {
      update()
      notify(tab, 'online')
      clearTimeout(tab.stable)
      tab.stable = setTimeout(() => { tab.failures = 0 }, 60000)
    })
    wc.on('did-fail-load', (_event, code, _message, _url, main) => {
      if (main && code !== -3) notify(tab, 'unreachable')
    })
    wc.on('unresponsive', () => {
      if (tab.hung) return
      notify(tab, 'recovering')
      tab.hung = setTimeout(() => wc.forcefullyCrashRenderer(), 15000)
    })
    wc.on('responsive', () => {
      if (!tab.hung) return
      clearTimeout(tab.hung)
      tab.hung = null
      notify(tab, 'online')
    })
    wc.on('render-process-gone', () => {
      stopTimers(tab)
      if (live.get(row.id) !== tab) return
      if (++tab.failures > 5) return notify(tab, 'unreachable')
      notify(tab, 'recovering')
      tab.retry = setTimeout(() => open(tab, row.url), 1000 * 2 ** (tab.failures - 1))
    })
    open(tab, row.url)
    return tab
  }
  function stopTimers(tab) {
    clearTimeout(tab.stable)
    clearTimeout(tab.retry)
    clearTimeout(tab.hung)
    tab.hung = null
  }
  function open(tab, url) {
    clearTimeout(tab.retry)
    tab.view.webContents.loadURL(site(url)).catch(error => {
      if (error.code !== 'ERR_ABORTED') notify(tab, 'unreachable')
    })
  }
  function get(id) {
    const row = store.rows.get(id)
    if (!row) throw Error('Unknown tab')
    return materialize(row)
  }
  function detach(id) {
    const tab = live.get(id)
    if (!tab) return
    live.delete(id)
    stopTimers(tab)
    window.contentView.removeChildView(tab.view)
    const wc = tab.view.webContents
    wc.session.flushStorageData()
    wc.close({waitForBeforeUnload:false})
  }
  window.on('close', () => {
    for (const id of live.keys()) detach(id)
  })
  window.webContents.on('did-start-navigation', (_event, _url, _inPlace, main) => {
    if (main) for (const tab of live.values()) tab.view.setVisible(false)
  })
  return {
    load:() => [...store.rows.values()].map(row => state(materialize(row))),
    create:(id, url, launcherId) => state(materialize(store.create(id, url, launcherId))),
    navigate:(id, url) => open(get(id), url),
    bounds:(id, box) => applyBounds(get(id).view, box, window),
    back:id => get(id).view.webContents.navigationHistory.goBack(),
    forward:id => get(id).view.webContents.navigationHistory.goForward(),
    reload(id) {
      const tab = get(id)
      tab.failures = 0
      clearTimeout(tab.retry)
      tab.view.webContents.reload()
    },
    control:(id, cmd) => control(get(id).view.webContents, cmd),
    close(id) {
      const row = store.rows.get(id)
      if (!row) return
      store.rows.delete(id)
      try { store.save() } catch (error) { store.rows.set(id, row); throw error }
      detach(id)
    }
  }
}
module.exports = {createTabs, TabStore, site, applyBounds, uuid}
