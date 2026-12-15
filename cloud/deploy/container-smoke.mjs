// Run from a Linux Docker host after npm --prefix cloud/public ci and a
// --target host build. Test services are only reachable on container loopback.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmodSync, cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'

const image = process.argv[2] || 'wut-cloud-host:0.2.1'
const root = fileURLToPath(new URL('../public/', import.meta.url))
const profile = fileURLToPath(new URL('./container-seccomp.json', import.meta.url))
const name = 'wut-smoke-' + randomUUID()
const files = mkdtempSync(join(os.tmpdir(), 'wut-smoke-'))
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', timeout: 120000 }).trim()
const command = (...args) => docker('exec', name, 'node', ...args)
const cli = cmd => command('deploy/container.cjs', cmd)
const gateway = () => docker('exec', '-d', name, 'node', '/opt/check/server.mjs')

async function expectHost(expected) {
  const deadline = Date.now() + 75000
  while (Date.now() < deadline) {
    const rows = JSON.parse(command('-e', `
      fetch('http://127.0.0.1:8787/v1/hosts').then(r => r.json())
        .then(data => console.log(JSON.stringify(data.hosts)))
        .catch(() => console.log('null'))`))
    if (expected === false && rows?.length === 0) return
    if (expected !== false && rows?.length === 1 && rows[0].status === 'Online') {
      assert.match(rows[0].id, /^[a-f0-9]{64}$/)
      assert.equal(rows[0].unbounded, true)
      if (expected) assert.equal(rows[0].id, expected)
      return rows[0].id
    }
    await wait(1000)
  }
  throw Error('Gateway discovery did not reach expected host count')
}

async function expectHealth(online) {
  const deadline = Date.now() + 40000
  do {
    const status = JSON.parse(command('-e', `
      const { spawnSync } = require('node:child_process')
      const result = spawnSync('node', ['deploy/container.cjs', 'health'], { encoding: 'utf8' })
      console.log(result.stdout.trim() || '{}')`))
    if (status.live && status.enabled === online && status.status === (online ? 'Online' : 'Offline')) {
      assert.equal(JSON.parse(cli('health')).live, true)
      if (online) assert.equal(JSON.parse(cli('ready')).status, 'Online')
      else assert.throws(() => cli('ready'))
      return
    }
    await wait(1000)
  } while (Date.now() < deadline)
  throw Error('Host health did not match gateway registration')
}

let volume, created
try {
  // Stage only public gateway code. The production image contains no
  // gateway, test runtime, controller, host identity or deployment secrets.
  for (const file of readdirSync(root).filter(f => f.endsWith('.mjs')).concat('node_modules')) {
    cpSync(join(root, file), join(files, file), { recursive: true })
  }
  writeFileSync(join(files, 'network.json'), JSON.stringify({ gateway: 'http://127.0.0.1:8787', backup: '' }))
  chmodSync(files, 0o755)
  for (const f of readdirSync(files, { recursive: true, withFileTypes: true })) {
    if (!f.isSymbolicLink()) chmodSync(join(f.parentPath, f.name), f.isDirectory() ? 0o755 : 0o644)
  }
  volume = docker('volume', 'create', name)
  created = docker('run', '-d', '--name', name, '--network', 'none', '--read-only',
    '--security-opt', 'no-new-privileges', '--security-opt', 'seccomp=' + profile, '--cap-drop', 'ALL',
    '--tmpfs', '/tmp:rw,nosuid,nodev,size=512m,mode=1777', '--shm-size', '512m',
    '--env', 'WUT_HOST_ENABLED=1',
    '--mount', 'type=volume,src=' + volume + ',dst=/var/lib/wut',
    '--mount', 'type=bind,src=' + files + ',dst=/opt/check,readonly',
    '--mount', 'type=bind,src=' + join(files, 'network.json') + ',dst=/opt/wut/desktop/network.json,readonly',
    image)
  assert.notEqual(command('-e', 'console.log(process.getuid())'), '0')
  // Worker stderr is private. Detect a missing lock module before polling discovery.
  command('-e', "require('node:assert/strict').equal(typeof require('./supervisor/runtime-lock.cjs').runtimeLock, 'function')")
  gateway()
  const id = await expectHost()
  await expectHealth(true)
  // A container restart also restarts the supervisor and loses every process
  // in the namespace. Only the private volume and owner intent survive.
  docker('restart', '--time', '20', name)
  gateway()
  await expectHost(id)
  await expectHealth(true)
  cli('disable')
  await expectHost(false)
  await expectHealth(false)
  docker('restart', '--time', '20', name)
  gateway()
  await expectHealth(false)
  await expectHost(false)
  cli('enable')
  await expectHost(id)
  await expectHealth(true)
  if (docker('info', '--format', '{{.CgroupDriver}}') !== 'none') {
    execFileSync('bash', [fileURLToPath(new URL('./direct-low-memory.sh', import.meta.url)), image],
      { stdio: 'inherit', timeout: 120000 })
  } else console.error('1 GiB test skipped. Docker cannot enforce cgroups on this machine.')
  console.log('Wut container smoke passed', docker('image', 'inspect', '--format', '{{.Id}}', image))
} catch (error) {
  if (created) {
    console.error(docker('logs', name))
    try { console.error(cli('health')) } catch { /* A stopped container has no CLI. */ }
  }
  throw error
} finally {
  if (created) docker('rm', '--force', name)
  if (volume) docker('volume', 'rm', volume)
  rmSync(files, { recursive: true, force: true })
}
