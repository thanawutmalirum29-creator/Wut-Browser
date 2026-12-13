'use strict'
// Run on a machine with desktop and cloud/public dependencies and Chromium.
// No cloud account, site navigation, system service registration or external endpoint.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { once } = require('node:events')
const { setTimeout: sleep } = require('node:timers/promises')

async function waitFor(test, label) {
  // Include the sandboxed Chromium preflight and potential first retry.
  const deadline = Date.now() + 100000
  while (Date.now() < deadline) {
    const result = await test()
    if (result) return result
    await sleep(100)
  }
  assert.fail('Timed out waiting for ' + label)
}

test('a supervised Electron Node process restores the same host across gateway outages', async t => {
  const { createGateway } = await import('../../../cloud/public/server.mjs')
  const project = path.resolve(__dirname, '../..')
  const root = fs.mkdtempSync(path.join(project, '.supervisor-check-'))
  const active = new Set()
  async function start(port = 0) {
    const gateway = createGateway()
    gateway.listen(port, '127.0.0.1')
    await once(gateway, 'listening')
    active.add(gateway)
    const address = gateway.address().port
    const origin = 'http://127.0.0.1:' + address
    return { origin, port: address,
      list: async () => (await (await fetch(origin + '/v1/hosts')).json()).hosts,
      stop() { active.delete(gateway); return gateway.shutdown() } }
  }
  for (const part of ['host', 'supervisor']) {
    fs.cpSync(path.join(project, part), path.join(root, part), {
      recursive: true, filter: name => !['test', 'tests'].includes(path.basename(name))
    })
  }
  fs.mkdirSync(path.join(root, 'host/vendor'), { recursive: true })
  for (const file of ['control.mjs', 'runtime.mjs']) {
    fs.copyFileSync(path.join(project, '../cloud', file), path.join(root, 'host/vendor', file))
  }
  const { createSupervisor } = require(path.join(root, 'supervisor/index.cjs'))
  const host = createSupervisor({ userData: path.join(root, 'profile'), executable: require('electron'), packaged: false })
  t.after(async () => {
    await host.setHost(false)
    await sleep(2300)
    await Promise.all([...active].map(s => s.shutdown()))
    fs.rmSync(root, { recursive: true, force: true })
  })
  const primary = await start()
  const backup = await start()
  fs.writeFileSync(path.join(root, 'network.json'), JSON.stringify({ gateway: primary.origin, backup: backup.origin }))
  assert.equal((await host.hostStatus()).enabled, false)
  await host.setHost(true)
  await waitFor(async () => (await host.hostStatus()).status === 'Online', 'supervised runtime to register')
  const first = await waitFor(async () => (await primary.list())[0], 'primary enrollment')
  await primary.stop()
  const second = await waitFor(async () => (await backup.list())[0], 'backup enrollment')
  assert.equal(first.id, second.id)
  await backup.stop()
  await waitFor(async () => (await host.hostStatus()).status === 'Unreachable', 'offline status')
  const restored = await start(primary.port)
  const after = await waitFor(async () => (await restored.list())[0], 'reconnection')
  assert.equal(first.id, after.id)
  await host.setHost(false)
  await waitFor(async () => (await restored.list()).length === 0, 'owner stop')
  assert.equal((await host.hostStatus()).status, 'Offline')
})
