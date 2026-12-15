'use strict'
// Real child-process lifetime lock and encrypted writes; no browser is launched.
const fs = require('node:fs')
const path = require('node:path')
const { randomBytes } = require('node:crypto')
const { runtimeLock } = require('../runtime-lock.cjs')
const { setTimeout: delay } = require('node:timers/promises')
const [directory, revision, mode] = process.argv.slice(2)
let stopping = false, store
async function drain() {
  if (stopping) return
  stopping = true
  fs.writeFileSync(path.join(directory, 'draining'), String(process.pid))
  if (mode === 'blocked') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)
  await delay(300)
  await store.savePeerAuthority(revision, null)
  // The old runtime can still be alive after its final filesystem operation.
  await delay(100)
  process.exit(0)
}
async function run() {
  const lease = await runtimeLock(directory)
  lease.on('error', () => process.exit(2))
  const { hostState } = await import('../../host/state.mjs')
  store = await hostState(path.join(directory, 'machine'))
  await store.savePeerAuthority(revision, { replayVersion: 2, route: randomBytes(32).toString('hex'), devices: [] })
  process.on('disconnect', () => { void drain() })
  process.on('message', message => { if (message === 'exit') process.exit(0) })
  process.send({ ready: true, pid: process.pid })
}
run().catch(error => {
  if (process.connected) process.send({ error: error.code || error.message }, () => process.exit(1))
  else process.exit(1)
})
