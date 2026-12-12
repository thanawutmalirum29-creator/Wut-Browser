import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { copyFile, mkdir, readFile, readdir, stat } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

export const hash = value => createHash('sha256').update(value).digest('hex');
export const engines = { chromium, firefox, webkit };
export function selectEngines(value) {
  const selected = value ? value.split(',') : Object.keys(engines);
  assert.ok(selected.length && new Set(selected).size === selected.length && selected.every(name => engines[name]), 'explicit nonempty supported engine selection');
  return selected;
}
export async function inventory(directory) {
  const files = [];
  async function walk(folder) {
    for (const item of await readdir(folder, { withFileTypes: true })) {
      assert.ok(!item.isSymbolicLink(), 'no symlink in distribution');
      const path = join(folder, item.name);
      if (item.isDirectory()) await walk(path);
      else { assert.ok(item.isFile()); const bytes = await readFile(path); files.push({ path: relative(directory, path).split(sep).join('/'), bytes: bytes.length, sha256: hash(bytes) }); }
    }
  }
  await walk(directory); return files.sort((a, b) => a.path.localeCompare(b.path));
}
export async function frozenBuild(source, destination) {
  const files = await inventory(source);
  for (const file of files) { const target = join(destination, file.path); await mkdir(dirname(target), { recursive: true }); await copyFile(join(source, file.path), target); }
  assert.deepEqual(await inventory(destination), files, 'byte-exact immutable snapshot');
  const manifest = JSON.parse(await readFile(join(destination, 'shell-manifest.json'))), rules = [];
  assert.equal(manifest.base, '/', 'this qualification uses actual root deployment');
  let rule;
  for (const line of (await readFile(join(destination, '_headers'), 'utf8')).split('\n')) {
    if (line.startsWith('/')) { rule = { path: line.trim(), headers: {} }; rules.push(rule); }
    else if (rule && /^\s+\S/.test(line)) { const [key, ...value] = line.trim().split(':'); rule.headers[key] = value.join(':').trim(); }
  }
  return { source, snapshot: destination, files, manifest, rules };
}
export async function staticOrigin(initial) {
  let serving = initial;
  let nextFailure = null;
  const requests = [], faults = [], sockets = new Set(), mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
  const server = createServer(async (request, response) => {
    const build = serving, url = new URL(request.url, 'http://127.0.0.1');
    const observed = { path: url.pathname, method: request.method, shell: build.manifest.build, status: null }; requests.push(observed);
    for (const rule of build.rules) if (rule.path.endsWith('*') ? url.pathname.startsWith(rule.path.slice(0, -1)) : rule.path === url.pathname) for (const [name, value] of Object.entries(rule.headers)) response.setHeader(name, value);
    if (request.method !== 'GET') { response.writeHead(405).end(); return; }
    if (nextFailure === url.pathname) {
      nextFailure = null; observed.status = 503; faults.push({ ...observed, at: new Date().toISOString() });
      response.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end('<!doctype html><html><title>Owned initial-load HTTP 503 fixture</title><body><h1>Owned unavailable response</h1></body></html>'); return;
    }
    if (url.pathname.endsWith('/index.html')) { response.writeHead(301, { Location: url.pathname.slice(0, -10) + url.search }).end(); return; }
    try {
      const path = resolve(build.snapshot, '.' + decodeURIComponent(url.pathname));
      if (path !== build.snapshot && !path.startsWith(build.snapshot + sep)) { response.writeHead(403).end(); return; }
      const actual = (await stat(path)).isDirectory() ? join(path, 'index.html') : path;
      response.setHeader('Content-Type', mime[extname(actual)] || 'application/octet-stream'); const bytes = await readFile(actual); observed.status = 200; response.end(bytes);
    } catch { observed.status = 404; response.writeHead(404).end(); }
  });
  server.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); });
  await new Promise(done => server.listen(0, '127.0.0.1', done)); const port = server.address().port;
  return { origin: 'http://127.0.0.1:' + port, requests, faults, setBuild(value) { serving = value; },
    failLabOnce(path) { assert.match(path, /^\/local-runtime\/[a-f0-9]{24}\/runtime-library\/$/); assert.equal(nextFailure, null, 'previous HTTP fault consumed'); nextFailure = path; },
    get listening() { return server.listening; },
    async stop() { if (server.listening) await new Promise(done => { server.close(done); for (const socket of sockets) socket.destroy(); }); },
    async start() { if (!server.listening) await new Promise(done => server.listen(port, '127.0.0.1', done)); } };
}
export async function wait(test, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { if (await test()) return; await new Promise(done => setTimeout(done, 50)); }
  throw new Error('Timed out: ' + label);
}
export const shellStatus = (page, target = 'active') => page.evaluate(async target => {
  const worker = target === 'controller' ? navigator.serviceWorker.controller : (await navigator.serviceWorker.getRegistration('/'))?.[target];
  if (!worker) return null;
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel(), timer = setTimeout(() => { channel.port1.close(); reject(new Error('shell-status-timeout')); }, 10000);
    channel.port1.onmessage = event => { clearTimeout(timer); channel.port1.close(); resolve({ ...event.data, state: worker.state }); };
    worker.postMessage({ type: 'WUT_SHELL_STATUS' }, [channel.port2]);
  });
}, target);
export const shellReady = (page, build) => wait(async () => { const status = await shellStatus(page); return status?.build === build && status.ready && status.state === 'activated'; }, 'integrity checked shell ' + build, 40000);
export const appReady = (page, version) => wait(async () => (await page.locator('.version').innerText()).startsWith(version + ' '), 'actual app version ' + version);
export const labReady = frame => frame.waitForFunction(() => !document.querySelector('#create').disabled && document.querySelector('#status').dataset.state !== 'working', null, { timeout: 15000 });
// A newly attached native iframe can have an empty URL before its first commit.
// That is pending navigation, not evidence that the requested document loaded.
export function framePath(frame) { try { return new URL(frame.url()).pathname; } catch { return null; } }
export async function showLab(page) {
  await page.locator('[data-nav="home"]').click(); await page.locator('#open-local-runtime-lab').click();
  await wait(() => page.frames().some(frame => /\/local-runtime\/[a-f0-9]{24}\/runtime-library\/$/.test(framePath(frame))), 'built Lab iframe');
  const frame = page.frames().find(frame => /\/local-runtime\/[a-f0-9]{24}\/runtime-library\/$/.test(framePath(frame))); await labReady(frame); return frame;
}
export const libraryRows = frame => frame.evaluate(async () => { const { RuntimeLibraryStore } = await import('./store.mjs'); const store = new RuntimeLibraryStore(); try { return await store.list(); } finally { await store.close(); } });
export const packageState = frame => frame.evaluate(async () => { const { OwnedPackageStore } = await import('../wasi-packages/store.mjs'), { sha256 } = await import('../wasi-packages/validation.mjs'); const store = new OwnedPackageStore(); try { const current = await store.inspect(); return { ...current, activeBytesSha256: current.active.version ? await sha256((await store.readActive()).rawBytes) : null }; } finally { await store.close(); } });
export const card = (frame, id) => frame.locator('.instance[data-instance="' + id + '"]');
export async function runHello(frame, id) {
  const prior = await card(frame, id).locator('.receipt').textContent(); await card(frame, id).locator('[data-action="run"]').click();
  await frame.waitForFunction(({ id, prior }) => { const value = document.querySelector('.instance[data-instance="' + id + '"] .receipt')?.textContent; if (!value || value === prior) return false; const receipt = JSON.parse(value); return receipt.state === 'INACTIVE' && !receipt.lockHeld && receipt.job?.result?.status === 'completed'; }, { id, prior }, { timeout: 15000 });
  return JSON.parse(await card(frame, id).locator('.receipt').textContent());
}
export async function observe(context, origin, row, guard = true) {
  context.setDefaultTimeout(15000);
  context.on('request', request => { const url = new URL(request.url()); if (url.origin !== origin && !['blob:', 'data:', 'about:'].includes(url.protocol)) row.offOriginRequests.push(url.href); });
  context.on('page', page => {
    page.on('pageerror', error => { const message = String(error); row.pageErrors.push(message); (row.pageErrorObservations ??= []).push({ message, pageUrl: page.url(), phase: row.phase ?? 'product', at: new Date().toISOString() }); });
    page.on('console', message => { if (['warning', 'error'].includes(message.type())) row.console.push({ type: message.type(), text: message.text() }); });
  });
  if (guard) await context.route('**/*', route => { const url = new URL(route.request().url()); return url.origin === origin || ['blob:', 'data:', 'about:'].includes(url.protocol) ? route.continue() : route.abort(); });
  await context.addInitScript(() => {
    const Native = Worker, terminate = Worker.prototype.terminate, objects = new WeakMap(); window.__ownedWorkerObservations = [];
    window.Worker = new Proxy(Native, { construct(target, args) { const worker = Reflect.construct(target, args); const entry = { url: String(args[0]), messages: [], terminateCalls: 0 }; window.__ownedWorkerObservations.push(entry); objects.set(worker, entry); worker.addEventListener('message', event => entry.messages.push({ type: event.data?.type, workerId: event.data?.workerId ?? null, status: event.data?.status ?? null, trusted: event.isTrusted })); return worker; } });
    Native.prototype.terminate = function(...args) { const entry = objects.get(this); if (entry) entry.terminateCalls++; return Reflect.apply(terminate, this, args); };
  });
}
