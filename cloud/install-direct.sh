#!/usr/bin/env bash
# From an extracted Wut Cloud package, on the target machine with Compose v2.
set -euo pipefail
cd "$(dirname "$0")"
domain=$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')
[[ "$domain" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]] ||
  { echo "Use the DNS hostname pointing to this server." >&2; exit 1; }
export WUT_DIRECT_ORIGIN="https://$domain"
compose=(docker compose -p wut-direct -f compose.host.yaml -f compose.direct.yaml)
control() { "${compose[@]}" exec -T host node deploy/container.cjs "$1"; }
case "${2:-install}" in
  install) "${compose[@]}" up -d --build ;;
  code) ;;
  revoke|disable|enable|health) control "$2"; exit ;;
  *) echo 'Use install, code, revoke, disable, enable or health' >&2; exit 1 ;;
esac
# Never pipe codes to container logs. The terminal receives only a fresh code
# after the real public TLS and WebSocket paths have answered the challenge.
for attempt in {1..36}; do
  if control code 2>/dev/null; then exit 0; fi
  sleep 5
done
echo "Direct endpoint is unreachable. Check DNS, 80/443, TLS, WebSocket forwarding and host consent." >&2
exit 1
