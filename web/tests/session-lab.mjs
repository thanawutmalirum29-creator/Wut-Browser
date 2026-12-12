import { chromium, firefox, webkit } from 'playwright';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, mkdtemp, rm, readdir } from 'node:fs/promises';
import { dirname, resolve, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), assets = join(root, 'public/session-lab');
const output = resolve(process.env.WUT_SESSION_LAB_EVIDENCE || join(root, 'test-results/session-lab'));
await mkdir(output, { recursive: true });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
let assertions = 0;
const equal = (actual, expected, label) => { assert.deepEqual(actual, expected, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
const report = { schema: 1, status: 'running', startedAt: new Date().toISOString(),
  scope: 'Actual owned desktop browser tabs and two different loopback hostnames. Synthetic data only. No game/account or installed iOS/Safari test.',
  physicalInstalledSafariTest: 'not_tested', engines: [] };
const sourceHashes = async () => Object.fromEntries(await Promise.all([...await readdir(assets)].sort().map(async name => [name, hash(await readFile(join(assets, name)))])));
const wait = async (fn, label, milliseconds = 15000) => {
  const until = Date.now() + milliseconds;
  while (Date.now() < until) { if (await fn()) return; await new Promise(resolve => setTimeout(resolve, 30)); }
  throw new Error('Timed out: ' + label);
};
async function action(page, name, success = true) {
  const before = await page.locator('#report').getAttribute('data-completed');
  if (name === 'reset') page.once('dialog', dialog => dialog.accept());
  await page.locator(`[data-action="${name}"]`).click();
  await wait(async () => await page.locator('#report').getAttribute('data-completed') !== before, name);
  const value = JSON.parse(await page.locator('#report').textContent());
  equal(await page.locator('#report').getAttribute('data-state'), success ? 'passed' : 'failed', name + ' actual UI result: ' + JSON.stringify(value));
  return value;
}
function sameStores(value, expected) {
  equal(Object.keys(value.stores), ['cookie', 'localStorage', 'indexedDB', 'cacheStorage', 'serviceWorker'], 'all five named stores present');
  for (const [name, entry] of Object.entries(value.stores)) { equal(entry.status, 'present', name + ' present'); equal(entry.sha256, expected, name + ' exact last writer'); }
  equal(value.stores.serviceWorker.challenge, value.stores.serviceWorker.replyChallenge, 'fresh worker challenge echoed');
  equal(value.stores.serviceWorker.handled, true, 'actual worker fetch handled');
  equal(value.durableStoresAgree, true, 'all five agree');
}
async function ownedState(page) {
  return page.evaluate(async () => {
    const { OWNED } = await import('/session-lab/storage.js');
    const request = indexedDB.open(OWNED.database, 1);
    const db = await new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    let rows;
    try { rows = await new Promise((resolve, reject) => { const tx = db.transaction(OWNED.store), store = tx.objectStore(OWNED.store); let keys, values;
      store.getAllKeys().onsuccess = event => { keys = event.target.result; }; store.getAll().onsuccess = event => { values = event.target.result; };
      tx.oncomplete = () => resolve(keys.map((key, i) => [key, values[i]])); tx.onabort = () => reject(tx.error); }); } finally { db.close(); }
    const cache = await caches.open(OWNED.cache), response = await cache.match(OWNED.entry);
    return { cookie: document.cookie, local: localStorage.getItem(OWNED.local), session: sessionStorage.getItem(OWNED.session), rows, cache: response ? await response.text() : null,
      sentinelCache: await (await cache.match(new URL('./unrelated-test.txt', OWNED.scope)))?.text(), localSentinel: localStorage.getItem('wut-session-lab-unrelated-test'),
      sessionSentinel: sessionStorage.getItem('wut-session-lab-unrelated-test') };
  });
}
async function changeOwned(page, kind, value) {
  return page.evaluate(async ({ kind, value }) => {
    const { OWNED } = await import('/session-lab/storage.js');
    if (kind === 'local') { value === null ? localStorage.removeItem(OWNED.local) : localStorage.setItem(OWNED.local, value); return; }
    if (kind === 'session') { value === null ? sessionStorage.removeItem(OWNED.session) : sessionStorage.setItem(OWNED.session, value); return; }
    if (kind === 'cookie') { document.cookie = `${OWNED.cookie}=${encodeURIComponent(value)}; Path=${OWNED.path}; Max-Age=604800; SameSite=Strict`; return; }
    if (kind === 'cache') { await (await caches.open(OWNED.cache)).put(OWNED.entry, new Response(value)); return; }
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open(OWNED.database, 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    try { await new Promise((resolve, reject) => { const t = db.transaction(OWNED.store, 'readwrite'); t.objectStore(OWNED.store).put(value, kind); t.oncomplete = resolve; t.onabort = () => reject(t.error); }); } finally { db.close(); }
  }, { kind, value });
}
let server, futureWorker = false;
const futureWorkerSource = `
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('message', event => {
  if (event.data?.schema === 2 && event.data?.operation === 'activate') { event.waitUntil(self.skipWaiting()); return; }
  event.ports[0]?.postMessage({ schema: 2, protocol: 'wut-session-lab-v2', challenge: event.data?.challenge, incompatible: true });
});
`;
try {
  report.sourceHashes = await sourceHashes(); report.testSha256 = hash(await readFile(fileURLToPath(import.meta.url)));
  const requests = [], sockets = new Set();
  server = createServer(async (request, response) => {
    const url = new URL(request.url, `http://${request.headers.host}`);
    requests.push({ host: url.hostname, path: url.pathname });
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) { response.writeHead(403).end(); return; }
    const relative = url.pathname === '/session-lab/' ? 'index.html' : url.pathname.slice('/session-lab/'.length);
    if (!url.pathname.startsWith('/session-lab/') || !/^[a-z.-]+$/.test(relative)) { response.writeHead(404).end(); return; }
    try {
      response.setHeader('Content-Type', ({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' })[extname(relative)] || 'application/octet-stream');
      response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
      response.setHeader('Cache-Control', 'no-store'); response.end(futureWorker && url.hostname === '127.0.0.1' && relative === 'sw.js' ? futureWorkerSource : await readFile(join(assets, relative)));
    } catch { response.writeHead(404).end('No network probe response: a worker must handle it.'); }
  });
  server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  await new Promise(resolve => server.listen(0, '0.0.0.0', resolve));
  const port = server.address().port, origins = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
  report.origins = { hostnames: ['127.0.0.1', 'localhost'], samePort: true, reason: 'Cookie host boundaries must differ; different ports alone do not isolate cookies.' };
  for (const name of (process.env.WUT_SESSION_LAB_ENGINES || 'chromium,firefox').split(',')) {
    const launcher = { chromium, firefox, webkit }[name]; check(launcher, 'known engine');
    const firstAssertion = assertions, profile = await mkdtemp(join(tmpdir(), `wut-session-lab-${name}-`));
    const result = { name, status: 'running', matrices: [], workerControlSetups: [], pageErrors: [], offOriginRequests: [], negativeCases: [] }; report.engines.push(result);
    const executablePath = process.env[`WUT_TEST_${name.toUpperCase()}_EXECUTABLE`];
    const launchOptions = { headless: true, ignoreHTTPSErrors: false, viewport: { width: 1180, height: 900 }, ...(executablePath ? { executablePath } : {}) };
    let context, pages = [];
    async function launch() {
      context = await launcher.launchPersistentContext(profile, launchOptions); result.version = context.browser().version();
      context.on('page', attach);
      for (const page of context.pages()) attach(page);
      context.on('request', request => { if (!origins.includes(new URL(request.url()).origin)) result.offOriginRequests.push(request.url()); });
    }
    function attach(page) { page.on('pageerror', error => result.pageErrors.push(String(error))); }
    try {
      await launch(); const first = await context.newPage(); await first.goto(origins[0] + '/session-lab/'); pages.push(first);
      const absent = await action(first, 'read'); equal(Object.values(absent.stores).map(store => store.status), ['absent', 'absent', 'absent', 'absent', 'absent'], 'read does not seed missing stores');
      let expected, previousDocuments = [];
      for (const population of [2, 4, 8]) {
        while (pages.length < population) {
          const [next] = await Promise.all([first.waitForEvent('popup'), first.locator('[data-open-tab]').click()]);
          await next.waitForLoadState('domcontentloaded'); equal(await next.evaluate(() => window.opener === null), true, 'real noopener link'); pages.push(next);
        }
        for (const page of pages.slice(previousDocuments.length)) { const value = await action(page, 'write'); expected = value.stores.cookie.sha256; sameStores(value, expected); equal(value.workerControlSetup.controllingVerified, true, 'actual controller verified after explicit write setup'); result.workerControlSetups.push(value.workerControlSetup); }
        const values = [];
        for (const page of pages) { const value = await action(page, 'read'); sameStores(value, expected); values.push(value); }
        equal(new Set(values.map(value => value.sessionStorage.sha256)).size, population, 'separate sessionStorage markers');
        equal(new Set(values.map(value => value.sessionStorage.tabIdSha256)).size, population, 'separate synthetic tab IDs');
        equal(new Set(values.map(value => value.context.originSha256)).size, 1, 'same origin');
        equal(values.slice(0, previousDocuments.length).map(value => value.context.documentId), previousDocuments, 'existing documents retained');
        previousDocuments = values.map(value => value.context.documentId);
        result.matrices.push({ population, observations: values });
      }
      const second = await context.newPage(); const secondNavigation = await second.goto(origins[1] + '/session-lab/');
      equal(secondNavigation.status(), 200, 'second owned hostname serves actual lab HTML');
      const secondAbsent = await action(second, 'read'); equal(Object.values(secondAbsent.stores).map(store => store.status), ['absent', 'absent', 'absent', 'absent', 'absent'], 'different hostname initially empty');
      const secondWritten = await action(second, 'write'), secondHash = secondWritten.stores.cookie.sha256;
      check(secondHash !== expected, 'second origin synthetic marker differs'); sameStores(await action(first, 'read'), expected); sameStores(await action(second, 'read'), secondHash);
      result.twoOrigins = { firstHash: expected, secondHash, second: secondWritten };
      const beforeReload = await action(first, 'read'); await first.reload(); const afterReload = await action(first, 'read');
      sameStores(afterReload, expected); equal(afterReload.sessionStorage, beforeReload.sessionStorage, 'sessionStorage retained on same-tab reload');
      check(afterReload.context.documentId !== beforeReload.context.documentId, 'reload has a new document');
      await first.evaluate(async () => {
        const { OWNED } = await import('/session-lab/storage.js');
        localStorage.setItem('wut-session-lab-unrelated-test', 'preserve-local'); sessionStorage.setItem('wut-session-lab-unrelated-test', 'preserve-session');
        document.cookie = `wut_session_lab_unrelated=preserve-cookie; Path=${OWNED.path}; Max-Age=604800; SameSite=Strict`;
        await (await caches.open(OWNED.cache)).put(new URL('./unrelated-test.txt', OWNED.scope), new Response('preserve-cache'));
        const db = await new Promise(resolve => { const r = indexedDB.open(OWNED.database, 1); r.onsuccess = () => resolve(r.result); });
        await new Promise((resolve, reject) => { const tx = db.transaction(OWNED.store, 'readwrite'); tx.objectStore(OWNED.store).put({ schema: 99, sentinel: 'preserve-row' }, 'unrelated-test'); tx.oncomplete = resolve; tx.onabort = reject; }); db.close();
      });
      const unchangedBefore = await ownedState(first); await action(first, 'read'); equal(await ownedState(first), unchangedBefore, 'read makes no storage changes');
      for (const kind of ['cookie', 'local', 'session', 'shared', 'worker', 'cache']) {
        const old = await ownedState(first), invalid = { schema: 999, kind: 'future-owned-marker', preserve: true };
        const restore = kind === 'cookie' ? decodeURIComponent(old.cookie.split(';').map(v => v.trim()).find(v => v.startsWith('wut_session_lab_v1=')).slice('wut_session_lab_v1='.length)) : kind === 'shared' || kind === 'worker' ? old.rows.find(([key]) => key === kind)[1] : old[kind];
        await changeOwned(first, kind, ['shared', 'worker'].includes(kind) ? invalid : JSON.stringify(invalid));
        const bad = await ownedState(first); await action(first, 'write', false); equal(await ownedState(first), bad, 'unknown ' + kind + ' write leaves all bytes unchanged');
        await action(first, 'reset', false); equal(await ownedState(first), bad, 'unknown ' + kind + ' reset leaves all bytes unchanged');
        await changeOwned(first, kind, restore); result.negativeCases.push({ store: kind, writeBlocked: true, resetBlocked: true, allOwnedBytesPreserved: true });
      }
      const validDatabaseState = await ownedState(first), sharedRecord = validDatabaseState.rows.find(([key]) => key === 'shared')[1];
      await changeOwned(first, 'shared', JSON.stringify(sharedRecord));
      const wrongWire = await ownedState(first); await action(first, 'write', false); equal(await ownedState(first), wrongWire, 'unexpected string IDB wire preserved before write');
      await action(first, 'reset', false); equal(await ownedState(first), wrongWire, 'unexpected string IDB wire preserved before reset'); await changeOwned(first, 'shared', sharedRecord);
      result.negativeCases.push({ store: 'indexedDB-wrong-wire', writeBlocked: true, resetBlocked: true, allOwnedBytesPreserved: true });
      await first.locator('#language').selectOption('th'); equal(await first.locator('h1').innerText(), 'ห้องทดลองการเก็บข้อมูลเซสชัน', 'real Thai heading');
      await action(first, 'read');
      const [download] = await Promise.all([first.waitForEvent('download'), first.locator('[data-action="export"]').click()]);
      const exportPath = join(output, `${name}-observation.json`); await download.saveAs(exportPath);
      const exported = JSON.parse(await readFile(exportPath, 'utf8')); sameStores(exported, expected);
      const raw = await ownedState(first); for (const [, value] of raw.rows) if (value?.marker) check(!(await readFile(exportPath, 'utf8')).includes(value.marker), 'no raw synthetic marker in export');
      await first.screenshot({ path: join(output, `${name}-lab-th.png`), fullPage: true });
      await context.close(); await launch(); const reopened = await context.newPage(); await reopened.goto(origins[0] + '/session-lab/');
      const afterRestart = await action(reopened, 'read'); sameStores(afterRestart, expected); result.afterBrowserRestart = afterRestart;
      result.restartScope = 'Whole disposable persistent browser closed and relaunched, no storageState import; sessionStorage observed separately without a durability assertion.';
      const otherReopened = await context.newPage(); await otherReopened.goto(origins[1] + '/session-lab/'); sameStores(await action(otherReopened, 'read'), secondHash);
      await reopened.evaluate(() => sessionStorage.setItem('wut-session-lab-unrelated-test', 'preserve-session-after-restart'));
      const reset = await action(reopened, 'reset'); equal(Object.values(reset.stores).map(store => store.status), ['absent', 'absent', 'absent', 'absent', 'absent'], 'exact owned reset');
      const actualControllerAfterReset = await reopened.evaluate(async () => { const { OWNED } = await import('/session-lab/storage.js'); return { present: !!navigator.serviceWorker.controller, owned: navigator.serviceWorker.controller?.scriptURL === OWNED.worker }; });
      equal(reset.stores.serviceWorker.controllerPresent, actualControllerAfterReset.present, 'reset reports actual retained controller presence');
      equal(reset.stores.serviceWorker.controlling, actualControllerAfterReset.owned, 'reset reports actual retained owned controller without reload');
      equal(reset.stores.serviceWorker.controllerMatchesActiveRegistration, false, 'unregistered worker is not reported as a registered active binding');
      result.afterResetController = { reported: reset.stores.serviceWorker, actual: actualControllerAfterReset };
      const left = await ownedState(reopened); equal(left.localSentinel, 'preserve-local', 'unrelated local key retained'); equal(left.sentinelCache, 'preserve-cache', 'unrelated cache entry retained');
      equal(left.sessionSentinel, 'preserve-session-after-restart', 'unrelated session key retained'); check(left.cookie.includes('wut_session_lab_unrelated=preserve-cookie'), 'unrelated cookie retained');
      equal(left.rows, [['unrelated-test', { schema: 99, sentinel: 'preserve-row' }]], 'unrelated future-shaped IDB row retained');
      sameStores(await action(otherReopened, 'read'), secondHash); result.resetPreservedOtherOrigin = true;
      result.futureWorkerSeed = await action(reopened, 'write');
      const futureBefore = await ownedState(reopened); result.futureWorkerSourceSha256 = hash(futureWorkerSource); result.futureWorkerCases = [];
      futureWorker = true;
      await reopened.evaluate(async () => { const registration = await navigator.serviceWorker.getRegistration(location.href); await registration.update(); });
      await wait(() => reopened.evaluate(async () => (await navigator.serviceWorker.getRegistration(location.href))?.waiting?.state === 'installed'), 'actual same-URL future worker waiting');
      const waitingWorker = await reopened.evaluateHandle(async () => (await navigator.serviceWorker.getRegistration(location.href)).waiting);
      for (const state of ['waiting', 'active']) {
        if (state === 'active') {
          await waitingWorker.evaluate(worker => worker.postMessage({ schema: 2, operation: 'activate' }));
          await wait(() => reopened.evaluate(async worker => { const registration = await navigator.serviceWorker.getRegistration(location.href); return registration?.active === worker && navigator.serviceWorker.controller === worker; }, waitingWorker), 'actual future worker activated and controlling');
        }
        const nativeBefore = await reopened.evaluateHandle(async () => { const registration = await navigator.serviceWorker.getRegistration(location.href); return { registration, active: registration.active, waiting: registration.waiting, installing: registration.installing, controller: navigator.serviceWorker.controller }; });
        const blockedWrite = await action(reopened, 'write', false); equal(blockedWrite.reason, 'worker-protocol-incompatible', state + ' write rejects actual incompatible protocol'); equal(await ownedState(reopened), futureBefore, state + ' future worker blocks every data write');
        const blockedReset = await action(reopened, 'reset', false); equal(blockedReset.reason, 'worker-protocol-incompatible', state + ' reset rejects actual incompatible protocol'); equal(await ownedState(reopened), futureBefore, state + ' future worker blocks every data reset');
        equal(await reopened.evaluate(async before => { const registration = await navigator.serviceWorker.getRegistration(location.href); return registration === before.registration && registration.active === before.active && registration.waiting === before.waiting && registration.installing === before.installing && navigator.serviceWorker.controller === before.controller; }, nativeBefore), true, state + ' actual registration and worker identities unchanged');
        await nativeBefore.dispose(); result.futureWorkerCases.push({ state, allOwnedBytesUnchanged: true, nativeRegistrationAndWorkersUnchanged: true, writeRejected: true, resetRejected: true });
      }
      await waitingWorker.dispose(); futureWorker = false;
      equal(result.offOriginRequests, [], 'no off-origin requests'); equal(result.pageErrors, [], 'no page errors');
      result.assertions = assertions - firstAssertion; result.status = 'passed';
    } catch (error) {
      result.status = 'failed'; result.error = String(error.stack ?? error);
      result.failureState = await Promise.all(context.pages().map(page => page.evaluate(async () => {
        const registration = await navigator.serviceWorker?.getRegistration(location.href);
        return { url: location.href, controller: navigator.serviceWorker?.controller?.scriptURL ?? null,
          scope: registration?.scope ?? null, active: registration?.active ? { url: registration.active.scriptURL, state: registration.active.state } : null,
          installing: registration?.installing?.state ?? null, waiting: registration?.waiting?.state ?? null,
          observation: document.querySelector('#report')?.textContent ?? null, title: document.title, bodyExcerpt: document.querySelector('#report') ? null : document.body?.innerText.slice(0, 1000) };
      }).catch(error => ({ unavailable: String(error) }))));
      throw error;
    }
    finally { futureWorker = false; await context?.close().catch(() => {}); await rm(profile, { recursive: true, force: true }); }
  }
  report.sourceHashesAfter = await sourceHashes(); equal(report.sourceHashesAfter, report.sourceHashes, 'runtime sources unchanged');
  equal(hash(await readFile(fileURLToPath(import.meta.url))), report.testSha256, 'executed test source unchanged');
  report.requestCount = requests.length; report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack ?? error); process.exitCode = 1; }
finally {
  server?.closeAllConnections(); if (server?.listening) await new Promise(resolve => server.close(resolve));
  report.assertions = assertions; report.finishedAt = new Date().toISOString(); await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, assertions, engines: report.engines.map(({ name, status, assertions, error }) => ({ name, status, assertions, error })), report: join(output, 'report.json') }, null, 2));
}
