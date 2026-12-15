'use strict'
const path = require('node:path')

// The shell DOM cannot receive keys from, or paint above, a native game view.
// Own window presentation in the main process and observe each owned renderer.
// No navigation, tab creation or profile operation belongs to this controller.
function createFullscreen(window) {
  const {WebContentsView} = require('electron')
  const owned = new Set()
  const websites = new Set()
  const swallowed = new Set()
  let button, saved, focused, exiting, entering = false, closed = false
  let changing = Promise.resolve()
  let normal = remember()
  function remember() {
    return {bounds:window.getNormalBounds(), maximized:window.isMaximized(),
      menu:window.isMenuBarVisible(), autoHide:window.isMenuBarAutoHide()}
  }
  function state() {
    return {window:!closed && window.isFullScreen(), website:websites.size > 0}
  }
  function active() { const s = state(); return entering || s.window || s.website }
  function raise() {
    if (closed) return
    if (!active()) return button?.setVisible(false)
    if (!button) {
      button = new WebContentsView({webPreferences:{
        sandbox:true, contextIsolation:true, nodeIntegration:false, webSecurity:true,
        preload:path.join(__dirname, 'preload.cjs'), additionalArguments:['--wut-fullscreen-exit']
      }})
      button.setVisible(false)
      const wc = button.webContents
      wc.on('will-navigate', event => event.preventDefault())
      wc.on('will-redirect', event => event.preventDefault())
      wc.setWindowOpenHandler(() => ({action:'deny'}))
      wc.ipc.on('wut:exit-fullscreen', event => {
        if (event.sender !== wc || event.senderFrame !== wc.mainFrame ||
            event.senderFrame.url !== 'about:blank' || !button.getVisible() || !active()) return
        void exit().catch(report)
      })
      // Escape and F11 must also work when this small native surface has focus.
      observe(wc, false)
      void wc.loadURL('about:blank').catch(report)
    }
    const {width} = window.getContentBounds()
    button.setBounds({x:Math.max(0, width - 152), y:8, width:144, height:40})
    // Re-adding an existing child moves it above new games and the tab switcher.
    window.contentView.addChildView(button)
    button.setVisible(true)
  }
  function publish() {
    if (closed) return
    raise()
    if (!window.webContents.isDestroyed()) window.webContents.send('wut:fullscreen', state())
  }
  function report() {
    // A refused/stalled site exit is still visible in the state and exit button.
    // Do not recover it by reloading a game or discarding its renderer/session.
    publish()
  }
  function restore() {
    if (!saved || closed || window.isFullScreen()) return
    const previous = saved
    saved = undefined
    window.setAutoHideMenuBar(previous.autoHide)
    window.setMenuBarVisibility(previous.menu)
    if (previous.maximized) {
      if (!window.isMaximized()) window.maximize()
    } else {
      if (window.isMaximized()) window.unmaximize()
      window.setBounds(previous.bounds)
    }
    normal = remember()
    if (focused && !focused.isDestroyed()) focused.focus()
  }
  async function changeWindow(value) {
    if (closed) throw Error('Window closed')
    if (window.isFullScreen() === value) return
    const event = value ? 'enter-full-screen' : 'leave-full-screen'
    await new Promise((resolve, reject) => {
      const done = () => { clearTimeout(timer); window.removeListener(event, done); resolve() }
      const timer = setTimeout(() => {
        window.removeListener(event, done)
        reject(Error('Fullscreen transition did not complete'))
      }, 4000)
      window.once(event, done)
      try { window.setFullScreen(value) }
      catch (error) { clearTimeout(timer); window.removeListener(event, done); reject(error) }
      // Windows/Linux may complete synchronously; macOS acknowledges by event.
      if (window.isFullScreen() === value) done()
    })
  }
  function setWindow(value) {
    // Native transitions can be asynchronous (notably macOS). An Escape during
    // entry must queue the exit after that acknowledgement, not disappear while
    // isFullScreen() is still false and let the delayed entry trap the user.
    changing = changing.catch(() => {}).then(() => changeWindow(value))
    return changing
  }
  async function enter() {
    if (exiting) await exiting
    if (!saved) saved = remember()
    entering = true
    try {
      await setWindow(true)
      return state()
    } finally { entering = false; publish() }
  }
  function exit() {
    if (exiting) return exiting
    // Native Escape must be able to restore chrome even if a website's JS is
    // unresponsive. Request its DOM exit independently of the OS transition.
    for (const wc of websites) {
      if (!wc.isDestroyed()) void wc.executeJavaScriptInIsolatedWorld(1005, [{
        code:'document.fullscreenElement ? document.exitFullscreen() : undefined'
      }]).catch(report)
    }
    exiting = setWindow(false).then(() => {
      restore()
      publish()
      return state()
    }).finally(() => { exiting = undefined })
    return exiting
  }
  function input(event, key) {
    const name = key.key === 'Esc' ? 'Escape' : key.key
    if (key.type === 'keyUp') {
      if (swallowed.delete(name)) event.preventDefault()
      return
    }
    if (key.type !== 'keyDown') return
    // A native fullscreen transition can drop keyUp. A fresh press starts
    // a new pair even if the previous renderer never received the release.
    if (!key.isAutoRepeat) swallowed.delete(name)
    else if (swallowed.has(name)) {
      event.preventDefault()
      return
    }
    if (key.control || key.alt || key.meta || key.shift) return
    if (name !== 'F11' && (name !== 'Escape' || !active())) return
    event.preventDefault()
    if (key.isAutoRepeat) return
    swallowed.add(name)
    void (name === 'Escape' || active() ? exit() : enter()).catch(report)
  }
  function observe(wc, game = true) {
    if (owned.has(wc)) return
    owned.add(wc)
    wc.on('before-input-event', input)
    if (game) wc.on('focus', () => { focused = wc })
    wc.on('enter-html-full-screen', () => {
      if (!saved) saved = normal
      websites.add(wc)
      publish()
    })
    wc.on('leave-html-full-screen', () => {
      websites.delete(wc)
      publish()
    })
    wc.on('render-process-gone', () => {
      // The old document no longer owns HTML fullscreen. Keep the independent
      // native window control available while the existing tab recovery runs.
      websites.delete(wc)
      publish()
    })
    wc.once('destroyed', () => {
      owned.delete(wc)
      websites.delete(wc)
      if (focused === wc) focused = undefined
      publish()
    })
  }
  observe(window.webContents)
  window.webContents.on('did-finish-load', publish)
  window.on('enter-full-screen', () => { if (!saved) saved = normal; publish() })
  window.on('leave-full-screen', () => { restore(); publish() })
  window.on('blur', () => swallowed.clear())
  for (const event of ['resize', 'move', 'maximize', 'unmaximize']) window.on(event, () => {
    if (!closed && !saved && !active()) normal = remember()
    raise()
  })
  window.on('close', () => {
    closed = true
    if (button) {
      window.contentView.removeChildView(button)
      button.webContents.close({waitForBeforeUnload:false})
    }
  })
  return {
    observe, raise,
    async command(action) {
      if (action === 'get') return state()
      if (action === 'enter') return enter()
      if (action === 'exit') return exit()
      if (action === 'toggle') return active() ? exit() : enter()
      throw Error('Invalid fullscreen action')
    }
  }
}
module.exports = {createFullscreen}
