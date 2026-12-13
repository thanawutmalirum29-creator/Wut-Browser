'use strict'
const {execFile} = require('node:child_process')
const {once} = require('node:events')
const {promisify} = require('node:util')
const assert = require('node:assert/strict')

// A closed CDP connection is not proof that a Windows wrapper and its
// Electron children have released the test profile. Never kill by image name.
async function closeApp(child, requestClose, label, timeout = 15000) {
  const alive = () => child.pid && child.exitCode === null && child.signalCode === null
  const exited = alive() ? once(child, 'exit') : Promise.resolve([child.exitCode, child.signalCode])
  let timer
  try {
    const [, [code, signal]] = await Promise.race([
      Promise.all([Promise.resolve().then(requestClose), exited]),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error(label + ' did not shut down')), timeout)
      })
    ])
    assert.equal(code, 0, label + ' exited with ' + (signal || code))
  } catch (error) {
    // Forced cleanup must fail the smoke test even if it releases every lock.
    if (alive()) {
      if (process.platform === 'win32') {
        await promisify(execFile)('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'],
          {timeout:10000, windowsHide:true}).catch(() => {})
      }
      if (alive()) child.kill('SIGKILL')
      await exited.catch(() => {})
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

async function cleanupSmoke(failure, ...steps) {
  const errors = failure ? [failure] : []
  for (const step of steps) {
    try { await step() } catch (error) { errors.push(error) }
  }
  if (errors.length === 1) throw errors[0]
  if (errors.length) throw new AggregateError(errors, 'Desktop test and cleanup failed', {cause:errors[0]})
}
module.exports = {closeApp, cleanupSmoke}
