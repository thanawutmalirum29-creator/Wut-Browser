import { build } from 'vite';
import { chromium, firefox } from 'playwright';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(process.env.WUT_WEB_PWA_EVIDENCE || join(tmpdir(), `wut-web-pwa-${Date.now()}`));
await mkdir(output, { recursive: true });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const integrity = bytes => 'sha256-' + createHash('sha256').update(bytes).digest('base64');
const pwaSource = await readFile(join(root, 'src/pwa.ts')), workerSource = await readFile(join(root, 'public/sw-source.js'), 'utf8');
await build({ root, configFile: false, logLevel: 'error', define: { __APP_VERSION__: JSON.stringify('lifecycle-test') }, build: {
  lib: { entry: join(root, 'src/pwa.ts'), formats: ['es'], fileName: () => 'pwa.js' },
  outDir: join(output, 'module'), emptyOutDir: false, minify: false, target: 'es2022',
} });
const controller = await readFile(join(output, 'module/pwa.js'));
const html = Buffer.from('<!doctype html><meta charset="utf-8"><title>Owned PWA lifecycle test</title><h1>Owned PWA lifecycle fixture</h1><pre id="state"></pre><script type="module">import {createPwaController} from "/pwa.js";window.documentId=crypto.randomUUID();window.pwa=createPwaController();pwa.subscribe(()=>document.querySelector("#state").textContent=JSON.stringify(pwa.state,null,2));window.controllerChanges=0;navigator.serviceWorker.addEventListener("controllerchange",()=>controllerChanges++);</script>');
function revision(number, missing = false) {
  const files = new Map([['/', html], ['/pwa.js', controller], [`/assets/owned-${String(number).repeat(8)}.js`, Buffer.from(`export const ownedRevision=${number};`)]]);
  if (number > 1) files.set(`/hold-${number}.txt`, Buffer.from(`owned revision ${number}`));
  const assets = [...files].map(([path, bytes]) => ({ path, integrity: integrity(bytes) }));
  const manifest = Buffer.from(JSON.stringify({ schema: 1, build: `lifecycle-${number}`, base: '/', assets }));
  files.set('/shell-manifest.json', manifest); assets.push({ path: '/shell-manifest.json', integrity: integrity(manifest) });
  const worker = workerSource.replace('/*__WUT_SHELL__*/ null', JSON.stringify({ schema: 1, build: `lifecycle-${number}`, base: '/', assets }));
  return { number, files, worker, missing };
}
const revisions = [null, revision(1), revision(2), revision(3, true), revision(4), revision(5)];
let current = revisions[1], hold = null, heldRequest = false;
function startHold() { heldRequest = false; let release; const promise = new Promise(done => { release = done; }); hold = { promise, release }; return hold; }
const requests = [], sockets = new Set();
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://owned.invalid').pathname, selected = current;
  requests.push({ path, revision: selected.number });
  res.setHeader('Cache-Control', 'no-store');
  if (path === '/sw.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(selected.worker); return; }
  if (path === '/index.html') { res.writeHead(301, { Location: '/' }).end(); return; }
  const normalized = path;
  if (normalized.startsWith('/hold-')) {
    heldRequest = true; if (hold) await hold.promise;
    if (selected.missing) { res.writeHead(503).end('deliberate owned fixture unavailable'); return; }
  }
  const bytes = selected.files.get(normalized);
  if (!bytes) { res.writeHead(404).end('Owned fixture not found'); return; }
  res.setHeader('Content-Type', normalized === '/' || normalized.endsWith('.html') ? 'text/html; charset=utf-8' : normalized.endsWith('.js') ? 'text/javascript' : 'application/json'); res.end(bytes);
});
server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
const listen = port => new Promise((done, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', () => { server.removeListener('error', fail); done(); }); });
async function stopServer() { const stopped = new Promise(done => server.close(done)); for (const socket of sockets) socket.destroy(); await stopped; }
await listen(0);
const port = server.address().port, origin = `http://127.0.0.1:${port}`;
const report = { schema: 1, started: new Date().toISOString(), origin, pwaSha256: digest(pwaSource), workerSha256: digest(workerSource), scope: 'Actual controller/worker source with owned delayed and failing loopback shell assets; disposable headless desktop contexts, no public sites or Safari claim.', engines: [], status: 'running' };
const wait = async (fn, label, timeout = 15000) => { const end = Date.now() + timeout; while (Date.now() < end) { if (await fn()) return; await new Promise(done => setTimeout(done, 30)); } throw new Error('Timed out: ' + label); };
async function prepare(page, navigate = true) {
  if (navigate) await page.goto(origin + '/');
  await page.waitForFunction(() => !!window.pwa); await page.evaluate(() => pwa.ready);
}
async function snapshot(page) {
  return page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const worker = value => value ? { state: value.state, scriptURL: value.scriptURL } : null;
    return { state: pwa.state, documentId, controllerChanges, controller: worker(navigator.serviceWorker.controller), registration: reg ? { active: worker(reg.active), installing: worker(reg.installing), waiting: worker(reg.waiting) } : null };
  });
}
async function startCheck(page, duplicate = false) {
  await page.evaluate(duplicate => {
    window.checkResult = { status: 'pending' }; window.checkStarted = performance.now();
    const calls = duplicate ? [pwa.checkForUpdate(), pwa.checkForUpdate()] : [pwa.checkForUpdate()];
    window.checkPromise = Promise.all(calls).then(() => { checkResult = { status: 'resolved', state: pwa.state, elapsedMs: performance.now() - checkStarted }; }, error => { checkResult = { status: 'rejected', error: String(error), state: pwa.state, elapsedMs: performance.now() - checkStarted }; });
  }, duplicate);
}
async function offlineReload(page, context) {
  const result = { before: await snapshot(page), status: 'running' };
  await context.setOffline(true);
  try { await page.reload({ waitUntil: 'domcontentloaded', timeout: 10000 }); await prepare(page, false); result.after = await snapshot(page); assert.equal(result.after.state.offlineReady, true); result.status = 'passed'; }
  catch (error) { result.status = 'failed'; result.error = String(error); }
  finally { await context.setOffline(false); await prepare(page); }
  return result;
}
try {
  for (const [name, launcher] of [['chromium', chromium], ['firefox', firefox]]) {
    current = revisions[1]; hold = null;
    const options = { headless: true };
    if (name === 'chromium' && process.env.WUT_TEST_CHROMIUM_EXECUTABLE) options.executablePath = process.env.WUT_TEST_CHROMIUM_EXECUTABLE;
    if (name === 'firefox' && process.env.WUT_TEST_FIREFOX_EXECUTABLE) options.executablePath = process.env.WUT_TEST_FIREFOX_EXECUTABLE;
    const browser = await launcher.launch(options), context = await browser.newContext();
    const engine = { name, version: browser.version(), options, status: 'running', pageErrors: [], blockedRequests: [] }; report.engines.push(engine);
    const guard = route => { if (new URL(route.request().url()).origin === origin) return route.continue(); engine.blockedRequests.push(route.request().url()); return route.abort(); };
    await context.route('**/*', guard);
    context.on('page', page => page.on('pageerror', error => engine.pageErrors.push(String(error))));
    try {
      const a = await context.newPage(); await prepare(a); engine.initialReady = await snapshot(a);
      assert.equal(engine.initialReady.state.offlineReady, true);
      assert.equal(engine.initialReady.state.error, null);
      await a.reload(); await prepare(a, false);
      engine.controlled = await snapshot(a); assert.equal(engine.controlled.controller?.state, 'activated');
      engine.offlineWithRouting = await offlineReload(a, context);
      await context.unroute('**/*', guard);
      engine.offlineWithoutRouting = await offlineReload(a, context);
      await context.route('**/*', guard);
      // A dead listener is a separate real network failure, independent of browser
      // offline emulation and request interception. No mocked response can serve it.
      engine.originUnavailable = { before: await snapshot(a), requestsBefore: requests.length };
      await stopServer();
      try {
        let refused = false; try { await fetch(origin + '/unavailable-probe', { signal: AbortSignal.timeout(2000) }); } catch { refused = true; }
        assert.equal(refused, true, 'the owned HTTP listener is actually unavailable');
        await a.reload({ waitUntil: 'domcontentloaded', timeout: 10000 }); await prepare(a, false);
        engine.originUnavailable.after = await snapshot(a); engine.originUnavailable.requestsAfter = requests.length;
        assert.equal(engine.originUnavailable.after.state.offlineReady, true);
        assert.equal(engine.originUnavailable.requestsAfter, engine.originUnavailable.requestsBefore);
        engine.originUnavailable.status = 'passed';
      } finally { await listen(port); }
      // Firefox routing may make its offline emulator reject before a worker fetch.
      // Preserve both observations; the un-routed and dead-origin checks are gates.
      assert.equal(engine.offlineWithoutRouting.status, 'passed', engine.offlineWithoutRouting.error);
      const b = await context.newPage(); await prepare(b);
      const ids = await Promise.all([a.evaluate(() => documentId), b.evaluate(() => documentId)]);
      current = revisions[2]; const installingHold = startHold();
      await Promise.all([startCheck(a, true), startCheck(b)]);
      await wait(() => heldRequest, 'new cache install request held');
      await a.evaluate(() => Promise.race([checkPromise, new Promise(done => setTimeout(done, 250))]));
      engine.heldInstallation = { a: await a.evaluate(() => checkResult), b: await b.evaluate(() => checkResult), snapshot: await snapshot(a) };
      assert.equal(engine.heldInstallation.a.status, 'pending'); assert.equal(engine.heldInstallation.b.status, 'pending');
      assert.equal(engine.heldInstallation.snapshot.registration.installing?.state, 'installing');
      assert.equal(engine.heldInstallation.snapshot.state.offlineReady, true);
      installingHold.release(); hold = null; await Promise.all([a.evaluate(() => checkPromise), b.evaluate(() => checkPromise)]);
      assert.equal((await a.evaluate(() => checkResult)).status, 'resolved'); assert.equal((await b.evaluate(() => checkResult)).status, 'resolved');
      assert.equal((await snapshot(a)).state.updateAvailable, true); assert.equal((await snapshot(b)).state.updateAvailable, true);
      engine.waiting = await snapshot(a);
      engine.manualActivation = await a.evaluate(() => pwa.activateUpdate()); assert.equal(engine.manualActivation, true);
      engine.afterManual = { a: await snapshot(a), b: await snapshot(b) };
      assert.deepEqual(await Promise.all([a.evaluate(() => documentId), b.evaluate(() => documentId)]), ids, 'activation must not reload either document');
      engine.oldAsset = await b.evaluate(async () => { const response = await fetch('/assets/owned-11111111.js'); return { status: response.status, text: await response.text() }; });
      assert.deepEqual(engine.oldAsset, { status: 200, text: 'export const ownedRevision=1;' });
      engine.cachedShells = await a.evaluate(() => caches.keys());
      current = revisions[3]; const failingHold = startHold(); await startCheck(a);
      await wait(() => heldRequest, 'failing update install started'); failingHold.release(); hold = null;
      await a.evaluate(() => checkPromise);
      engine.failedInstall = { check: await a.evaluate(() => checkResult), snapshot: await snapshot(a) };
      assert.equal(engine.failedInstall.check.status, 'rejected'); assert.ok(engine.failedInstall.snapshot.state.error?.includes('install'));
      assert.equal(engine.failedInstall.snapshot.state.offlineReady, true);
      await a.evaluate(() => window.dispatchEvent(new Event('online')));
      await wait(() => a.evaluate(() => pwa.state.offlineReady), 'old active shell remains ready');
      assert.ok((await snapshot(a)).state.error, 'old-shell readiness must not clear the failed update error');
      current = revisions[4]; await a.evaluate(() => pwa.checkForUpdate());
      await wait(() => b.evaluate(() => pwa.state.updateAvailable), 'sibling sees fourth worker waiting');
      engine.concurrentActivation = await Promise.all([a.evaluate(() => Promise.all([pwa.activateUpdate(), pwa.activateUpdate()])), b.evaluate(() => pwa.activateUpdate())]);
      assert.deepEqual(engine.concurrentActivation[0], [true, true]); assert.equal(typeof engine.concurrentActivation[1], 'boolean');
      engine.afterConcurrent = { a: await snapshot(a), b: await snapshot(b) };
      assert.deepEqual(await Promise.all([a.evaluate(() => documentId), b.evaluate(() => documentId)]), ids);
      assert.equal(engine.afterConcurrent.a.state.offlineReady, true); assert.equal(engine.afterConcurrent.a.state.error, null);
      current = revisions[5]; const timeoutHold = startHold(); await startCheck(a);
      await wait(() => heldRequest, 'timeout download started');
      await wait(() => a.evaluate(() => checkResult.status !== 'pending'), 'real bounded update timeout', 40000);
      engine.timedOutInstall = { check: await a.evaluate(() => checkResult), snapshot: await snapshot(a) };
      assert.equal(engine.timedOutInstall.check.status, 'rejected'); assert.match(engine.timedOutInstall.check.error, /30 seconds/);
      assert.ok(engine.timedOutInstall.check.elapsedMs >= 29000 && engine.timedOutInstall.check.elapsedMs < 40000);
      assert.equal(engine.timedOutInstall.snapshot.state.offlineReady, true);
      timeoutHold.release(); hold = null;
      await wait(() => a.evaluate(() => pwa.state.updateAvailable), 'late download can finish without auto-activation');
      await a.evaluate(() => pwa.checkForUpdate());
      engine.afterTimeoutRetry = await snapshot(a); assert.equal(engine.afterTimeoutRetry.state.error, null); assert.equal(engine.afterTimeoutRetry.state.updateAvailable, true);
      assert.deepEqual(await Promise.all([a.evaluate(() => documentId), b.evaluate(() => documentId)]), ids);
      await a.screenshot({ path: join(output, `${name}-manual-update.png`) });
      assert.deepEqual(engine.blockedRequests, []); assert.deepEqual(engine.pageErrors, []);
      // A failed first install must settle initialization with a visible error,
      // without claiming that an uncached application can work offline.
      current = revisions[3];
      const fresh = await browser.newContext();
      await fresh.route('**/*', guard);
      try {
        const page = await fresh.newPage(); await prepare(page); engine.failedFirstInstall = await snapshot(page);
        assert.equal(engine.failedFirstInstall.state.offlineReady, false); assert.ok(engine.failedFirstInstall.state.error);
        assert.equal(engine.failedFirstInstall.registration?.active ?? null, null);
      } finally { await fresh.close(); }
      engine.status = 'passed';
    } catch (error) { engine.status = 'failed'; engine.error = String(error.stack || error); }
    finally { hold?.release(); hold = null; if (!server.listening) await listen(port); await context.close(); await browser.close(); }
  }
  report.sourceUnchanged = digest(await readFile(join(root, 'src/pwa.ts'))) === report.pwaSha256 && digest(await readFile(join(root, 'public/sw-source.js'))) === report.workerSha256;
  report.status = report.engines.every(engine => engine.status === 'passed') && report.sourceUnchanged ? 'passed' : 'failed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack || error); }
finally {
  report.finished = new Date().toISOString(); report.requestCount = requests.length;
  await writeFile(join(output, 'pwa-lifecycle-report.json'), JSON.stringify(report, null, 2) + '\n');
  if (server.listening) await stopServer();
  console.log(JSON.stringify({ status: report.status, sourceUnchanged: report.sourceUnchanged, engines: report.engines.map(engine => ({ name: engine.name, version: engine.version, status: engine.status, error: engine.error, offlineWithRouting: engine.offlineWithRouting?.status, offlineWithoutRouting: engine.offlineWithoutRouting?.status, originUnavailable: engine.originUnavailable?.status })), report: join(output, 'pwa-lifecycle-report.json') }, null, 2));
  if (report.status !== 'passed') process.exitCode = 1;
}
