'use strict'
const path = require('node:path')
const { existsSync } = require('node:fs')
const { spawn } = require('node:child_process')
const { state } = require('./state.cjs')
const { startup, portableLauncher } = require('./startup.cjs')
const script = path.join(__dirname, 'daemon.cjs')

function detached(executable, directory, launcher) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env }
    if (launcher) delete env.ELECTRON_RUN_AS_NODE
    else env.ELECTRON_RUN_AS_NODE = '1'
    const child = spawn(launcher || executable, launcher ? ['--wut-supervisor', '--wut-session'] : [script, directory, '--session'], {
      env,
      detached: true, windowsHide: true, stdio: 'ignore'
    })
    child.on('error', reject)
    child.on('spawn', () => { child.unref(); resolve() })
  })
}

function createSupervisor({ userData, executable, packaged, version }) {
  const store = state(path.join(userData, 'supervisor'))
  let service, queue = Promise.resolve()
  const managed = () => process.platform === 'win32' && existsSync(path.join(store.directory, 'managed-service'))
  // Existing authorized installations retain their previous startup choice.
  const preferences = () => store.read('host-options') ?? { engine: 'auto', windowed: false, autostart: !!store.intent() }
  const invite = () => store.write('invite-request', { nonce: require('node:crypto').randomUUID() })
  const hostStatus = async () => {
    const { engines, windowAvailable } = await import('../host/engines.mjs')
    const installed = [...(await engines()).keys()]
    const options = preferences()
    const state = { ...store.status(), service: service ?? null, version, installed, options,
      canShowWindows: !managed() && windowAvailable(), canAutostart: packaged && !managed() }
    if (!installed.length || (options.engine !== 'auto' && !installed.includes(options.engine))) {
      state.reason = 'Selected browser unavailable'
    }
    const item = store.read('invite')
    if (state.status === 'Listening' && item?.revision === store.intent() && item.expires > Date.now() &&
        typeof item.code === 'string' && /^WUT2\.[A-Za-z0-9_-]{1,1200}$/.test(item.code)) {
      const qr = require('qrcode-generator')(0, 'M')
      qr.addData(item.code)
      qr.make()
      state.code = item.code
      state.qr = qr.createDataURL(4, 16)
    }
    return state
  }
  async function sync() {
    const revision = store.intent()
    const automatic = managed() || preferences().autostart === true
    service = packaged
      ? await startup(!!revision && automatic, store, executable, script).catch(() => null) : null
    if (!revision || revision !== store.intent()) return
    if (!service || service === 'Windows sign-in') {
      await detached(executable, store.directory, packaged && portableLauncher())
      service ??= 'Session only'
    }
  }
  function enqueue() {
    queue = queue.catch(() => {}).then(sync)
    return queue.then(hostStatus)
  }
  if (store.intent()) enqueue().catch(() => {})
  return { hostStatus, async inviteHost() {
    if (store.intent()) invite()
  }, async setHost(enabled, options) {
    if (enabled === true && !store.intent()) options ??= preferences()
    if (enabled === true && options != null) {
      if (store.intent()) throw Error('Stop sharing before changing the host')
      const { engine, windowed, autostart } = options
      if (!['auto', 'chrome', 'chromium', 'edge', 'managed', 'bundled'].includes(engine) ||
          typeof windowed !== 'boolean' || typeof autostart !== 'boolean' || (windowed && managed())) {
        throw Error('Invalid host preferences')
      }
      store.write('host-options', { engine, windowed, autostart })
    }
    // Persist the owner's revocation synchronously, even while registration is pending.
    store.set(enabled)
    if (enabled) invite()
    else store.write('invite', null)
    return enqueue()
  } }
}

// AppImages are mounted at a different path each time they launch. Resolve the
// current mount from the signed application, never from a caller-supplied script.
function runMountedService() {
  const { app } = require('electron')
  const store = state(path.join(app.getPath('userData'), 'supervisor'))
  const session = process.argv.includes('--wut-session')
  if (!store.intent() || (!session && store.read('host-options')?.autostart === false)) return app.exit(0)
  const worker = spawn(process.execPath, [script, store.directory, ...(session ? ['--session'] : [])], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, stdio: 'ignore'
  })
  worker.once('error', () => app.exit(1))
  worker.once('exit', code => app.exit(code ?? 1))
  process.once('SIGTERM', () => worker.kill())
}
module.exports = { createSupervisor, runMountedService }
