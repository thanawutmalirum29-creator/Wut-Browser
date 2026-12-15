'use strict'
// This wrapper lives in the Runtime process. A blocked event loop cannot answer a ping.
const path = require('node:path')
const { mkdirSync } = require('node:fs')
const { state, states } = require('./state.cjs')
const { runtimeLock } = require('./runtime-lock.cjs')
const abort = new AbortController()
const store = state(process.argv[2])
const revision = process.argv[3]
// The first sandboxed Chromium probe can be expensive on a cold machine.
// The independent IPC watchdog still catches a blocked event loop.
const startupDeadline = setTimeout(() => process.exit(1), 90000)
let status = 'Recovering'
let stopHost

async function stop() {
  if (abort.signal.aborted) return
  setTimeout(() => process.exit(1), 3000).unref()
  // OS shutdown or a failed runtime preserves only the still-authorized sessions.
  const stopped = stopHost?.({ forget: store.intent() !== revision })
  abort.abort()
  try { await stopped } finally { process.exit(0) }
}
process.on('disconnect', stop)
process.on('SIGTERM', stop)
process.on('message', message => {
  if (message === 'stop') void stop()
  if (message === 'ping' && process.connected) process.send({ status })
})
async function start() {
  // Held until this worker actually exits, including delayed checkpoint
  // cleanup after its parent daemon disappears. A replacement must wait.
  const lease = await runtimeLock(store.directory)
  lease.on('error', () => process.exit(1))
  lease.on('close', () => process.exit(1))
  const { startHost } = await import('../host/index.mjs')
  if (!revision || store.intent() !== revision) return stop()
  const directory = path.join(store.directory, 'machine')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  // Also covers a force-killed runtime that could not finish the earlier stop.
  // Keep the machine key, revoke every previous guest mapping on a new opt-in.
  if (store.read('last-owner-consent') !== revision) {
    store.forgetGuests()
    store.write('last-owner-consent', revision)
  }
  stopHost = await startHost({
    owner: { store, revision },
    direct: process.env.WUT_DIRECT_ORIGIN && {
      state: store, revision, origin: process.env.WUT_DIRECT_ORIGIN, socket: '/run/wut/direct.sock',
      playerOrigins: process.env.WUT_PLAYER_ORIGINS?.split(',').filter(Boolean)
    },
    directory, networkFile: path.resolve(__dirname, '../network.json'), signal: abort.signal,
    report(value) { if (states.includes(value)) status = value }
  })
  clearTimeout(startupDeadline)
}
start().catch(() => process.exit(1))
