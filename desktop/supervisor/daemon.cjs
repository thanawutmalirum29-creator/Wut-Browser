'use strict'
const { createServer } = require('node:net')
const { createHash } = require('node:crypto')
const path = require('node:path')
const { state } = require('./state.cjs')
const { watch } = require('./watch.cjs')

const directory = path.resolve(process.argv[2])
const managed = process.argv[3] === '--service'
const store = state(directory)
const name = 'wut-supervisor-' + createHash('sha256').update(directory).digest('hex').slice(0, 32)
// Lifetime lock only. This socket accepts no commands, capabilities or network data.
const lock = createServer(socket => socket.destroy())
const socket = process.platform === 'win32' ? '\\\\.\\pipe\\' + name :
  process.platform === 'linux' ? '\0' + name : path.join(directory, 'supervisor.sock')
lock.on('error', error => process.exit(error.code === 'EADDRINUSE' ? 0 : 1))
lock.listen(socket, () => {
  const supervisor = watch(store, { idle: () => !managed })
  supervisor.done.then(() => { lock.close(); process.stdin.unref?.() })
  if (managed) {
    process.stdin.once('end', () => supervisor.close())
    process.stdin.resume()
  }
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => supervisor.close())
})
