'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const {silentInstaller} = require('./installers.cjs')

// Avoid whitespace-dependent command line quoting on Windows.
test('silent installer requires an actual zero exit', async () => {
  await silentInstaller(process.execPath, ['--version'])
  await assert.rejects(silentInstaller(process.execPath, ['--invalid-wut-test-flag']), /failed/)
  await assert.rejects(silentInstaller(path.join(__dirname, 'missing-wut-test.exe'), []), {code:'ENOENT'})
})

test('silent installer timeout cannot produce a passing launch', async () => {
  await assert.rejects(silentInstaller(process.execPath, ['-e', 'setInterval(()=>{},1000)'], 250), {name:'AbortError'})
})

const {spawn} = require('node:child_process')
const {closeApp, cleanupSmoke} = require('./close-app.cjs')

test('profile cleanup waits for the real process exit after browser disconnect', async () => {
  const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},120)'], {stdio:'ignore'})
  await cleanupSmoke(null, () => closeApp(child, async () => {}, 'fixture'), async () => {
    assert.equal(child.exitCode, 0)
  })
})

test('a stalled test child is reaped and cannot count as a clean exit', async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], {stdio:'ignore'})
  await assert.rejects(closeApp(child, async () => {}, 'fixture', 250), /did not shut down/)
  assert.ok(child.exitCode !== null || child.signalCode !== null)
})

test('a locked profile preserves the earlier launch failure and all cleanup errors', async () => {
  const first = Error('portable launch')
  const close = Error('wrapper shutdown')
  const locked = Error('EBUSY')
  await assert.rejects(cleanupSmoke(first, () => { throw close }, () => { throw locked }), error => {
    assert.equal(error.cause, first)
    assert.deepEqual(error.errors, [first, close, locked])
    return true
  })
  await assert.rejects(cleanupSmoke(null, () => { throw locked }), /EBUSY/)
})
