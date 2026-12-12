import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { firefox, webkit } from '/workspace/scratch/42faeb953c7a/Wut-Browser-web-runtime/web/node_modules/playwright/index.mjs';

const out = '/workspace/scratch/42faeb953c7a/web-test-tools/x86-nested-worker-diagnostic/first';
await mkdir(out, { recursive: false });
const hash = value => createHash('sha256').update(value).digest('hex');
const parentSource = `self.addEventListener('message', event => {
  const mode = event.data.mode, nonce = event.data.nonce;
  const source = "self.addEventListener('message', event => postMessage({ nonce: event.data.nonce, trustedInput: event.isTrusted }));";
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const child = new Worker(url);
  let closed = false, revoked = false, childTerminations = 0;
  const revoke = () => { if (!revoked) { revoked = true; URL.revokeObjectURL(url); } };
  const finish = value => { if (closed) return; closed = true; clearTimeout(timer); child.terminate(); childTerminations++; revoke(); postMessage({ ...value, mode, url, childTerminations, revoked }); };
  child.addEventListener('message', response => finish({ status: 'echo', isTrusted: response.isTrusted, data: response.data }));
  child.addEventListener('error', error => { finish({ status: 'native-error', isTrusted: error.isTrusted, message: error.message, filename: error.filename }); });
  const timer = setTimeout(() => finish({ status: 'no-native-result-within-3000ms' }), 3000);
  if (mode === 'immediate') revoke();
  child.postMessage({ nonce });
});`;
const pageBytes = Buffer.from('<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="/icon.svg"><title>Owned nested Worker diagnostic</title></head><body>Explicit owned native Worker fixture</body></html>');
const icon = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1" fill="green"/></svg>');
const report = { schema: 1, status: 'running', started: new Date().toISOString(), scope: 'Diagnostic only. Two original tiny message Workers, with the same CSP as the x86 prototype and real native Blob creation/revocation. Immediate revocation mirrors the upstream timer Worker lifecycle; after-message revocation is a separate owned control fixture, not a vendor patch or product workaround. Route interception on/off compares test transport effects. No x86/emulator performance result is claimed.', sourceSha256: hash(await readFile(fileURLToPath(import.meta.url))), parentSource, parentSourceSha256: hash(parentSource), rows: [] };
const requests = [];
let origin;
const server = createServer((request, response) => {
  const path = new URL(request.url, origin).pathname;
  const value = path === '/' ? [pageBytes, 'text/html'] : path === '/parent.mjs' ? [Buffer.from(parentSource), 'text/javascript'] : path === '/icon.svg' ? [icon, 'image/svg+xml'] : null;
  requests.push({ method: request.method, path, status: value ? 200 : 404 });
  response.setHeader('Content-Security-Policy', `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; connect-src 'self'; worker-src 'self' blob:; img-src ${origin}/icon.svg; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
  response.setHeader('X-Content-Type-Options', 'nosniff'); response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'GET' || !value) { response.writeHead(404).end(); return; }
  response.setHeader('Content-Type', value[1]); response.end(value[0]);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); origin = `http://127.0.0.1:${server.address().port}`;
try {
  for (const [name, engine] of [['firefox', firefox], ['webkit', webkit]]) {
    const executablePath = process.env['WUT_TEST_' + name.toUpperCase() + '_EXECUTABLE'];
    const browser = await engine.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
    try {
      for (const routeInterception of [true, false]) {
        const context = await browser.newContext();
        const offOrigin = [];
        context.on('request', request => { const u = new URL(request.url()); if (u.origin !== origin && !['blob:', 'data:', 'about:'].includes(u.protocol)) offOrigin.push(u.href); });
        if (routeInterception) await context.route('**/*', route => { const url = new URL(route.request().url()); return url.origin === origin || ['blob:', 'about:', 'data:'].includes(url.protocol) ? route.continue() : route.abort(); });
        try {
          const page = await context.newPage(), consoleMessages = [], pageErrors = [];
          page.on('console', message => { if (['warning', 'error'].includes(message.type())) consoleMessages.push({ type: message.type(), text: message.text(), location: message.location() }); });
          page.on('pageerror', error => pageErrors.push(String(error)));
          await page.goto(origin);
          for (const mode of ['immediate', 'after-message']) {
            const beforeConsole = consoleMessages.length, beforeErrors = pageErrors.length;
            const outcome = await page.evaluate(mode => new Promise(resolve => {
              const worker = new Worker('/parent.mjs', { type: 'module' }); const nonce = crypto.randomUUID(), start = performance.now();
              let done = false, topTerminations = 0;
              const finish = result => { if (done) return; done = true; clearTimeout(timer); worker.terminate(); topTerminations++; resolve({ ...result, nonce, elapsedMs: performance.now() - start, topTerminations }); };
              worker.addEventListener('message', event => finish({ nativeParentMessage: event.isTrusted, result: event.data }));
              worker.addEventListener('error', error => finish({ nativeParentError: error.isTrusted, message: error.message }));
              const timer = setTimeout(() => finish({ status: 'parent-unresponsive-after-5000ms' }), 5000);
              worker.postMessage({ mode, nonce });
            }), mode);
            report.rows.push({ engine: name, version: browser.version(), routeInterception, mode, outcome, console: consoleMessages.slice(beforeConsole), pageErrors: pageErrors.slice(beforeErrors), offOrigin: [...offOrigin] });
            assert.equal(outcome.topTerminations, 1); assert.deepEqual(offOrigin, []);
            if (outcome.result?.status === 'echo') assert.equal(outcome.result.data.nonce, outcome.nonce);
          }
        } finally { await context.close(); }
      }
    } finally { await browser.close(); }
  }
  report.status = 'diagnostic-complete';
} catch (error) { report.status = 'diagnostic-failed'; report.error = String(error.stack || error); process.exitCode = 1; }
finally {
  server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); report.requests = requests; report.finished = new Date().toISOString();
  await writeFile(out + '/report.json', JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: report.status, rows: report.rows.map(row => ({ engine: row.engine, routeInterception: row.routeInterception, mode: row.mode, outcome: row.outcome.result?.status ?? row.outcome.status, console: row.console.length })), error: report.error, report: out + '/report.json' }, null, 2));
}
