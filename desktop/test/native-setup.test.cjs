'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { authenticate } = require('../updates.cjs')
const signed = require('./fixtures/desktop-update-0.2.0.json')

test('one-command native installers pin the published signed releases and check the bytes before execution', async () => {
  const { hostInstall } = await import('../../web/src/host-install.ts')
  for (const item of [hostInstall.windows, hostInstall.linux]) {
    const file = item.url.split('/').pop()
    assert.equal(item.url, 'https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.2.0/' + file)
    assert.equal(item.hash, authenticate(signed, '0.2.0', file))
    assert.ok(item.command.includes(item.url))
    assert.ok(item.command.includes(item.hash))
    assert.doesNotMatch(item.command, /\n|Invoke-Expression|Bypass|ExecutionPolicy|--no-sandbox/)
  }
  const { windows, linux } = hostInstall
  assert.ok(windows.command.indexOf('Get-FileHash') < windows.command.indexOf('Start-Process'))
  assert.ok(linux.command.indexOf('sha256sum') < linux.command.indexOf('sudo apt-get'))
  if (process.platform === 'win32') {
    // Parse the exact generated command without running any installer.
    const parsed = spawnSync('powershell.exe', ['-NonInteractive', '-NoProfile', '-Command',
      '$ErrorActionPreference="Stop"; [void][ScriptBlock]::Create($env:WUT_INSTALL_TEST)'],
    { env: { ...process.env, WUT_INSTALL_TEST: windows.command }, encoding: 'utf8' })
    assert.equal(parsed.status, 0, parsed.stderr)
  } else {
    // Replace external commands with shell functions. An invalid download
    // must fail before the package manager is reached.
    const fake = 'id() { echo 1000; }; dpkg() { if [ "$1" = -s ]; then return 1; fi; echo amd64; }; ' +
      'curl() { while [ "$1" != -o ]; do shift; done; echo damaged > "$2"; }; sudo() { echo UNSAFE; exit 3; }; '
    const result = spawnSync('bash', ['-c', fake + linux.command], { env: { ...process.env, DISPLAY: ':10' }, encoding: 'utf8' })
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stdout, /Invalid installer SHA256/)
    assert.doesNotMatch(result.stdout, /UNSAFE/)
  }
})
