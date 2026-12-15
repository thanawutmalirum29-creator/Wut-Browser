'use strict'
const { createServer } = require('node:net')
const { createHash } = require('node:crypto')
const path = require('node:path')
const { state } = require('./state.cjs')
const { watch } = require('./watch.cjs')

function lockPath(directory) {
  const name = 'wut-supervisor-' + createHash('sha256').update(directory).digest('hex').slice(0, 32)
  return process.platform === 'win32' ? '\\\\.\\pipe\\' + name :
    process.platform === 'linux' ? '\0' + name : path.join(directory, 'supervisor.sock')
}

function startDaemon(directory, { managed = false, container = false, initialize, shouldDrain } = {}) {
  // Lifetime lock only. This socket accepts no commands, capabilities or network data.
  const lock = createServer(socket => socket.destroy())
  lock.on('error', error => process.exit(!container && error.code === 'EADDRINUSE' ? 0 : 1))
  lock.listen(lockPath(directory), () => {
    const store = state(directory)
    initialize?.(store)
    const supervisor = watch(store, { idle: () => !managed && !container })
    // A user-scoped native upgrade can drain the worker without revoking
    // authorization or signalling a PID read from the filesystem.
    const drain = shouldDrain && setInterval(() => { if (shouldDrain()) supervisor.close() }, 500)
    supervisor.done.then(() => { clearInterval(drain); lock.close(); process.stdin.unref?.() })
    if (managed) {
      process.stdin.once('end', () => supervisor.close())
      process.stdin.resume()
    }
    for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => supervisor.close())
  })
}

if (require.main === module) {
  const directory = path.resolve(process.argv[2])
  const managed = process.argv[3] === '--service'
  // A stale login registration must not override a session-only choice,
  // even if a system policy denied removal of the old service entry.
  if (managed || process.argv[3] === '--session' || state(directory).read('host-options')?.autostart !== false) {
    startDaemon(directory, { managed })
  }
}
module.exports = { lockPath, startDaemon }
