#!/usr/bin/env bash
# Verify the provider's private HTTP/WS hop on Docker loopback. Public TLS
# and a provider's forwarding rules cannot be tested inside this stack.
set -euo pipefail
cd "$(dirname "$0")/../.."
export WUT_DIRECT_HOST=wut.example.test WUT_DIRECT_ORIGIN=https://wut.example.test WUT_DIRECT_MODE=proxy
export WUT_PROXY_BIND=127.0.0.1 WUT_PROXY_PORT=15473
stack=(docker compose -p "wut-check-$(cat /proc/sys/kernel/random/uuid)" -f cloud/compose.host.yaml
       -f cloud/compose.direct.yaml -f cloud/compose.provider.yaml)
cleanup() {
  "${stack[@]}" down --volumes --timeout 15 >&2
}
trap cleanup EXIT
"${stack[@]}" up -d --no-build >&2
image=$(docker inspect --format '{{.Image}}' "$("${stack[@]}" ps -q host)")
[[ "$image" == "$(docker image inspect --format '{{.Id}}' wut-cloud-host:0.4.2)" ]]
[[ "$("${stack[@]}" port https 8080)" == "127.0.0.1:$WUT_PROXY_PORT" ]]
for attempt in {1..60}; do
  if "${stack[@]}" exec -T host test -S /run/wut/direct.sock &&
      "${stack[@]}" exec -T host node deploy/container.cjs health >/dev/null; then
    break
  fi
  [[ $attempt -lt 60 ]] || { echo 'Host did not become live' >&2; exit 1; }
  sleep 1
done
"${stack[@]}" exec -T host node --input-type=module - <<'JS'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createHmac, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { state } from './supervisor/state.cjs'
import { hostState } from './host/state.mjs'
import { pairing } from './public/direct.mjs'
import { digest } from './public/protocol.mjs'
const { WebSocket } = createRequire(new URL('./public/direct.mjs', import.meta.url))('ws')
const store = state('/var/lib/wut')
const { id } = await hostState('/var/lib/wut/machine')
const origin = process.env.WUT_DIRECT_ORIGIN
const pairs = pairing({ state: store, origin, id, revision: store.intent() })
const key = digest(pairs.probe())
const nonce = randomBytes(32).toString('hex')
const body = JSON.stringify({ id, handle: digest(key), nonce })
const url = 'http://https:8080/v1/direct/probe'
const headers = { 'Content-Type': 'application/json' }
assert.equal((await fetch(url, { method: 'POST', headers, body })).status, 403)
headers['X-Forwarded-Proto'] = 'https'
assert.equal((await fetch('http://https:8080/v1/agent', { headers })).status, 404)
const response = await fetch(url, { method: 'POST', headers, body })
assert.equal(response.status, 200)
function verify(channel, row) {
  const text = ['wut-direct-v1', channel, origin, id, nonce].join('|')
  assert.ok(row.id === id && row.proof === createHmac('sha256', key).update(text).digest('hex'))
}
verify('https', await response.json())
const ws = new WebSocket(url.replace('http:', 'ws:'), { headers })
const signal = AbortSignal.timeout(8000)
await once(ws, 'open', { signal })
ws.send(body)
verify('wss', JSON.parse((await once(ws, 'message', { signal }))[0]))
ws.close()
assert.equal(pairs.devices().length, 0)
assert.notEqual(store.status().status, 'Online')
assert.equal(store.read('direct-invite'), null)
JS
echo "Wut Direct Caddy provider loopback passed $image"
