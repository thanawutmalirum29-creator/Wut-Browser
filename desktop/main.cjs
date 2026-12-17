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
  const supervisor = createSupervisor({userData, executable:process.execPath, packaged:app.isPackaged})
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
  require('./tabs.cjs').lockZoom(wc)
  const fullscreen = require('./fullscreen.cjs').createFullscreen(window)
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
  const updates = require('./updates.cjs')
  let pendingDownload, offered, staged, installing = false
  async function download() {
    const expected = offered
    if (!expected?.verified) throw Error('Check for an update first')
    const folder = path.join(userData, 'updates', expected.digest)
    const file = await updates.downloadUpdate({...release, folder, expected})
    if (file !== path.join(folder, expected.file)) throw Error('Invalid installer')
    staged = { file, expected }
    return true
  }
  async function install() {
    if (installing || !staged || pendingDownload) throw Error('Update not ready')
    installing = true
    try {
      const { file, expected } = staged
      const portable = /(-portable\.exe|\.AppImage)$/.test(expected.file)
      const {response} = await require('electron').dialog.showMessageBox(window, {
        type:'question', title:'Wut Update Center', defaultId:0, cancelId:0,
        message:'Wut Browser ' + expected.version + ' · ' + expected.file,
        detail:portable
          ? 'Keep this copy for recovery. Show the verified portable app to open after closing Wut Browser?\nเก็บรุ่นเดิมไว้กู้คืน เปิดโฟลเดอร์รุ่นใหม่เพื่อใช้งานหลังปิดแอปหรือไม่'
          : 'Finish games before opening the system installer.\nกรุณาจบเกมก่อนเปิดตัวติดตั้งของระบบ',
        buttons:['Cancel / ยกเลิก', portable ? 'Show file / แสดงไฟล์' : 'Open installer / เปิดตัวติดตั้ง']
      })
      if (response !== 1) return false
      if (!await updates.intact(file, expected)) { staged = null; throw Error('Installer changed') }
      await wc.session.flushStorageData()
      await wc.session.cookies.flushStore()
      // The browser owns partition data. Only mirror committed tab metadata.
      await fs.promises.mkdir(path.join(userData, 'updates'), {recursive:true, mode:0o700})
      const tabFile = path.join(userData, 'desktop-tabs.json')
      if (fs.existsSync(tabFile)) {
        const data = await fs.promises.readFile(tabFile)
        if (JSON.parse(data).version !== 1) throw Error('Invalid tabs')
        await fs.promises.writeFile(tabFile + '.backup', data, {mode:0o600, flush:true})
      }
      if (portable) shell.showItemInFolder(file)
      else if (await shell.openPath(file)) { shell.showItemInFolder(file); throw Error('No system installer') }
      return true
    } finally { installing = false }
  }
  let sharing
  const actions = {
    windowShare: (mode, language) => {
      sharing ??= require('./window-share/index.cjs').create(window)
      return sharing(mode, language)
    },
    ...createTabs(window, userData, fullscreen),
    fullscreen:fullscreen.command,
    ...supervisor,
    peer: require('./vault.cjs').peers(userData, require('electron').safeStorage),
    ...require('./vault.cjs').createVault(userData, require('electron').safeStorage),
    checkUpdates: async () => {
      offered = null
      offered = await require('./updates.cjs').checkUpdates(release)
      return offered
    },
    streamProfile: updates.profile,
    installUpdate: install,
    downloadUpdate: () => pendingDownload ??= download().finally(() => { pendingDownload = null })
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
