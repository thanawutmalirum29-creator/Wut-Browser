'use strict'
const fs = require('node:fs/promises')
const {once} = require('node:events')
const {execFile, spawn} = require('node:child_process')
const {promisify} = require('node:util')
const path = require('node:path')
const assert = require('node:assert/strict')
const {smoke} = require('./desktop-smoke.cjs')
const {launchPortable} = require('./portable.cjs')
const {cleanupSmoke} = require('./close-app.cjs')
const {version} = require('../package.json')
const run = promisify(execFile)
const archive = suffix => path.resolve(__dirname, '../dist/wut-browser-' + version + suffix)

async function linux(directory) {
  const deb = archive('.deb')
  assert.equal((await run('dpkg-deb', ['--field', deb, 'Version'])).stdout.trim(), version)
  assert.equal((await run('dpkg-deb', ['--field', deb, 'Package'])).stdout.trim(), 'wut-browser')
  assert.equal((await run('dpkg-deb', ['--field', deb, 'Architecture'])).stdout.trim(), 'amd64')
  await run('dpkg-deb', ['--extract', deb, directory])
  await smoke(path.join(directory, 'opt/Wut Browser/wut-browser'), {quick:true})
  await run(archive('.AppImage'), ['--appimage-extract'], {cwd:directory, maxBuffer:10 * 1024 ** 2})
  await smoke(path.join(directory, 'squashfs-root/wut-browser'), {quick:true})
}

// Silent installers have no output contract. Inheriting an execFile pipe
// in a descendant can keep its close event pending after the installer exited.
// Follow the actual process and reject failures, signals and stalled children.
async function silentInstaller(executable, args, timeout = 120000) {
  const child = spawn(executable, args, {
    stdio:'ignore', windowsVerbatimArguments:true, windowsHide:true, signal:AbortSignal.timeout(timeout)
  })
  const [code, signal] = await once(child, 'exit')
  assert.equal(code, 0, path.basename(executable) + ' failed (' + (signal || code) + ')')
}

// Only run the installer on the disposable Windows CI runner. Silent NSIS
// installation writes per-user registration and shortcuts, even with /D.
async function windows(directory) {
  if (process.env.GITHUB_ACTIONS !== 'true') throw Error('Use a disposable Windows CI runner')
  const install = path.join(directory, 'wut')
  const exe = path.join(install, 'Wut Browser.exe')
  console.log('Installing the Windows setup package')
  await silentInstaller(archive('-setup.exe'), ['/S', '/D=' + install])
  let failure
  try {
    console.log('Checking the installed application')
    await smoke(exe, {quick:true})
  } catch (error) { failure = error }
  await cleanupSmoke(failure, async () => {
    console.log('Removing the installed application')
    await silentInstaller(path.join(install, 'Uninstall Wut Browser.exe'), ['/S', '_?=' + install])
    await assert.rejects(fs.stat(exe), {code:'ENOENT'})
  })
  console.log('Checking the portable package')
  await smoke(archive('-portable.exe'), {quick:true, launcher:launchPortable})
}

async function check() {
  const output = path.join(__dirname, '../test-output')
  await fs.mkdir(output, {recursive:true})
  const directory = await fs.mkdtemp(path.join(output, 'wut-installer-'))
  let failure
  try {
    if (process.platform === 'linux') await linux(directory)
    else if (process.platform === 'win32') await windows(directory)
    else throw Error('Unvalidated installer platform')
  } catch (error) { failure = error }
  await cleanupSmoke(failure, () => fs.rm(directory, {force:true, recursive:true, maxRetries:10}))
}
if (require.main === module) check().catch(error => { console.error(error); process.exitCode = 1 })
module.exports = {silentInstaller}
