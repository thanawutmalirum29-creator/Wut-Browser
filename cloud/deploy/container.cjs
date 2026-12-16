'use strict'
// This file is installed next to the same supervisor and runtime shipped by
// Desktop. Only the local container operator can run the control commands.
const fs = require('node:fs')
const { createConnection } = require('node:net')
const path = require('node:path')
const { lockPath, startDaemon } = require('../supervisor/daemon.cjs')
const { state } = require('../supervisor/state.cjs')
const directory = '/var/lib/wut'

function initialize(store) {
  const enabled = process.env.WUT_HOST_ENABLED
  if (enabled != null && !['0', '1'].includes(enabled)) throw Error('WUT_HOST_ENABLED must be 0 or 1')
  // A template may bootstrap a NEW volume. Never let an old environment
  // variable supersede a subsequent local stop or unreadable consent.
  if (enabled === '0') store.set(false)
  if (enabled === '1' && !fs.existsSync(path.join(directory, 'intent.json'))) store.set(true)
  const network = JSON.parse(fs.readFileSync(path.join(__dirname, '../network.json'), 'utf8'))
  console.log('Wut Cloud Host', JSON.stringify({
    enabled: !!store.intent(), configured: !!(process.env.WUT_DIRECT_ORIGIN || network.gateway || network.backup)
  }))
}

function health(ready) {
  // Require a responsive supervisor in this container's IPC namespace, not
  // just the last status of an earlier container using the same volume.
  const client = createConnection(lockPath(directory))
  const timeout = setTimeout(() => process.exit(1), 3000)
  client.once('error', () => process.exit(1))
  client.once('end', () => {
    clearTimeout(timeout)
    const store = state(directory)
    const status = store.status()
    const health = store.read('health')
    // Connectivity belongs to readiness. Do not reboot a healthy local
    // process or lose its sessions because an external gateway is down.
    const live = !status.enabled || (health?.revision === store.intent() &&
      health.responsive === true && Date.now() - health.at >= 0 && Date.now() - health.at < 15000)
    console.log(JSON.stringify({ ...status, live }))
    if (!live || (ready && status.status !== 'Online')) process.exitCode = 1
  })
}

switch (process.argv[2]) {
  case 'verify':
  case 'code':
  case 'delegate':
  case 'pending':
  case 'finish':
  case 'devices':
  case 'revoke':
    process.umask(0o077)
    import('../public/direct-cli.mjs').then(({ administer }) => administer(state(directory), process.argv[2], process.argv[3]))
      .catch(error => {
        // Only locally defined, secret-free operator messages can reach stderr.
        console.error(error?.operatorMessage || 'Direct Host unavailable. Check owner consent and run wut status.')
        process.exitCode = 1
      })
    break
  case 'run':
    process.umask(0o077)
    startDaemon(directory, { container: true, initialize })
    break
  case 'preflight':
    import('../host/browser.mjs').then(({ checkBrowser }) => checkBrowser('/tmp', '/usr/bin/chromium'))
      .then(() => console.log('Sandboxed Chromium ready'))
      .catch(() => {
        console.error('Sandboxed Chromium failed. Check user namespaces, seccomp, shared memory and resources.')
        process.exitCode = 1
      })
    break
  case 'health': health(false); break
  case 'ready': health(true); break
  case 'enable':
    if (process.env.WUT_HOST_ENABLED === '0') throw Error('Host disabled by deployment policy')
    state(directory).set(true)
    break
  case 'disable': state(directory).set(false); break
  default: throw Error('Expected run, preflight, health, ready, enable or disable')
}
