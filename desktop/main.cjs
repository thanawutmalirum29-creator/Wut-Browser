'use strict'
if (process.argv.includes('--wut-supervisor')) {
  require('./supervisor/index.cjs').runMountedService()
  return
}
const {app, BrowserWindow, ipcMain, protocol, shell} = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const {createSupervisor} = require('./supervisor/index.cjs')
const {createTabs} = require('./tabs.cjs')

const home = 'wut://app/'
protocol.registerSchemesAsPrivileged([{scheme:'wut',
  privileges:{standard:true, secure:true, supportFetchAPI:true, corsEnabled:true, codeCache:true}
}])

if (!app.requestSingleInstanceLock()) {
  app.quit()
  return
}
app.enableSandbox()
app.on('window-all-closed', () => app.quit())

async function start() {
  require('./protocol.cjs').register(protocol)
  const userData = app.getPath('userData')
  const supervisor = createSupervisor({userData, version:app.getVersion(), executable:process.execPath, packaged:app.isPackaged})
  const window = new BrowserWindow({
    width:1340, height:880, minWidth:460, minHeight:480, title:'Wut Browser', autoHideMenuBar:true,
    icon:path.join(__dirname, 'app-ui/icons/icon-512.png'), backgroundColor:'#101118',
    webPreferences:{
      preload:path.join(__dirname, 'preload.cjs'), sandbox:true, contextIsolation:true,
      nodeIntegration:false, webSecurity:true, navigateOnDragDrop:false
    }
  })
  app.on('second-instance', () => {
    if (window.isMinimized()) window.restore()
    window.focus()
  })
  const wc = window.webContents
  wc.on('will-navigate', event => event.preventDefault())
  wc.on('will-redirect', (event, _url, _inPlace, main) => { if (main) event.preventDefault() })
  wc.setWindowOpenHandler(() => ({action:'deny'}))
  wc.session.setPermissionRequestHandler((_sender, permission, done, details) => {
    const trusted = details.requestingUrl === home && details.isMainFrame ||
      details.requestingUrl.split('#')[0] === home + 'network/unified.html'
    done(_sender === wc && trusted && ['clipboard-read', 'clipboard-sanitized-write', 'fullscreen',
      'local-network-access', 'loopback-network', 'local-network'].includes(permission))
  })

  // A failed shell renderer must never tear down live game renderers. Back off
  // after crashes and stop timers when the owner intentionally closes the UI.
  let hanging, retry, healthy, crashes = 0
  function cancelTimers() {
    clearTimeout(hanging)
    clearTimeout(retry)
    clearTimeout(healthy)
  }
  window.on('close', cancelTimers)
  wc.on('unresponsive', () => {
    clearTimeout(hanging)
    hanging = setTimeout(() => wc.forcefullyCrashRenderer(), 15000)
  })
  wc.on('responsive', () => clearTimeout(hanging))
  wc.on('render-process-gone', () => {
    cancelTimers()
    if (++crashes > 5) return
    retry = setTimeout(() => wc.reload(), 1000 * 2 ** (crashes - 1))
  })
  wc.on('did-finish-load', () => {
    clearTimeout(healthy)
    healthy = setTimeout(() => { crashes = 0 }, 60000)
  })

  const release = {version:app.getVersion(), platform:process.platform, arch:process.arch}
  let pendingDownload, offered, checkEpoch = 0
  async function download() {
    const expected = offered
    if (!expected?.verified) throw Error('Check for an update first')
    const folder = await fs.promises.mkdtemp(path.join(app.getPath('temp'), 'wut-update-'))
    try {
      const verified = await require('./updates.cjs').downloadUpdate({...release, folder, expected})
      if (typeof verified !== 'string' || path.dirname(verified) !== folder) throw Error('Invalid installer')
      shell.showItemInFolder(verified)
    } catch (error) {
      await fs.promises.rm(folder, {recursive:true, force:true})
      throw error
    }
  }
  const actions = {
    ...createTabs(window, userData),
    ...supervisor,
    peer: require('./vault.cjs').peers(userData, require('electron').safeStorage),
    ...require('./vault.cjs').createVault(userData, require('electron').safeStorage),
    checkUpdates: async (channel = 'stable') => {
      const epoch = ++checkEpoch
      offered = null
      const candidate = await require('./updates.cjs').checkUpdates({ ...release, channel })
      if (epoch !== checkEpoch) throw Error('Stale update request')
      offered = candidate
      return candidate
    },
    downloadUpdate: tag => {
      if (!tag || offered?.tag !== tag || pendingDownload) throw Error('Check the selected release first')
      return pendingDownload = download().finally(() => { pendingDownload = null })
    }
  }
  for (const [name, action] of Object.entries(actions)) {
    ipcMain.handle('wut:' + name, (event, ...args) => {
      if (event.sender !== wc || event.senderFrame !== wc.mainFrame || event.senderFrame.url !== home) {
        throw Error('The desktop bridge is limited to the Wut shell')
      }
      return action(...args)
    })
  }
  await window.loadURL(home)
  require("./supervisor/ui.cjs").watchBrowser(app, window)
}

app.whenReady().then(start).catch(error => {
  console.error('Wut failed to initialize', error.message)
  app.exit(1)
})
