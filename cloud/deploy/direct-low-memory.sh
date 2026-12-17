#!/usr/bin/env bash
# Single sandboxed Chromium in an isolated, CPU and RAM limited local Host.
# This measures Host snapshots and input, not external network latency.
set -euo pipefail
cd "$(dirname "$0")/../.."
docker run --rm -i --cpus 1 --memory 1g --memory-swap 1g --network none \
  --read-only --cap-drop ALL --security-opt no-new-privileges:true \
  --security-opt seccomp=./cloud/deploy/container-seccomp.json \
  --tmpfs /tmp:rw,nosuid,nodev,size=512m,mode=1777 --shm-size 512m \
  --entrypoint node "${1:-wut-cloud-host:0.5.2}" --input-type=module - <<'JS'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { hostState } from './host/state.mjs'
import { sessions } from './host/sessions.mjs'
import { monitor } from './host/vendor/runtime.mjs'
const directory = '/var/lib/wut'
const executablePath = '/usr/bin/chromium'
const measure = monitor(executablePath)
const first = await measure()
assert.equal(first.totalMiB, 1024, 'Docker must enforce the memory limit')
assert.equal(first.cores, 1, 'Docker must enforce the CPU limit')
const url = 'https://fixture.example.test/'
let fixture
const pool = await sessions({ store: await hostState(directory), directory, executablePath, measure,
  async onPage(page) {
    fixture = page
    await page.route(url, route => route.fulfill({ contentType: 'text/html', body:
      '<!doctype html><style>input{caret-color:transparent}</style><input autofocus>' }))
  } })
try {
  const session = randomBytes(32).toString('hex')
  const call = (op, params) => pool.execute({ session, op, ...params })
  await call('open', { url, height: 360, fps: 1 })
  await fixture.waitForSelector('input:focus')
  assert.deepEqual(fixture.viewportSize(), { width: 640, height: 360 })
  const capture = { height: 360, fps: 1, jpeg: 65 }
  const image = await call('frame', { capture })
  assert.ok(image.data?.startsWith('/9j/'))
  await sleep(1050)
  assert.equal((await call('frame', { capture, known: image.hash })).data, null)
  const start = performance.now()
  const text = 'ทดสอบ Wut 123'
  const result = await call('control', { seq: 1, commands: [{ op: 'insert', text, typed: true }] })
  const ackMs = Math.round(performance.now() - start)
  assert.ok(result.results[0].ok)
  assert.equal(await fixture.inputValue('input'), text)
  const changed = await call('frame', { capture, known: image.hash })
  assert.ok(changed.data?.startsWith('/9j/'))
  await sleep(2100) // sample after the telemetry cache expires
  const { cores, totalMiB, freeMiB, swapMiB, cpuPercent } = await measure()
  console.log(JSON.stringify({ scope: 'isolated Docker, one local document, no network', cores,
    totalMiB, freeMiB, swapMiB, cpuPercent, ackMs, imageBytes: Buffer.byteLength(changed.data, 'base64') }))
} finally { await pool.stop() }
JS
