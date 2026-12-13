'use strict'
const path = require('node:path')
const { fork, spawn } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const { state } = require('./state.cjs')

// A separate watcher per live UI. It owns only its direct parent through a
// private IPC pipe. No PIDs from files, gateways or command lines are used.
function observe(parent, owns, terminate, resume, { every = 5000, misses = 9 } = {}) {
  let missed = 0
  const timer = setInterval(() => {
    if (!owns()) return finish(false)
    if (parent.connected && ++missed >= misses) {
      // Count actual missed pulses so sleeping the laptop cannot look like a hang.
      if (owns() && parent.connected) terminate()
      missed = 0
    }
  }, every)
  function message(value) {
    if (value === 'quit') finish(false)
    if (value === 'heartbeat') missed = 0
  }
  function disconnected() { finish(true) }
  function finish(unexpected) {
    clearInterval(timer)
    parent.off('message', message)
    parent.off('disconnect', disconnected)
    if (unexpected && owns()) resume()
    else if (parent.connected) parent.disconnect()
  }
  parent.on('message', message)
  parent.once('disconnect', disconnected)
}

function watchBrowser(app) {
  if (!app.isPackaged) return
  const userData = app.getPath('userData')
  const store = state(path.join(userData, 'supervisor'))
  const revision = randomUUID()
  store.write('ui', revision)
  const failures = Math.max(0, Math.min(6, Number(process.env.WUT_UI_RETRIES) || 0))
  delete process.env.WUT_UI_RETRIES
  const monitor = fork(__filename, [userData, revision, String(failures)], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, execArgv: [],
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true
  })
  monitor.on('error', () => {})
  const send = message => { if (monitor.connected) monitor.send(message, () => {}) }
  const heartbeat = setInterval(() => send('heartbeat'), 3000)
  monitor.once('close', () => clearInterval(heartbeat))
  let running = true
  function stop() {
    if (!running) return
    running = false
    clearInterval(heartbeat)
    store.write('ui', null)
    send('quit')
  }
  app.once('before-quit', stop)
  app.once('window-all-closed', stop)
  app.on('browser-window-created', (_event, window) => window.once('session-end', stop))
}

if (require.main === module && process.connected) {
  const [, , userData, revision, retries] = process.argv
  const store = state(path.join(userData, 'supervisor'))
  const parent = process.ppid
  const owns = () => store.read('ui') === revision
  observe(process, owns, () => {
    if (process.ppid !== parent || parent <= 1 || !process.connected) return
    try { process.kill(parent, 'SIGKILL') } catch { /* Parent may already have exited. */ }
  }, () => {
    const count = process.uptime() >= 120 ? 0 : Number(retries)
    if (count >= 5) return
    setTimeout(() => {
      // An owner who opened another shell while waiting supersedes this attempt.
      if (!owns()) return
      const env = { ...process.env, WUT_UI_RETRIES: String(count + 1) }
      delete env.ELECTRON_RUN_AS_NODE
      const executable = env.APPIMAGE || env.PORTABLE_EXECUTABLE_FILE || process.execPath
      const browser = spawn(executable, ['--user-data-dir=' + userData], { env, detached: true, stdio: 'ignore' })
      browser.on('error', () => {})
      browser.unref()
    }, 2000 * 2 ** count)
  })
}

module.exports = { watchBrowser, observe }
