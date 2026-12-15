'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { fork } = require('node:child_process')
const { once } = require('node:events')
const { setTimeout: delay } = require('node:timers/promises')
const { state } = require('../state.cjs')

async function verify(t, mode) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wut-runtime-lock-'))
  const children = []
  t.after(async () => {
    for (const { child, exited } of children) {
      if (child.exitCode == null && child.signalCode == null) child.kill('SIGKILL')
      await exited
    }
    await fs.rm(directory, { recursive: true, force: true, maxRetries: 4 })
  })
  const owner = state(directory)
  owner.set(true)
  function spawn(revision, mode) {
    const child = fork(path.join(__dirname, 'runtime-lock-worker.cjs'), [directory, revision, mode],
      { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], windowsHide: true })
    // Disconnecting IPC from the parent can leave 'close' pending after the
    // process has exited. The OS releases the lock on exit, independent of stdio.
    const exited = once(child, 'exit')
    const ready = Promise.race([once(child, 'message').then(([message]) => message),
      exited.then(([code]) => ({ exitedBeforeReady: code }))])
    const entry = { child, exited, ready }
    children.push(entry)
    return entry
  }
  const old = spawn(owner.intent(), mode)
  const initial = await old.ready
  assert.equal(initial.ready, true, 'Original runtime lock/setup: ' + JSON.stringify(initial))
  owner.set(false)
  owner.set(true)
  const revision = owner.intent()
  old.child.disconnect() // Model the old daemon vanishing while its worker drains.
  for (let n = 0; n < 100; n++) {
    if (await fs.stat(path.join(directory, 'draining')).then(() => true, () => false)) break
    await delay(10)
  }
  assert.equal(await fs.readFile(path.join(directory, 'draining'), 'utf8'), String(old.child.pid))
  const early = spawn(revision, 'graceful')
  assert.equal((await early.ready).error, 'EADDRINUSE', 'new daemon cannot start a competing runtime writer')
  assert.equal((await early.exited)[0], 1)
  if (mode === 'blocked') old.child.kill('SIGKILL')
  const [code, signal] = await old.exited
  if (mode === 'blocked') assert.equal(signal, 'SIGKILL')
  else assert.equal(code, 0)
  assert.throws(() => process.kill(old.child.pid, 0), error => error.code === 'ESRCH', 'old worker is actually gone')
  const current = spawn(revision, 'graceful')
  assert.equal((await current.ready).ready, true)
  const { hostState } = await import('../../host/state.mjs')
  const store = await hostState(path.join(directory, 'machine'))
  const saved = await store.loadPeerAuthority(revision)
  assert.ok(saved?.route)
  await delay(500)
  assert.deepEqual(await (await hostState(path.join(directory, 'machine'))).loadPeerAuthority(revision), saved,
    'delayed old cleanup cannot erase or replace the new authority')
  current.child.send('exit')
  assert.equal((await current.exited)[0], 0)
}

test('an orphan runtime retains its lifetime lock until delayed encrypted cleanup has exited',
  { timeout: 15000 }, t => verify(t, 'graceful'))
test('a blocked orphan runtime excludes replacement writers until the OS confirms its forced exit',
  { timeout: 15000 }, t => verify(t, 'blocked'))
