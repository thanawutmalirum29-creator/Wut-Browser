import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { ownedServer, PRODUCTION_FILES, PREFIX } from './server.mjs';
import { TRUSTED_PACKAGES } from '../wasi-packages/catalog.mjs';
const root = dirname(fileURLToPath(import.meta.url)), out = process.env.WUT_DOWNLOAD_EVIDENCE;
assert.ok(out && isAbsolute(out) && !resolve(out).startsWith(root + sep), 'use explicit evidence outside source'); await mkdir(out, { recursive: true }); assert.equal((await readdir(out)).length, 0, 'preserve earlier evidence');
const engines = { chromium, firefox, webkit }, selected = process.env.WUT_DOWNLOAD_ENGINES?.split(',') ?? Object.keys(engines);
assert.ok(selected.length && new Set(selected).size === selected.length && selected.every(name => Object.hasOwn(engines, name)), 'explicit real engine selection');
const hash = value => createHash('sha256').update(value).digest('hex'), files = [...PRODUCTION_FILES, 'server.mjs', 'test-browser.mjs'];
const hashes = Object.fromEntries(await Promise.all(files.map(async path => [path, hash(await readFile(join(root, path)))])));
const packageBytes = Object.fromEntries(await Promise.all(TRUSTED_PACKAGES.map(async value => [value.version, [...await readFile(join(root, '../wasi-packages/packages', value.filename))]])));
let assertions = 0; const eq = (a, b, name) => { assert.deepEqual(a, b, name); assertions++; }, check = (value, name) => { assert.ok(value, name); assertions++; };
const report = { schema: 1, status: 'running', started: new Date().toISOString(), hashes, engines: [], scope: 'Fixed original Hello package downloads only. Actual native fetch streams/HTTP Range/ETag, IDB commits and aborts, cooperative same-origin Web Locks, native Worker execution, and two browser-process launches per engine. No external sites, general downloader, Android APK, game performance, installed iOS PWA or guaranteed OS background progress.' };
async function wait(test, name, limit = 20000) { const deadline = Date.now() + limit; while (!await test()) { if (Date.now() >= deadline) throw new Error('wait-deadline: ' + name); await new Promise(resolve => setTimeout(resolve, 30)); } }
const uiReady = page => page.waitForFunction(() => !document.querySelector('#create').disabled && document.querySelector('#status').dataset.state !== 'working');
const list = page => page.evaluate(async () => { const { DownloadStore } = await import('./store.mjs'); const store = new DownloadStore(); try { return (await store.list()).map(row => ({ ...row, bytes: [...row.bytes] })); } finally { await store.close(); } });
const get = async (page, id) => (await list(page)).find(row => row.id === id);
const job = (page, id) => page.locator('.job[data-id="' + id + '"]');
const packageState = page => page.evaluate(async () => { const { OwnedPackageStore } = await import('../wasi-packages/store.mjs'); const store = new OwnedPackageStore(); try { const current = await store.inspect(); return { ...current, activeBytes: current.active.version ? [...(await store.readActive()).rawBytes] : null }; } finally { await store.close(); } });
const native = page => page.evaluate(() => structuredClone(window.__downloadNative));
const api = page => page.evaluate(async () => { const { DownloadManager } = await import('./manager.mjs'), { DownloadStore } = await import('./store.mjs'); window.__dm = new DownloadManager(); window.__ds = new DownloadStore(); });
const create = (page, version = '1.0.0') => page.evaluate(async version => { const row = await window.__dm.create(version); return { ...row, bytes: [...row.bytes] }; }, version);
const admit = (page, id, options = {}) => page.evaluate(({ id, options }) => window.__dm.enqueue(id, options), { id, options });
const idle = (page, id) => page.evaluate(id => window.__dm.waitForIdle(id), id);
const apiError = async (page, body, arg) => page.evaluate(async ({ body, arg }) => {
  // Fixed harness code strings are not evaluated. Select from named owned API
  // negative controls; the production page has no arbitrary-script entry point.
  try {
    if (body === 'admit') await window.__dm.enqueue(arg);
    else if (body === 'delete') await window.__dm.deleteConfirmed(arg.id, arg.revision, arg.confirmation);
    else if (body === 'validate') await window.__dm.validate(arg);
    else if (body === 'install') await window.__dm.install(arg);
    else if (body === 'create') await window.__dm.create(arg);
    else throw new Error('unknown-test-control');
    return null;
  } catch (error) { return error.message; }
}, { body, arg });
try {
  for (const name of selected) {
    const before = assertions, server = await ownedServer({ fixtures: true }), profile = await mkdtemp(join(tmpdir(), 'wut-download-' + name + '-'));
    const entry = { engine: name, status: 'running', launches: [], cases: [], pageErrors: [], console: [], offOriginRequests: [], nonGetRequests: [], nativeWorkers: [], phase: 'initial' }; report.engines.push(entry);
    let context, page, second;
    const launch = async reopened => {
      const executablePath = process.env['WUT_TEST_' + name.toUpperCase() + '_EXECUTABLE'];
      context = await engines[name].launchPersistentContext(profile, { headless: true, ignoreHTTPSErrors: false, viewport: { width: 1100, height: 900 }, ...(executablePath ? { executablePath } : {}) });
      entry.launches.push({ id: randomUUID(), version: context.browser().version(), at: new Date().toISOString(), reusedProfile: reopened }); context.setDefaultTimeout(15000);
      context.on('request', request => { const url = new URL(request.url()); if (url.origin !== server.origin) entry.offOriginRequests.push(url.href); if (request.method() !== 'GET') entry.nonGetRequests.push(request.method()); });
      await context.route('**/*', route => new URL(route.request().url()).origin === server.origin ? route.continue() : route.abort());
      await context.addInitScript(() => {
        const observation = window.__downloadNative = { workers: [], locks: [], transactions: [] }, workerMap = new WeakMap(), txMap = new WeakMap();
        const NativeWorker = Worker, terminate = Worker.prototype.terminate;
        window.Worker = new Proxy(NativeWorker, { construct(target, args) { const worker = Reflect.construct(target, args), row = { url: String(args[0]), terminateCalls: 0, messages: [] }; observation.workers.push(row); workerMap.set(worker, row); worker.addEventListener('message', event => row.messages.push({ type: event.data?.type, workerId: event.data?.workerId, status: event.data?.status, trusted: event.isTrusted })); return worker; } });
        NativeWorker.prototype.terminate = function(...args) { const row = workerMap.get(this); if (row) row.terminateCalls++; return Reflect.apply(terminate, this, args); };
        if (navigator.locks) { const proto = Object.getPrototypeOf(navigator.locks), request = proto.request; proto.request = function(name, options, callback) { const row = { name, options, at: performance.now() }; observation.locks.push(row); const result = Reflect.apply(request, this, [name, options, callback]); void result.then(() => { row.releasedAt = performance.now(); }, error => { row.rejectedAt = performance.now(); row.error = error.message; }); return result; }; }
        const transaction = IDBDatabase.prototype.transaction, get = IDBObjectStore.prototype.get, put = IDBObjectStore.prototype.put;
        IDBDatabase.prototype.transaction = function(stores, mode, ...args) { const tx = Reflect.apply(transaction, this, [stores, mode, ...args]); if (this.name === 'wut-owned-download-manager-v1' && mode === 'readwrite') { const row = { get: [], put: [], complete: false, abort: false }; observation.transactions.push(row); txMap.set(tx, row); tx.addEventListener('complete', event => { row.complete = true; row.trusted = event.isTrusted; }); tx.addEventListener('abort', event => { row.abort = true; row.trusted = event.isTrusted; }); } return tx; };
        IDBObjectStore.prototype.get = function(key) { const request = Reflect.apply(get, this, [key]), row = txMap.get(this.transaction); if (row) request.addEventListener('success', () => row.get.push({ key, revision: request.result?.revision })); return request; };
        IDBObjectStore.prototype.put = function(value, ...args) { const request = Reflect.apply(put, this, [value, ...args]), row = txMap.get(this.transaction); if (row) row.put.push({ id: value.id, revision: value.revision, byteLength: value.bytes?.length }); return request; };
      });
      context.on('page', value => { value.on('pageerror', error => entry.pageErrors.push({ message: String(error), phase: entry.phase })); value.on('console', message => { if (['warning', 'error'].includes(message.type())) entry.console.push({ type: message.type(), message: message.text(), location: message.location(), phase: entry.phase }); }); });
      page = await context.newPage(); await page.goto(server.origin + PREFIX); await uiReady(page); return page;
    };
    const checkPackage = async (expected, label) => eq(await packageState(page), expected, label);
    const partial = async (version = '1.0.0', mode = 'hold') => {
      const row = await create(page, version), heldIndex = server.held.length; server.arm(mode); await admit(page, row.id);
      await wait(async () => (await get(page, row.id)).bytes.length === 128, 'actual partial bytes committed'); await wait(() => server.held.length > heldIndex, 'real response held');
      return { row: await get(page, row.id), heldIndex };
    };
    const remove = async id => { const row = await get(page, id); await page.evaluate(row => window.__dm.deleteConfirmed(row.id, row.revision, row.id), row); };
    try {
      await launch(false); eq(await page.locator('html').getAttribute('lang'), 'th', 'actual Thai UI'); await page.locator('#language').selectOption('en'); eq(await page.locator('h1').textContent(), 'Owned download experiment', 'actual English UI');
      eq(await list(page), [], 'fresh actual job database'); eq((await packageState(page)).active.version, null, 'nothing installed before explicit install');
      await page.locator('#create').click(); await uiReady(page); const first = (await list(page))[0]; eq([first.state, first.bytes.length, first.validationSha256, first.installedRevision, first.execution], ['PAUSED', 0, null, null, null], 'UI creation does not claim later stages'); eq(server.events.length, 0, 'creation does not fetch');
      entry.phase = 'ui-pause-resume'; const firstHeld = server.held.length; server.arm('hold'); await job(page, first.id).locator('[data-action=resume]').click();
      await wait(async () => (await get(page, first.id)).bytes.length === 128, 'UI received durable prefix'); await job(page, first.id).locator('[data-action=pause]').click(); await uiReady(page);
      const paused = await get(page, first.id); eq([paused.state, paused.bytes], ['PAUSED', packageBytes['1.0.0'].slice(0, 128)], 'pause preserves exact committed prefix'); await wait(() => server.held[firstHeld]?.item.closed, 'native abort closes actual response');
      await job(page, first.id).locator('[data-action=resume]').click(); await wait(async () => (await get(page, first.id)).state === 'DOWNLOADED', 'actual complete resumed download'); await uiReady(page);
      const downloaded = await get(page, first.id); eq(downloaded.bytes, packageBytes['1.0.0'], 'actual resumed bytes are exactly the original package'); eq([downloaded.validationSha256, downloaded.installedRevision, downloaded.execution], [null, null, null], 'downloaded is distinct from validation/install/run');
      eq([server.events[1].range, server.events[1].ifRange, server.events[1].status, server.events[1].contentRange], ['bytes=128-', paused.etag, 206, 'bytes 128-646/647'], 'server observes actual Range/If-Range and exact 206');
      server.release(firstHeld); eq(server.held[firstHeld].item.lateReleaseDestroyed, true, 'late old response cannot deliver into new generation'); eq((await get(page, first.id)).bytes, downloaded.bytes, 'late response leaves completed bytes unchanged');
      await job(page, first.id).locator('[data-action=validate]').click(); await uiReady(page); eq((await get(page, first.id)).state, 'VALIDATED', 'explicit real package validation'); eq((await packageState(page)).active.version, null, 'validation does not install');
      await job(page, first.id).locator('[data-action=install]').click(); await uiReady(page); eq((await get(page, first.id)).state, 'INSTALLED', 'explicit install is durable'); eq((await native(page)).workers.length, 0, 'installation does not execute');
      await job(page, first.id).locator('[data-action=run]').click(); await uiReady(page); const ran = await get(page, first.id); eq([ran.state, ran.execution.stdout, ran.execution.exitCode], ['EXECUTION_VERIFIED', TRUSTED_PACKAGES[0].expectedStdout, 0], 'actual installed command executed');
      const firstNative = (await native(page)).workers; eq(firstNative.length, 1, 'one actual native Worker'); eq(firstNative[0].terminateCalls, 1, 'completed Worker terminates once'); check(firstNative[0].messages.some(value => value.trusted && value.type === 'result' && value.workerId === ran.execution.workerId), 'receipt binds native trusted result');
      await page.evaluate(async () => { const { OwnedPackageStore } = await import('../wasi-packages/store.mjs'); const store = new OwnedPackageStore(); try { await store.writeNote('Original owned note · must survive downloads'); } finally { await store.close(); } });
      let installedBefore = await packageState(page); await api(page);
      entry.phase = 'bounded-queue-and-lock'; const pending = await partial('2.0.0');
      second = await context.newPage(); await second.goto(server.origin + PREFIX); await uiReady(second); await api(second);
      eq(await apiError(second, 'admit', pending.row.id), 'download-in-use', 'second real page cannot own same job');
      eq(await apiError(second, 'delete', { id: pending.row.id, revision: pending.row.revision, confirmation: pending.row.id }), 'download-in-use', 'delete refuses another page native lock');
      const locks = await second.evaluate(async () => navigator.locks.query()); check(locks.held.some(value => value.name.endsWith(pending.row.id) && value.mode === 'exclusive'), 'actual native lock is held during HTTP stream');
      const waiting = []; for (let i = 0; i < 3; i++) { const row = await create(page); waiting.push(row); await admit(page, row.id); }
      const excess = await create(page); eq(await apiError(page, 'admit', excess.id), 'download-queue-limit', 'fifth admitted job explicitly refused');
      const queuedSnapshot = await page.evaluate(() => window.__dm.snapshot()); eq([queuedSnapshot.entries.length, queuedSnapshot.entries.filter(value => value.phase === 'DOWNLOADING').length], [4, 1], 'actual bounded queue and one active fetch');
      const requestCount = server.events.length; await page.evaluate(id => window.__dm.cancel(id), waiting[1].id); eq((await get(page, waiting[1].id)).state, 'CANCELLED', 'queued cancellation persists inactive state'); eq(server.events.length, requestCount, 'cancelled queued job never fetched');
      await page.evaluate(id => window.__dm.pause(id), pending.row.id); await idle(page, waiting[0].id); await idle(page, waiting[2].id); eq((await get(page, waiting[0].id)).state, 'DOWNLOADED', 'released slot starts first waiting job'); eq((await get(page, waiting[2].id)).state, 'DOWNLOADED', 'released slot starts next waiting job');
      eq((await get(page, waiting[1].id)).bytes.length, 0, 'cancelled queue item has no invented progress'); server.release(pending.heldIndex); await checkPackage(installedBefore, 'queued downloads preserve installed package and note');
      const casBefore = await get(page, excess.id), txStart = (await native(page)).transactions.length;
      const cas = await page.evaluate(async row => { const { DownloadStore } = await import('./store.mjs'); const a = new DownloadStore(), b = new DownloadStore(); try { return (await Promise.allSettled([a.patch(row.id, row.revision, { reason: 'writer-a' }), b.patch(row.id, row.revision, { reason: 'writer-b' })])).map(value => ({ status: value.status, reason: value.reason?.message ?? null, revision: value.value?.revision ?? null })); } finally { await a.close(); await b.close(); } }, casBefore);
      eq(cas.map(value => value.status).sort(), ['fulfilled', 'rejected'], 'actual concurrent IDB writers have one CAS winner'); eq(cas.find(value => value.status === 'rejected').reason, 'download-state-conflict', 'stale writer explicitly rejected');
      const casTransactions = (await native(page)).transactions.slice(txStart); check(casTransactions.some(value => value.abort && value.trusted), 'stale writer causes actual trusted native transaction abort'); eq((await get(page, excess.id)).revision, casBefore.revision + 1, 'only one durable CAS revision'); entry.cases.push({ kind: 'native-cas', outcomes: cas, transactions: casTransactions });
      const rowsBeforeDelete = await list(page), target = await get(page, waiting[1].id); eq(await apiError(page, 'delete', { id: target.id, revision: target.revision, confirmation: 'different' }), 'explicit-confirmation-required', 'delete needs exact confirmation'); await remove(target.id); eq(await list(page), rowsBeforeDelete.filter(row => row.id !== target.id), 'scoped delete preserves every sibling record and byte'); await checkPackage(installedBefore, 'scoped job deletion preserves installed package and note');
      await second.evaluate(async () => { await window.__dm.close(); await window.__ds.close(); }); await second.close(); second = null;
      entry.phase = 'ignored-range'; const prefixBefore = await get(page, pending.row.id), ignoreStart = server.events.length; server.arm('ignore-range'); await admit(page, pending.row.id); await idle(page, pending.row.id);
      const ignored = await get(page, pending.row.id); eq([ignored.state, ignored.reason, ignored.bytes], ['RESTART_REQUIRED', 'range-ignored-restart-required', prefixBefore.bytes], '200 to a Range request never appends or silently restarts'); eq(server.events.length, ignoreStart + 1, 'no hidden second request'); await checkPackage(installedBefore, 'ignored range preserves installed bytes/data');
      await admit(page, ignored.id, { restart: true, expectedRevision: ignored.revision }); await idle(page, ignored.id); eq((await get(page, ignored.id)).bytes, packageBytes['2.0.0'], 'explicit restart gets complete original v2 from zero');
      await page.evaluate(async id => { await window.__dm.validate(id); await window.__dm.install(id); await window.__dm.run(id); }, ignored.id);
      const v2 = await get(page, ignored.id); eq([v2.state, v2.execution.stdout], ['EXECUTION_VERIFIED', TRUSTED_PACKAGES[1].expectedStdout], 'v2 actual installed Worker execution'); installedBefore = await packageState(page); eq([installedBefore.active.version, installedBefore.note], ['2.0.0', 'Original owned note · must survive downloads'], 'explicit update preserves real app note');
      for (const [mode, reason, status] of [['changed-etag', 'range-ignored-restart-required', 200], ['mismatched-etag206', 'etag-changed-restart-required', 206], ['wrong-range', 'invalid-content-range', 206]]) {
        entry.phase = mode; const value = await partial(); await page.evaluate(id => window.__dm.pause(id), value.row.id); const prior = await get(page, value.row.id); server.release(value.heldIndex); server.arm(mode); const at = server.events.length;
        await admit(page, prior.id); await idle(page, prior.id); const after = await get(page, prior.id);
        eq([after.state, after.reason, after.bytes], ['RESTART_REQUIRED', reason, prior.bytes], 'reject incompatible resume: ' + mode); eq(server.events[at].status, status, 'actual fixture HTTP status: ' + mode); eq(server.events.length, at + 1, 'no silent retry: ' + mode); await checkPackage(installedBefore, 'rejected representation preserves installed data: ' + mode); entry.cases.push({ kind: mode, before: prior, after, response: server.events[at] }); await remove(prior.id);
      }
      entry.phase = 'corrupt-package'; const corrupt = await create(page); server.arm('corrupt'); await admit(page, corrupt.id); await idle(page, corrupt.id); eq((await get(page, corrupt.id)).state, 'DOWNLOADED', 'transport completion alone is allowed for unvalidated bytes');
      eq(await apiError(page, 'validate', corrupt.id), 'package-integrity-failed', 'valid JSON with changed bytes fails pinned package hash'); eq((await get(page, corrupt.id)).state, 'FAILED', 'integrity failure is durable'); eq(await apiError(page, 'install', corrupt.id), 'explicit-validation-required', 'corrupt file cannot reach installer'); await checkPackage(installedBefore, 'corrupt package changes neither active version nor note'); await remove(corrupt.id);
      entry.phase = 'wrong-size'; const size = await create(page); server.arm('size-mismatch'); await admit(page, size.id); await idle(page, size.id); const sizeResult = await get(page, size.id); eq([sizeResult.state, sizeResult.bytes.length, sizeResult.reason], ['FAILED', 0, 'download-size-header-mismatch'], 'size mismatch rejected before body persistence'); await checkPackage(installedBefore, 'size failure preserves installed data'); await remove(size.id);
      entry.phase = 'actual-network-break'; const broken = await partial(); const brokenPrefix = await get(page, broken.row.id); server.break(broken.heldIndex); await idle(page, broken.row.id); const interrupted = await get(page, broken.row.id);
      eq([interrupted.state, interrupted.reason, interrupted.bytes], ['PAUSED', 'network-interrupted', brokenPrefix.bytes], 'actual broken socket retains committed prefix'); await admit(page, interrupted.id); await idle(page, interrupted.id); eq((await get(page, interrupted.id)).bytes, packageBytes['1.0.0'], 'real post-break Range resumes correct bytes'); await checkPackage(installedBefore, 'network recovery still requires explicit validate/install'); entry.cases.push({ kind: 'actual-network-break', before: brokenPrefix, interrupted, response: server.held[broken.heldIndex].item }); await remove(interrupted.id);
      entry.phase = 'missing-strong-tag'; const noTag = await partial('1.0.0', 'no-etag-hold'); await page.evaluate(id => window.__dm.pause(id), noTag.row.id); const noTagResult = await get(page, noTag.row.id); eq([noTagResult.state, noTagResult.etag, noTagResult.reason], ['RESTART_REQUIRED', null, 'strong-etag-required'], 'partial bytes without a strong tag never resume'); server.release(noTag.heldIndex); await remove(noTag.row.id);
      entry.phase = 'actual-deadline'; const deadlineJob = await create(page), deadlineHeld = server.held.length; server.arm('hold'); const hostStart = performance.now(); const pageStart = await page.evaluate(() => performance.now()); await admit(page, deadlineJob.id); await idle(page, deadlineJob.id); const hostElapsed = performance.now() - hostStart, pageElapsed = await page.evaluate(start => performance.now() - start, pageStart), deadlineResult = await get(page, deadlineJob.id);
      eq([deadlineResult.state, deadlineResult.reason, deadlineResult.bytes.length], ['PAUSED', 'request-deadline', 128], 'real unchanged 15s timer ends held fetch and preserves prefix'); check(hostElapsed >= 15000 && pageElapsed >= 15000, 'actual monotonic elapsed reaches requested 15 seconds'); await wait(() => server.held[deadlineHeld].item.closed, 'deadline native abort closes response'); server.release(deadlineHeld); await admit(page, deadlineJob.id); await idle(page, deadlineJob.id); eq((await get(page, deadlineJob.id)).bytes, packageBytes['1.0.0'], 'deadline cleanup frees admission for explicit resume'); entry.cases.push({ kind: 'actual-deadline', hostElapsedMs: hostElapsed, pageElapsedMs: pageElapsed, interrupted: deadlineResult }); await remove(deadlineJob.id);
      entry.phase = 'reentrant-close'; const reentrant = await create(page), requestBeforeClose = server.events.length;
      const reentry = await page.evaluate(async id => { const { DownloadManager } = await import('./manager.mjs'); const manager = new DownloadManager(); let closing = null; manager.subscribe(snapshot => { if (!closing && snapshot.events.at(-1)?.type === 'lock-acquired') closing = manager.close(); }); let reason; try { await manager.enqueue(id); } catch (error) { reason = error.message; } await closing; const actual = await navigator.locks.query(); return { reason, snapshot: manager.snapshot(), held: actual.held }; }, reentrant.id);
      eq(reentry.reason, 'page-closing', 'synchronous subscriber close cancels late admission'); eq(reentry.snapshot.entries, [], 'reentrant close leaves no manager entry'); check(!reentry.held.some(value => value.name.endsWith(reentrant.id)), 'reentrant close releases real native lock'); eq(server.events.length, requestBeforeClose, 'no fetch admitted after reentrant close'); eq((await get(page, reentrant.id)).revision, 1, 'cancelled late admission leaves saved row unchanged'); await remove(reentrant.id);
      entry.phase = 'cold-process'; const cold = await partial(), coldBefore = await get(page, cold.row.id); entry.coldBefore = coldBefore; entry.installedBeforeRestart = installedBefore;
      entry.nativeWorkers = (await native(page)).workers; eq(entry.nativeWorkers.length, 2, 'only two explicitly run programs created native Workers'); check(entry.nativeWorkers.every(value => value.terminateCalls === 1 && value.messages.some(message => message.type === 'result' && message.trusted)), 'every explicit owned command completed and terminated once');
      entry.firstNative = await native(page); await context.close(); context = null; await wait(() => server.held[cold.heldIndex].item.closed, 'browser process close drops actual held connection'); const requestsBeforeReopen = server.events.length;
      await launch(true); const reopened = await get(page, cold.row.id); eq([reopened.state, reopened.reason, reopened.bytes, reopened.etag], ['PAUSED', 'reopened-inactive', coldBefore.bytes, coldBefore.etag], 'actual browser process reopen preserves bytes but no live job'); eq(server.events.length, requestsBeforeReopen, 'reopen never auto-fetches a package'); eq((await native(page)).workers.length, 0, 'reopen never recreates a command Worker'); await checkPackage(installedBefore, 'process reopen preserves installed package and app note');
      await page.locator('#language').selectOption('en'); await job(page, reopened.id).locator('[data-action=resume]').click(); await wait(async () => (await get(page, reopened.id)).state === 'DOWNLOADED', 'explicit UI resume after process reopen'); await uiReady(page); eq((await get(page, reopened.id)).bytes, packageBytes['1.0.0'], 'cold resumed exact bytes'); eq(server.events[requestsBeforeReopen].range, 'bytes=128-', 'new process sends exact durable offset'); server.release(cold.heldIndex); await checkPackage(installedBefore, 'cold resumed bytes do not auto-install');
      entry.coldAfter = await get(page, reopened.id); await api(page);
      while ((await list(page)).length < 16) await create(page); const full = await list(page); eq(await apiError(page, 'create', '1.0.0'), 'download-record-limit', 'global durable record bound fails explicitly'); eq(await list(page), full, 'limit failure is atomic and preserves all records');
      const css = await page.evaluate(() => ({ background: getComputedStyle(document.documentElement).backgroundColor, summaryHeight: document.querySelector('summary').getBoundingClientRect().height, overflow: document.documentElement.scrollWidth > innerWidth })); eq(css.background, 'rgb(12, 23, 40)', 'actual external CSS applied'); check(css.summaryHeight >= 44 && !css.overflow, 'visible controls remain usable in this actual desktop viewport'); entry.layout = css;
      // Known WPE screenshot helper injects an inline body style even with public
      // caret options. Do not relax CSP or generate unrelated native violations.
      if (name !== 'webkit') await page.screenshot({ path: join(out, name + '-ui.png'), fullPage: true, caret: 'initial', animations: 'allow' });
      await checkPackage(installedBefore, 'all failures/deletions/limit checks preserve actual installed state'); eq(entry.pageErrors, [], 'no uncaught product errors'); eq(entry.offOriginRequests, [], 'no off-origin request'); eq(entry.nonGetRequests, [], 'only local static GET requests');
      const packageUrls = TRUSTED_PACKAGES.map(value => server.origin + '/experiments/wasi-packages/packages/' + value.filename);
      entry.expectedNetworkErrors = entry.console.filter(value => value.type === 'error' && value.phase === 'actual-network-break' && packageUrls.includes(value.location?.url) && value.message.startsWith('Failed to load resource:'));
      check(entry.expectedNetworkErrors.length <= 2, 'bounded native resource errors only for the actual broken package connection');
      eq(entry.console.filter(value => value.type === 'error' && !entry.expectedNetworkErrors.includes(value)), [], 'no unexpected console error or CSP violation');
      entry.http = structuredClone(server.events); entry.status = 'passed';
    } catch (error) {
      entry.status = 'failed'; entry.error = String(error.stack || error); entry.http = structuredClone(server.events);
      if (page && !page.isClosed()) { try { entry.failureText = (await page.locator('body').innerText()).slice(0, 16000); entry.failureNative = await native(page); entry.failureRecords = await list(page); } catch (observationError) { entry.observationError = String(observationError); } }
    } finally {
      if (page && !page.isClosed()) { try { await page.evaluate(async () => { await window.__dm?.close(); await window.__ds?.close(); }); } catch { /* preserve original failure */ } }
      await context?.close(); await server.close(); await rm(profile, { recursive: true, force: true }); entry.ownedProfileRemoved = true; entry.assertions = assertions - before;
    }
  }
  for (const [path, expected] of Object.entries(hashes)) eq(hash(await readFile(join(root, path))), expected, 'source unchanged during browser qualification: ' + path);
  report.status = report.engines.length === selected.length && report.engines.every(value => value.status === 'passed') ? 'passed' : 'failed';
} finally { report.assertions = assertions; report.finished = new Date().toISOString(); await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); }
console.log(JSON.stringify({ status: report.status, assertions, engines: report.engines.map(({ engine, status, assertions, error }) => ({ engine, status, assertions, error })), report: join(out, 'report.json') }, null, 2)); if (report.status !== 'passed') process.exitCode = 1;
