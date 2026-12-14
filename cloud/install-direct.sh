#!/usr/bin/env bash
# Install once on the owner machine. No credentials enter shell arguments.
set -euo pipefail
cd "$(dirname "$0")"
compose=(docker compose -p wut-direct -f compose.host.yaml)
control() { "${compose[@]}" exec -T host node deploy/container.cjs "$@"; }
invitation() {
  # Keep pipes, redirects and machine consumers free of QR data.
  if [[ -t 1 && -t 2 ]]; then
    local cols rows style=qr
    cols=$(tput cols 2>/dev/null || echo 80)
    rows=$(tput lines 2>/dev/null || echo 24)
    if (( cols < 96 || rows < 48 )); then
      style=compact
      echo 'Zoom out to see the entire QR, or paste the WUT1 code in Cloud Play.' >&2
    fi
    control code "$style"
  else
    control code
  fi
}
# Preserve "install-direct.sh name [command]" as well as zero-argument setup.
endpoint=
case "${1:-install}" in
  install|code|revoke|devices|disable|enable|health) ;;
  *) endpoint=$1; shift ;;
esac
operation=${1:-install}
if (( $# )); then shift; fi
if [[ $operation != install ]]; then
  # The running container owns the selected origin, even after a reboot.
  if [[ -n $endpoint ]]; then
    active=$("${compose[@]}" exec -T host node -p 'process.env.WUT_DIRECT_ORIGIN')
    [[ "https://${endpoint#https://}" == "$active" ]] || { echo "Different Direct host is installed" >&2; exit 1; }
  fi
  case "$operation" in
    revoke)
      if [[ $# -gt 1 || ( $# -eq 1 && ! ${1:-} =~ ^[a-f0-9]{16}$ ) ]]; then echo "Expected one device fingerprint" >&2; exit 1; fi
      control revoke "$@"; exit ;;
    code) (( $# == 0 )) || exit 1; invitation; exit ;;
    devices|disable|enable|health) (( $# == 0 )) || exit 1; control "$operation"; exit ;;
    *) echo 'Use install, code, devices, revoke [device], disable, enable or health' >&2; exit 1 ;;
  esac
fi
(( $# == 0 )) || exit 1
command -v python3 >/dev/null || { echo 'Install Python 3.9+ to detect the public endpoint.' >&2; exit 1; }
choices=$(python3 deploy/direct_endpoint.py "$endpoint")
# The capability-limited Caddy sidecar must be able to read this public,
# credential-free file even when the archive was unpacked under umask 077.
[[ -f deploy/Direct.Caddyfile && ! -L deploy/Direct.Caddyfile ]] || exit 1
if [[ ! -r deploy/Direct.Caddyfile ]] || [[ $(stat -c '%a' deploy/Direct.Caddyfile) != *[4567] ]]; then
  chmod a+r deploy/Direct.Caddyfile
fi
while read -r mode host bind port; do
  export WUT_DIRECT_ORIGIN="https://$host" WUT_DIRECT_HOST="$host" WUT_DIRECT_MODE="$mode"
  stack=("${compose[@]}" -f compose.direct.yaml)
  if [[ $mode == proxy ]]; then
    export WUT_PROXY_BIND="$bind" WUT_PROXY_PORT="$port"
    stack+=(-f compose.provider.yaml)
  fi
  echo "Checking $WUT_DIRECT_ORIGIN ($mode)" >&2
  # Keep stdout exclusively for the invitation. Never put it in service logs.
  if [[ ${WUT_PREBUILT:-0} == 1 ]]; then
    stack+=(-f compose.prebuilt.yaml)
    "${stack[@]}" run --rm --no-deps -T host preflight >&2 ||
      { echo 'Chromium sandbox preflight failed. Check user namespaces, seccomp and available memory.' >&2; exit 1; }
    "${stack[@]}" up -d --no-build --pull never >&2 ||
      { echo 'Failed to start Host/Caddy. Check Docker and conflicts on TCP 80 or 443.' >&2; exit 1; }
  else
    "${stack[@]}" up -d --build >&2
  fi
  # The supervisor checks sandboxed Chromium before creating the socket.
  for attempt in {1..36}; do
    if "${compose[@]}" exec -T host test -S /run/wut/direct.sock && invitation; then exit 0; fi
    sleep 5
  done
  if [[ $mode == proxy ]]; then
    echo "Route provider HTTPS and WebSockets to $bind:$port and forward X-Forwarded-Proto: https." >&2
  else
    echo "Check public TCP 80/443, DNS, certificate issuance and access from this host to its public URL." >&2
  fi
done <<< "$choices"
echo "No verified HTTPS/WSS endpoint. Check host health and owner consent. No code issued." >&2
exit 1
