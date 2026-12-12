import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PREFIX = '/experiments/runtime-capabilities/';
export const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
export const ASSETS = Object.freeze(['index.html', 'style.css', 'main.mjs', 'runner.mjs', 'contract.mjs', 'probe-worker.mjs', 'simd-manifest.mjs', 'simd.wasm']);
export function staticHeaders(isolated, name) {
  const type = name.endsWith('.mjs') ? 'text/javascript; charset=utf-8' : name.endsWith('.wasm') ? 'application/wasm' : name.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/html; charset=utf-8';
  return { 'Content-Type':type, 'Content-Security-Policy':CSP, 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff',
    ...(isolated ? { 'Cross-Origin-Opener-Policy':'same-origin', 'Cross-Origin-Embedder-Policy':'require-corp', 'Cross-Origin-Resource-Policy':'same-origin' } : {}) };
}
export async function startServer({ isolated = false, port = 0 } = {}) {
  if (typeof isolated !== 'boolean' || !Number.isInteger(port) || port < 0 || port > 65535) throw new Error('invalid-local-server-options');
  const root = dirname(fileURLToPath(import.meta.url));
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname, name = path === PREFIX ? 'index.html' : path.startsWith(PREFIX) ? path.slice(PREFIX.length) : null;
    if (request.method !== 'GET' || !ASSETS.includes(name)) { response.writeHead(404).end(); return; }
    try { response.writeHead(200, staticHeaders(isolated, name)); response.end(await readFile(join(root, name))); } catch { response.writeHead(500).end(); }
  });
  await new Promise(done => server.listen(port, '127.0.0.1', done));
  return { server, url:`http://127.0.0.1:${server.address().port}${PREFIX}`, isolated };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const unknown = process.argv.slice(2).filter(value => value !== '--isolated'); if (unknown.length) throw new Error('Only optional --isolated is supported.');
  const { url, isolated } = await startServer({ isolated:process.argv.includes('--isolated'), port:process.argv.includes('--isolated') ? 8082 : 8081 });
  console.log(JSON.stringify({ url, isolatedHeaders:isolated, scope:'Loopback static experiment only; no production headers or backend.' }));
}
