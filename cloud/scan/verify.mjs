import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { glob, readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

const pages = 'https://wut-browser-web.pages.dev'
const relay = process.env.WUT_SCAN_ORIGIN
assert.equal(relay, 'https://wut-scan-qr.thanawutmalirum29.workers.dev')
const dist = new URL('../../web/dist/', import.meta.url)
const manifest = JSON.parse(await readFile(new URL('shell-manifest.json', dist), 'utf8'))
// Include online-only files such as the release key, channel and update receipt.
// Use Pages' canonical URLs so an unexpected redirect still fails verification.
const routes = new Map()
for await (const file of glob('**/*.*', {cwd: dist})) {
  const path = ('/' + file).replace(/\/index\.html$/, '/').replace(/\.html$/, '')
  assert.match(path, /^\/[a-zA-Z0-9._/-]*$/)
  assert.ok(!routes.has(path), 'Duplicate route ' + path)
  routes.set(path, file)
}
for (const path of ['/', '/sw.js', '/wut-update.json', '/shell-manifest.json', ...manifest.assets.map(asset => asset.path)]) {
  assert.ok(routes.has(path), 'Missing file for ' + path)
}

async function checkRoute(path) {
  const expected = await readFile(new URL(routes.get(path), dist))
  for (const site of [pages, relay]) {
    const response = await fetch(site + path, {
      redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(12000)
    })
    assert.equal(response.status, 200, site + path + ' HTTP ' + response.status)
    assert.ok(expected.equals(Buffer.from(await response.arrayBuffer())), site + path + ' differs from ' + manifest.build)
  }
}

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
  // Check the manifest before its assets. Pages can still be promoting the pin.
  await checkRoute('/shell-manifest.json')
  const assets = [...routes.keys()].filter(path => path !== '/shell-manifest.json')
  for (let i = 0; i < assets.length; i += 4) {
    await Promise.all(assets.slice(i, i + 4).map(checkRoute))
  }
}

// Allow time for propagation to the runner's edge location.
for (let attempt = 1; ; attempt++) {
  try {
    await checkDeployment()
    console.log('Wut QR accepts Pages pairing requests. Both sites match', manifest.build, 'on', routes.size, 'routes.')
    break
  } catch (error) {
    if (attempt === 10) throw error
    console.warn('Waiting for deployment', attempt, error.message)
    await delay(4000)
  }
}
