import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { engines, windowAvailable } from '../engines.mjs'
import { browserOptions } from '../egress.mjs'
import { createSupervisor } from '../../supervisor/index.cjs'
import { state } from '../../supervisor/state.cjs'

test('Windows and Linux list only discovered browser engines, respect operator pins and isolate display credentials', async () => {
  const env = { ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\Wut User\\AppData\\Local' }
  const found = await engines({ platform: 'win32', env, resources: '', exists: file => file.endsWith('msedge.exe') })
  assert.deepEqual([...found.keys()], ['edge'])
  assert.equal(found.get('edge'), 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe')
  const linux = await engines({ platform: 'linux', env: {}, resources: '', exists: file => file === '/usr/bin/chromium' })
  assert.deepEqual([...linux.keys()], ['chromium'])
  await assert.rejects(engines({ env: { WUT_CHROMIUM: 'relative' } }), /absolute/)
  const missing = await engines({ platform:'linux', env:{ WUT_CHROMIUM:'/missing' }, exists: file => file !== '/missing' })
  assert.equal(missing.size, 0)
  assert.equal(windowAvailable('linux', {}), false)
  assert.equal(windowAvailable('linux', { DISPLAY: ':2' }), true)
  assert.equal(windowAvailable('win32', { SESSIONNAME: 'Services' }), false)
  const headless = browserOptions('test', 'home', { origin: 'local' })
  assert.equal(headless.headless, true)
  assert.ok(!('XAUTHORITY' in headless.env) && !('DISPLAY' in headless.env))
  const local = browserOptions('test', 'home', { origin: 'local' }, true)
  assert.equal(local.headless, false)
  assert.equal(local.chromiumSandbox, true)
  assert.deepEqual(local.args, headless.args)
})

test('desktop settings reject injected executable paths and stale startup attempts respect session-only consent', async t => {
  const userData = await mkdtemp(join(tmpdir(), 'wut-operator-'))
  t.after(() => rm(userData, { recursive: true, force: true }))
  const supervisor = createSupervisor({ userData, executable: process.execPath, packaged: false, version: '0.2.1' })
  const before = await supervisor.hostStatus()
  assert.equal(before.version, '0.2.1')
  assert.deepEqual(before.options, { engine: 'auto', windowed: false, autostart: false })
  await assert.rejects(supervisor.setHost(true, { ...before.options, engine: process.execPath }))
  assert.equal((await supervisor.hostStatus()).enabled, false)
  const store = state(join(userData, 'supervisor'))
  store.write('host-options', before.options)
  store.set(true)
  const daemon = fileURLToPath(new URL('../../supervisor/daemon.cjs', import.meta.url))
  await promisify(execFile)(process.execPath, [daemon, store.directory], { timeout: 5000 })
  assert.equal(store.read('health'), null)
  assert.ok(store.intent())
})
