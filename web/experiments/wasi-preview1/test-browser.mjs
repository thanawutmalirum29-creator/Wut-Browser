import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { OWNED_PROGRAM } from './program-manifest.mjs';
const root = dirname(fileURLToPath(import.meta.url));
const out = resolve(process.env.WUT_WASI_EVIDENCE || join(root, 'test-results'));
await mkdir(out, { recursive: true });
const files = ['index.html', 'main.mjs', 'style.css', 'session.mjs', 'worker.mjs', 'console-host.mjs', 'program-manifest.mjs', 'hello.wasm'];
const hashes = {};
for (const name of files) hashes[name] = createHash('sha256').update(await readFile(join(root, name))).digest('hex');
let delayBodyMs = 0, servedModules = 0;
const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  const name = path === '/' ? 'index.html' : path.slice(1);
  if (!files.includes(name)) { response.writeHead(404).end(); return; }
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  response.setHeader('X-Content-Type-Options', 'nosniff'); response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', name.endsWith('.mjs') ? 'text/javascript' : name.endsWith('.wasm') ? 'application/wasm' : name.endsWith('.css') ? 'text/css' : 'text/html');
  const bytes = await readFile(join(root, name));
  if (name === 'hello.wasm') servedModules++;
  if (name === 'hello.wasm' && delayBodyMs) setTimeout(() => { if (!response.destroyed) response.end(bytes); }, delayBodyMs);
  else response.end(bytes);
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + server.address().port;
const report = { schema: 1, status: 'running', started: new Date().toISOString(), hashes, module: OWNED_PROGRAM, engines: [],
  scope: 'Actual bundled WASM console adapter and dedicated browser Workers. Limited Preview1 subset; no game, arbitrary program, physical Safari/iOS, APK, external session or OS isolation claim.' };
let assertions = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
try {
  for (const [engine, launcher] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    if (process.env.WUT_WASI_ENGINES && !process.env.WUT_WASI_ENGINES.split(',').includes(engine)) continue;
    const entry = { engine, status: 'running', pageErrors: [], offOriginRequests: [] }, before = assertions;
    report.engines.push(entry); let browser, context, page, workerCount = 0;
    try {
      const executablePath = process.env['WUT_TEST_' + engine.toUpperCase() + '_EXECUTABLE'];
      browser = await launcher.launch({ headless: true, ...(executablePath ? { executablePath } : {}) }); entry.version = browser.version();
      context = await browser.newContext({ ignoreHTTPSErrors: false, viewport: { width: 1120, height: 840 } });
      context.on('request', request => { if (new URL(request.url()).origin !== origin) entry.offOriginRequests.push(request.url()); });
      await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      page = await context.newPage(); page.on('pageerror', error => entry.pageErrors.push(String(error))); page.on('worker', () => workerCount++);
      await page.goto(origin); await page.getByRole('button', { name: 'รันโปรแกรมที่ให้มา / Run bundled program', exact: true }).click();
      await page.locator('article[data-status="completed"]').waitFor();
      eq(await page.locator('article pre').textContent(), OWNED_PROGRAM.expectedStdout, 'actual UI program output');
      check((await page.locator('article [role="status"]').textContent()).includes('exit 0'), 'UI reports actual guest exit');
      const initialWorkers = workerCount;
      entry.parallel = await page.evaluate(async () => {
        const { runOwnedProgram } = await import('/session.mjs');
        return await Promise.all(Array.from({ length: 8 }, () => runOwnedProgram().promise));
      });
      eq(workerCount - initialWorkers, 8, 'eight actual browser Workers created');
      eq(new Set(entry.parallel.map(result => result.id)).size, 8, 'eight instance identities');
      eq(new Set(entry.parallel.map(result => result.workerId)).size, 8, 'eight independent Worker execution receipts');
      for (const result of entry.parallel) {
        eq(result.status, 'completed', 'actual parallel command completed');
        eq([result.stdout, result.stderr, result.exitCode, result.moduleSha256], [OWNED_PROGRAM.expectedStdout, '', 0, OWNED_PROGRAM.sha256], 'actual code and exact output');
        eq([result.linearMemoryBytes, result.filesystem, result.network], [65536, false, false], 'bounded memory and no guest filesystem/network capabilities');
      }
      const cancellation = await page.evaluate(async () => {
        const { runOwnedProgram } = await import('/session.mjs');
        const cancelled = runOwnedProgram(), unrelated = runOwnedProgram(); cancelled.cancel();
        return await Promise.all([cancelled.promise, unrelated.promise]);
      });
      eq(cancellation[0].status, 'cancelled', 'explicit cancellation acknowledged');
      eq(cancellation[1].stdout, OWNED_PROGRAM.expectedStdout, 'cancelling one Worker preserves another');
      eq(await page.evaluate(async () => { try { (await import('/session.mjs')).runOwnedProgram('arbitrary.apk'); return 'accepted'; } catch (error) { return error.message; } }), 'unsupported-program', 'arbitrary program rejected before Worker creation');
      const corrupt = Buffer.from(await readFile(join(root, 'hello.wasm'))); corrupt[corrupt.length - 1] ^= 1;
      await context.route('**/hello.wasm', route => route.fulfill({ status: 200, contentType: 'application/wasm', body: corrupt }));
      const rejected = await page.evaluate(async () => (await import('/session.mjs')).runOwnedProgram().promise);
      eq([rejected.status, rejected.error], ['failed', 'owned-program-integrity-failed'], 'wrong module fails before execution');
      await context.unroute('**/hello.wasm');
      await context.route('**/hello.wasm', route => route.fulfill({ status: 200, contentType: 'application/wasm', body: Buffer.alloc(OWNED_PROGRAM.bytes + 1) }));
      const oversized = await page.evaluate(async () => (await import('/session.mjs')).runOwnedProgram().promise);
      eq([oversized.status, oversized.error], ['failed', 'owned-program-size-exceeded'], 'streamed module size bounded before compile');
      await context.unroute('**/hello.wasm');
      delayBodyMs = 800; const requestedBefore = servedModules;
      const timed = await page.evaluate(async () => (await import('/session.mjs')).runOwnedProgram('hello', { timeoutMs: 500 }).promise);
      eq([timed.status, timed.error], ['failed', 'command-deadline-exceeded'], 'actual stalled command terminated at its deadline');
      check(servedModules > requestedBefore, 'timeout case actually requested the held module'); delayBodyMs = 0;
      const recovery = await page.evaluate(async () => (await import('/session.mjs')).runOwnedProgram().promise);
      eq([recovery.status, recovery.stdout], ['completed', OWNED_PROGRAM.expectedStdout], 'later command works after corrupt/oversized/timed-out attempts');
      eq(entry.offOriginRequests, [], 'all resources first party'); eq(entry.pageErrors, [], 'no unexpected page errors');
      eq(await page.locator('article pre').textContent(), OWNED_PROGRAM.expectedStdout, 'earlier UI output retained after unrelated failures');
      const screenshot = join(out, engine + '-wasi-console.png'); await page.screenshot({ path: screenshot, fullPage: true });
      entry.screenshot = { path: screenshot, sha256: createHash('sha256').update(await readFile(screenshot)).digest('hex') }; entry.workerCount = workerCount; entry.status = 'passed';
    } catch (error) { entry.status = 'failed'; entry.error = String(error.stack || error); }
    finally { delayBodyMs = 0; await context?.close(); await browser?.close(); entry.assertions = assertions - before; await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
  }
  for (const name of files) eq(createHash('sha256').update(await readFile(join(root, name))).digest('hex'), hashes[name], 'source unchanged throughout browser run: ' + name);
  report.status = report.engines.length > 0 && report.engines.every(entry => entry.status === 'passed') ? 'passed' : 'failed';
} finally { server.closeAllConnections(); await new Promise(done => server.close(done)); report.assertions = assertions; report.finished = new Date().toISOString(); await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify({ status: report.status, assertions, engines: report.engines.map(({ engine, status, error }) => ({ engine, status, error })), report: join(out, 'report.json') }, null, 2));
if (report.status !== 'passed') process.exitCode = 1;
