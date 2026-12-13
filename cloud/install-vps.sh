#!/usr/bin/env bash
# Installer for an owned Ubuntu/Debian VPS. Do not use on managed sandboxes.
set -Eeuo pipefail
umask 077
ROOT="$(cd -- "$(dirname -- "$0")" && pwd -P)"
STATE="$HOME/.config/wut-cloud"
UNIT="wut-cloud-play.service"
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
show() {
  [[ -s "$STATE/connection.txt" ]] || die "No ready endpoint. See: journalctl --user -u $UNIT -n 50 --no-pager"
  cat "$STATE/connection.txt"
}

serve() {
  source "$STATE/settings.sh"
  cd "$ROOT"
  rm -f "$STATE/connection.txt"
  tunnel_pid="" server_pid="" url="" page="" host=""
  local i
  cleanup() {
    rm -f "$STATE/connection.txt"
    [[ -z "$server_pid" ]] || kill "$server_pid" 2>/dev/null || :
    [[ -z "$tunnel_pid" ]] || kill "$tunnel_pid" 2>/dev/null || :
    wait 2>/dev/null || :
  }
  trap cleanup EXIT
  trap 'exit 0' INT TERM
  case "$WUT_MODE" in
    quick)
      "$STATE/cloudflared" tunnel --no-autoupdate --url http://127.0.0.1:3000 >"$STATE/tunnel.log" 2>&1 &
      tunnel_pid=$!
      for ((i=0; i<60; i++)); do
        kill -0 "$tunnel_pid" 2>/dev/null || die "Quick Tunnel failed. See $STATE/tunnel.log"
        url="$(grep -oE 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' "$STATE/tunnel.log" | grep -v '^https://api\.trycloudflare\.com$' | tail -n 1 || :)"
        if [[ -n "$url" ]] && grep -q 'Registered tunnel connection' "$STATE/tunnel.log"; then break; fi
        sleep 1
      done
      [[ -n "$url" ]] && grep -q 'Registered tunnel connection' "$STATE/tunnel.log" || die "No registered Quick Tunnel. Check authorized network access."
      export WUT_ORIGIN="$url"
      ;;
    existing)
      url="$WUT_ORIGIN"
      ;;
    local)
      unset WUT_ORIGIN
      url="http://127.0.0.1:3000"
      ;;
    *) die "Invalid mode" ;;
  esac
  host="${url#*://}"
  node server.mjs &
  server_pid=$!
  for ((i=0; i<20; i++)); do
    kill -0 "$server_pid" 2>/dev/null || die "Wut server exited"
    page="$(curl -fsS --max-time 2 -H "Host: $host" http://127.0.0.1:3000/ 2>/dev/null || :)"
    [[ "$page" == *"Cloud Play"* ]] && break
    sleep 1
  done
  [[ "$page" == *"Cloud Play"* ]] || die "Local HTTP check failed"
  if [[ "$WUT_MODE" != local ]]; then
    page=""
    for ((i=0; i<8; i++)); do
      page="$(curl -fsS --max-time 8 "$url/" 2>/dev/null || :)"
      [[ "$page" == *"Cloud Play"* ]] && break
      sleep 2
    done
    [[ "$page" == *"Cloud Play"* ]] || die "Public HTTPS check failed"
  fi
  printf 'URL: %s\nKEY: %s\n' "$url" "$WUT_KEYS" >"$STATE/connection.tmp"
  mv -f "$STATE/connection.tmp" "$STATE/connection.txt"
  printf 'Wut HTTP endpoint verified (%s). Remote WebRTC is not verified.\n' "$WUT_MODE"
  if [[ -n "$tunnel_pid" ]]; then
    wait -n "$server_pid" "$tunnel_pid" || :
    die "Server or Tunnel stopped"
  else
    wait "$server_pid" || :
    die "Wut server stopped"
  fi
}

case "${1:-install}" in
  --show) show; exit ;;
  --serve) serve; exit ;;
  install) ;;
  *) die "Usage: bash install-vps.sh [--show]" ;;
esac

[[ "$(id -u)" != 0 ]] || die "Run as a normal VPS user with sudo, not root"
[[ -f "$ROOT/server.mjs" && -f "$ROOT/package-lock.json" && -f "$ROOT/../app/src/main/assets/cloud/index.html" ]] || die "Clone the entire Wut Browser repository first"
[[ -r /etc/os-release ]] || die "Linux required"
source /etc/os-release
case "$ID:$VERSION_ID" in
  ubuntu:22.04|ubuntu:24.04|ubuntu:26.04|debian:12|debian:13) ;;
  *) die "Supported hosts: Ubuntu 22.04/24.04/26.04 or Debian 12/13" ;;
esac
case "$(uname -m)" in
  x86_64) arch=x64; cfarch=amd64 ;;
  aarch64|arm64) arch=arm64; cfarch=arm64 ;;
  *) die "Unsupported CPU architecture" ;;
esac
# Only on an authorized VPS, not a provider-managed computer with blocked traffic.
command -v sudo >/dev/null || die "sudo required"
sudo -v
command -v systemctl >/dev/null || die "systemd required"
systemctl --user show-environment >/dev/null || die "Use a normal SSH login with a working systemd user session"
if systemctl --user is-active --quiet "$UNIT"; then
  die "Service already running. Use --show, or stop it explicitly before reinstalling."
fi
mkdir -p "$STATE" "$HOME/.config/systemd/user"
chmod 700 "$STATE"
[[ "$ROOT" =~ ^/[A-Za-z0-9_./-]+$ ]] || die "Use a repository path without spaces or special characters"

export WUT_MODE="${WUT_MODE:-quick}"
case "$WUT_MODE" in
  quick|local) unset WUT_ORIGIN ;;
  existing) [[ "${WUT_ORIGIN:-}" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?$ ]] || die "Set WUT_ORIGIN to your existing HTTPS origin" ;;
  *) die "WUT_MODE must be quick, local, or existing" ;;
esac
if [[ "$WUT_MODE" == quick ]]; then
  printf 'Quick Tunnel is temporary and exposes HTTPS to the internet. Only use on your authorized VPS.\n'
fi

sudo apt-get update
sudo apt-get install -y ca-certificates curl xz-utils openssl git iproute2
[[ -z "$(ss -H -ltn 'sport = :3000')" ]] || die "Port 3000 is already occupied"
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
# Download official Node 22 LTS binaries; verify the published SHA-256 list.
base=https://nodejs.org/dist/latest-v22.x
curl -fSL --retry 2 "$base/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt"
archive="$(awk -v a="$arch" '$2 ~ ("^node-v22\\.[0-9]+\\.[0-9]+-linux-" a "\\.tar\\.xz$") {print $2; exit}' "$tmp/SHASUMS256.txt")"
[[ -n "$archive" ]] || die "No supported Node 22 binary in checksum list"
curl -fSL --retry 2 "$base/$archive" -o "$tmp/$archive"
(cd "$tmp"; awk -v f="$archive" '$2 == f' SHASUMS256.txt | sha256sum -c -)
node_dir="$STATE/${archive%.tar.xz}"
if [[ ! -x "$node_dir/bin/node" ]]; then
  tar -xJf "$tmp/$archive" -C "$tmp"
  mv -- "$tmp/${archive%.tar.xz}" "$node_dir"
fi
export PATH="$node_dir/bin:/usr/local/bin:/usr/bin:/bin"
export NODE_USE_SYSTEM_CA=1
export PLAYWRIGHT_BROWSERS_PATH="$STATE/browsers"
node -v
cd "$ROOT"
npm ci --ignore-scripts
# Playwright pins its own Chromium build; install only the matching browser.
./node_modules/.bin/playwright-core install --with-deps chromium
export WUT_CHROMIUM="$(node -p "require('playwright-core').chromium.executablePath()")"
[[ -x "$WUT_CHROMIUM" ]] || die "Chromium missing"
unset WUT_TEST_NO_SANDBOX
node -e "require('playwright-core').chromium.launch({executablePath:process.env.WUT_CHROMIUM,chromiumSandbox:true}).then(b=>b.close()).then(()=>console.log('CHROMIUM OK')).catch(e=>{console.error(e.message);process.exit(1)})"

# Preserve a private random key on reinstall, never print it in service logs.
if [[ -f "$STATE/key" ]]; then
  WUT_KEYS="$(cat "$STATE/key")"
else
  WUT_KEYS="$(openssl rand -hex 16)"
  printf '%s\n' "$WUT_KEYS" >"$STATE/key"
fi
chmod 600 "$STATE/key"
[[ "$WUT_KEYS" =~ ^[A-Za-z0-9_-]{32,128}$ ]] || die "Invalid saved key"
export WUT_KEYS PORT=3000
export WUT_GAMES="${WUT_GAMES:-[]}"
if [[ "${WUT_ADD_WOLVESVILLE:-0}" == 1 ]]; then
  export WUT_GAMES='[{"id":"wolvesville","title":"Wolvesville","url":"https://app.wolvesville.com/"}]'
fi
# Optional owner-authorized STUN/TURN; do not disable TLS or sandbox.
export WUT_STUN="${WUT_STUN:-}" WUT_TURN="${WUT_TURN:-}" WUT_TURN_SECRET="${WUT_TURN_SECRET:-}" WUT_RELAY_ONLY="${WUT_RELAY_ONLY:-0}"
node --input-type=module -e "import {config} from './server.mjs'; config(process.env); console.log('CONFIG OK')" validate.mjs
printf 'Running the owned Orbit Catch benchmark before exposing the service...\n'
timeout 180 npm run bench -- 1 || die "Local streaming benchmark failed; no public service started"
if [[ "$WUT_MODE" == quick ]]; then
  curl -fSL --retry 2 "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$cfarch" -o "$tmp/cloudflared"
  install -m 700 "$tmp/cloudflared" "$STATE/cloudflared"
  "$STATE/cloudflared" --version
fi

# Bash-escaped settings are private and loaded only by this user's service.
{
  for name in PATH NODE_USE_SYSTEM_CA PLAYWRIGHT_BROWSERS_PATH WUT_MODE WUT_CHROMIUM WUT_KEYS PORT WUT_GAMES WUT_STUN WUT_TURN WUT_TURN_SECRET WUT_RELAY_ONLY; do
    printf 'export %s=%q\n' "$name" "${!name}"
  done
  if [[ "$WUT_MODE" == existing ]]; then printf 'export WUT_ORIGIN=%q\n' "$WUT_ORIGIN"; else printf 'unset WUT_ORIGIN\n'; fi
} >"$STATE/settings.sh"
chmod 600 "$STATE/settings.sh"
rm -f "$STATE/connection.txt"
cat >"$HOME/.config/systemd/user/$UNIT" <<EOF
[Unit]
Description=Wut Cloud Play (private VPS)
StartLimitIntervalSec=300
StartLimitBurst=3
[Service]
Type=simple
WorkingDirectory=$ROOT
ExecStart=/bin/bash $ROOT/install-vps.sh --serve
Restart=on-failure
RestartSec=10
UMask=0077
[Install]
WantedBy=default.target
EOF
sudo loginctl enable-linger "$(id -un)"
systemctl --user daemon-reload
systemctl --user enable --now "$UNIT"
for ((i=0; i<180; i++)); do
  if [[ -s "$STATE/connection.txt" ]]; then
    printf '\nSetup complete. Keep the access key private. Quick Tunnel URL may change after restart.\n'
    show
    printf '\nRemote game streaming still needs testing on Android or Safari.\n'
    exit 0
  fi
  sleep 1
done
die "No verified endpoint yet. Check journalctl --user -u $UNIT -n 50 --no-pager and $STATE/tunnel.log (quick mode)"
