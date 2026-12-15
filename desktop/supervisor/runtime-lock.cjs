'use strict'
const { createServer } = require('node:net')
const { lockPath } = require('./daemon.cjs')

// The daemon can die before its orphaned runtime finishes stopping. Keep a
// second, kernel-owned lifetime lock in the actual runtime, before any guest
// state is loaded or written. Never remove a competing or stale lock here.
function runtimeLock(directory) {
  const lock = createServer(socket => socket.destroy())
  return new Promise((resolve, reject) => {
    lock.once('error', reject)
    lock.listen(lockPath(directory) + '-runtime', () => {
      lock.removeListener('error', reject)
      resolve(lock)
    })
  })
}
module.exports = { runtimeLock }
