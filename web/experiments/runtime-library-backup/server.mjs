import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = dirname(fileURLToPath(import.meta.url));
export const prefix = '/experiments/runtime-library-backup/';
export const servedSources = Object.freeze([
  'index.html', 'style.css', 'main.mjs', 'icon.svg',
  '../runtime-library/index.html', '../runtime-library/style.css', '../runtime-library/main.mjs',
  '../runtime-library/model.mjs', '../runtime-library/locks.mjs', '../runtime-library/store.mjs',
  '../runtime-library/backup-format.mjs', '../runtime-library/runner.mjs',
  '../runtime-coordinator/coordinator.mjs', '../runtime-coordinator/wasi-adapter.mjs', '../runtime-coordinator/wasi-worker.mjs',
  '../wasi-packages/catalog.mjs', '../wasi-packages/store.mjs', '../wasi-packages/validation.mjs',
  '../wasi-preview1/console-host.mjs', '../wasi-packages/packages/hello-1.0.0.wutpkg.json', '../wasi-packages/packages/hello-2.0.0.wutpkg.json',
]);
export const policy = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** Owned local test server; exact file allowlist, no uploads or arbitrary paths. */
export async function startBackupServer() {
  const allowed = new Map(servedSources.map(name => [new URL(name, 'http://localhost' + prefix).pathname, join(root, name)]));
  allowed.set(prefix, join(root, 'index.html'));
  allowed.set('/experiments/runtime-library/', join(root, '../runtime-library/index.html'));
  allowed.set('/favicon.ico', join(root, 'icon.svg'));
  const requests = [], server = createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname, file = allowed.get(pathname);
    const observation = { method: request.method, pathname, status: null }; requests.push(observation);
    response.setHeader('Content-Security-Policy', policy);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Cache-Control', 'no-store');
    if (request.method !== 'GET' || !file) { observation.status = 404; response.writeHead(404).end(); return; }
    try {
      const bytes = await readFile(file), ext = file.slice(file.lastIndexOf('.'));
      response.setHeader('Content-Type', ({ '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' })[ext]);
      observation.status = 200; observation.bytes = bytes.length; response.end(bytes);
    } catch { observation.status = 500; response.writeHead(500).end('Owned fixture file unavailable'); }
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  return { server, origin, url: origin + prefix, requests, close: async () => { server.closeAllConnections(); await new Promise(done => server.close(done)); } };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const fixture = await startBackupServer(); console.log(fixture.url);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { void fixture.close(); });
}
