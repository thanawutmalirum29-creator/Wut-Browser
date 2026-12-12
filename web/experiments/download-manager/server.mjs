import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TRUSTED_PACKAGES } from '../wasi-packages/catalog.mjs';
const root = dirname(fileURLToPath(import.meta.url));
export const PREFIX = '/experiments/download-manager/';
export const PRODUCTION_FILES = Object.freeze(['index.html', 'style.css', 'icon.svg', 'main.mjs', 'model.mjs', 'store.mjs', 'manager.mjs',
  '../wasi-packages/catalog.mjs', '../wasi-packages/store.mjs', '../wasi-packages/validation.mjs', '../runtime-coordinator/wasi-adapter.mjs', '../runtime-coordinator/wasi-worker.mjs', '../wasi-preview1/console-host.mjs',
  ...TRUSTED_PACKAGES.map(value => '../wasi-packages/packages/' + value.filename)]);
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; connect-src 'self'; worker-src 'self'; img-src __OWNED_ICON__; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** A loopback development server. Fault controls exist only in this Node API;
 * no browser HTTP route can arm them. The normal server serves pinned originals.
 */
export async function ownedServer({ fixtures = false } = {}) {
  const allowed = new Map(PRODUCTION_FILES.map(file => [new URL(file, 'http://localhost' + PREFIX).pathname, join(root, file)])); allowed.set(PREFIX, join(root, 'index.html'));
  const catalog = new Map(TRUSTED_PACKAGES.map(value => ['/experiments/wasi-packages/packages/' + value.filename, value]));
  const modes = [], events = [], held = [], sockets = new Set();
  const server = createServer(async (request, response) => {
    try {
      const path = new URL(request.url, 'http://localhost').pathname, file = allowed.get(path);
      if (request.method !== 'GET' || !file) { response.writeHead(404).end(); return; }
      // Permit only this exact original Wut icon. No data/inline/external image
      // source is added to accommodate the browser's native favicon loader.
      const iconUrl = 'http://127.0.0.1:' + server.address().port + PREFIX + 'icon.svg';
      response.setHeader('Content-Security-Policy', CSP.replace('__OWNED_ICON__', iconUrl)); response.setHeader('Cache-Control', 'no-store'); response.setHeader('X-Content-Type-Options', 'nosniff'); response.setHeader('Referrer-Policy', 'no-referrer');
      response.setHeader('Content-Type', file.endsWith('.mjs') ? 'text/javascript; charset=utf-8' : file.endsWith('.json') ? 'application/json' : file.endsWith('.css') ? 'text/css; charset=utf-8' : file.endsWith('.svg') ? 'image/svg+xml' : 'text/html; charset=utf-8');
      const bytes = await readFile(file), expected = catalog.get(path);
      if (!expected) { response.end(bytes); return; }
      const mode = modes.shift() ?? 'normal', etag = '"sha256-' + expected.packageSha256 + '"';
      const actualTag = mode === 'changed-etag' || mode === 'mismatched-etag206' ? '"changed-owned-fixture"' : etag;
      const item = { sequence: events.length, mode, path, method: request.method, range: request.headers.range ?? null, ifRange: request.headers['if-range'] ?? null, status: 200, etag: mode === 'no-etag-hold' ? null : actualTag, written: 0, ended: false, closed: false, at: Date.now() }; events.push(item);
      response.once('close', () => { item.closed = true; item.closedAt = Date.now(); });
      let offset = 0;
      if (request.headers.range && mode !== 'ignore-range' && (request.headers['if-range'] === actualTag || mode === 'mismatched-etag206')) {
        const match = /^bytes=(0|[1-9][0-9]*)-$/.exec(request.headers.range);
        if (!match || Number(match[1]) >= bytes.length) { item.status = 416; response.writeHead(416, { 'Content-Range': 'bytes */' + bytes.length }).end(); return; }
        offset = Number(match[1]); item.status = 206;
        response.setHeader('Content-Range', 'bytes ' + (mode === 'wrong-range' ? offset + 1 : offset) + '-' + (bytes.length - 1) + '/' + bytes.length);
      }
      if (mode !== 'no-etag-hold') response.setHeader('ETag', actualTag);
      response.setHeader('Accept-Ranges', 'bytes');
      const payload = Buffer.from(bytes.subarray(offset)); if (mode === 'corrupt') { const whitespace = payload.indexOf(10); payload[whitespace >= 0 ? whitespace : 0] = 32; }
      response.setHeader('Content-Length', mode === 'size-mismatch' ? payload.length + 1 : payload.length);
      response.writeHead(item.status); item.offset = offset; item.contentRange = response.getHeader('Content-Range') ?? null; item.contentLength = Number(response.getHeader('Content-Length'));
      if (['hold', 'no-etag-hold'].includes(mode)) {
        const count = Math.min(128, payload.length - 1); response.flushHeaders(); response.write(payload.subarray(0, count)); item.written = count;
        held.push({ item, response, remaining: payload.subarray(count), resolved: false }); return;
      }
      item.written = payload.length; item.ended = true; response.end(payload);
    } catch { if (!response.headersSent) response.writeHead(500); response.end(); }
  });
  server.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const requireFixtures = () => { if (!fixtures) throw new Error('fixture-controls-disabled'); };
  return { origin: 'http://127.0.0.1:' + server.address().port, events, held,
    arm(mode) { requireFixtures(); if (!['hold', 'normal', 'ignore-range', 'changed-etag', 'mismatched-etag206', 'wrong-range', 'corrupt', 'size-mismatch', 'no-etag-hold'].includes(mode)) throw new Error('unknown-fixture-mode'); modes.push(mode); },
    release(index) { requireFixtures(); const value = held[index]; if (!value || value.resolved) throw new Error('held-response-not-pending'); value.resolved = true; value.item.lateReleaseDestroyed = value.response.destroyed; value.item.releasedAt = Date.now(); if (!value.response.destroyed) { value.item.written += value.remaining.length; value.item.ended = true; value.response.end(value.remaining); } },
    break(index) { requireFixtures(); const value = held[index]; if (!value || value.resolved) throw new Error('held-response-not-pending'); value.resolved = true; value.item.brokenAt = Date.now(); value.response.destroy(); },
    async close() { await new Promise(resolve => { server.close(resolve); for (const socket of sockets) socket.destroy(); }); },
  };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const server = await ownedServer(); process.stdout.write('Owned local experiment: ' + server.origin + PREFIX + '\n');
  process.once('SIGINT', () => { void server.close(); });
}
