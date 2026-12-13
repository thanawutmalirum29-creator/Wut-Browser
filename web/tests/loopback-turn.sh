#!/usr/bin/env bash
# Test-only relay for real WebKit/Chromium streams on an isolated CI runner.
# No public listener, external peers, stored credentials or remote services.
set -euo pipefail
test "$#" -gt 0
work=$(mktemp -d)
trap 'if [[ -n "${pid:-}" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi' EXIT
export WUT_TURN_SECRET="$(openssl rand -hex 32)"
export WUT_TURN="turn:127.0.0.1:36481"
export WUT_RELAY_ONLY=1
turnserver -n --listening-ip=127.0.0.1 --relay-ip=127.0.0.1 --listening-port=36481 \
  --min-port=49300 --max-port=49400 --realm=wut-test.invalid --no-tcp --no-cli \
  --no-tls --no-dtls --no-multicast-peers --allow-loopback-peers --fingerprint \
  --denied-peer-ip=0.0.0.0-255.255.255.255 --allowed-peer-ip=127.0.0.1 \
  --use-auth-secret --static-auth-secret="$WUT_TURN_SECRET" --no-tcp-relay \
  --no-software-attribute --userdb="$work/test.db" --pidfile="$work/test.pid" \
  --log-file="$work/turn.log" --no-stdout-log > "$work/stdout" 2>&1 &
pid=$!
for attempt in {1..50}; do
  kill -0 "$pid"
  [[ -s "$work/test.pid" ]] && break
  sleep .1
done
test -s "$work/test.pid"
"$@"
