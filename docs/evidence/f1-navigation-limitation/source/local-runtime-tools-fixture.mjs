import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

// Real static bytes and one explicit HTTP503. No browser response/storage mocks,
// proxy, invented range support or injected successful backup response.
export async function toolsOrigin(build) {
  const requests = [], faults = [], sockets = new Set(); let failure = null;
  const files = new Set(build.files.map(file => file.path));
  const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml' };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1'), event = { sequence: requests.length + 1, method: req.method, path: url.pathname, status: null, build: build.manifest.build };
    requests.push(event);
    for (const rule of build.rules) if (rule.path.endsWith('*') ? url.pathname.startsWith(rule.path.slice(0, -1)) : rule.path === url.pathname) for (const [key, value] of Object.entries(rule.headers)) res.setHeader(key, value);
    const file = url.pathname === '/' ? 'index.html' : url.pathname.endsWith('/') ? url.pathname.slice(1) + 'index.html' : url.pathname.slice(1);
    if (req.method !== 'GET' || url.search || !files.has(file)) { event.status = 404; res.writeHead(404).end(); return; }
    if (url.pathname === failure) {
      failure = null; event.status = 503; faults.push(event);
      res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('<!doctype html><html><title>Owned Backup HTTP 503 fixture</title><body><h1>Owned unavailable response</h1></body></html>'); return;
    }
    try { const bytes = await readFile(join(build.snapshot, file)); event.status = 200; res.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream', 'Content-Length': bytes.length }); res.end(bytes); }
    catch (error) { event.serverError = String(error); event.status = 500; res.writeHead(500).end(); }
  });
  server.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); });
  await new Promise(done => server.listen(0, '127.0.0.1', done)); const port = server.address().port;
  return { origin: 'http://127.0.0.1:' + port, requests, faults,
    failBackupOnce(path) { assert.match(path, /^\/local-runtime\/[a-f0-9]{24}\/runtime-library-backup\/$/); assert.equal(failure, null); failure = path; },
    get listening() { return server.listening; },
    async stop() { if (server.listening) await new Promise(done => { server.close(done); for (const socket of sockets) socket.destroy(); }); },
    async start() { if (!server.listening) await new Promise(done => server.listen(port, '127.0.0.1', done)); },
  };
}
