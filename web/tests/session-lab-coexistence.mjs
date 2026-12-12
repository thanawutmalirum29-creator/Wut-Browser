import { chromium, firefox, webkit } from 'playwright';
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, mkdtemp, rm, readdir, stat } from 'node:fs/promises';
import { dirname, resolve, join, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

// Real generated root worker and real narrower lab worker, with production
// headers. No synthetic registration, mocked storage, or public game traffic.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(process.env.WUT_SESSION_LAB_COEXIST_DIST || join(root, 'dist'));
const output = resolve(process.env.WUT_SESSION_LAB_COEXIST_EVIDENCE || join(root, 'test-results/session-lab-coexistence'));
await mkdir(output, { recursive: true });
assert.equal((await readdir(output)).length, 0, 'keep previous receipts; use a fresh evidence directory');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = JSON.parse(await readFile(join(dist, 'shell-manifest.json')));
const report = { schema: 1, status: 'running', started: new Date().toISOString(),
  scope: 'Owned root app-shell and nested Session lab worker coexistence using an actual built distribution and production headers. No installed iOS/Safari or external-account test.',
  dist, build: manifest.build, harnessSha256: hash(await readFile(fileURLToPath(import.meta.url))), physicalInstalledSafariTest: 'not_tested', engines: [] };
let assertions = 0;
const equal = (actual, expected, label) => { assert.deepEqual(actual, expected, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
equal(manifest.assets.some(asset => asset.path.startsWith('/session-lab/')), false, 'Session lab is excluded from the root offline asset allowlist');
report.sourceSha256 = {};
for (const path of ['sw.js', '_headers', 'shell-manifest.json', 'session-lab/index.html', 'session-lab/main.js', 'session-lab/storage.js', 'session-lab/sw.js', 'session-lab/style.css']) report.sourceSha256[path] = hash(await readFile(join(dist, path)));
const rules = []; let rule;
for (const line of (await readFile(join(dist, '_headers'), 'utf8')).split('\n')) {
  if (line.startsWith('/')) { rule = { path: line.trim(), headers: {} }; rules.push(rule); }
  else if (rule && /^\s+\S/.test(line)) { const [name, ...value] = line.trim().split(':'); rule.headers[name] = value.join(':').trim(); }
}
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
const requests = [], sockets = new Set();
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1'); requests.push({ method: request.method, path: url.pathname });
  for (const rule of rules) if (rule.path.endsWith('*') ? url.pathname.startsWith(rule.path.slice(0, -1)) : rule.path === url.pathname) for (const [key, value] of Object.entries(rule.headers)) response.setHeader(key, value);
  try {
    const path = resolve(dist, '.' + decodeURIComponent(url.pathname));
    if (path !== dist && !path.startsWith(dist + sep)) { response.writeHead(403).end(); return; }
    const actual = (await stat(path)).isDirectory() ? join(path, 'index.html') : path;
    response.setHeader('Content-Type', mime[extname(actual)] || 'application/octet-stream'); response.end(await readFile(actual));
  } catch { response.writeHead(404).end('An actual Session lab worker must handle its own probe.'); }
});
server.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); });
await new Promise(done => server.listen(0, '127.0.0.1', done));
const port = server.address().port, origin = `http://127.0.0.1:${port}`;
async function stopOrigin() { if (server.listening) await new Promise((done, reject) => { server.close(error => error ? reject(error) : done()); for (const socket of sockets) socket.destroy(); }); }
async function startOrigin() { if (!server.listening) await new Promise(done => server.listen(port, '127.0.0.1', done)); }
async function wait(fn, label, timeout = 20_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (await fn()) return; await new Promise(done => setTimeout(done, 50)); }
  throw new Error('Timed out: ' + label);
}
async function rootStatus(page) {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration('/'), worker = registration?.active;
    if (!worker) return null;
    return new Promise((resolve, reject) => {
      const channel = new MessageChannel(), timer = setTimeout(() => { channel.port1.close(); reject(new Error('root-status-timeout')); }, 5000);
      channel.port1.onmessage = event => { clearTimeout(timer); channel.port1.close(); resolve({ ...event.data, scope: registration.scope, script: worker.scriptURL, state: worker.state, controllerMatches: navigator.serviceWorker.controller === worker }); };
      worker.postMessage({ type: 'WUT_SHELL_STATUS' }, [channel.port2]);
    });
  });
}
async function rootReady(page, requireController = true) { await wait(async () => { const status = await rootStatus(page); return status?.ready === true && status?.build === manifest.build && (!requireController || status?.controllerMatches === true); }, 'exact real root worker ready' + (requireController ? ' and controlling' : ''), 40_000); return rootStatus(page); }
async function rootCaches(page) {
  return page.evaluate(async () => {
    const result = [];
    for (const name of (await caches.keys()).filter(name => name.startsWith('wut-web-shell:')).sort()) {
      const cache = await caches.open(name), entries = [];
      for (const request of (await cache.keys()).sort((a, b) => a.url.localeCompare(b.url))) {
        const response = await cache.match(request), bytes = await response.arrayBuffer();
        entries.push({ path: new URL(request.url).pathname, status: response.status, bytes: bytes.byteLength, sha256: [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('') });
      }
      result.push({ name, entries });
    }
    return result;
  });
}
async function registrations(page) { return page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map(registration => ({ scope: new URL(registration.scope).pathname, script: registration.active ? new URL(registration.active.scriptURL).pathname : null, state: registration.active?.state ?? null })).sort((a, b) => a.scope.localeCompare(b.scope))); }
async function action(page, name) {
  const before = await page.locator('#report').getAttribute('data-completed');
  if (name === 'reset') page.once('dialog', dialog => dialog.accept());
  await page.locator(`[data-action="${name}"]`).click();
  await wait(async () => await page.locator('#report').getAttribute('data-completed') !== before, 'actual lab ' + name);
  const result = JSON.parse(await page.locator('#report').textContent());
  equal(await page.locator('#report').getAttribute('data-state'), 'passed', 'real lab ' + name + ': ' + JSON.stringify(result)); return result;
}
function absent(value) { equal(Object.values(value.stores).map(store => store.status), ['absent', 'absent', 'absent', 'absent', 'absent'], 'all five owned markers absent'); }
function present(value, marker) {
  for (const [name, entry] of Object.entries(value.stores)) { equal(entry.status, 'present', name + ' present'); equal(entry.sha256, marker, name + ' exact synthetic marker'); }
  equal(value.stores.serviceWorker.challenge, value.stores.serviceWorker.replyChallenge, 'fresh real nested-worker nonce');
  equal(value.stores.serviceWorker.handled, true, 'nested worker actually handles fetch'); equal(value.durableStoresAgree, true, 'all five agree');
}
const selected = (process.env.WUT_SESSION_LAB_COEXIST_ENGINES || 'chromium,firefox,webkit').split(',');
check(selected.length && new Set(selected).size === selected.length && selected.every(name => ['chromium', 'firefox', 'webkit'].includes(name)), 'known unique engine selection');
report.requestedEngines = selected;
try {
  for (const name of selected) {
    await startOrigin(); const start = assertions, profile = await mkdtemp(join(tmpdir(), 'wut-lab-coexist-' + name + '-'));
    const result = { engine: name, status: 'running', pageErrors: [], offOriginRequests: [], observations: {} }; report.engines.push(result);
    let context, page, lab;
    try {
      const executablePath = process.env[`WUT_TEST_${name.toUpperCase()}_EXECUTABLE`];
      context = await ({ chromium, firefox, webkit }[name]).launchPersistentContext(profile, { headless: true, viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: false, ...(executablePath ? { executablePath } : {}) }); result.version = context.browser().version(); context.setDefaultTimeout(15_000); context.setDefaultNavigationTimeout(25_000);
      context.on('page', page => page.on('pageerror', error => result.pageErrors.push(String(error))));
      context.on('request', request => { const url = new URL(request.url()); if (url.origin !== origin && !['about:', 'blob:', 'data:'].includes(url.protocol)) result.offOriginRequests.push(url.href); });
      page = await context.newPage(); equal((await page.goto(origin + '/')).status(), 200, 'real launcher navigation');
      // Root deliberately never claims or reloads existing documents. Observe
      // its actual first install, then navigate normally to a controlled page.
      result.initialInstall = await rootReady(page, false);
      equal(result.initialInstall.controllerMatches, false, 'first install does not seize the already-open launcher');
      await page.reload();
      result.rootBefore = await rootReady(page);
      equal(result.rootBefore.script, origin + '/sw.js', 'exact generated root worker');
      await page.locator('[data-nav="settings"]').click(); await page.locator('#language').selectOption('th'); await page.locator('#theme').selectOption('dark');
      await wait(async () => await page.locator('html').getAttribute('lang') === 'th' && await page.locator('html').getAttribute('data-theme') === 'dark', 'actual launcher preference update');
      const rootWorker = await page.evaluateHandle(async () => (await navigator.serviceWorker.getRegistration('/')).active);
      const document = await page.evaluate(() => { window.__ownedCoexistDocument = crypto.randomUUID(); return { id: window.__ownedCoexistDocument, timeOrigin: performance.timeOrigin }; });
      const documentReference = await page.evaluateHandle(() => window.document);
      const baseline = await rootCaches(page); check(baseline.length > 0 && baseline.every(cache => cache.entries.length > 0), 'nonempty root offline cache baseline');
      check(baseline.every(cache => cache.entries.every(entry => !entry.path.startsWith('/session-lab/'))), 'no nested lab resource appears in root caches'); result.rootCachesBefore = baseline;
      const [opened] = await Promise.all([page.waitForEvent('popup'), page.locator('#session-lab-link').click()]); lab = opened; await lab.waitForLoadState('domcontentloaded'); await lab.locator('[data-action="read"]').waitFor();
      equal(await lab.evaluate(() => window.opener === null), true, 'actual launcher link uses noopener'); equal(new URL(lab.url()).pathname, '/session-lab/', 'actual settings link destination');
      // Firefox exposes this lab popup as uncontrolled even when the launcher
      // is controlled by the root worker. Preserve and record that real state;
      // do not reload/claim the popup to manufacture root control. The lab must
      // obtain its own actual narrower controller only after explicit Write.
      result.popupController = await lab.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? null);
      check(result.popupController === null || result.popupController === origin + '/sw.js', 'new popup has either no controller or only the known root worker');
      result.preProbeReload = false;
      const initial = await action(lab, 'read'); absent(initial); result.observations.initial = initial;
      equal(initial.stores.serviceWorker.controlling, false, 'uncontrolled or root-controlled popup is not mislabeled as a lab controller'); equal(initial.stores.serviceWorker.controllerPresent, result.popupController !== null, 'actual initial controller presence is reported honestly');
      equal(await registrations(page), [{ scope: '/', script: '/sw.js', state: 'activated' }], 'read creates no nested registration and preserves root');
      const beforeWriteDocument = initial.context.documentId;
      const written = await action(lab, 'write'), marker = written.stores.cookie.sha256; present(written, marker); result.observations.written = written;
      equal(written.context.documentId, beforeWriteDocument, 'nested controller takeover does not reload lab'); equal(written.workerControlSetup.controllingVerified, true, 'write confirms real narrow controller');
      equal(await registrations(page), [{ scope: '/', script: '/sw.js', state: 'activated' }, { scope: '/session-lab/', script: '/session-lab/sw.js', state: 'activated' }], 'actual independent root and narrow registrations');
      equal(await page.evaluate(async worker => (await navigator.serviceWorker.getRegistration('/')).active === worker && navigator.serviceWorker.controller === worker, rootWorker), true, 'nested claim retains exact original launcher controller');
      equal(await rootCaches(page), baseline, 'lab write leaves every root cached byte unchanged');
      const rootProbe = await page.evaluate(async () => { const response = await fetch('/session-lab/probe.json?challenge=' + crypto.randomUUID(), { cache: 'no-store' }); return { status: response.status, nestedHeader: response.headers.get('X-Wut-Session-Lab') }; });
      equal(rootProbe, { status: 404, nestedHeader: null }, 'root-controlled client does not falsely route requests through the nested worker');
      const second = await context.newPage(); await second.goto(origin + '/session-lab/'); present(await action(second, 'read'), marker); await second.close();
      const reset = await action(lab, 'reset'); absent(reset); result.observations.reset = reset;
      equal(reset.context.documentId, beforeWriteDocument, 'exact reset does not reload lab'); equal(reset.stores.serviceWorker.registered, false, 'reset unregisters only lab');
      equal(reset.stores.serviceWorker.controllerMatchesActiveRegistration, false, 'retained live controller is not presented as a registered binding');
      equal(await registrations(page), [{ scope: '/', script: '/sw.js', state: 'activated' }], 'root registration survives lab reset');
      equal(await rootCaches(page), baseline, 'lab reset preserves complete root cached bytes');
      const afterResetDocument = await page.evaluate(() => ({ id: window.__ownedCoexistDocument, timeOrigin: performance.timeOrigin }));
      result.documentObservations = { before: document, afterReset: afterResetDocument };
      equal(afterResetDocument.id, document.id, 'original launcher document nonce survives read, write and reset');
      equal(await page.evaluate(original => original === window.document, documentReference), true, 'exact native launcher Document survives read, write and reset');
      equal(await page.evaluate(async worker => (await navigator.serviceWorker.getRegistration('/')).active === worker && navigator.serviceWorker.controller === worker, rootWorker), true, 'original root worker identity survives reset');
      await lab.reload(); const afterReload = await action(lab, 'read'); absent(afterReload); result.observations.afterResetNavigation = afterReload;
      result.controllerAfterResetNavigation = await lab.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? null);
      check(result.controllerAfterResetNavigation === null || result.controllerAfterResetNavigation === origin + '/sw.js', 'new lab document is uncontrolled or root-controlled; no unregistered lab controller');
      equal(afterReload.stores.serviceWorker.controllerPresent, result.controllerAfterResetNavigation !== null, 'post-reset navigation reports actual controller presence');
      equal(afterReload.stores.serviceWorker.controlling, false, 'new document does not claim lab isolation');
      await lab.locator('#language').selectOption('th'); await lab.screenshot({ path: join(output, name + '-lab-th.png'), fullPage: true });
      await stopOrigin(); equal(server.listening, false, 'real origin listener stopped');
      let unreachable = false; try { await fetch(origin + '/uncached-control-' + randomUUID(), { signal: AbortSignal.timeout(5000) }); } catch { unreachable = true; } equal(unreachable, true, 'uncached host negative control fails');
      const offline = await context.newPage(); equal((await offline.goto(origin + '/')).status(), 200, 'actual root cache still launches app after lab reset and stopped origin');
      result.offlineRoot = await rootReady(offline); equal(result.offlineRoot.build, manifest.build, 'exact reviewed root build offline');
      await offline.locator('[data-nav="settings"]').click(); equal(await offline.locator('#language').inputValue(), 'th', 'launcher language remains committed'); equal(await offline.locator('#theme').inputValue(), 'dark', 'launcher theme remains committed');
      const negative = await offline.evaluate(async () => { try { await fetch('/uncached-browser-' + crypto.randomUUID(), { cache: 'no-store', signal: AbortSignal.timeout(5000) }); return false; } catch { return true; } }); equal(negative, true, 'real uncached browser request fails while app launches');
      equal(await rootCaches(offline), baseline, 'offline readback retains byte-identical root cache');
      equal(result.pageErrors, [], 'no unexpected product page errors'); equal(result.offOriginRequests, [], 'no off-origin request attempted'); result.status = 'passed';
    } catch (error) { result.status = 'failed'; result.error = String(error.stack || error); await (lab ?? page)?.screenshot({ path: join(output, name + '-failure.png'), fullPage: true }).catch(() => {}); }
    finally { await context?.close(); await rm(profile, { recursive: true, force: true }); result.ownedProfileRemoved = true; result.assertions = assertions - start; await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
  }
  for (const [path, expected] of Object.entries(report.sourceSha256)) equal(hash(await readFile(join(dist, path))), expected, 'exact input source remained immutable: ' + path);
  equal(hash(await readFile(fileURLToPath(import.meta.url))), report.harnessSha256, 'harness unchanged during execution');
  report.status = report.engines.every(engine => engine.status === 'passed') ? 'passed' : 'failed'; report.fullThreeEngineAcceptance = report.engines.length === 3 && report.status === 'passed';
} finally { await stopOrigin(); report.assertions = assertions; report.finished = new Date().toISOString(); await writeFile(join(output, 'requests.json'), JSON.stringify(requests, null, 2) + '\n'); await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify({ status: report.status, assertions, engines: report.engines.map(({ engine, version, status, assertions, error }) => ({ engine, version, status, assertions, error })), report: join(output, 'report.json') }, null, 2));
if (report.status !== 'passed') process.exitCode = 1;
