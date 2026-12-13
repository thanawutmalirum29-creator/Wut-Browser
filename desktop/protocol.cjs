'use strict'
const fs = require('node:fs')
const path = require('node:path')
const ui = path.join(__dirname, 'app-ui')

const mimeTypes = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.mjs': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.png': 'image/png', '.woff2': 'font/woff2'
}

function resource(input) {
  const url = new URL(input)
  if (url.protocol !== 'wut:' || url.host !== 'app' || url.username || url.password) return
  const file = url.pathname.replace(/\/$/, '/index.html').slice(1)
  if (!file || file.split('/').some(segment => !/^[\w-][\w.-]*$/.test(segment))) return
  return path.join(ui, file)
}

// Only bundled assets can execute in the application origin. A website never
// shares the shell's partition, file access, cookies or preload script.
function register(protocol) {
  const policy = fs.readFileSync(path.join(ui, '_headers'), 'utf8')
    .match(/Content-Security-Policy: ([^\n]+)/i)?.[1]
  if (!policy?.includes("script-src 'self'")) throw Error('Missing web content policy')
  protocol.handle('wut', async request => {
    const file = resource(request.url)
    if (!file || request.method !== 'GET') return new Response(null, {status: 403})
    const headers = {
      'Content-Type': mimeTypes[path.extname(file)] ?? 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': file === path.join(ui, 'network/direct-worker.js')
        ? "default-src 'none'; connect-src https: wss:; base-uri 'none'" : policy,
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
    }
    try { return new Response(await fs.promises.readFile(file), {headers}) }
    catch { return new Response(null, {status: 404}) }
  })
}
module.exports = { register, resource }
