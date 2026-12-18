'use strict'
const path = require('node:path')
const {createHash,randomBytes} = require('node:crypto')
const hash = value=>createHash('sha256').update(value).digest('hex')
const { spawn } = require('node:child_process')
const { state } = require('./state.cjs')
const { startup, portableLauncher } = require('./startup.cjs')
const script = path.join(__dirname, 'daemon.cjs')

function detached(executable, directory, launcher) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env }
    if (launcher) delete env.ELECTRON_RUN_AS_NODE
    else env.ELECTRON_RUN_AS_NODE = '1'
    const child = spawn(launcher || executable, launcher ? ['--wut-supervisor'] : [script, directory], {
      env,
      detached: true, windowsHide: true, stdio: 'ignore'
    })
    child.on('error', reject)
    child.on('spawn', () => { child.unref(); resolve() })
  })
}

function createSupervisor({ userData, executable, packaged }) {
  const store = state(path.join(userData, 'supervisor'))
  let service, queue = Promise.resolve()
  const invite = () => store.write('invite-request', { nonce: store.intent(), reusable:true })
  const hostStatus = async () => {
    const state = { ...store.status(), service: service ?? null }
    const item = store.read('invite')
    if (state.status === 'Listening' && item?.reusable && item.revision === store.intent()) {
      const {hostState} = await import('../host/state.mjs')
      const {reusableInvite} = await import('../host/peer.mjs')
      const machine = await hostState(path.join(store.directory,'machine'))
      const saved = await machine.loadPeerAuthority(item.revision)
      if (saved && item.revision === store.intent()) {
        item.code = reusableInvite(saved.route,saved.invitationRevision ?? item.revision,item.addresses,item.relay,item.relayHash).code
        state.receivers = saved.devices.map(({token})=>{
          const key = hash(token)
          return {id:hash(key), code:key.slice(0,10)}
        })
      }
    }
    if (state.status === 'Listening' && item?.revision === store.intent() && (item.reusable || item.expires > Date.now()) &&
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
    service = packaged ? await startup(!!revision, store, executable, script).catch(() => null) : null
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
  return { hostStatus, async revokeHostDevice(device) {
    const revision = store.intent()
    if (!revision || typeof device !== 'string' || !/^[0-9a-f]{64}$/.test(device)) throw Error('Invalid receiver')
    const id = randomBytes(32).toString('hex')
    store.write('remove-request',{revision,device,id})
    for (let i=0; i<40 && revision===store.intent(); i++) {
      await new Promise(resolve=>setTimeout(resolve,200))
      const result = store.read('remove-result')
      if (result?.id===id && result.removed) return
    }
    throw Error('Removal unconfirmed')
  }, async inviteHost() {
    if (store.intent()) {
      // Rotating owner consent stops the old worker and revokes its grants and tabs.
      store.write('intent',{enabled:true,revision:require('node:crypto').randomUUID()})
      invite()
    }
  }, async setHost(enabled) {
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
  if (!store.intent()) return app.exit(0)
  const worker = spawn(process.execPath, [script, store.directory], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, stdio: 'ignore'
  })
  worker.once('error', () => app.exit(1))
  worker.once('exit', code => app.exit(code ?? 1))
  process.once('SIGTERM', () => worker.kill())
}
module.exports = { createSupervisor, runMountedService }
