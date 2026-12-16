'use strict'
const {BrowserWindow, session, powerMonitor, screen} = require('electron')
const {spawn} = require('node:child_process')
const {readFile} = require('node:fs/promises')
const {join} = require('node:path')

// Isolated from the shell, tab partitions, host and all network handlers.
const origin = 'wut://clock'
const types = {html:'text/html', css:'text/css', js:'text/javascript'}
const assets = new Set(['viewer.html', 'source.html', 'style.css', 'source.js', 'viewer.js'])
function clockSession() {
  const isolated = session.fromPartition('clock-lab', {cache:false})
  isolated.setPermissionCheckHandler(() => false)
  isolated.setPermissionRequestHandler((_wc, _permission, done) => done(false))
  isolated.webRequest.onBeforeRequest((details, done) => {
    done({cancel:!details.url.startsWith(origin + '/')})
  })
  isolated.protocol.handle('wut', async request => {
    const url = new URL(request.url)
    const file = url.pathname.slice(1)
    if (url.host !== 'clock' || !assets.has(file) || request.method !== 'GET') return new Response(null, {status:403})
    return new Response(await readFile(join(__dirname, '../clock', file)), {headers:{
      'Content-Type':types[file.split('.')[1]] + '; charset=utf-8',
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
      'Permissions-Policy':'camera=(), microphone=(), display-capture=(), geolocation=()'
    }})
  })
  return isolated
}

function lock(win, initial) {
  win.removeMenu()
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== initial) event.preventDefault()
    initial = null
  })
  win.webContents.setWindowOpenHandler(() => ({action:'deny'}))
  win.webContents.on('render-process-gone', () => win.destroy())
}

function create(owner) {
  let isolated, viewer, source, portal
  const stop = () => {
    source?.destroy()
    viewer?.destroy()
    portal?.kill()
  }
  owner.webContents.on('render-process-gone', stop)
  owner.webContents.on('did-start-navigation', (_event, _url, inPage, main) => {
    if (main && !inPage) stop()
  })
  powerMonitor.on('lock-screen', stop)
  powerMonitor.on('suspend', stop)
  owner.once('closed', () => {
    powerMonitor.off('lock-screen', stop)
    powerMonitor.off('suspend', stop)
    stop()
  })

  return async (mode, language) => {
    const lang = language === 'th' ? 'th' : 'en'
    if (mode === 'stop-linux') {
      portal?.kill()
      return
    }
    if (mode === 'linux' && process.platform === 'linux') {
      if (portal) throw Error('Picker already active')
      // No shell, window IDs, arguments from sites or reusable portal tokens.
      const child = spawn('/usr/bin/python3', ['-I', join(__dirname, 'portal.py'), lang],
        {stdio:['pipe','ignore','ignore']})
      portal = child
      try {
        await new Promise((resolve, reject) => {
          child.once('error', reject)
          child.once('close', (code, signal) => code === 0 || signal === 'SIGTERM'
            ? resolve() : reject(Error('Window sharing unavailable')))
        })
      } finally { portal = null }
      return
    }
    if (mode !== 'sample') throw Error('Unsupported source')
    if (viewer) {
      if (viewer.isMinimized()) viewer.restore()
      viewer.focus()
      return
    }
    isolated ??= clockSession()
    const webPreferences = {session:isolated, sandbox:true, contextIsolation:true, nodeIntegration:false,
      webSecurity:true, navigateOnDragDrop:false}
    const page = name => origin + '/' + name + '.html?lang=' + lang
    viewer = new BrowserWindow({width:820, height:710, minWidth:420, minHeight:520,
      autoHideMenuBar:true, backgroundColor:'#101622', webPreferences})
    lock(viewer)
    viewer.webContents.setWindowOpenHandler(({url}) => {
      if (source || url !== page('source') || viewer.webContents.getURL() !== page('viewer')) return {action:'deny'}
      return {action:'allow', overrideBrowserWindowOptions:{
        width:600, height:510, minWidth:360, minHeight:360, autoHideMenuBar:true, webPreferences
      }}
    })
    viewer.webContents.on('did-create-window', win => {
      source = win
      lock(win, page('source'))
      const area = screen.getDisplayMatching(viewer.getBounds()).workArea
      const gap = 12
      const total = viewer.getSize()[0] + gap + win.getSize()[0]
      if (total <= area.width && viewer.isNormal()) {
        const x = area.x + Math.floor((area.width - total) / 2)
        viewer.setPosition(x, viewer.getPosition()[1])
        win.setPosition(x + viewer.getSize()[0] + gap, viewer.getPosition()[1])
      }
      win.once('closed', () => { source = null })
    })
    viewer.once('closed', () => {
      source?.destroy()
      viewer = null
    })
    try { await viewer.loadURL(page('viewer')) }
    catch (error) { stop(); throw error }
  }
}
module.exports = {create}
