import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';
import { startBackupServer, root, servedSources, policy } from './server.mjs';
import { encodeBackup } from '../runtime-library/backup-format.mjs';

const out = resolve(process.env.WUT_LIBRARY_BACKUP_EVIDENCE || join(root, 'test-results-browser'));
await mkdir(dirname(out), { recursive: true });
await mkdir(out, { recursive: false }); // Each attempt requires a fresh folder; preserve every failed report.
const hash = bytes => createHash('sha256').update(bytes).digest('hex'), sources = [...servedSources, 'server.mjs', 'test-host.mjs', 'test-browser.mjs'];
const hashes = Object.fromEntries(await Promise.all(sources.map(async name => [name, hash(await readFile(join(root, name)))])));
const fixture = await startBackupServer(); let assertions = 0;
const eq = (actual, expected, label) => { assert.deepEqual(actual, expected, label); assertions++; };
const check = (actual, label) => { assert.ok(actual, label); assertions++; };
const sorted = rows => [...rows].sort((a, b) => a.instanceId < b.instanceId ? -1 : 1);
const definition = (label, note = '') => ({ schema: 1, instanceId: randomUUID(), profileId: randomUUID(), gameId: 'wut.owned.hello', packageId: 'wut.owned.hello', version: '1.0.0', runtimeId: 'wut-owned-wasi-console-v1', label, revision: 1, note });
const uiReady = page => page.waitForFunction(() => { const file = document.querySelector('#file'), button = document.querySelector('#export'); return !!file && !!button && !file.disabled && !button.disabled; }, null, { timeout: 15000 });
const list = page => page.evaluate(async () => { const { RuntimeLibraryStore } = await import('/experiments/runtime-library/store.mjs'); const store = new RuntimeLibraryStore(); try { return await store.list(); } finally { await store.close(); } });
const observe = page => page.evaluate(() => structuredClone(window.__backupNative));
const setPhase = (page, phase) => page.evaluate(phase => { window.__backupNative.phase = phase; }, phase);
const rawStores = page => page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => { const request = indexedDB.open('wut-owned-runtime-library-v1', 1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
  try { return await new Promise((resolve, reject) => { const tx = db.transaction(['instances', 'profileData'], 'readonly'), value = {}; for (const name of ['instances', 'profileData']) { const request = tx.objectStore(name).getAll(); request.onsuccess = () => { value[name] = request.result; }; } tx.oncomplete = () => resolve(value); tx.onabort = () => reject(tx.error); }); }
  finally { db.close(); }
});
const fileFor = async (name, rows) => { const file = join(out, name); await writeFile(file, (await encodeBackup(rows)).bytes, { flag: 'wx' }); return file; };
const choose = async (page, file) => { const waiting = page.waitForEvent('filechooser'); await page.locator('#file').click(); const chooser = await waiting; await chooser.setFiles(file); await uiReady(page); return page.locator('#status').textContent(); };
const restore = async page => { await page.locator('#restore').click(); await uiReady(page); return page.locator('#status').textContent(); };
const report = { schema: 1, status: 'running', started: new Date().toISOString(), hashes, engines: [],
  scope: 'Owned plaintext library backup prototype: actual browser download/file chooser, native IDB transactions/abort and Web Locks, new browser profile restore and process reopen. No packages, external cookies, live heap, game session, physical iOS, PWA/offline or performance claim. One explicitly labelled native transaction abort fixture; all other API wrappers are passive.' };

async function attach(context, entry) {
  context.on('request', request => { const url = new URL(request.url()); if (url.origin !== fixture.origin) entry.offOriginRequests.push(request.url()); if (request.method() !== 'GET') entry.nonGetRequests.push(request.method()); });
  await context.route('**/*', route => new URL(route.request().url()).origin === fixture.origin ? route.continue() : route.abort());
  await context.addInitScript(() => {
    const observation = window.__backupNative = { phase: 'initial', workers: [], opens: [], transactions: [], lockRequests: [], abortFixture: null, lifecycle: [] };
    const dbs = new WeakMap(), txs = new WeakMap(), NativeWorker = Worker, open = IDBFactory.prototype.open, transaction = IDBDatabase.prototype.transaction, add = IDBObjectStore.prototype.add, nativeAbort = IDBTransaction.prototype.abort;
    window.Worker = new Proxy(NativeWorker, { construct(target, args) { const worker = Reflect.construct(target, args); observation.workers.push({ url: String(args[0]), phase: observation.phase }); return worker; } });
    IDBFactory.prototype.open = function(name, ...args) {
      const request = Reflect.apply(open, this, [name, ...args]), value = { name, connection: crypto.randomUUID(), phase: observation.phase }; observation.opens.push(value);
      request.addEventListener('success', event => { value.success = event.isTrusted; dbs.set(request.result, value); }); return request;
    };
    IDBDatabase.prototype.transaction = function(...args) {
      const tx = Reflect.apply(transaction, this, args);
      if (this.name === 'wut-owned-runtime-library-v1') {
        const value = { number: observation.transactions.length + 1, connection: dbs.get(this)?.connection, phase: observation.phase, mode: tx.mode, stores: [...tx.objectStoreNames], adds: [], complete: false, abort: false };
        observation.transactions.push(value); txs.set(tx, value);
        tx.addEventListener('complete', event => { value.complete = true; value.completeTrusted = event.isTrusted; });
        tx.addEventListener('abort', event => { value.abort = true; value.abortTrusted = event.isTrusted; value.error = tx.error?.name ?? null; });
      } return tx;
    };
    IDBObjectStore.prototype.add = function(value, ...args) {
      const tx = this.transaction, record = txs.get(tx), request = Reflect.apply(add, this, [value, ...args]);
      if (record) {
        const item = { store: this.name, instanceId: value.instanceId ?? null, profileId: value.profileId, succeeded: false }; record.adds.push(item);
        request.addEventListener('success', event => {
          item.succeeded = true; item.successTrusted = event.isTrusted; item.key = request.result;
          if (observation.abortFixture?.armed) {
            observation.abortFixture.armed = false;
            Object.assign(observation.abortFixture, { invoked: true, afterActualAddSuccess: true, isTrusted: event.isTrusted, transaction: record.number, store: item.store, key: request.result });
            Reflect.apply(nativeAbort, tx, []);
          }
        });
      } return request;
    };
    if (navigator.locks) {
      const proto = Object.getPrototypeOf(navigator.locks), request = proto.request;
      proto.request = function(...args) {
        const callback = args.at(-1), record = { name: args[0], mode: typeof args[1] === 'object' ? args[1].mode ?? 'exclusive' : 'exclusive', ifAvailable: typeof args[1] === 'object' ? !!args[1].ifAvailable : false, phase: observation.phase }; observation.lockRequests.push(record);
        const actual = [...args]; actual[actual.length - 1] = function(...values) { record.granted = !!values[0]; record.actualName = values[0]?.name ?? null; return Reflect.apply(callback, this, values); };
        const promise = Reflect.apply(request, this, actual); void promise.then(() => { record.settled = 'fulfilled'; }, error => { record.settled = 'rejected'; record.error = error.message; }); return promise;
      };
    }
    for (const type of ['pageshow', 'pagehide']) addEventListener(type, event => observation.lifecycle.push({ type, persisted: event.persisted, isTrusted: event.isTrusted }));
  });
  context.on('page', page => {
    page.on('pageerror', error => entry.pageErrors.push(String(error)));
    page.on('console', message => { if (message.type() === 'error') entry.consoleErrors.push(message.text()); else if (message.type() === 'warning') entry.consoleWarnings.push(message.text()); });
    page.on('worker', () => entry.actualWorkerEvents++);
  });
}

try {
  for (const [engine, launcher] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    if (process.env.WUT_LIBRARY_BACKUP_ENGINES && !process.env.WUT_LIBRARY_BACKUP_ENGINES.split(',').includes(engine)) continue;
    const before = assertions, profiles = [await mkdtemp(join(tmpdir(), 'wut-backup-source-' + engine + '-')), await mkdtemp(join(tmpdir(), 'wut-backup-restore-' + engine + '-'))];
    const entry = { engine, status: 'running', phase: 'start', launches: [], cases: [], pageErrors: [], consoleErrors: [], consoleWarnings: [], offOriginRequests: [], nonGetRequests: [], actualWorkerEvents: 0 }; report.engines.push(entry);
    let context, page, second;
    const launch = async (profile, phase) => {
      const executablePath = process.env['WUT_TEST_' + engine.toUpperCase() + '_EXECUTABLE'];
      context = await launcher.launchPersistentContext(profiles[profile], { headless: true, ignoreHTTPSErrors: false, acceptDownloads: true, viewport: { width: 1100, height: 900 }, ...(executablePath ? { executablePath } : {}) });
      entry.launches.push({ phase, freshProfile: phase !== 'reopen-destination', at: new Date().toISOString(), version: context.browser().version() });
      await attach(context, entry); page = await context.newPage(); const response = await page.goto(fixture.url); await uiReady(page);
      eq(response.headers()['content-security-policy'], policy, 'actual strict owned prototype CSP: ' + phase); return page;
    };
    try {
      entry.phase = 'source-export'; await launch(0, 'source-profile');
      eq(await page.locator('html').getAttribute('lang'), 'th', 'actual Thai backup UI'); check((await page.locator('h1').textContent()).includes('สำรอง'), 'Thai backup title rendered');
      await page.locator('#language').selectOption('en'); eq(await page.locator('h1').textContent(), 'Wut runtime library backup', 'actual English UI');
      eq(await list(page), [], 'actual source profile starts empty'); check(await page.locator('#restore').isDisabled(), 'restore requires an inspected file');
      const original = await page.evaluate(async () => {
        const { RuntimeLibraryStore } = await import('/experiments/runtime-library/store.mjs'); const store = new RuntimeLibraryStore();
        try { const a = await store.create('1.0.0', 'Owned source <img src=x>'), b = await store.create('2.0.0', 'เจ้าของโน้ตสอง'); await store.writeNote(a.instanceId, a.revision, 'ไทย 🎮 <script>plain text</script>'); await store.writeNote(b.instanceId, b.revision, 'Second profile owned note'); return await store.list(); }
        finally { await store.close(); }
      });
      await page.locator('#refresh').click(); await uiReady(page); eq(await page.locator('#saved [data-instance]').count(), 2, 'UI renders both actual records');
      eq(await page.locator('#saved img, #saved script').count(), 0, 'record label remains text, never parsed markup');
      const beforeExport = await rawStores(page); await setPhase(page, 'export-readonly');
      await page.locator('#export').click(); await uiReady(page); check(await page.locator('#download').isVisible(), 'actual prepared download link available');
      const waiting = page.waitForEvent('download'); await page.locator('#download').click(); const download = await waiting, exportPath = join(out, engine + '-actual-export.json'); await download.saveAs(exportPath);
      eq(await download.failure(), null, 'browser download actually completed'); eq(download.suggestedFilename(), 'wut-runtime-library-backup.json', 'actual download filename');
      const bytes = await readFile(exportPath), exported = JSON.parse(bytes.toString('utf8'));
      eq(exported.rows, sorted(original), 'downloaded JSON preserves exact IDs/versions/revisions/notes');
      eq(exported.sha256, hash(Buffer.from(JSON.stringify({ format: exported.format, schema: exported.schema, rows: exported.rows }))), 'downloaded canonical DATA checksum independently verified');
      eq(Object.keys(exported).sort(), ['format', 'rows', 'schema', 'sha256'], 'export excludes packages and credentials');
      eq(await rawStores(page), beforeExport, 'UI export changes neither native object store');
      eq((await observe(page)).transactions.filter(value => value.phase === 'export-readonly' && value.mode === 'readwrite'), [], 'actual export performs no IDB write transaction');
      eq((await observe(page)).workers, [], 'backup never constructs a Worker');
      entry.cases.push({ name: 'actual-download-readonly-export', original, bytes: bytes.length, fileSha256: hash(bytes), canonicalDataSha256: exported.sha256, native: await observe(page) });
      await context.close(); context = null;

      entry.phase = 'new-profile-restore'; await launch(1, 'new-destination-profile'); await page.locator('#language').selectOption('en');
      eq(await list(page), [], 'separate actual browser profile starts with no library data');
      eq(await rawStores(page), { instances: [], profileData: [] }, 'both native destination stores are empty');
      await choose(page, exportPath); check((await page.locator('#review').textContent()).includes('File inspected. Records: 2'), 'real FileChooser loads and reviews actual exported file');
      eq(await list(page), [], 'reviewing file does not restore implicitly'); check(!(await page.locator('#restore').isDisabled()), 'explicit restore becomes available after review');
      check((await restore(page)).includes('2/0/2'), 'explicit restore reports the committed counts'); eq(await list(page), sorted(original), 'blank profile restore retains exact original IDs and notes');
      check(await page.locator('#restore').isDisabled(), 'successful restore clears pending authorization');
      const firstRestored = await rawStores(page); await choose(page, exportPath); check((await restore(page)).includes('0/2/2'), 'identical reimport skips every existing record');
      eq(await rawStores(page), firstRestored, 'identical restore leaves both object stores byte-value identical');
      entry.cases.push({ name: 'blank-profile-and-identical-restore', rows: await list(page), native: await observe(page) });

      entry.phase = 'checksum-and-conflict'; const tampered = structuredClone(exported); tampered.rows[0].note += ' changed without a checksum'; const badPath = join(out, engine + '-tampered.json'); await writeFile(badPath, JSON.stringify(tampered), { flag: 'wx' });
      check((await choose(page, badPath)).includes('does not match its checksum'), 'UI rejects actual tampered file'); check(await page.locator('#restore').isDisabled(), 'tampered file cannot authorize import'); eq(await rawStores(page), firstRestored, 'tampered review makes no data changes');
      const missing = definition('Must not be partly imported', 'missing note'), conflict = { ...original[0], note: original[0].note + ' conflicting' };
      await choose(page, await fileFor(engine + '-conflict.json', [missing, conflict])); await setPhase(page, 'conflict-restore');
      check((await restore(page)).includes('entire restore was rejected'), 'friendly UI reports whole-set conflict'); eq(await rawStores(page), firstRestored, 'conflicting file adds no missing record and overwrites nothing');
      const conflictTx = (await observe(page)).transactions.filter(value => value.phase === 'conflict-restore' && value.mode === 'readwrite');
      eq(conflictTx.length, 1, 'one actual transaction checks entire conflicting set'); check(conflictTx[0].abort && conflictTx[0].abortTrusted && !conflictTx[0].complete && conflictTx[0].adds.length === 0, 'conflict really aborts before any native add');
      const collision = { ...definition('Existing profile collision'), profileId: original[1].profileId };
      await choose(page, await fileFor(engine + '-profile-collision.json', [missing, collision])); check((await restore(page)).includes('profile already belongs'), 'existing profile collision reported'); eq(await rawStores(page), firstRestored, 'profile collision rejects whole set without partial writes');
      entry.cases.push({ name: 'checksum-record-and-profile-conflicts', before: firstRestored, after: await rawStores(page), conflictTransactions: conflictTx });

      entry.phase = 'held-profile-lock'; second = await context.newPage(); await second.goto(fixture.url); await uiReady(second);
      const lockedName = await second.evaluate(async profileId => {
        const { profileLockName } = await import('/experiments/runtime-library/locks.mjs'); let acquired;
        const ready = new Promise(resolve => { acquired = resolve; }); const name = profileLockName(profileId);
        window.__heldProfileLock = navigator.locks.request(name, { mode: 'exclusive' }, lock => { if (!lock) throw new Error('test-lock-not-granted'); acquired(); return new Promise(resolve => { window.__releaseProfileLock = resolve; }); }); await ready; return name;
      }, original[0].profileId);
      const locksBefore = await page.evaluate(() => navigator.locks.query()); eq(locksBefore.held.filter(value => value.name === lockedName).length, 1, 'another actual page holds the native profile lock');
      await choose(page, exportPath); check((await restore(page)).includes('profile is in use'), 'UI refuses restore while actual native lock is held'); eq(await rawStores(page), firstRestored, 'lock refusal preserves exact stores');
      await second.evaluate(async () => { window.__releaseProfileLock(); await window.__heldProfileLock; });
      eq((await page.evaluate(() => navigator.locks.query())).held.filter(value => value.name === lockedName), [], 'held native lock actually released');
      check((await restore(page)).includes('0/2/2'), 'same inspected file succeeds only after actual lock release');
      entry.cases.push({ name: 'native-second-page-lock-refusal', lockedName, observedHeld: locksBefore.held, holder: await observe(second) });

      entry.phase = 'native-partial-write-abort'; const abortedRows = [definition('Abort candidate one', 'A'), definition('Abort candidate two', 'B')], abortedFile = await fileFor(engine + '-abort-input.json', abortedRows);
      await choose(page, abortedFile); await page.evaluate(() => { window.__backupNative.phase = 'explicit-native-abort'; window.__backupNative.abortFixture = { armed: true, invoked: false }; });
      check((await restore(page)).includes('transaction was aborted without a partial restore'), 'UI reports native aborted transaction');
      const abortedNative = await observe(page), abort = abortedNative.abortFixture, abortedTx = abortedNative.transactions.find(value => value.number === abort.transaction);
      check(abort.invoked && abort.afterActualAddSuccess && abort.isTrusted, 'fixture invokes original abort only after an actual trusted add success');
      eq(abort.store, 'instances', 'first real instance addition succeeded before explicit abort'); check(abortedTx.abort && abortedTx.abortTrusted && !abortedTx.complete, 'actual native transaction aborted and did not complete');
      eq(abortedTx.stores, ['instances', 'profileData'], 'both object stores participate in the same aborted transaction');
      check(abortedTx.adds.some(value => value.succeeded && value.successTrusted), 'failure cannot be a pre-write fake abort'); eq(await rawStores(page), firstRestored, 'actual partial-write abort rolls back both object stores');
      check((await restore(page)).includes('2/0/4'), 'explicit retry after native abort commits both new records');
      eq(await list(page), sorted([...original, ...abortedRows]), 'successful retry restores exactly the selected owned rows');
      entry.cases.push({ name: 'native-abort-after-add-success', explicitNativeAbortFixture: true, abort, transaction: abortedTx, before: firstRestored, afterRetry: await rawStores(page) });

      entry.phase = 'concurrent-overlap'; const overlap = [definition('Concurrent same set one', 'C'), definition('Concurrent same set two', 'D')];
      const concurrent = await page.evaluate(async rows => {
        const { RuntimeLibraryStore } = await import('/experiments/runtime-library/store.mjs'); const a = new RuntimeLibraryStore(), b = new RuntimeLibraryStore(); window.__backupNative.phase = 'overlapping-concurrent-writers';
        try { const values = await Promise.allSettled([a.restoreMissing(rows, 'restore-missing-owned-records'), b.restoreMissing(rows, 'restore-missing-owned-records')]); return values.map(value => value.status === 'fulfilled' ? { status: value.status, value: value.value } : { status: value.status, error: value.reason.message }); }
        finally { await a.close(); await b.close(); }
      }, overlap);
      check(concurrent.some(value => value.status === 'fulfilled' && value.value.inserted === 2), 'one real overlapping writer inserts selected set');
      check(concurrent.every(value => value.status === 'fulfilled' ? value.value.inserted === 2 || value.value.inserted === 0 && value.value.unchanged === 2 : value.error === 'profile-in-use'), 'other writer can only observe identical data or actual profile lock refusal');
      let expectedRows = sorted([...original, ...abortedRows, ...overlap]); eq(await list(page), expectedRows, 'overlapping native writes create no duplicate IDs/profiles');
      entry.cases.push({ name: 'native-concurrent-overlapping-writers', outcomes: concurrent, rows: expectedRows, native: await observe(page) });

      entry.phase = 'native-navigation-lifecycle'; await choose(page, exportPath); check(!(await page.locator('#restore').isDisabled()), 'valid review exists before actual navigation');
      await page.locator('a[data-i18n=library]').click(); await page.waitForURL(fixture.origin + '/experiments/runtime-library/index.html');
      await page.waitForFunction(() => document.querySelector('#status')?.dataset.state === 'completed', null, { timeout: 15000 });
      eq(await page.locator('.instance').count(), expectedRows.length, 'saved library shows actual restored definitions');
      check((await page.locator('.receipt').allTextContents()).every(value => { const receipt = JSON.parse(value); return receipt.state === 'INACTIVE' && receipt.jobId === null && receipt.worker === null; }), 'navigation opens every restored definition inactive without a runtime');
      await page.goBack(); await uiReady(page); check(await page.locator('#restore').isDisabled(), 'native navigation back never restores a prior pending file automatically');
      eq(await page.locator('#file').inputValue(), '', 'native navigation back clears the old file selection'); eq(await list(page), expectedRows, 'actual away/back navigation preserves every saved row');
      const lifecycle = (await observe(page)).lifecycle; check(lifecycle.some(value => value.type === 'pageshow' && value.isTrusted), 'actual native pageshow recorded');
      entry.cases.push({ name: 'actual-navigation-back', lifecycle, bfcacheObserved: lifecycle.some(value => value.type === 'pageshow' && value.persisted && value.isTrusted), qualification: lifecycle.some(value => value.type === 'pageshow' && value.persisted && value.isTrusted) ? 'actual persisted document restoration observed' : 'engine returned a fresh document; BFCache path not observed' });
      await page.locator('#language').selectOption('en');

      entry.phase = 'atomic-total-capacity'; const fill = Array.from({ length: 127 - expectedRows.length }, (_, index) => definition('Capacity owned ' + index, 'Owned capacity note ' + index));
      await choose(page, await fileFor(engine + '-capacity-127.json', fill)); check((await restore(page)).includes(fill.length + '/0/127'), 'real UI restore reaches exactly 127 records'); expectedRows = sorted([...expectedRows, ...fill]); eq(await list(page), expectedRows, '127 stored rows preserve exact data');
      const contenders = [definition('Capacity last slot A', 'A'), definition('Capacity last slot B', 'B')];
      const capacity = await page.evaluate(async rows => {
        const { RuntimeLibraryStore } = await import('/experiments/runtime-library/store.mjs'); const a = new RuntimeLibraryStore(), b = new RuntimeLibraryStore(); window.__backupNative.phase = 'capacity-concurrent-writers';
        try { const values = await Promise.allSettled([a.restoreMissing([rows[0]], 'restore-missing-owned-records'), b.restoreMissing([rows[1]], 'restore-missing-owned-records')]); return values.map((value, index) => value.status === 'fulfilled' ? { index, status: value.status, value: value.value } : { index, status: value.status, error: value.reason.message }); }
        finally { await a.close(); await b.close(); }
      }, contenders);
      eq(capacity.map(value => value.status).sort(), ['fulfilled', 'rejected'], 'two disjoint real writers contend for the one remaining slot atomically');
      eq(capacity.find(value => value.status === 'rejected').error, 'library-record-limit', 'loser observes committed native total and rejects entire restore');
      const winner = capacity.find(value => value.status === 'fulfilled'); eq(winner.value, { inserted: 1, unchanged: 0, total: 128 }, 'only winner commits exact final slot');
      expectedRows = sorted([...expectedRows, contenders[winner.index]]); eq(await list(page), expectedRows, 'actual final data has exactly 128 unique definitions');
      const capacityNative = await observe(page), capacityTx = capacityNative.transactions.filter(value => value.phase === 'capacity-concurrent-writers' && value.mode === 'readwrite');
      eq(capacityTx.length, 2, 'both independent writers reached actual native readwrite transactions'); eq(new Set(capacityTx.map(value => value.connection)).size, 2, 'two real native IDB connection objects used');
      eq(capacityTx.filter(value => value.complete && value.completeTrusted).length, 1, 'one native transaction completed'); eq(capacityTx.filter(value => value.abort && value.abortTrusted).length, 1, 'other native transaction aborted');
      eq(new Set(expectedRows.map(value => value.profileId)).size, 128, 'all retained Wut profiles are unique at maximum capacity');
      const capacityState = await rawStores(page), overflow = await fileFor(engine + '-overflow-current-total.json', [definition('129th rejected')]); await choose(page, overflow);
      check((await restore(page)).includes('exceed 128 saved definitions'), 'UI reports combined existing/imported capacity limit'); eq(await rawStores(page), capacityState, 'over-limit attempt changes neither store');
      entry.cases.push({ name: 'native-atomic-capacity-two-writers', outcomes: capacity, nativeTransactions: capacityTx, finalRows: expectedRows, finalStoreCounts: { instances: capacityState.instances.length, profileData: capacityState.profileData.length } });
      if (engine === 'chromium') await page.screenshot({ path: join(out, engine + '-backup-ui.png'), fullPage: false });
      entry.destinationNativeBeforeReopen = await observe(page); await second.close(); second = null; await context.close(); context = null;

      entry.phase = 'actual-browser-process-reopen'; await launch(1, 'reopen-destination');
      eq(await list(page), expectedRows, 'fresh browser process restores durable exact IDs/revisions/notes'); eq(await rawStores(page), capacityState, 'both durable stores survive actual browser process close/reopen');
      check(await page.locator('#restore').isDisabled(), 'cold startup has no pending automatic import'); eq(await page.locator('#download').isVisible(), false, 'cold startup has no stale Blob download');
      const packages = await page.evaluate(async () => { const { OwnedPackageStore } = await import('/experiments/wasi-packages/store.mjs'); const store = new OwnedPackageStore(); try { return await store.inspect(); } finally { await store.close(); } });
      eq(packages.installedVersions, [], 'restore has never installed executable package bytes'); eq((await observe(page)).workers, [], 'reopened page creates no Worker');
      eq(entry.actualWorkerEvents, 0, 'browser observed no native Worker in any backup/import phase');
      eq(entry.pageErrors, [], 'no unhandled page errors'); eq(entry.consoleErrors, [], 'no unexpected console errors'); eq(entry.offOriginRequests, [], 'all requests stay on owned local origin'); eq(entry.nonGetRequests, [], 'no upload or backend write');
      entry.cases.push({ name: 'actual-process-reopen-inactive', packageState: packages, rows: await list(page), native: await observe(page) });
      entry.status = 'passed'; entry.assertions = assertions - before; console.log(engine + ': PASS ' + entry.assertions);
    } catch (error) {
      entry.status = 'failed'; entry.error = String(error.stack ?? error); entry.assertions = assertions - before;
      if (page) { entry.failureNative = await observe(page).catch(cause => ({ unavailable: String(cause) })); entry.failureRows = await list(page).catch(cause => ({ unavailable: String(cause) })); entry.failureStatus = await page.locator('#status').textContent().catch(() => null); }
      console.error(engine + ': FAIL ' + entry.phase + ': ' + error.message);
    } finally { await context?.close(); for (const profile of profiles) await rm(profile, { recursive: true, force: true }); entry.disposableProfilesRemoved = true; }
  }
  for (const [name, expected] of Object.entries(hashes)) eq(hash(await readFile(join(root, name))), expected, 'source remained frozen: ' + name);
  report.status = report.engines.length && report.engines.every(entry => entry.status === 'passed') ? 'passed' : 'failed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack ?? error); }
finally {
  report.requests = fixture.requests; await fixture.close(); report.finished = new Date().toISOString(); report.assertions = assertions;
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); console.log(report.status.toUpperCase() + ': ' + assertions + ' assertions; ' + join(out, 'report.json')); if (report.status !== 'passed') process.exitCode = 1;
}
