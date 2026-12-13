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
  const deadline = Date.now() + 20000
  while (Date.now() < deadline) {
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
      runtime: path.join(__dirname, 'runtime-fixture.cjs'), every: 50,
      timeout: 3000, shutdown: 150, minimum: 300, maximum: 1200, stable: 30000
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
  assert.ok(health.next - health.at > 300)
  mode('Online')
  await until(() => starts().length === 3 && store.status().status === 'Online')
  assert.equal(new Set(starts()).size, 3)
  mode('crash')
  await until(() => store.read('health').failures === 3)
  store.set(false)
  await sleep(1400)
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
  await sleep(3200)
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

test('after an interrupted stop revoke guest mappings and generated profiles only', async t => {
  const { store, starts, boot } = fixture(t)
  const { randomUUID } = require('node:crypto')
  const machine = path.join(store.directory, 'machine')
  const guest = path.join(machine, 'profiles', randomUUID())
  const records = ['tabs.bin', 'tabs.bin.new', 'identity.pem', 'turn.json']
  fs.mkdirSync(guest, { recursive: true })
  fs.writeFileSync(path.join(guest, 'persistent-cookie'), 'guest')
  fs.writeFileSync(path.join(machine, 'profiles', 'unrelated'), 'keep')
  for (const file of records) fs.writeFileSync(path.join(machine, file), 'record')
  store.write('last-owner-consent', store.intent())
  store.set(false)
  const watcher = boot()
  await until(() => !fs.existsSync(guest))
  assert.deepEqual(starts(), [])
  assert.deepEqual(records.map(file => fs.existsSync(path.join(machine, file))), [false, false, true, true])
  assert.equal(fs.readFileSync(path.join(machine, 'profiles', 'unrelated'), 'utf8'), 'keep')
  assert.equal(store.read('last-owner-consent'), null)
  await watcher.close()
})

test('service restart no longer reports an earlier worker as live', async t => {
  const { store, boot } = fixture(t)
  const watcher = boot()
  await until(() => store.status().status === 'Online')
  assert.equal(store.read('health').responsive, true)
  await watcher.close()
  assert.deepEqual(store.status(), { enabled: true, status: 'Offline' })
  assert.equal(store.read('health').responsive, false)
  store.write('intent', { enabled: true, revision: 'invalid' })
  assert.equal(store.intent(), null)
})

test('portable startup retains the package path instead of a temporary extraction', () => {
  const { portableLauncher } = require('../startup.cjs')
  const win = 'C:\\Apps\\Wut Browser.exe'
  const env = { PORTABLE_EXECUTABLE_FILE: win, APPIMAGE: '/opt/Wut Browser.AppImage' }
  assert.equal(portableLauncher('win32', env), win)
  assert.equal(portableLauncher('linux', env), env.APPIMAGE)
  assert.equal(portableLauncher('darwin', env), null)
  assert.equal(portableLauncher('win32', { PORTABLE_EXECUTABLE_FILE: 'relative.exe' }), null)
})
