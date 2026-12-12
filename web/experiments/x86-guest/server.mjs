import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ASSETS } from './contract.mjs';

const ROOT = new URL('./', import.meta.url), PREFIX = '/experiments/x86-guest/';
export const SERVED_FILES = Object.freeze([
  'index.html', 'main.mjs', 'controller.mjs', 'contract.mjs', 'guest-worker.mjs', 'style.css', 'icon.svg',
  'owned-counter.rom', 'vendor/libv86.mjs', 'vendor/v86.wasm', 'vendor/v86-fallback.wasm',
  'LICENSE.OWNED.txt', 'vendor/LICENSE', 'vendor/LICENSE.MIT', 'vendor/SOFTFLOAT_NOTICE.txt',
  'vendor/SOFTFLOAT_ALL_NOTICES.txt', 'vendor/ZSTD_LICENSE.txt', 'vendor/ZSTD_NOTICES.txt',
]);
export const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; connect-src 'self'; worker-src 'self' blob:; img-src __OWNED_ICON__; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export async function startServer({ fixtures = false } = {}) {
  const files = new Map(await Promise.all(SERVED_FILES.map(async name => [PREFIX + name, await readFile(new URL(name, ROOT))])));
  for (const asset of Object.values(ASSETS)) {
    const bytes = files.get(PREFIX + asset.path);
    if (!bytes || bytes.byteLength !== asset.bytes || hash(bytes) !== asset.sha256) throw new Error('server-pinned-asset-mismatch: ' + asset.path);
  }
  const events = [], held = [], sockets = new Set(); let origin, nextFault = null;
  const server = createServer((req, res) => {
    const url = new URL(req.url, origin); const path = url.pathname === PREFIX ? PREFIX + 'index.html' : url.pathname;
    const event = { method: req.method, path: url.pathname, status: null, closed: false }; events.push(event);
    res.on('close', () => { event.closed = true; });
    res.setHeader('Content-Security-Policy', CSP.replace('__OWNED_ICON__', origin + PREFIX + 'icon.svg'));
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' || url.search || !files.has(path)) { event.status = req.method === 'GET' ? 404 : 405; res.writeHead(event.status); res.end(); return; }
    const fault = nextFault && path === PREFIX + nextFault.path ? nextFault : null;
    if (fault) nextFault = null;
    let bytes = files.get(path);
    if (fault?.mode === 'corrupt') { bytes = Buffer.from(bytes); bytes[0] ^= 1; event.fixture = 'actual-corrupt-owned-response'; }
    const type = path.endsWith('.mjs') ? 'text/javascript' : path.endsWith('.html') ? 'text/html' : path.endsWith('.css') ? 'text/css' : path.endsWith('.wasm') ? 'application/wasm' : path.endsWith('.svg') ? 'image/svg+xml' : path.endsWith('.rom') ? 'application/octet-stream' : 'text/plain';
    event.status = 200; res.writeHead(200, { 'Content-Type': type, 'Content-Length': bytes.byteLength });
    if (fault?.mode === 'hold') { event.fixture = 'actual-held-owned-response'; res.flushHeaders(); held.push({ res, bytes, event }); return; }
    res.end(bytes);
  });
  server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); origin = 'http://127.0.0.1:' + server.address().port;
  return { origin, url: origin + PREFIX, events, held,
    arm(mode, path) { if (!fixtures || nextFault || !['corrupt', 'hold'].includes(mode) || !['owned-counter.rom', 'vendor/v86.wasm', 'guest-worker.mjs'].includes(path)) throw new Error('fixture-not-permitted'); nextFault = { mode, path }; },
    release(index) { const item = held[index]; if (!fixtures || !item) throw new Error('unknown-held-response'); item.event.releasedAfterClose = item.res.destroyed; item.res.end(item.bytes); },
    async close() { for (const socket of sockets) socket.destroy(); await new Promise(resolve => server.close(resolve)); },
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await startServer(); console.log(server.url);
  process.on('SIGINT', () => { void server.close(); }); process.on('SIGTERM', () => { void server.close(); });
}
