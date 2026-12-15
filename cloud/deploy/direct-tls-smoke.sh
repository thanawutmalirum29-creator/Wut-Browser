#!/usr/bin/env bash
# No public names, ACME, published ports, or real grants. Exercise the exact
# route checks used before the installer prints a QR, with an ephemeral test CA.
set -euo pipefail
cd "$(dirname "$0")/../.."
export WUT_DIRECT_HOST=wut.example.test WUT_DIRECT_ORIGIN=https://wut.example.test
export WUT_DIRECT_MODE=lab WUT_PLAYER_ORIGINS=https://player.example.test
dir=$(mktemp -d)
stack=(docker compose -p "wut-lab-$(cat /proc/sys/kernel/random/uuid)" -f cloud/compose.host.yaml
       -f cloud/compose.direct.yaml)
if [[ ${WUT_PREBUILT:-0} == 1 ]]; then stack+=(-f cloud/compose.prebuilt.yaml); fi
stack+=(-f "$dir/lab.yaml")
cleanup() {
  "${stack[@]}" down --volumes --timeout 15 >&2
  rm -f "$dir/lab.yaml" "$dir/Caddyfile"
  rmdir "$dir"
}
trap cleanup EXIT
sed '/^(dns) {/i (lab) {\n  tls internal\n}\n' cloud/deploy/Direct.Caddyfile >"$dir/Caddyfile"
chmod 644 "$dir/Caddyfile"
cat >"$dir/lab.yaml" <<YAML
services:
  https:
    ports: !reset []
    networks:
      default:
        aliases: [wut.example.test]
    volumes:
      - $dir/Caddyfile:/etc/caddy/Caddyfile:ro
networks:
  default:
    internal: true
YAML
"${stack[@]}" run --rm --no-deps -T host preflight >&2
"${stack[@]}" up -d --no-build --pull never >&2
for attempt in {1..60}; do
  if "${stack[@]}" exec -T host test -S /run/wut/direct.sock &&
     "${stack[@]}" exec -T https test -r /data/caddy/pki/authorities/local/root.crt; then break; fi
  [[ $attempt -lt 60 ]] || { "${stack[@]}" logs --tail 8 >&2; exit 1; }
  sleep 1
done
"${stack[@]}" exec -T https cat /data/caddy/pki/authorities/local/root.crt |
  "${stack[@]}" exec -T host sh -c 'cat >/tmp/lab.crt'
"${stack[@]}" exec -T -e NODE_EXTRA_CA_CERTS=/tmp/lab.crt host node --input-type=module - <<'JS'
import assert from 'node:assert/strict'
import { state } from './supervisor/state.cjs'
import { hostState } from './host/state.mjs'
import { pairing } from './public/direct.mjs'
import { verifyRoutes, terminalInvitation } from './public/direct-cli.mjs'
const store = state('/var/lib/wut')
const { id } = await hostState('/var/lib/wut/machine')
const origin = process.env.WUT_DIRECT_ORIGIN
const pairs = pairing({ state: store, origin, id, revision: store.intent() })
await assert.rejects(verifyRoutes({ origin, player: 'https://denied.example.test', id, pairs }), /CORS/)
assert.equal(store.read('direct-invite'), null)
await verifyRoutes({ origin, player: process.env.WUT_PLAYER_ORIGINS, id, pairs })
const code = pairs.issue()
assert.ok(code.startsWith('WUT1.') && terminalInvitation(code).includes('█'))
assert.equal(pairs.devices().length, 0)
console.log('Isolated Caddy TLS, denied/allowed preflight, HTTPS, WSS, HMAC and private terminal QR passed')
JS
