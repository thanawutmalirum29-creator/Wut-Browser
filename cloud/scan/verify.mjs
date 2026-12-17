import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

const pages = 'https://wut-browser-web.pages.dev'
const relay = process.env.WUT_SCAN_ORIGIN
assert.equal(relay, 'https://wut-scan-qr.thanawutmalirum29.workers.dev')
const manifest = JSON.parse(await readFile(new URL('../../web/dist/shell-manifest.json', import.meta.url), 'utf8'))

async function checkDeployment() {
  // Preflight finishes before the Worker looks up a room. No live invitation is needed.
  const route = relay + '/route/' + randomBytes(32).toString('hex')
  const response = await fetch(route, {
    method: 'OPTIONS', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: {
      Origin: pages,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type'
    }
  })
  assert.equal(response.status, 204)
  assert.equal(response.headers.get('access-control-allow-origin'), pages)
  assert.equal(response.headers.get('access-control-allow-methods'), 'POST')
  assert.equal(response.headers.get('access-control-allow-headers')?.toLowerCase(), 'content-type')
  const scanner = await fetch(relay + '/shell-manifest.json', { redirect: 'error', signal: AbortSignal.timeout(8000) })
  assert.equal(scanner.status, 200)
  assert.equal((await scanner.json()).build, manifest.build)
}

// Allow time for propagation to the runner's edge location.
for (let attempt = 1; ; attempt++) {
  try {
    await checkDeployment()
    console.log('Wut QR accepts Pages pairing requests and serves Web build', manifest.build)
    break
  } catch (error) {
    if (attempt === 10) throw error
    await delay(4000)
  }
}
