'use strict'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { promisify } = require('node:util')
const run = promisify(require('node:child_process').execFile)
const options = { windowsHide: true, timeout: 6000 }

function systemd(executable, script, directory, mounted) {
  // systemd expands dollar signs and specifiers even inside quotes.
  const quote = arg => JSON.stringify(arg).replaceAll('%', '%%').replaceAll('$', () => '$$')
  const args = mounted ? [executable, '--wut-supervisor'] : [executable, script, directory]
  return `[Unit]
Description=Wut Cloud Host Supervisor
[Service]
Type=simple
${mounted ? '' : 'Environment=ELECTRON_RUN_AS_NODE=1'}
ExecStart=${args.map(quote).join(' ')}
Restart=on-failure
RestartSec=10
TimeoutStopSec=8
KillMode=mixed
UMask=0077
[Install]
WantedBy=default.target
`
}
function launchd(executable, script, directory) {
  const strings = [executable, script, directory].map(s =>
    '<string>' + s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') + '</string>').join('')
  return `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>dev.wut.supervisor</string>
<key>ProgramArguments</key><array>${strings}</array>
<key>EnvironmentVariables</key><dict><key>ELECTRON_RUN_AS_NODE</key><string>1</string></dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
<key>ThrottleInterval</key><integer>10</integer>
</dict></plist>
`
}

// AppImage mounts and the Windows portable unpack directory disappear
// when the original UI exits. Start another copy of the durable launcher so
// that its own signed resources remain mounted for the supervisor's lifetime.
function portableLauncher(platform = process.platform, env = process.env) {
  if (platform === 'linux' && path.posix.isAbsolute(env.APPIMAGE || '')) return env.APPIMAGE
  const file = env.PORTABLE_EXECUTABLE_FILE || ''
  if (platform === 'win32' && path.win32.isAbsolute(file) && !/["\r\n]/.test(file) && /\.exe$/i.test(file)) return file
  return null
}

async function startup(enabled, store, executable, script) {
  const home = os.homedir()
  if (process.platform === 'linux') {
    const target = path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'systemd/user')
    const service = 'wut-supervisor.service'
    const file = path.join(target, service)
    const systemctl = (...args) => run('systemctl', ['--user', ...args], options)
    if (enabled) {
      fs.mkdirSync(target, { recursive: true, mode: 0o700 })
      const mounted = portableLauncher()
      fs.writeFileSync(file, systemd(mounted || executable, script, store.directory, !!mounted), { mode: 0o600 })
      await systemctl('daemon-reload')
      await systemctl('enable', '--now', service)
      return 'systemd'
    }
    try { await systemctl('disable', '--now', service) }
    finally { fs.rmSync(file, { force: true }) }
  }
  if (process.platform === 'darwin') {
    const target = path.join(home, 'Library/LaunchAgents')
    const file = path.join(target, 'dev.wut.supervisor.plist')
    const domain = 'gui/' + process.getuid()
    if (enabled) {
      fs.mkdirSync(target, { recursive: true, mode: 0o700 })
      fs.writeFileSync(file, launchd(executable, script, store.directory), { mode: 0o600 })
      await run('launchctl', ['bootstrap', domain, file], options)
      return 'launchd'
    }
    try { await run('launchctl', ['bootout', domain, file], options) }
    finally { fs.rmSync(file, { force: true }) }
  }
  if (process.platform === 'win32') {
    const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
    const reg = path.join(process.env.SystemRoot, 'System32', 'reg.exe')
    if (fs.existsSync(path.join(store.directory, 'managed-service'))) {
      await run(reg, ['delete', key, '/v', 'WutSupervisor', '/f'], options).catch(() => {})
      return 'Windows Service'
    }
    if (enabled) {
      await run(reg, ['add', key, '/v', 'WutSupervisor', '/t', 'REG_SZ', '/d',
        '"' + (portableLauncher() || executable) + '" --wut-supervisor', '/f'], options)
      return 'Windows sign-in'
    }
    await run(reg, ['delete', key, '/v', 'WutSupervisor', '/f'], options)
  }
  return null
}
module.exports = { startup, systemd, launchd, portableLauncher }
