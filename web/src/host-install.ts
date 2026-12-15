// Only the published Stable artifacts are offered here. Verify these pins
// against the signed desktop manifest before changing the installer version.
const version = '0.2.0';
const prefix = 'https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v' + version + '/wut-browser-' + version;
const win = prefix + '-setup.exe';
const deb = prefix + '.deb';
const windowsHash = 'b59aaacb498195d2bd9750edfb71fc421e30c348021cb49704d44481b62b62dd';
const linuxHash = 'dfedc8f592d7220a81477d52e821c7b0e25d9ebb1504e5186c1737734b3226e1';

// Run a local, verified per-user installer. Do not execute a downloaded
// PowerShell script, change policy, open a port or consent to hosting.
const powershell = [
  "& { $ErrorActionPreference='Stop'",
  "if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64') { throw 'Use Windows x64 PowerShell.' }",
  "$dir=Join-Path $env:LOCALAPPDATA 'Programs\\wut-browser'",
  String.raw`$key='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'`,
  `if ((Test-Path -LiteralPath $dir) -or ((Test-Path -LiteralPath $key) -and (Get-ChildItem -LiteralPath $key | Get-ItemProperty | Where-Object { $_.DisplayName -like 'Wut Browser*' }))) { throw 'Already installed. Use Wut Desktop Update Center.' }`,
  "$tmp=New-Item -ItemType Directory -Path (Join-Path $env:LOCALAPPDATA ([guid]::NewGuid().ToString()))",
  "try { $file=Join-Path $tmp.FullName 'setup.exe'",
  `Invoke-WebRequest -UseBasicParsing -Uri '${win}' -OutFile $file`,
  `if ((Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash -ne '${windowsHash}') { throw 'Invalid installer SHA256.' }`,
  "if ((Start-Process -FilePath $file -WorkingDirectory $tmp.FullName -ArgumentList ('/S /D=' + $dir) -Wait -PassThru).ExitCode -ne 0) { throw 'Install failed.' }",
  "Start-Process -FilePath (Join-Path $dir 'Wut Browser.exe') -WorkingDirectory $dir",
  "} finally { Remove-Item -LiteralPath $tmp.FullName -Recurse -Force } }"
].join('; ');

// APT installs required libraries and Chromium. Never launch the desktop as
// root or let an older pin silently replace an existing installation.
const linux = [
  '(set -eu',
  '[ "$(id -u)" != 0 ] && [ "$(dpkg --print-architecture)" = amd64 ] || { echo "Use an x86-64 desktop as a regular user."; exit 1; }',
  '[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] || { echo "Open a graphical desktop session first."; exit 1; }',
  'if dpkg -s wut-browser >/dev/null 2>&1; then echo "Already installed. Use Wut Desktop Update Center."; exit 1; fi',
  'd=$(mktemp -d /tmp/wut.XXXXXXXX)',
  'f="$d/wut.deb"',
  `trap 'rm -f "$f"; rmdir "$d"' EXIT`,
  `curl --proto '=https' --proto-redir '=https' --retry 3 -fsSL -o "$f" '${deb}'`,
  `echo "${linuxHash}  $f" | sha256sum --check --status || { echo "Invalid installer SHA256."; exit 1; }`,
  '[ "$(dpkg-deb -f "$f" Package)" = wut-browser ] && [ "$(dpkg-deb -f "$f" Architecture)" = amd64 ] || exit 1',
  'sudo apt-get --no-remove install -y "$f"',
  'nohup "/opt/Wut Browser/wut-browser" >/dev/null 2>&1 &)'
].join('; ');

export const hostInstall = {
  windows: { url: win, command: powershell, label: 'EXE', hash: windowsHash },
  linux: { url: deb, command: linux, label: 'DEB', hash: linuxHash },
  android: { url: prefix + '.apk', command: '', label: 'APK', hash: 'd87b736c618b6b1652d6395db251668ebe73468d29fdc29a8b4c0a6ac3094517' }
};
