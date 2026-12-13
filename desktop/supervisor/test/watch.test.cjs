'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { setTimeout: sleep } = require('node:timers/promises')
const { watch } = require('../watch.cjs')
const { state } = require('../state.cjs')
const { systemd, launchd } = require('../startup.cjs')

async function until(predicate) {
  for (let i = 0; i < 400; i++) {
    if (predicate()) return
    await sleep(15)
  }
  assert.fail('Supervisor did not reach expected state')
}
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wut-watch-'))
  const store = state(root)
  let watcher
  const mode = value => fs.writeFileSync(path.join(root, 'mode'), value)
  const starts = () => {
    try { return fs.readFileSync(path.join(root, 'starts'), 'utf8').trim().split('\n') }
    catch { return [] }
  }
  function boot() {
    watcher = watch(store, {
      runtime: path.join(__dirname, 'runtime-fixture.cjs'), every: 25,
      timeout: 600, shutdown: 100, minimum: 120, maximum: 480, stable: 6000
    })
    return watcher
  }
  t.after(async () => {
    await watcher?.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  mode('Online')
  store.set(true)
  return { store, mode, starts, boot }
}

test('crashed and blocked runtime are replaced with increasing delay, owner stop cancels recovery', async t => {
  const { store, mode, starts, boot } = fixture(t)
  const watcher = boot()
  await until(() => store.status().status === 'Online')
  mode('crash')
  await until(() => store.read('health').failures === 1)
  mode('Online')
  await until(() => starts().length === 2 && store.status().status === 'Online')
  mode('hang')
  await until(() => store.read('health').failures === 2)
  const health = store.read('health')
  assert.ok(health.next - health.at > 120)
  mode('Online')
  await until(() => starts().length === 3 && store.status().status === 'Online')
  assert.equal(new Set(starts()).size, 3)
  mode('crash')
  await until(() => store.read('health').failures === 3)
  store.set(false)
  await sleep(550)
  assert.equal(starts().length, 3)
  assert.deepEqual(store.status(), { enabled: false, status: 'Offline' })
  await watcher.close()
})

test('lost network recovers on same process, simulated reboot restores only a persisted opt-in', async t => {
  const { store, mode, starts, boot } = fixture(t)
  const watcher = boot()
  await until(() => store.status().status === 'Online')
  const persisted = store.intent()
  mode('Unreachable')
  await until(() => store.status().status === 'Unreachable')
  await sleep(680)
  mode('Online')
  await until(() => store.status().status === 'Online')
  assert.equal(starts().length, 1)
  await watcher.close()
  const restored = boot()
  await until(() => starts().length === 2 && store.status().status === 'Online')
  assert.equal(store.intent(), persisted)
  store.set(false)
  await restored.close()
  const stopped = boot()
  await sleep(160)
  assert.equal(starts().length, 2)
  await stopped.close()
})

test('stale health, malformed consent, and new revision never report old Online state', t => {
  const { store } = fixture(t)
  store.write('health', { revision: store.intent(), status: 'Online', at: Date.now() - 60000 })
  assert.equal(store.status().status, 'Unreachable')
  store.write('intent', { enabled: 'true' })
  assert.equal(store.status().enabled, false)
  store.set(true)
  assert.equal(store.status().status, 'Recovering')
  assert.throws(() => store.set('false'))
})

test('service templates escape paths and AppImage startup avoids transient mount path', () => {
  const unit = systemd('/opt/Wut $app/%f', '/app/runner', '/A "B"', false)
  assert.ok(unit.includes('/opt/Wut $$app/%%f'))
  assert.ok(unit.includes('"/A \\"B\\""'))
  const image = systemd('/Home/Wut.AppImage', '/tmp/mount_1', '/tmp/data', true)
  assert.match(image, /--wut-supervisor/)
  assert.doesNotMatch(image, /mount_1|ELECTRON_RUN_AS_NODE/)
  const plist = launchd('/App/A&B', '/runner', '/data/<abc>')
  assert.match(plist, /A&amp;B/)
  assert.match(plist, /&lt;abc&gt;/)
})
