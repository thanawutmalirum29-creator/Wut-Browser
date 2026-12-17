// Forward only sealed WUT2 packets from the production launcher to its pinned relay.
const site = 'https://wut-browser-web.pages.dev'
const relay = 'https://wut-scan-qr.thanawutmalirum29.workers.dev'
const binary = 'application/octet-stream'

export async function onRequest({ request }) {
  const url = new URL(request.url)
  if (url.origin !== site || url.search || !/^\/route\/[a-f0-9]{64}$/.test(url.pathname)) {
    return new Response(null, { status: 404 })
  }
  if (request.method !== 'POST' || request.headers.get('Origin') !== site) {
    return new Response(null, { status: 403 })
  }
  if (request.headers.get('Content-Type') !== binary) return new Response(null, { status: 415 })
  const size = Number(request.headers.get('Content-Length'))
  if (!Number.isSafeInteger(size) || size < 60 || size > 131072) return new Response(null, { status: 413 })
  const packet = await request.arrayBuffer()
  if (packet.byteLength !== size) return new Response(null, { status: 400 })

  // Never pass along cookies, browser headers, query parameters or redirects.
  const upstream = await fetch(relay + url.pathname, {
    method: 'POST', redirect: 'manual', headers: { 'Content-Type': binary }, body: packet
  })
  const headers = {
    'Cache-Control': 'no-store, no-transform',
    'Content-Type': binary,
    'X-Content-Type-Options': 'nosniff'
  }
  if (!upstream.ok) {
    await upstream.body?.cancel()
    return new Response(null, { status: upstream.status >= 400 ? upstream.status : 502, headers })
  }
  const length = Number(upstream.headers.get('X-Wut-Length') ?? upstream.headers.get('Content-Length'))
  if (upstream.status !== 200 || !Number.isSafeInteger(length) || length < 28 || length > 4194304) {
    await upstream.body?.cancel()
    return new Response(null, { status: 502, headers })
  }
  headers['X-Wut-Length'] = String(length)
  return new Response(upstream.body, { headers })
}
