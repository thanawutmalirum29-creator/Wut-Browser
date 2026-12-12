import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { PACKAGE_ID, TRUSTED_PACKAGES } from './catalog.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const out = resolve(process.env.WUT_PACKAGE_BROWSER_EVIDENCE || join(root, 'test-results-browser'));
await mkdir(out, { recursive: true });
const prefix = '/experiments/wasi-packages/';
const files = ['index.html', 'style.css', 'main.mjs', 'catalog.mjs', 'validation.mjs', 'store.mjs', 'session.mjs', 'worker.mjs', ...TRUSTED_PACKAGES.map(entry => 'packages/' + entry.filename)];
const allowed = new Map(files.map(file => [prefix + file, join(root, file)]));
allowed.set(prefix, join(root, 'index.html'));
allowed.set('/experiments/wasi-preview1/console-host.mjs', join(root, '../wasi-preview1/console-host.mjs'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sourceFiles = [...files, 'test-browser.mjs', 'test-host.mjs', 'build-packages.mjs', '../wasi-preview1/console-host.mjs'];
const hashes = Object.fromEntries(await Promise.all(sourceFiles.map(async file => [file, hash(await readFile(join(root, file)))])));
const rawPackages = await Promise.all(TRUSTED_PACKAGES.map(entry => readFile(join(root, 'packages', entry.filename))));
let packageRequests = 0, holdPackage = false, heldResponse = null;
const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname, file = allowed.get(path);
  if (request.method !== 'GET' || !file) { response.writeHead(404).end(); return; }
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  response.setHeader('X-Content-Type-Options', 'nosniff'); response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', file.endsWith('.mjs') ? 'text/javascript' : file.endsWith('.json') ? 'application/json' : file.endsWith('.css') ? 'text/css' : 'text/html');
  if (path.includes('/packages/')) {
    packageRequests++;
    if (holdPackage) { heldResponse = { response, bytes: await readFile(file) }; return; }
  }
  response.end(await readFile(file));
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + server.address().port, url = origin + prefix;
let assertions = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
const report = { schema: 1, status: 'running', started: new Date().toISOString(), hashes, catalog: TRUSTED_PACKAGES, engines: [],
  scope: 'Real IndexedDB atomic package install/update/rollback, actual installed WASM bytes in dedicated Workers, two persistent-browser launches per engine. Owned catalog only. Not PWA/offline launch, physical iOS, SaveGame, arbitrary-code, APK, Roblox or external-cookie isolation qualification.' };
const waitAction = async (page, expected) => {
  await page.waitForFunction(state => document.querySelector('#status').dataset.state === state && !document.querySelector('#install-v1').disabled, expected, { timeout: 15000 });
};
const inspect = page => page.evaluate(async () => {
  const { OwnedPackageStore } = await import('./store.mjs'), { sha256 } = await import('./validation.mjs');
  const store = new OwnedPackageStore();
  try { const value = await store.inspect(); return { ...value, activePackageSha256: value.active.version ? await sha256((await store.readActive()).rawBytes) : null }; }
  finally { await store.close(); }
});
const runActive = async (page, catalog, entry) => {
  const previous = await page.locator('#run-receipt').textContent();
  await page.locator('#run').click();
  await page.waitForFunction(old => {
    const value = document.querySelector('#run-receipt').textContent;
    return value !== old && document.querySelector('#status').dataset.state !== 'working' && !document.querySelector('#run').disabled;
  }, previous, { timeout: 15000 });
  const receipt = JSON.parse(await page.locator('#run-receipt').textContent());
  eq(receipt.status, 'completed', 'installed command actually completed');
  eq([receipt.packageId, receipt.version, receipt.packageSha256, receipt.moduleSha256], [PACKAGE_ID, catalog.version, catalog.packageSha256, catalog.moduleSha256], 'actual installed package and binary hashes');
  eq([receipt.stdout, receipt.stderr, receipt.exitCode, receipt.outputBytes], [catalog.expectedStdout, '', 0, Buffer.byteLength(catalog.expectedStdout)], 'actual stdout, guest byte count and exit code');
  eq([receipt.linearMemoryBytes, receipt.filesystem, receipt.network, receipt.granted], [65536, false, false, ['stdout', 'stderr', 'exit']], 'only bounded console capabilities');
  check(/^[0-9a-f-]{36}$/.test(receipt.workerId) && receipt.workerId !== receipt.id, 'actual separate Worker identity');
  eq([await page.locator('#stdout').textContent(), await page.locator('#ran-version').textContent(), await page.locator('#exit-code').textContent()], [catalog.expectedStdout, catalog.version, '0'], 'UI displays actual executed version and output');
  entry.runs.push(receipt); return receipt;
};
try {
  for (const [engine, launcher] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    if (process.env.WUT_PACKAGE_ENGINES && !process.env.WUT_PACKAGE_ENGINES.split(',').includes(engine)) continue;
    const before = assertions, profile = await mkdtemp(join(tmpdir(), 'wut-package-' + engine + '-'));
    const entry = { engine, status: 'running', launches: [], runs: [], rejectedImports: [], pageErrors: [], offOriginRequests: [], unexpectedMethods: [], actualWorkerEvents: 0, packageFileRequestsAfterReopen: [] };
    report.engines.push(entry); let context, page;
    const launch = async reopened => {
      const executablePath = process.env['WUT_TEST_' + engine.toUpperCase() + '_EXECUTABLE'];
      context = await launcher.launchPersistentContext(profile, { headless: true, acceptDownloads: true, ignoreHTTPSErrors: false, viewport: { width: 1120, height: 880 }, ...(executablePath ? { executablePath } : {}) });
      entry.launches.push({ id: randomUUID(), opened: new Date().toISOString(), version: context.browser().version(), existingProfile: reopened });
      context.on('request', request => {
        if (new URL(request.url()).origin !== origin) entry.offOriginRequests.push(request.url());
        if (request.method() !== 'GET') entry.unexpectedMethods.push({ url: request.url(), method: request.method() });
        if (reopened && new URL(request.url()).pathname.includes('/packages/')) entry.packageFileRequestsAfterReopen.push(request.url());
      });
      await context.route('**/*', route => {
        const target = new URL(route.request().url());
        return target.origin !== origin || reopened && target.pathname.includes('/packages/') ? route.abort() : route.continue();
      });
      page = await context.newPage(); page.on('pageerror', error => entry.pageErrors.push(String(error))); page.on('worker', () => entry.actualWorkerEvents++);
      await page.goto(url); await page.waitForFunction(() => !document.querySelector('#install-v1').disabled);
      return page;
    };
    try {
      await launch(false);
      eq(await page.locator('html').getAttribute('lang'), 'th', 'Thai UI is actual default');
      check((await page.locator('h1').textContent()).includes('ติดตั้งในเครื่อง'), 'Thai installation text rendered');
      await page.locator('#language').selectOption('en');
      eq(await page.locator('html').getAttribute('lang'), 'en', 'language selection changes actual document');
      eq(await page.locator('#install-v1').textContent(), 'Install / activate v1', 'English action rendered');
      const empty = await inspect(page);
      eq(empty.active, { id: PACKAGE_ID, version: null, previousVersion: null, revision: 0 }, 'fresh actual database has no active package');
      eq([empty.installedVersions, empty.note], [[], ''], 'fresh database contains no installed data');
      eq(await page.locator('#run').isDisabled(), true, 'cannot run before a real package installation');

      const downloadWait = page.waitForEvent('download'); await page.locator('#download-v1').click();
      const download = await downloadWait, downloaded = join(out, engine + '-download.wutpkg.json'); await download.saveAs(downloaded);
      eq(hash(await readFile(downloaded)), TRUSTED_PACKAGES[0].packageSha256, 'actual browser download equals pinned original envelope');
      await page.locator('#import-file').setInputFiles(downloaded); await waitAction(page, 'completed');
      const installed = await inspect(page);
      eq(installed.active, { id: PACKAGE_ID, version: '1.0.0', previousVersion: null, revision: 1 }, 'actual imported package becomes active atomically');
      eq([installed.installedVersions, installed.activePackageSha256], [['1.0.0'], TRUSTED_PACKAGES[0].packageSha256], 'stored envelope bytes match imported package');
      await runActive(page, TRUSTED_PACKAGES[0], entry);
      const note = 'โน้ตแพ็กเกจของฉัน <img src=x onerror=throw> — owned local data';
      await page.locator('#app-note').fill(note); await page.locator('#save-note').click(); await waitAction(page, 'completed');
      const baseline = await inspect(page); eq(baseline.note, note, 'actual package namespace stores exact local note');
      eq(await page.locator('#app-note').inputValue(), note, 'note is inert text, not inserted HTML');
      const altered = (key, value) => { const object = JSON.parse(rawPackages[1]); object[key] = value; return Buffer.from(JSON.stringify(object)); };
      const invalid = [
        ['malformed.wutpkg.json', Buffer.from('{"broken":'), 'malformed-package'],
        ['unknown.wutpkg.json', altered('version', '9.0.0'), 'unsupported-version'],
        ['other.wutpkg.json', altered('id', 'other.package'), 'unsupported-package'],
        ['privilege.wutpkg.json', altered('capabilities', ['stdout', 'network']), 'unsupported-capability'],
        ['changed.wutpkg.json', Buffer.concat([rawPackages[1], Buffer.from(' ')]), 'package-integrity-failed'],
        ['oversized.wutpkg.json', Buffer.alloc(4097, 32), 'package-size-or-type'],
        ['not-supported.apk', rawPackages[1], 'unsupported-file-type'],
      ];
      for (const [name, buffer, expected] of invalid) {
        await page.locator('#import-file').setInputFiles({ name, mimeType: 'application/json', buffer }); await waitAction(page, 'failed');
        const text = await page.locator('#status').textContent(); check(text.includes(expected), 'specific rejected import reason: ' + name);
        eq(await inspect(page), baseline, 'rejected import preserves real active pointer, stored package and app data: ' + name);
        entry.rejectedImports.push({ name, bytes: buffer.length, error: expected, preserved: true });
      }

      holdPackage = true; heldResponse = null;
      await page.locator('#install-v2').click();
      const holdDeadline = Date.now() + 15000;
      while (!heldResponse && Date.now() < holdDeadline) await new Promise(resolve => setTimeout(resolve, 10));
      check(heldResponse !== null, 'cancel case reached actual pending HTTP package response');
      await page.locator('#cancel-action').click(); await waitAction(page, 'failed');
      check((await page.locator('#status').textContent()).includes('Pending operation cancelled'), 'actual pending fetch cancellation is acknowledged');
      eq(await inspect(page), baseline, 'cancelled download cannot change installed state or data');
      holdPackage = false;
      const late = heldResponse; heldResponse = null; late.response.end(late.bytes);
      // Wait for an unrelated actual IDB round trip after the server releases
      // the late bytes. The cancelled install must still be unable to commit.
      eq(await inspect(page), baseline, 'late response after cancellation does not install a package');
      entry.cancelledDownload = { actualResponseHeld: true, cancelledByUi: true, lateResponseReleased: true, preserved: true };

      // Inject a real IndexedDB transaction abort after the package PUT request
      // succeeds, before transaction commit. No IDB implementation or result is mocked.
      await page.evaluate(() => {
        const original = IDBObjectStore.prototype.put;
        window.__wutAbortProbe = { original, requestSucceeded: false, aborted: false, completed: false, applied: false };
        IDBObjectStore.prototype.put = function(value, ...args) {
          const request = Reflect.apply(original, this, [value, ...args]);
          if (this.name === 'packages' && value.version === '2.0.0' && !window.__wutAbortProbe.applied) {
            const probe = window.__wutAbortProbe, transaction = this.transaction; probe.applied = true;
            transaction.addEventListener('abort', () => { probe.aborted = true; });
            transaction.addEventListener('complete', () => { probe.completed = true; });
            request.addEventListener('success', () => { probe.requestSucceeded = true; transaction.abort(); }, { once: true });
          }
          return request;
        };
      });
      await page.locator('#install-v2').click(); await waitAction(page, 'failed');
      entry.atomicAbort = await page.evaluate(() => { const { original, ...value } = window.__wutAbortProbe; IDBObjectStore.prototype.put = original; delete window.__wutAbortProbe; return value; });
      eq(entry.atomicAbort, { requestSucceeded: true, aborted: true, completed: false, applied: true }, 'actual successful PUT rolled back when its transaction aborted');
      check((await page.locator('#status').textContent()).includes('transaction-aborted'), 'UI reports actual aborted transaction');
      eq(await inspect(page), baseline, 'aborted update retains v1 and note without orphaned v2');

      await page.locator('#install-v2').click(); await waitAction(page, 'completed');
      const updated = await inspect(page);
      eq(updated.active, { id: PACKAGE_ID, version: '2.0.0', previousVersion: '1.0.0', revision: 2 }, 'valid update commits active v2 and retained v1 together');
      eq([updated.installedVersions, updated.note, updated.activePackageSha256], [['1.0.0', '2.0.0'], note, TRUSTED_PACKAGES[1].packageSha256], 'both actual versions retained while app data is unchanged');
      await runActive(page, TRUSTED_PACKAGES[1], entry);
      check(entry.runs[0].stdout !== entry.runs[1].stdout, 'v2 actually executes different program bytes');
      await page.locator('#rollback').click(); await waitAction(page, 'completed');
      const rolledBack = await inspect(page);
      eq(rolledBack.active, { id: PACKAGE_ID, version: '1.0.0', previousVersion: '2.0.0', revision: 3 }, 'explicit rollback atomically reactivates retained v1');
      eq([rolledBack.installedVersions, rolledBack.note, rolledBack.activePackageSha256], [['1.0.0', '2.0.0'], note, TRUSTED_PACKAGES[0].packageSha256], 'rollback preserves app data and both versions');
      await runActive(page, TRUSTED_PACKAGES[0], entry);
      await page.locator('#app-note').fill('x'.repeat(1025)); await page.locator('#save-note').click(); await waitAction(page, 'failed');
      check((await page.locator('#status').textContent()).includes('app-data-size-exceeded'), 'bounded app data fails visibly');
      eq(await inspect(page), rolledBack, 'oversized app data leaves prior data and activation intact');
      entry.preReopen = rolledBack;
      await context.close(); context = null; entry.launches[0].closed = new Date().toISOString();

      // This is a new browser process via a new launchPersistentContext call.
      // Only package responses are blocked; app assets still use the loopback
      // server. This proves stored-byte execution, not offline app launch.
      await launch(true); await page.locator('#language').selectOption('en');
      await page.waitForFunction(() => document.querySelector('#active-version').textContent === '1.0.0' && !document.querySelector('#run').disabled);
      eq(await inspect(page), rolledBack, 'actual database data survives browser-process close and reopen');
      eq([await page.locator('#active-version').textContent(), await page.locator('#previous-version').textContent(), await page.locator('#app-note').inputValue()], ['1.0.0', '2.0.0', note], 'reopened UI restores actual stored version and app data');
      const requestsBeforeRun = packageRequests; await runActive(page, TRUSTED_PACKAGES[0], entry);
      eq(packageRequests, requestsBeforeRun, 'reopened execution fetched no replacement package bytes');
      eq(entry.packageFileRequestsAfterReopen, [], 'reopened installed execution did not even attempt package download');
      eq(entry.actualWorkerEvents, 4, 'four actual dedicated Workers observed for four actual UI executions');
      eq(new Set(entry.runs.map(run => run.workerId)).size, 4, 'each execution has an independent actual Worker receipt');
      entry.workerBoundaries = await page.evaluate(async () => {
        const { OwnedPackageStore } = await import('./store.mjs'), { runInstalled } = await import('./session.mjs');
        const store = new OwnedPackageStore();
        try {
          const snapshot = await store.readActive(), cancelled = runInstalled(snapshot), unrelated = runInstalled(snapshot); cancelled.cancel();
          const cancellation = await Promise.all([cancelled.promise, unrelated.promise]);
          const changed = new Uint8Array(snapshot.rawBytes); changed[changed.length - 1] = 32;
          return { cancellation, changedPackage: await runInstalled({ ...snapshot, rawBytes: changed }).promise };
        } finally { await store.close(); }
      });
      eq(entry.workerBoundaries.cancellation[0].status, 'cancelled', 'one actual command cancellation is bounded to that command');
      eq([entry.workerBoundaries.cancellation[1].status, entry.workerBoundaries.cancellation[1].stdout], ['completed', TRUSTED_PACKAGES[0].expectedStdout], 'unrelated actual command completes after peer cancellation');
      eq([entry.workerBoundaries.changedPackage.status, entry.workerBoundaries.changedPackage.error], ['failed', 'package-integrity-failed'], 'Worker independently rejects changed installed-envelope bytes before execution');
      eq(await inspect(page), rolledBack, 'cancelled and rejected commands cannot alter installed packages or app data');
      check(entry.actualWorkerEvents >= 6 && entry.actualWorkerEvents <= 7, 'four UI Workers plus surviving and rejecting boundary Workers observed; immediately cancelled Worker may terminate before instrumentation observes it');
      eq(entry.launches.length, 2, 'two actual persistent-browser launches');
      eq(entry.offOriginRequests, [], 'no off-origin requests'); eq(entry.unexpectedMethods, [], 'no uploaded package or account data'); eq(entry.pageErrors, [], 'no unexpected page errors');
      const screenshot = join(out, engine + '-installed-package.png'); await page.screenshot({ path: screenshot, fullPage: true });
      entry.screenshot = { path: screenshot, sha256: hash(await readFile(screenshot)) }; entry.status = 'passed';
    } catch (error) {
      entry.status = 'failed'; entry.error = String(error.stack || error);
      if (page && !page.isClosed()) { try { entry.finalState = await inspect(page); entry.visibleStatus = await page.locator('#status').textContent(); await page.screenshot({ path: join(out, engine + '-failure.png'), fullPage: true }); } catch {} }
    } finally {
      holdPackage = false; if (heldResponse) { heldResponse.response.destroy(); heldResponse = null; }
      await context?.close(); if (entry.launches.length && !entry.launches.at(-1).closed) entry.launches.at(-1).closed = new Date().toISOString();
      await rm(profile, { recursive: true, force: true }); entry.assertions = assertions - before; await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
    }
  }
  for (const file of sourceFiles) eq(hash(await readFile(join(root, file))), hashes[file], 'source immutable during browser run: ' + file);
  report.status = report.engines.length > 0 && report.engines.every(entry => entry.status === 'passed') ? 'passed' : 'failed';
} finally {
  server.closeAllConnections(); await new Promise(done => server.close(done)); report.assertions = assertions; report.finished = new Date().toISOString();
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ status: report.status, assertions, engines: report.engines.map(({ engine, status, error }) => ({ engine, status, error })), report: join(out, 'report.json') }, null, 2));
if (report.status !== 'passed') process.exitCode = 1;
