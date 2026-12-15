'use strict'
// Installed beside the verified desktop host. No Electron shell, root daemon
// or web listener is required for encrypted WUT2 over TCP.
const { spawn } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const { createConnection } = require('node:net')
const { setTimeout: sleep } = require('node:timers/promises')
const { state } = require('./supervisor/state.cjs')
const { startDaemon, lockPath } = require('./supervisor/daemon.cjs')
const [, , directory, command, value] = process.argv
process.umask(0o077)
const store = state(directory)
const desired = () => store.read('native-wanted') === true
function running() {
  return new Promise((resolve, reject) => {
    const socket = createConnection(lockPath(directory))
    socket.once('connect', () => { socket.destroy(); resolve(true) })
    socket.once('error', error => ['ECONNREFUSED', 'ENOENT'].includes(error.code) ? resolve(false) : reject(error))
  })
}
async function wait(check, seconds, message) {
  const deadline = performance.now() + seconds * 1000
  do {
    const value = await check()
    if (value) return value
    await sleep(200)
  } while (performance.now() < deadline)
  throw Error(message)
}

async function main() {
  if (command === 'preflight') {
    const { engines } = await import('./host/engines.mjs')
    const { checkBrowser } = await import('./host/browser.mjs')
    const path = (await engines()).values().next().value
    if (!path) throw Error('Install Chromium or Chrome first, or set WUT_CHROMIUM to a compatible absolute path.')
    try { await checkBrowser(directory, path) }
    catch { throw Error('Sandboxed Chromium could not render. Check the sandbox, executable and shared memory.') }
    return
  }
  if (command === 'serve') {
    if (!desired() || !store.intent()) return
    delete process.env.WUT_DIRECT_ORIGIN
    startDaemon(directory, { shouldDrain: () => !desired() })
    return
  }
  if (command === 'status') {
    const live = await running()
    const status = store.status()
    const peer = store.read('peer-status')
    console.log(JSON.stringify({ running: live, status: live ? status.status : 'Offline',
      host: peer?.revision === store.intent() ? peer.id : null,
      relay: store.read('approved-relay') || null,
      relayConnected: live && status.status === 'Listening' && peer?.connected === true }))
    return
  }
  if (command === 'wanted') {
    process.exitCode = desired() ? 0 : 1
    return
  }
  if (command === 'stop' || command === 'revoke') {
    store.write('native-wanted', false)
    await wait(async () => !await running(), 20, 'Supervisor still active. Configuration unchanged.')
    if (command === 'revoke') {
      store.set(false)
      store.write('invite', null)
      store.forgetGuests()
    }
    return
  }
  if (command === 'relay') {
    if (value !== 'off') {
      const url = URL.parse(value)
      if (url?.origin !== value || !/^https:\/\/[a-z0-9.-]+$/.test(value)) throw Error('Expected a trusted HTTPS relay origin.')
      const { resolveTarget } = await import('./host/egress.mjs')
      await resolveTarget(url.hostname + ':443')
    }
    store.write('approved-relay', value === 'off' ? null : value)
    return
  }
  if (command === 'start') {
    store.set(true)
    store.write('native-wanted', true)
    if (value === 'background' && !await running()) {
      const child = spawn(process.execPath, [__filename, directory, 'serve'], {
        detached: true, stdio: 'ignore', cwd: directory
      })
      child.unref()
    }
    return
  }
  if (!['ready', 'qr'].includes(command)) throw Error('Unknown operation')
  if (!desired()) throw Error('Run wut-native start first.')
  await wait(running, 5, 'Supervisor not running. Try wut-native restart.')
  await wait(() => store.status().status === 'Listening', 60,
    'No listener. Check Chromium sandbox and TCP port 49637.')
  if (command === 'ready') return
  if (!process.stdout.isTTY) throw Error('Use a private interactive terminal to display the invitation.')
  const nonce = randomUUID()
  store.write('invite-request', { nonce })
  const code = await wait(() => {
    const item = store.read('invite')
    return store.read('issued-request') === nonce && item?.revision === store.intent() &&
      item.expires > Date.now() && item.code
  }, 10, 'Check the network interface or approved relay and run wut-native qr again.')
  const { terminalInvitation } = await import('./terminal.mjs')
  console.log('Private invitation · valid once for five minutes')
  console.log(code)
  console.log(terminalInvitation(code, true))
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
