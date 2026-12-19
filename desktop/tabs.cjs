'use strict'
const fs = require('node:fs')
const {blockedAdHost} = require('./host/ad-filter.cjs')
const path = require('node:path')
const {randomUUID} = require('node:crypto')
const {effective, manageQuality, preference} = require('./local-quality.cjs')

const uuid = id => typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)
const validInstance = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(value)
const validLauncher = id => id === 'main' || uuid(id)
function site(value) {
  if (typeof value !== 'string' || value.length > 8192) throw Error('Invalid address')
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw Error('Web address required')
  return url.href
}

// Store identifiers, local preferences and the last committed location. Chromium exclusively
// manages the cookies, history and other site data of each permanent partition.
class TabStore {
  constructor(directory) {
    this.file = path.join(directory, 'desktop-tabs.json')
    this.blockAds = true
    this.rows = new Map()
    this.instances = new Map()
    this.quality = new Map()
    const backup = this.file + '.backup'
    if (!fs.existsSync(this.file) && !fs.existsSync(backup)) return
    let data
    try { data = JSON.parse(fs.readFileSync(this.file, 'utf8')) }
    catch (error) {
      if (!fs.existsSync(backup) || !(error instanceof SyntaxError || error.code === 'ENOENT')) throw error
      data = JSON.parse(fs.readFileSync(backup, 'utf8'))
    }
    if (data.version !== 1 || !Array.isArray(data.tabs)) throw Error('Unsupported tab store')
    this.blockAds = data.blockAds !== false
    const profiles = new Set()
    const sessions = new Set()
    let migrated = false
    for (const [key, profile] of data.instances ?? []) {
      const [launcher, instance, extra] = typeof key === 'string' ? key.split('/') : []
      if (!uuid(profile) || !validLauncher(launcher) || !validInstance(instance) || extra !== undefined ||
          this.instances.has(key) || profiles.has(profile))
        throw Error('Invalid instance registry')
      this.instances.set(key, profile)
      profiles.add(profile)
    }
    const instanceProfiles = new Set(profiles)
    profiles.clear()
    for (const {id, profileId, launcherId, url, title, sessionId, instance} of data.tabs) {
      if (!uuid(id) || !uuid(profileId) || !validLauncher(launcherId) || profiles.has(profileId) ||
          this.rows.has(id) || typeof title !== 'string') throw Error('Invalid saved tab mapping')
      // Earlier 0.1.7 checkouts persisted just the partition and tab ID.
      // Keep their partition and assign the session once, after validating every row.
      const session = sessionId === undefined ? randomUUID() : sessionId
      if (!uuid(session) || sessions.has(session)) throw Error('Invalid saved session mapping')
      if (sessionId === undefined) migrated = true
      profiles.add(profileId)
      sessions.add(session)
      if (instance === undefined ? instanceProfiles.has(profileId)
        : !validInstance(instance) || this.instances.get(launcherId + '/' + instance) !== profileId)
        throw Error('Invalid instance binding')
      this.rows.set(id, {id, profileId, sessionId:session, launcherId, url:site(url), title:title.slice(0,160),
        ...(instance ? {instance} : {})})
    }
    if (Array.isArray(data.quality)) for (const entry of data.quality) {
      if (!Array.isArray(entry) || typeof entry[0] !== 'string') continue
      const [key, value] = entry
      if (key === 'defaults' || (key.startsWith('tab/') && this.rows.has(key.slice(4))) ||
          (key.startsWith('site/') && key.length <= 512 && validLauncher(key.split('/')[1]))) {
        try { this.quality.set(key, preference(value)) } catch { /* Ignore a corrupt preference, retain the tab. */ }
      }
    }
    if (migrated) this.save()
  }
  create(id, url, launcherId = 'main', instance) {
    if (!uuid(id) || !validLauncher(launcherId) || this.rows.has(id)) throw Error('Invalid or existing tab')
    if (instance !== undefined && !validInstance(instance)) throw Error('Invalid instance')
    const key = launcherId + '/' + instance
    const known = instance && this.instances.get(key)
    if (known && [...this.rows.values()].some(row => row.profileId === known)) throw Error('Instance already active')
    const row = {id, profileId:known || randomUUID(), sessionId:randomUUID(), launcherId, url:site(url),
      title:new URL(url).hostname, ...(instance ? {instance} : {})}
    if (instance) this.instances.set(key, row.profileId)
    this.rows.set(id, row)
    try { this.save() }
    catch (error) { this.rows.delete(id); if (!known) this.instances.delete(key); throw error }
    return row
  }
  retire(id) {
    const row = this.rows.get(id)
    if (!row) return
    const preferenceKey = 'tab/' + id
    const previous = this.quality.get(preferenceKey)
    const keys = [...this.instances].filter(([, profile]) => profile === row.profileId)
    this.rows.delete(id)
    this.quality.delete(preferenceKey)
    for (const [key] of keys) this.instances.delete(key)
    try { this.save() } catch (error) {
      this.rows.set(id, row)
      if (previous) this.quality.set(preferenceKey, previous)
      for (const entry of keys) this.instances.set(...entry)
      throw error
    }
    return row
  }
  save() {
    const temp = this.file + '.tmp'
    fs.writeFileSync(temp, JSON.stringify({version:1, blockAds:this.blockAds, instances:[...this.instances], tabs:[...this.rows.values()], quality:[...this.quality]}), {mode:0o600, flush:true})
    // Never restore a closed tab from an older installer checkpoint.
    fs.rmSync(this.file + '.backup', {force:true})
    fs.renameSync(temp, this.file)
  }
}

function applyBounds(view, box, window, frame) {
  const hide = () => { frame?.setVisible(false); view.setVisible(false) }
  if (box === null) return hide()
  if (!['x','y','width','height'].every(k => Number.isFinite(box[k]))) throw Error('Invalid bounds')
  const zoom = window.webContents.getZoomFactor()
  const {width, height} = window.getContentBounds()
  const x = Math.max(0, Math.round(box.x * zoom))
  const y = Math.max(0, Math.round(box.y * zoom))
  const w = Math.min(width - x, Math.round(box.width * zoom))
  const h = Math.min(height - y, Math.round(box.height * zoom))
  if (w <= 0 || h <= 0) return hide()
  // Clip the native child at the keyboard edge. The game's own surface,
  // viewport, pointer transform and document stay at the same dimensions.
  if (frame) {
    const clip = Number.isFinite(box.clip) ? Math.min(h, Math.round(box.clip * zoom) - y) : h
    if (clip <= 0) return hide()
    frame.setBounds({x, y, width:w, height:clip})
    frame.setVisible(true)
  }
  view.setBounds({x:frame ? 0 : x, y:frame ? 0 : y, width:w, height:h})
  view.setVisible(true)
}

// Read selected text only on an explicit keyboard action, without writing to
// the system clipboard or evaluating a script supplied by a renderer.
const selection = `(() => {
  let el = document.activeElement
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
  if (el?.type === 'password' || /(?:^|\\s)(?:one-time-code|current-password|new-password|cc-\\S+)(?:\\s|$)/i.test(el?.getAttribute('autocomplete'))) return ''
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

// Keep saved tabs as metadata until the shell supplies visible bounds. Launch
// explicitly kept tabs in the background one at a time. Recheck before dispatch
// because the tab may have been shown, removed or had its preferences changed.
function restoreTabs(store, live, materialize, failed) {
  let timer, waiting, stopped = false
  const pending = new Set()
  function eligible(id) {
    const row = store.rows.get(id)
    return row && !live.has(id) && effective(store.quality, row).keepAlive
  }
  function schedule() {
    if (timer || waiting || stopped || !pending.size) return
    timer = setTimeout(() => {
      timer = undefined
      for (const id of pending) {
        pending.delete(id)
        if (!eligible(id)) continue
        let wc
        try { wc = materialize(store.rows.get(id)).view.webContents }
        catch { failed(store.rows.get(id)); break }
        if (!wc.isLoading()) break
        waiting = () => {
          wc.removeListener('did-stop-loading', waiting)
          wc.removeListener('destroyed', waiting)
          waiting = undefined
          schedule()
        }
        wc.once('did-stop-loading', waiting)
        wc.once('destroyed', waiting)
        break
      }
      schedule()
    }, 250)
  }
  function refresh() {
    pending.clear()
    for (const id of store.rows.keys()) if (eligible(id)) pending.add(id)
    schedule()
  }
  return {
    refresh,
    stop() { stopped = true; clearTimeout(timer); pending.clear(); waiting?.() }
  }
}

// These are Chromium zoom levels, separate from the grid's measured bounds.
function lockZoom(wc) {
  function restore() {
    if (wc.isDestroyed()) return
    if (wc.getZoomFactor() !== 1) wc.setZoomFactor(1)
    wc.setVisualZoomLevelLimits(1, 1).catch(() => {})
  }
  wc.on('before-input-event', (event, input) => {
    if ((input.control || input.meta) &&
        ['Equal','Minus','Digit0','NumpadAdd','NumpadSubtract','Numpad0'].includes(input.code)) {
      event.preventDefault()
      restore()
    }
  })
  wc.on('zoom-changed', event => { event.preventDefault(); restore() })
  wc.on('did-finish-load', restore)
  restore()
}

function createTabs(window, directory, fullscreen) {
  const { WebContentsView, View, session } = require('electron')
  const store = new TabStore(directory)
  const live = new Map()
  const quality = manageQuality(store, live)
  const restore = restoreTabs(store, live, materialize, row => {
    if (!window.isDestroyed()) window.webContents.send('wut:state',
      {...row, status:'unreachable', canGoBack:false, canGoForward:false})
  })
  // Isolated-world script, callable only by the packaged main frame. Never
  // evaluate code from a website or relay the value over the network.
  const preview = fs.readFileSync(path.join(__dirname, 'app-ui/network/editor.js'), 'utf8') +
    '\n;window.WutEditor.preview()'
  let ball, presentation, ballReady = false
  function showBall(box) {
    presentation = box
    if (!box) return ball?.setVisible(false)
    if (![box.x, box.y, box.index].every(Number.isFinite) || !Number.isSafeInteger(box.index) ||
        box.index < 1 || box.index > 99999) throw Error('Invalid switcher bounds')
    if (!ball) {
      // The shell's DOM cannot paint above native views. Keep one 44 DIP
      // sibling with no website, filesystem, or shell IPC access.
      ball = new WebContentsView({webPreferences: {
        sandbox:true, contextIsolation:true, nodeIntegration:false, webSecurity:true,
        preload:path.join(__dirname, 'preload.cjs'), additionalArguments:['--wut-switcher']
      }})
      ball.setVisible(false)
      ball.setBackgroundColor('#00000000')
      window.contentView.addChildView(ball)
      const wc = ball.webContents
      fullscreen?.observe(wc, false)
      wc.on('will-navigate', e => e.preventDefault())
      wc.setWindowOpenHandler(() => ({action:'deny'}))
      wc.ipc.on('wut:gesture', (event, type, x, y) => {
        if (event.senderFrame !== wc.mainFrame || !ball.getVisible() || window.isDestroyed() ||
            !['down','move','up','cancel'].includes(type) || !Number.isFinite(x) || !Number.isFinite(y)) return
        window.webContents.send('wut:gesture', type, x, y)
      })
      wc.ipc.on('wut:ready', event => {
        if (event.senderFrame !== wc.mainFrame || window.isDestroyed()) return
        ballReady = true
        if (presentation) wc.send('wut:index', presentation.index)
      })
      void wc.loadURL('about:blank')
    }
    const zoom = window.webContents.getZoomFactor()
    const {width, height} = window.getContentBounds()
    const size = Math.round(44 * zoom)
    ball.setBounds({ x:Math.max(0, Math.min(width - size, Math.round(box.x * zoom))),
      y:Math.max(0, Math.min(height - size, Math.round(box.y * zoom))), width:size, height:size })
    ball.setBorderRadius(Math.floor(size / 2))
    ball.setVisible(true)
    if (ballReady) ball.webContents.send('wut:index', box.index)
    fullscreen?.raise()
  }
  function state(tab) {
    const history = tab.view.webContents.navigationHistory
    const bound = tab.view.webContents.session === tab.storage
    return {...tab.row, profileBound:bound, status:tab.status, canGoBack:history.canGoBack(), canGoForward:history.canGoForward()}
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
      const {protocol, hostname} = new URL(details.url)
      if (store.blockAds && details.resourceType !== 'mainFrame' &&
          ['http:', 'https:', 'ws:', 'wss:'].includes(protocol) && blockedAdHost(hostname)) return done({cancel:true})
      done({cancel: details.resourceType === 'mainFrame' ? !['http:', 'https:'].includes(protocol)
        : !['https:', 'http:', 'wss:', 'ws:', 'blob:', 'data:', 'about:'].includes(protocol)})
    })
    const view = new WebContentsView({webPreferences:{
      sandbox:true, contextIsolation:true, nodeIntegration:false, webSecurity:true,
      session:storage, navigateOnDragDrop:false, disableDialogs:true,
      preload:path.join(__dirname, 'local-preload.cjs')
    }})
    const wc = view.webContents
    if (wc.session !== storage || storage === session.defaultSession) {
      wc.close()
      throw Error('Browser partition unavailable')
    }
    lockZoom(wc)
    fullscreen?.observe(wc)
    const frame = new View()
    const tab = {row, view, frame, storage, status:'loading', failures:0}
    live.set(row.id, tab)
    view.setVisible(false)
    quality.attach(tab)
    frame.addChildView(view)
    window.contentView.addChildView(frame)
    if (ball) window.contentView.addChildView(ball)
    fullscreen?.raise()
    wc.ipc.on('wut:field', (event, kind) => {
      if (event.senderFrame !== wc.mainFrame || !view.getVisible() || live.get(row.id) !== tab ||
          !['', 'number', 'text', 'password', 'pin'].includes(kind) || window.isDestroyed()) return
      tab.editor = kind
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
      const changedSite = new URL(row.url).origin !== new URL(url).origin
      Object.assign(row, {url, title})
      // Switch per-origin media and mute settings as soon as a new page commits.
      if (changedSite) quality.apply(tab)
      store.save()
      notify(tab)
    }
    wc.on('did-navigate', update)
    wc.on('did-navigate-in-page', update)
    wc.on('page-title-updated', update)
    wc.on('did-start-loading', () => {
      tab.editor = false
      notify(tab, 'loading')
    })
    wc.on('did-finish-load', () => {
      if (live.get(row.id) !== tab) return
      update()
      tab.readyForHints = true
      quality.apply(tab)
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
    quality.schedule()
    stopTimers(tab)
    window.contentView.removeChildView(tab.frame)
    const wc = tab.view.webContents
    wc.session.webRequest.onBeforeSendHeaders(null)
    wc.session.flushStorageData()
    wc.close({waitForBeforeUnload:false})
  }
  window.on('close', () => {
    restore.stop()
    if (ball) {
      window.contentView.removeChildView(ball)
      ball.webContents.close({waitForBeforeUnload:false})
    }
    for (const id of live.keys()) detach(id)
  })
  window.webContents.on('did-start-navigation', (_event, _url, _inPlace, main) => {
    if (main) for (const tab of live.values()) { tab.view.setVisible(false); quality.apply(tab) }
  })
  return {
    blockAds(enabled) {
      if (enabled !== undefined) {
        if (typeof enabled !== 'boolean') throw Error('Expected a boolean')
        const previous = store.blockAds
        store.blockAds = enabled
        try { store.save() } catch (error) { store.blockAds = previous; throw error }
      }
      return store.blockAds
    },
    load() {
      restore.refresh()
      return [...store.rows.values()].map(row => live.has(row.id) ? state(live.get(row.id))
        : {...row, status:'deferred', canGoBack:false, canGoForward:false})
    },
    create:(id, url, launcherId, instance) => state(materialize(store.create(id, url, launcherId, instance))),
    navigate:(id, url) => open(get(id), url),
    quality:(id, edit) => {
      const row = store.rows.get(id)
      if (!row) throw Error('Unknown tab')
      const result = quality.settings(live.get(id) ?? {row}, edit)
      if (edit !== undefined) restore.refresh()
      return result
    },
    bounds:(id, box) => {
      if (box === null && !live.has(id)) return
      const tab = get(id)
      applyBounds(tab.view, box, window, tab.frame)
      quality.apply(tab)
    },
    back:id => get(id).view.webContents.navigationHistory.goBack(),
    forward:id => get(id).view.webContents.navigationHistory.goForward(),
    reload(id) {
      const tab = get(id)
      tab.failures = 0
      clearTimeout(tab.retry)
      tab.view.webContents.reload()
    },
    floating:showBall,
    control:async (id, cmd) => {
      const tab = live.get(id)
      if (!tab?.view.getVisible()) return {ok:false}
      const wc = tab.view.webContents
      if (tab.editor === 'password' || tab.editor === 'pin') {
        if (cmd?.op === 'preview') return {ok:true, preview:{masked:true}}
        if (cmd?.op === 'copy' || cmd?.op === 'cut') return {ok:false}
      }
      if (cmd?.op === 'preview') {
        if (!tab.editor) return {ok:false}
        const data = await wc.executeJavaScriptInIsolatedWorld(1004, [{ code:preview }])
        return tab.view.getVisible() && tab.editor ? {ok:true, preview:data} : {ok:false}
      }
      return control(wc, cmd)
    },
    async close(id) {
      const row = store.retire(id)
      if (!row) return
      detach(id)
      // Never reuse this partition, even if Chromium defers clearing its data.
      await session.fromPartition('persist:wut-tab-' + row.profileId).clearData()
    }
  }
}
module.exports = {lockZoom, createTabs, restoreTabs, TabStore, site, applyBounds, uuid}
