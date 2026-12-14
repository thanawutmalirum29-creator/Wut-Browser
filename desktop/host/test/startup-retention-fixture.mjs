// Invoked only by startup-retention.test.mjs in a separate Node process.
// Chromium is stubbed; durable AES state, consent and native TCP are real.
import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { state } from '../../supervisor/state.cjs'
import { hostState } from '../state.mjs'

const scenario = process.argv[2]
assert.ok(['retained', 'revoked', 'superseded'].includes(scenario))
const launched = []
let closed = 0, onLaunch = () => {}
mock.module(new URL('../browser.mjs', import.meta.url), { namedExports: {
  checkBrowser: async () => {}, heights: [360], rates: [1],
  launchTab: async ({ state: record }) => {
    launched.push(structuredClone(record))
    // No await precedes this hook: consent changes before sessions() returns
    // its pool and startHost() attempts the peer listener.
    onLaunch()
    let stopped = false
    return { probe: async () => {}, execute: async () => ({}), close: async () => {
      assert.equal(stopped, false, 'each restored browser closes exactly once')
      stopped = true
      closed++
    } }
  }
} })
process.env.WUT_CHROMIUM = process.execPath // Executability check only; see browser stub above.
const { startHost } = await import('../index.mjs')
const directory = await mkdtemp(join(tmpdir(), 'wut-startup-retention-'))
const blocker = createServer()
const abort = new AbortController()
let stop
const exists = path => stat(path).then(() => true, error => {
  if (error.code === 'ENOENT') return false
  throw error
})

try {
  const ownerStore = state(directory)
  ownerStore.set(true)
  const revision = ownerStore.intent()
  ownerStore.write('last-owner-consent', revision)
  ownerStore.write('operator-setting', { marker: 'keep owner settings' })
  const machine = join(directory, 'machine')
  const persisted = await hostState(machine)
  const record = { session: randomBytes(32).toString('hex'), tabId: randomUUID(),
    profileId: randomUUID(), seq: 4, url: 'https://retained.example.test/',
    view: { width: 640, height: 480 }, height: 360, fps: 1, seen: Date.now() }
  const profile = join(machine, 'profiles', record.profileId)
  const marker = join(profile, 'owner-session-marker')
  await mkdir(profile, { recursive: true })
  await writeFile(marker, 'retained cookie/profile marker')
  await persisted.save([record])
  const identity = await readFile(join(machine, 'identity.pem'))
  assert.equal((await readFile(join(machine, 'tabs.bin'))).includes(record.url), false)
  const networkFile = join(directory, 'network.json')
  await writeFile(networkFile, '{}')
  const options = { directory: machine, signal: abort.signal, networkFile,
    report() {}, owner: { store: ownerStore, revision } }

  // The real peer listener has one fixed port. No other test file starts it;
  // these scenarios run sequentially, and the blocker is always closed below.
  blocker.listen(49637)
  await once(blocker, 'listening')
  let newRevision
  onLaunch = () => {
    if (scenario === 'retained') return
    ownerStore.set(false)
    if (scenario === 'superseded') {
      ownerStore.set(true)
      newRevision = ownerStore.intent()
      assert.notEqual(newRevision, revision)
      ownerStore.write('operator-setting', { marker: 'new consent settings' })
    }
  }
  let failure
  await assert.rejects(startHost(options), error => {
    failure = error.code
    return error.code === 'EADDRINUSE'
  })
  assert.deepEqual(launched, [record], 'startup restored the actual persisted session before bind failed')
  assert.equal(closed, 1, 'failed startup closed its browser resources')
  const reopened = await hostState(machine)
  assert.equal(reopened.id, persisted.id)
  assert.deepEqual(await readFile(join(machine, 'identity.pem')), identity)

  if (scenario === 'retained') {
    assert.equal(ownerStore.intent(), revision)
    assert.deepEqual(await reopened.load(), [record], 'same consent retains decryptable durable metadata')
    assert.equal(await readFile(marker, 'utf8'), 'retained cookie/profile marker')
    assert.equal((await readFile(join(machine, 'tabs.bin'))).includes(record.url), false)
    await new Promise(resolve => blocker.close(resolve))
    onLaunch = () => {}
    stop = await startHost(options)
    assert.deepEqual(launched, [record, record], 'a fresh startup restores the same session after the listener recovers')
    assert.equal(closed, 1, 'recovered runtime remains alive until owner stop')
    assert.deepEqual(await (await hostState(machine)).load(), [record])
    assert.equal(await readFile(marker, 'utf8'), 'retained cookie/profile marker')
    ownerStore.set(false)
    await stop() // An explicit owner stop still uses the existing forget default.
  } else {
    // watch.cjs waits for the old worker to close before launching the next
    // revision. This old pool owns the old guests; no new pool runs alongside it.
    assert.equal(ownerStore.intent(), scenario === 'superseded' ? newRevision : null)
  }
  assert.deepEqual(await (await hostState(machine)).load(), [])
  assert.equal(await exists(join(machine, 'tabs.bin')), false)
  assert.equal(await exists(profile), false)
  assert.equal(closed, launched.length)
  assert.deepEqual(await readFile(join(machine, 'identity.pem')), identity)
  assert.deepEqual(ownerStore.read('operator-setting'), {
    marker: scenario === 'superseded' ? 'new consent settings' : 'keep owner settings'
  })
  assert.equal(ownerStore.read('last-owner-consent'), revision, 'startup cleanup does not rewrite owner activation state')
  process.stdout.write(JSON.stringify({ scenario, failure, launched: launched.length, closed, finalGuestCount: 0 }) + '\n')
} finally {
  await stop?.()
  abort.abort()
  if (blocker.listening) await new Promise(resolve => blocker.close(resolve))
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
}
