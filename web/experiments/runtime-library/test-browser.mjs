import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { PACKAGE_ID, TRUSTED_PACKAGES } from '../wasi-packages/catalog.mjs';
const root = dirname(fileURLToPath(import.meta.url)), prefix = '/experiments/runtime-library/';
const out = resolve(process.env.WUT_LIBRARY_EVIDENCE || join(root, 'test-results-browser')); await mkdir(out, { recursive: true });
const sources = ['index.html', 'style.css', 'main.mjs', 'model.mjs', 'locks.mjs', 'store.mjs', 'runner.mjs', 'test-browser.mjs',
  '../runtime-coordinator/coordinator.mjs', '../runtime-coordinator/wasi-adapter.mjs', '../runtime-coordinator/wasi-worker.mjs',
  '../wasi-packages/store.mjs', '../wasi-packages/catalog.mjs', '../wasi-packages/validation.mjs', '../wasi-preview1/console-host.mjs',
  ...TRUSTED_PACKAGES.map(value => '../wasi-packages/packages/' + value.filename)];
const sha = value => createHash('sha256').update(value).digest('hex');
const hashes = Object.fromEntries(await Promise.all(sources.map(async value => [value, sha(await readFile(join(root, value)))])));
const allowed = new Map(sources.filter(value => value !== 'test-browser.mjs').map(value => [new URL(value, 'http://localhost' + prefix).pathname, join(root, value)])); allowed.set(prefix, join(root, 'index.html'));
let holdNextWorker = 0, held = [], serverEvents = [];
const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname, file = allowed.get(path); if (!file || request.method !== 'GET') { response.writeHead(404).end(); return; }
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  response.setHeader('Cache-Control', 'no-store'); response.setHeader('X-Content-Type-Options', 'nosniff'); response.setHeader('Content-Type', file.endsWith('.mjs') ? 'text/javascript' : file.endsWith('.json') ? 'application/json' : file.endsWith('.css') ? 'text/css' : 'text/html');
  const bytes = await readFile(file);
  if (path === '/experiments/runtime-coordinator/wasi-worker.mjs' && holdNextWorker) { holdNextWorker--; held.push({ response, bytes, released: false }); serverEvents.push({ type: 'real-worker-response-held', index: held.length - 1, at: Date.now() }); return; }
  response.end(bytes);
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + server.address().port, url = origin + prefix;
const releaseHeld = () => { for (let index = 0; index < held.length; index++) if (!held[index].released) { const value = held[index]; value.released = true; serverEvents.push({ type: 'real-held-response-released', index, alreadyDestroyed: value.response.destroyed, at: Date.now() }); value.response.end(value.bytes); } };
const waitServer = async predicate => { const deadline = Date.now() + 15000; while (!predicate()) { if (Date.now() > deadline) throw new Error('server-observation-deadline'); await new Promise(done => setTimeout(done, 10)); } };
let assertions = 0; const eq = (a, b, label) => { assert.deepEqual(a, b, label); assertions++; }; const check = (value, label) => { assert.ok(value, label); assertions++; };
const report = { schema: 1, status: 'running', started: new Date().toISOString(), hashes, engines: [],
  scope: 'Saved owned-instance definitions and Wut-only profile notes, actual native IDB CAS/Workers/Web Locks, two real browser process launches per engine. No external cookie isolation, guest filesystem/save-game, live runtime restore, OS process-ID, physical iOS, PWA/offline or performance claim.' };
const uiReady = page => page.waitForFunction(() => !document.querySelector('#create').disabled && document.querySelector('#status').dataset.state !== 'working', null, { timeout: 15000 });
const list = page => page.evaluate(async () => { const { RuntimeLibraryStore } = await import('./store.mjs'); const store = new RuntimeLibraryStore(); try { return await store.list(); } finally { await store.close(); } });
const packageState = page => page.evaluate(async () => { const { OwnedPackageStore } = await import('../wasi-packages/store.mjs'), { sha256 } = await import('../wasi-packages/validation.mjs'); const store = new OwnedPackageStore(); try { return { ...await store.inspect(), hash: await sha256((await store.readActive()).rawBytes) }; } finally { await store.close(); } });
const card = (page, id) => page.locator('.instance[data-instance="' + id + '"]');
const native = page => page.evaluate(() => structuredClone(window.__native));
const locked = (page, profileId) => page.evaluate(async profileId => { const { profileLockName } = await import('./locks.mjs'); const actual = await navigator.locks.query(); return { name: profileLockName(profileId), held: actual.held.filter(value => value.name === profileLockName(profileId)), pending: actual.pending.filter(value => value.name === profileLockName(profileId)) }; }, profileId);
const checkRun = (entry, expected, seen, label) => {
  eq([entry.state, entry.lockHeld, entry.instanceId, entry.profileId], ['INACTIVE', false, expected.instanceId, expected.profileId], label + ': actual job released its profile lock and retained definition identities');
  const result = entry.job?.result, catalog = TRUSTED_PACKAGES.find(value => value.version === expected.version);
  eq([entry.job?.state, result?.status, result?.packageId, result?.version], ['STOPPED', 'completed', PACKAGE_ID, expected.version], label + ': actual correct installed program completed');
  eq([result.packageSha256, result.moduleSha256, result.stdout, result.stderr, result.exitCode], [catalog.packageSha256, catalog.moduleSha256, catalog.expectedStdout, '', 0], label + ': pinned hashes and real output');
  eq([result.linearMemoryBytes, result.filesystem, result.network, result.granted], [65536, false, false, ['stdout', 'stderr', 'exit']], label + ': unchanged owned-only capabilities');
  check(entry.jobId !== expected.instanceId && entry.jobId !== expected.profileId && result.workerId !== entry.jobId, label + ': saved identity, transient job ID and actual Worker ID are different');
  check(!seen.jobs.includes(entry.jobId) && !seen.workers.includes(result.workerId), label + ': explicit run creates fresh job and Worker identities');
  seen.jobs.push(entry.jobId); seen.workers.push(result.workerId);
};
const uiRun = async (page, row, seen, entry) => {
  const prior = await card(page, row.instanceId).locator('.receipt').textContent(); await card(page, row.instanceId).locator('[data-action=run]').click();
  await page.waitForFunction(({ id, prior }) => { const node = document.querySelector('.instance[data-instance="' + id + '"]'); if (!node || node.querySelector('.receipt').textContent === prior) return false; const value = JSON.parse(node.querySelector('.receipt').textContent); return value.job?.result?.status === 'completed' && value.state === 'INACTIVE' && !value.lockHeld; }, { id: row.instanceId, prior }, { timeout: 15000 });
  const value = JSON.parse(await card(page, row.instanceId).locator('.receipt').textContent()); checkRun(value, row, seen, 'UI explicit run'); eq(await card(page, row.instanceId).locator('.stdout').textContent(), value.job.result.stdout, 'UI displays actual result'); entry.uiRuns.push(value); return value;
};
try {
  for (const [engine, launcher] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    if (process.env.WUT_LIBRARY_ENGINES && !process.env.WUT_LIBRARY_ENGINES.split(',').includes(engine)) continue;
    const before = assertions, profile = await mkdtemp(join(tmpdir(), 'wut-owned-library-' + engine + '-'));
    const entry = { engine, status: 'running', launches: [], uiRuns: [], waves: [], cases: [], errors: [], offOriginRequests: [], nonGetRequests: [], actualWorkerEvents: 0 }, seen = { jobs: [], workers: [] };
    report.engines.push(entry); let context, page, second; serverEvents = [];
    const launch = async reopened => {
      const executablePath = process.env['WUT_TEST_' + engine.toUpperCase() + '_EXECUTABLE'];
      context = await launcher.launchPersistentContext(profile, { headless: true, ignoreHTTPSErrors: false, viewport: { width: 1100, height: 900 }, ...(executablePath ? { executablePath } : {}) });
      entry.launches.push({ id: randomUUID(), at: new Date().toISOString(), version: context.browser().version(), reusedProfile: reopened });
      context.on('request', request => { if (new URL(request.url()).origin !== origin) entry.offOriginRequests.push(request.url()); if (request.method() !== 'GET') entry.nonGetRequests.push(request.method()); });
      await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      await context.addInitScript(() => {
        const observation = window.__native = { workers: [], lockRequests: [], opens: [], transactions: [] }, workers = new WeakMap(), dbs = new WeakMap(), transactions = new WeakMap();
        const NativeWorker = Worker, terminate = Worker.prototype.terminate;
        window.Worker = new Proxy(NativeWorker, { construct(target, args) { const worker = Reflect.construct(target, args), record = { name: args[1]?.name ?? '', url: String(args[0]), terminateCalls: 0, messages: [] }; observation.workers.push(record); workers.set(worker, record); worker.addEventListener('message', event => record.messages.push({ type: event.data?.type, workerId: event.data?.workerId, status: event.data?.status, isTrusted: event.isTrusted, at: performance.now() })); return worker; } });
        NativeWorker.prototype.terminate = function(...args) { const value = workers.get(this); if (value) { value.terminateCalls++; value.terminatedAt = performance.now(); } return Reflect.apply(terminate, this, args); };
        if (navigator.locks) {
          const proto = Object.getPrototypeOf(navigator.locks), request = proto.request;
          proto.request = function(name, options, callback) { const record = { name, options, requestedAt: performance.now() }; observation.lockRequests.push(record); const returned = Reflect.apply(request, this, [name, options, callback]); void returned.then(() => { record.releasedAt = performance.now(); }, error => { record.rejectedAt = performance.now(); record.error = error.message; }); return returned; };
        }
        const open = IDBFactory.prototype.open, transaction = IDBDatabase.prototype.transaction, get = IDBObjectStore.prototype.get, put = IDBObjectStore.prototype.put, close = IDBDatabase.prototype.close;
        IDBFactory.prototype.open = function(name, ...args) { const record = { name, requestedAt: performance.now(), connectionId: crypto.randomUUID() }; observation.opens.push(record); const request = Reflect.apply(open, this, [name, ...args]); request.addEventListener('success', () => { record.succeeded = true; dbs.set(request.result, record); }); return request; };
        IDBDatabase.prototype.close = function(...args) { const record = dbs.get(this); if (record) record.closeCalledAt = performance.now(); return Reflect.apply(close, this, args); };
        IDBDatabase.prototype.transaction = function(stores, mode, ...args) { const tx = Reflect.apply(transaction, this, [stores, mode, ...args]); if (this.name === 'wut-owned-runtime-library-v1' && mode === 'readwrite') { const record = { connectionId: dbs.get(this)?.connectionId, get: [], put: [], complete: false, abort: false }; observation.transactions.push(record); transactions.set(tx, record); tx.addEventListener('complete', () => { record.complete = true; }); tx.addEventListener('abort', () => { record.abort = true; }); } return tx; };
        IDBObjectStore.prototype.get = function(key) { const request = Reflect.apply(get, this, [key]), record = transactions.get(this.transaction); if (record) { const detail = { store: this.name, key }; record.get.push(detail); request.addEventListener('success', () => { detail.found = request.result != null; detail.revision = request.result?.revision; detail.profileId = request.result?.profileId; }); } return request; };
        IDBObjectStore.prototype.put = function(value, ...args) { const request = Reflect.apply(put, this, [value, ...args]), record = transactions.get(this.transaction); if (record) record.put.push({ store: this.name, instanceId: value.instanceId, profileId: value.profileId, revision: value.revision }); return request; };
      });
      const make = async () => { const value = await context.newPage(); value.on('pageerror', error => entry.errors.push(String(error))); value.on('worker', () => entry.actualWorkerEvents++); await value.goto(url); await uiReady(value); return value; };
      page = await make(); return make;
    };
    try {
      const make = await launch(false);
      eq(await page.locator('html').getAttribute('lang'), 'th', 'actual Thai UI default'); await page.locator('#language').selectOption('en');
      eq(await page.locator('h1').textContent(), 'Saved local runtime instances', 'actual English UI'); eq(await list(page), [], 'fresh actual library is empty');
      check(await page.evaluate(() => typeof navigator.locks?.request === 'function'), 'this tested engine actually exposes Web Locks');
      await page.locator('#install-v1').click(); await uiReady(page); eq(await page.locator('#active-version').textContent(), '1.0.0', 'actual pinned v1 installed');
      await page.locator('#new-label').fill('Owned one <safe>'); await page.locator('#create').click(); await uiReady(page); let saved = await list(page); eq(saved.length, 1, 'UI creates a real durable record');
      const firstId = saved[0].instanceId;
      await card(page, firstId).locator('.note-input').fill('โน้ตหนึ่ง <img src=x>'); await card(page, firstId).locator('[data-action=saveNote]').click(); await uiReady(page);
      await card(page, firstId).locator('.label-input').fill('Renamed owned one'); await card(page, firstId).locator('[data-action=rename]').click(); await uiReady(page);
      const firstBeforeClone = (await list(page))[0]; eq([firstBeforeClone.label, firstBeforeClone.note, firstBeforeClone.revision], ['Renamed owned one', 'โน้ตหนึ่ง <img src=x>', 3], 'actual label/note writes increment CAS revision');
      await card(page, firstId).locator('[data-action=clone]').click(); await uiReady(page); saved = await list(page); eq(saved.length, 2, 'UI clone creates a second saved definition');
      const clone = saved.find(value => value.instanceId !== firstId); eq([clone.note, clone.revision, clone.version, clone.label], ['', 1, firstBeforeClone.version, firstBeforeClone.label], 'clone copies definition with empty profile data'); check(clone.profileId !== firstBeforeClone.profileId, 'clone receives independent Wut profile ID');
      eq(saved.find(value => value.instanceId === firstId), firstBeforeClone, 'clone preserves source note and revision');
      eq((await native(page)).workers.length, 0, 'saving/renaming/cloning never starts a Worker');
      await uiRun(page, firstBeforeClone, seen, entry); await page.screenshot({ path: join(out, engine + '-ui.png'), fullPage: true });
      await page.evaluate(async () => { const { RuntimeLibraryStore } = await import('./store.mjs'), { RuntimeLibraryRunner } = await import('./runner.mjs'); window.__library = new RuntimeLibraryStore(); window.__runner = new RuntimeLibraryRunner(); });
      for (const count of [2, 4, 8]) {
        await page.evaluate(async count => { let rows = await window.__library.list(); while (rows.length < count) { await window.__library.create('1.0.0', 'Owned definition ' + (rows.length + 1)); rows = await window.__library.list(); } for (const row of rows) await window.__library.writeNote(row.instanceId, row.revision, 'Profile ' + row.profileId + ' · own note'); }, count);
        const beforeWave = await list(page); eq(beforeWave.length, count, 'actual saved count ' + count); eq(new Set(beforeWave.map(value => value.profileId)).size, count, 'unique Wut profiles at count ' + count);
        const admissions = await page.evaluate(async () => { const rows = await window.__library.list(); return Promise.all(rows.map(row => window.__runner.run(row.instanceId, row.revision))); });
        eq(admissions.length, count, 'actual explicit run admissions at count ' + count);
        await page.waitForFunction(count => { const value = window.__runner.snapshot(); return value.entries.length === count && value.entries.every(entry => entry.state === 'INACTIVE' && !entry.lockHeld); }, count, { timeout: 20000 });
        const runtime = await page.evaluate(() => window.__runner.snapshot());
        for (const row of beforeWave) checkRun(runtime.entries.find(value => value.instanceId === row.instanceId), row, seen, 'wave ' + count);
        eq(await list(page), beforeWave, 'running ' + count + ' definitions preserves all durable identities/revisions/notes');
        eq((await page.evaluate(() => navigator.locks.query())).held, [], 'all real locks released after wave ' + count);
        entry.waves.push({ count, definitions: beforeWave, admissions, runtime });
      }

      // Real independent native connections and real IDB transaction aborts.
      const cas = await page.evaluate(async () => {
        const { RuntimeLibraryStore } = await import('./store.mjs'); const a = new RuntimeLibraryStore(), b = new RuntimeLibraryStore();
        try { const old = (await a.list())[0], oldB = await b.get(old.instanceId), start = window.__native.transactions.length;
          const winner = await a.rename(old.instanceId, old.revision, 'CAS winner label'); let stale;
          try { await b.writeNote(oldB.instanceId, oldB.revision, 'stale note must not commit'); } catch (error) { stale = error.message; }
          const afterStale = await a.get(old.instanceId), concurrentBefore = afterStale;
          const outcomes = await Promise.allSettled([a.rename(old.instanceId, concurrentBefore.revision, 'Concurrent label'), b.writeNote(old.instanceId, concurrentBefore.revision, 'Concurrent note')]);
          return { old, oldB, winner, stale, afterStale, concurrentBefore, concurrentOutcomes: outcomes.map(value => value.status === 'fulfilled' ? { status: value.status, value: value.value } : { status: value.status, error: value.reason.message }), afterConcurrent: await a.get(old.instanceId), transactions: window.__native.transactions.slice(start) };
        } finally { await a.close(); await b.close(); }
      });
      eq(cas.old, cas.oldB, 'independent connections observed the same initial revision'); eq(cas.stale, 'instance-state-conflict', 'stale writer fails explicitly'); eq(cas.afterStale, cas.winner, 'stale writer cannot overwrite winner label/note');
      const aborts = cas.transactions.filter(value => value.abort); eq(aborts.length, 2, 'stale and competing loser each caused a real native transaction abort'); check(aborts.every(value => !value.complete && value.put.length === 0 && value.get.some(read => Number.isInteger(read.revision))), 'actual aborts read current revision and write nothing');
      eq(cas.concurrentOutcomes.map(value => value.status).sort(), ['fulfilled', 'rejected'], 'exactly one concurrent same-record writer commits'); eq(cas.concurrentOutcomes.find(value => value.status === 'rejected').error, 'instance-state-conflict', 'concurrent loser reports CAS conflict');
      eq(cas.afterConcurrent, cas.concurrentOutcomes.find(value => value.status === 'fulfilled').value, 'actual winning outcome determines final row without assuming writer order');
      check(new Set(cas.transactions.map(value => value.connectionId)).size === 2, 'CAS operations used two real native IDB connection objects'); entry.cases.push({ name: 'native-idb-cas', ...cas });

      await page.locator('#refresh').click(); await uiReady(page); saved = await list(page); const target = saved[0], beforeVersion = saved;
      await page.locator('#install-v2').click(); await uiReady(page); const workerBeforeVersion = (await native(page)).workers.length;
      await card(page, target.instanceId).locator('[data-action=run]').click(); await page.waitForFunction(id => { const value = JSON.parse(document.querySelector('.instance[data-instance="' + id + '"] .receipt').textContent); return value.state === 'INACTIVE' && value.job?.error === 'active-package-changed' && !value.lockHeld; }, target.instanceId);
      eq((await native(page)).workers.length, workerBeforeVersion, 'saved v1 never silently executes active v2'); eq(await list(page), beforeVersion, 'version mismatch preserves every saved record/note');
      entry.cases.push({ name: 'active-version-fail-closed', runtime: JSON.parse(await card(page, target.instanceId).locator('.receipt').textContent()) });
      await page.locator('#install-v1').click(); await uiReady(page); await uiRun(page, target, seen, entry);

      const integrity = await page.evaluate(async id => {
        const db = await new Promise((resolve, reject) => { const req = indexedDB.open('wut-owned-runtime-library-v1', 1); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
        const mutate = mode => new Promise((resolve, reject) => { const tx = db.transaction('instances', 'readwrite'), store = tx.objectStore('instances'), read = store.get(id); let original; read.onsuccess = () => { original = read.result; store.put({ ...original, runtimeId: mode }); }; tx.oncomplete = () => resolve(original); tx.onabort = () => reject(tx.error); });
        try { const old = await mutate('unsupported-runtime'), before = { workers: window.__native.workers.length, locks: window.__native.lockRequests.length }; let error;
          try { await window.__runner.run(id, old.revision); } catch (cause) { error = cause.message; }
          await mutate(old.runtimeId); return { error, before, after: { workers: window.__native.workers.length, locks: window.__native.lockRequests.length } };
        } finally { db.close(); }
      }, target.instanceId);
      eq(integrity.error, 'invalid-or-unsupported-instance', 'corrupt unsupported runtime metadata fails closed'); eq(integrity.after, integrity.before, 'integrity rejection creates no lock or Worker'); eq(await list(page), beforeVersion, 'owned corruption fixture restores exact original metadata and notes'); entry.cases.push({ name: 'unsupported-persisted-runtime', explicitOwnedMetadataCorruptionFixture: true, ...integrity });

      second = await make(); await second.locator('#language').selectOption('en');
      const deletionTarget = (await list(page))[1], beforeDelete = await list(page), packageBeforeDelete = await packageState(page), heldStart = held.length; holdNextWorker = 1;
      await card(page, deletionTarget.instanceId).locator('[data-action=run]').click(); await waitServer(() => held.length === heldStart + 1);
      const actualLock = await locked(second, deletionTarget.profileId); eq(actualLock.held.length, 1, 'another actual page observes held exclusive profile lock'); eq(actualLock.held[0].mode, 'exclusive', 'actual lock mode is exclusive');
      const secondWorkerBefore = (await native(second)).workers.length;
      await card(second, deletionTarget.instanceId).locator('[data-action=run]').click(); await uiReady(second); check((await second.locator('#status').textContent()).includes('profile-in-use'), 'second page cannot concurrently run same Wut profile'); eq((await native(second)).workers.length, secondWorkerBefore, 'rejected second page created no Worker');
      await card(second, deletionTarget.instanceId).locator('[data-action=delete]').click(); eq(await second.locator('#delete-dialog').isVisible(), true, 'scoped delete requires actual confirmation dialog'); eq(await list(second), beforeDelete, 'opening confirmation does not delete anything');
      await second.locator('#confirm-delete').click(); await uiReady(second); check((await second.locator('#status').textContent()).includes('profile-in-use'), 'delete refused while actual preparation holds profile lock'); eq(await list(second), beforeDelete, 'refused delete preserves all records/notes');
      await card(page, deletionTarget.instanceId).locator('[data-action=close]').click(); await uiReady(page); const closed = JSON.parse(await card(page, deletionTarget.instanceId).locator('.receipt').textContent());
      eq([closed.state, closed.lockHeld, closed.job.reason], ['INACTIVE', false, 'explicit-user-close'], 'explicit close awaits actual cleanup and released lock'); eq((await locked(second, deletionTarget.profileId)).held, [], 'other page observes native lock released after close'); eq(await list(second), beforeDelete, 'close runtime retains durable record and note');
      const terminated = (await native(page)).workers.at(-1); eq(terminated.terminateCalls, 1, 'closed actual pending Worker terminates exactly once');
      await card(second, deletionTarget.instanceId).locator('[data-action=delete]').click(); await second.locator('#cancel-delete').click(); eq(await list(second), beforeDelete, 'cancel confirmation preserves data');
      await card(second, deletionTarget.instanceId).locator('[data-action=delete]').click(); await second.locator('#confirm-delete').click(); await uiReady(second);
      const afterDelete = await list(second); eq(afterDelete, beforeDelete.filter(value => value.instanceId !== deletionTarget.instanceId), 'successful scoped deletion removes only target definition/note'); eq(await packageState(second), packageBeforeDelete, 'scoped deletion preserves actual installed package state and bytes');
      const rawProfileExists = await second.evaluate(async profileId => { const db = await new Promise(resolve => { const req = indexedDB.open('wut-owned-runtime-library-v1'); req.onsuccess = () => resolve(req.result); }); try { return await new Promise(resolve => { const req = db.transaction('profileData', 'readonly').objectStore('profileData').get(profileId); req.onsuccess = () => resolve(req.result != null); }); } finally { db.close(); } }, deletionTarget.profileId);
      eq(rawProfileExists, false, 'target profile note is actually absent in native IDB'); releaseHeld(); eq(await list(second), afterDelete, 'late old script response cannot recreate deleted metadata');
      entry.cases.push({ name: 'real-two-page-profile-lock-and-scoped-delete', actualLock, closed, terminated, before: beforeDelete, after: afterDelete, packagePreserved: packageBeforeDelete });
      await page.locator('#refresh').click(); await uiReady(page);

      const noLocks = await context.newPage(); noLocks.on('pageerror', error => entry.errors.push(String(error))); await noLocks.addInitScript(() => Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined })); await noLocks.goto(url); await uiReady(noLocks); await noLocks.locator('#language').selectOption('en');
      check((await noLocks.locator('#lock-support').textContent()).includes('unavailable'), 'explicit API-unavailable fixture displays unsupported policy');
      const unlockedRow = (await list(noLocks))[0]; eq(await card(noLocks, unlockedRow.instanceId).locator('[data-action=run]').isDisabled(), true, 'run disabled without Web Locks'); eq(await card(noLocks, unlockedRow.instanceId).locator('[data-action=delete]').isDisabled(), true, 'scoped delete disabled without Web Locks');
      await card(noLocks, unlockedRow.instanceId).locator('.note-input').fill('Metadata remains editable without locks'); await card(noLocks, unlockedRow.instanceId).locator('[data-action=saveNote]').click(); await uiReady(noLocks);
      eq((await list(noLocks)).find(value => value.instanceId === unlockedRow.instanceId).note, 'Metadata remains editable without locks', 'metadata CAS still works when run/delete capability is unavailable'); eq((await native(noLocks)).workers, [], 'unavailable-lock fixture creates no Worker'); await noLocks.close();
      entry.cases.push({ name: 'api-unavailable-policy', capabilitySuppressedByFixture: true, physicalUnsupportedBrowserClaim: false });

      const raceId = (await list(page))[0].instanceId;
      await page.evaluate(async id => {
        const { RuntimeLibraryStore } = await import('./store.mjs'), { RuntimeLibraryRunner } = await import('./runner.mjs');
        const original = RuntimeLibraryStore.prototype.get; let used = false, release; const gate = new Promise(done => { release = done; });
        window.__lateRead = { entered: false, release, original, actual: null };
        RuntimeLibraryStore.prototype.get = async function(...args) { const result = await Reflect.apply(original, this, args); if (!used && args[0] === id) { used = true; window.__lateRead.actual = result; window.__lateRead.entered = true; await gate; } return result; };
        window.__raceRunner = new RuntimeLibraryRunner(); window.__raceResult = window.__raceRunner.run(id, (await window.__library.list()).find(value => value.instanceId === id).revision).then(value => ({ unexpectedAdmission: value }), error => ({ error: error.message }));
      }, raceId);
      await page.waitForFunction(() => window.__lateRead.entered);
      const raceBefore = await native(page);
      const raced = await page.evaluate(async () => { const { RuntimeLibraryStore } = await import('./store.mjs'); await window.__raceRunner.close(); const atClose = { opens: window.__native.opens.length, locks: window.__native.lockRequests.length, workers: window.__native.workers.length }; window.__lateRead.release(); const result = await window.__raceResult; RuntimeLibraryStore.prototype.get = window.__lateRead.original; return { actualRead: window.__lateRead.actual, atClose, result, after: { opens: window.__native.opens.length, locks: window.__native.lockRequests.length, workers: window.__native.workers.length }, snapshot: window.__raceRunner.snapshot() }; });
      eq(raced.actualRead.instanceId, raceId, 'lifecycle race gate delays a real completed IDB read result'); eq(raced.result, { error: 'library-runner-closed' }, 'closed runner refuses late admission'); eq(raced.after, raced.atClose, 'late read cannot reopen native IDB or request a lock/Worker'); eq(raced.snapshot.entries, [], 'closed runner has no new job entry');
      check((await native(page)).opens.some(value => value.name === 'wut-owned-runtime-library-v1' && value.closeCalledAt != null && value.connectionId === raceBefore.opens.at(-1).connectionId), 'actual connection used by delayed read was closed'); entry.cases.push({ name: 'closed-runner-late-actual-read', ...raced });

      for (const mode of ['close-at-lock', 'close-during-real-create', 'close-at-queued']) {
        const reentrant = await page.evaluate(async ({ id, mode }) => {
          const { RuntimeLibraryRunner } = await import('./runner.mjs'), { RuntimeCoordinator } = await import('../runtime-coordinator/coordinator.mjs');
          const row = await window.__library.get(id), runtime = new RuntimeLibraryRunner(), originalCreate = RuntimeCoordinator.prototype.create; let insideRealCreate = false, triggered = false, closing = null;
          RuntimeCoordinator.prototype.create = function(...args) { insideRealCreate = true; try { return Reflect.apply(originalCreate, this, args); } finally { insideRealCreate = false; } };
          const before = { workers: window.__native.workers.length, locks: window.__native.lockRequests.length }; let triggerSnapshot;
          const unsubscribe = runtime.subscribe(snapshot => {
            const owned = snapshot.entries.find(value => value.instanceId === id); if (triggered || !owned?.lockHeld) return;
            const shouldClose = mode === 'close-at-lock' ? snapshot.events.at(-1)?.type === 'lock-acquired' : mode === 'close-during-real-create' ? insideRealCreate : owned.job?.state === 'QUEUED';
            if (!shouldClose) return; triggered = true; triggerSnapshot = snapshot;
            closing = (mode === 'close-at-lock' ? runtime.close() : runtime.closeRuntime(id)).then(() => ({ closed: true }), error => ({ error: error.message }));
          });
          try {
            const result = await runtime.run(id, row.revision).then(value => ({ unexpectedAdmission: value }), error => ({ error: error.message }));
            const closeResult = closing ? await closing : null, after = runtime.snapshot();
            return { mode, triggered, triggerSnapshot, result, closeResult, before, beforeSaved: row, after, nativeAfter: { workers: window.__native.workers.length, locks: window.__native.lockRequests.length }, held: (await navigator.locks.query()).held, saved: await window.__library.get(id) };
          } finally { unsubscribe(); RuntimeCoordinator.prototype.create = originalCreate; await runtime.close(); }
        }, { id: raceId, mode });
        eq(reentrant.triggered, true, 'actual synchronous subscriber triggered at ' + mode);
        eq(reentrant.result, { error: 'runtime-admission-cancelled' }, 'reentrant close prevents late admission at ' + mode);
        eq(reentrant.closeResult, { closed: true }, 'reentrant close waits for cleanup instead of rejecting at ' + mode);
        eq(reentrant.nativeAfter.workers, reentrant.before.workers, 'no Worker constructed after reentrant close at ' + mode);
        eq(reentrant.nativeAfter.locks, reentrant.before.locks + 1, 'exactly one actual profile lock request at ' + mode);
        eq(reentrant.held, [], 'actual profile lock is released after reentrant close at ' + mode);
        eq([reentrant.after.entries[0].state, reentrant.after.entries[0].lockHeld], ['INACTIVE', false], 'cancelled admission stays inactive at ' + mode);
        eq(reentrant.saved, reentrant.beforeSaved, 'reentrant close preserves saved definition/note at ' + mode);
        entry.cases.push({ name: 'actual-subscriber-reentrancy-' + mode, actualCoordinatorCreateObservationOnly: true, ...reentrant });
      }

      await page.locator('#refresh').click(); await uiReady(page); const beforeReopen = await list(page), reopenTarget = beforeReopen[0], holdAtClose = held.length; holdNextWorker = 1;
      await card(page, reopenTarget.instanceId).locator('[data-action=run]').click(); await waitServer(() => held.length === holdAtClose + 1);
      const unfinished = JSON.parse(await card(page, reopenTarget.instanceId).locator('.receipt').textContent()); eq((await locked(second, reopenTarget.profileId)).held.length, 1, 'real profile lock exists before process closure with pending preparation');
      entry.beforeProcessClose = { definitions: beforeReopen, unfinished, native: await native(page), lock: await locked(second, reopenTarget.profileId) };
      await context.close(); context = null; releaseHeld();
      await launch(true);
      eq(await list(page), beforeReopen, 'real browser process reopen restores exact definitions and profile notes');
      eq(await page.locator('.instance').count(), beforeReopen.length, 'reopened UI renders saved rows');
      const restored = await page.locator('.instance .receipt').allTextContents(); check(restored.every(value => { const parsed = JSON.parse(value); return parsed.state === 'INACTIVE' && parsed.jobId === null && parsed.worker === null; }), 'restored rows are explicitly inactive without fake live job/Worker');
      eq((await native(page)).workers, [], 'browser reopen does not automatically create any Worker'); eq((await page.evaluate(() => navigator.locks.query())).held, [], 'fresh actual browser process has no stale held profile locks');
      const restarted = await uiRun(page, reopenTarget, seen, entry); check(restarted.jobId !== unfinished.jobId, 'explicit run after reopen creates fresh job rather than restoring former execution'); eq(await list(page), beforeReopen, 'explicit restarted Worker preserves saved records and notes');
      entry.afterProcessReopen = { definitions: await list(page), restored, runtime: restarted, native: await native(page) }; entry.seenActualIdentities = seen;
      eq(entry.errors, [], 'no unhandled page errors'); eq(entry.offOriginRequests, [], 'no off-origin request'); eq(entry.nonGetRequests, [], 'no uploads/backend requests'); check(entry.actualWorkerEvents > 0, 'automation observed actual native Workers');
      entry.status = 'passed'; entry.assertions = assertions - before; entry.serverEvents = serverEvents; console.log(engine + ': PASS ' + entry.assertions);
    } catch (error) { entry.status = 'failed'; entry.error = String(error.stack ?? error); entry.assertions = assertions - before; entry.serverEvents = serverEvents; if (page) { entry.failureNative = await native(page).catch(cause => ({ unavailable: String(cause) })); entry.failureSaved = await list(page).catch(cause => ({ unavailable: String(cause) })); await page.screenshot({ path: join(out, engine + '-failure.png'), fullPage: true }).catch(() => {}); } console.error(engine + ': FAIL ' + error.message); }
    finally { holdNextWorker = 0; releaseHeld(); held = []; await context?.close(); await rm(profile, { recursive: true, force: true }); }
  }
  for (const [name, expected] of Object.entries(hashes)) eq(sha(await readFile(join(root, name))), expected, 'source bytes unchanged: ' + name);
  report.status = report.engines.length && report.engines.every(value => value.status === 'passed') ? 'passed' : 'failed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack ?? error); }
finally { releaseHeld(); server.closeAllConnections(); await new Promise(done => server.close(done)); report.finished = new Date().toISOString(); report.assertions = assertions; await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n'); console.log(report.status.toUpperCase() + ': ' + assertions + ' assertions; ' + join(out, 'report.json')); if (report.status !== 'passed') process.exitCode = 1; }
