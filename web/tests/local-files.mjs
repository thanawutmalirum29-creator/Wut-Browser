import { chromium, firefox, webkit } from 'playwright';
import { createServer } from 'vite';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(process.env.WUT_LOCAL_FILES_EVIDENCE || join(tmpdir(), `wut-local-files-${Date.now()}`));
await mkdir(output, { recursive: true });
const report = { schema: 1, started: new Date().toISOString(), status: 'running',
  scope: 'Actual OPFS worker and IndexedDB in disposable same-origin browser contexts. No external cookies, website sessions, remote files or executable content are used.',
  sources: [], engines: [] };
for (const name of (await readdir(join(root, 'src/storage'))).sort()) {
  const path = `src/storage/${name}`, bytes = await readFile(join(root, path));
  report.sources.push({ path, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length });
}
const testBytes = await readFile(fileURLToPath(import.meta.url));
report.sources.push({ path: 'tests/local-files.mjs', sha256: createHash('sha256').update(testBytes).digest('hex'), bytes: testBytes.length });
const harness = '<!doctype html><meta charset="utf-8"><title>Owned local files</title><h1>Owned local files test</h1><script type="module">import * as files from "/src/storage/index.ts"; window.localFiles=files;</script>';
const server = await createServer({ root, configFile: false, logLevel: 'error', server: { host: '127.0.0.1', port: 0 }, plugins: [{
  name: 'owned-local-files-harness', configureServer(vite) { vite.middlewares.use((req, res, next) => {
    if (req.url?.split('?')[0] !== '/__local_files__') return next();
    res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(harness);
  }); },
}] });
await server.listen();
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
report.origin = origin;
let assertions = 0;
const equal = (actual, expected, label) => { assert.deepEqual(actual, expected, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
const digest = value => createHash('sha256').update(Buffer.from(value)).digest('hex');
const A = { profileId: 'owned-A', gameId: 'same-game' }, B = { profileId: 'owned-B', gameId: 'same-game' }, C = { profileId: 'owned-A', gameId: 'other-game' };
const wait = async (predicate, label, timeout = 15000) => { const deadline = Date.now() + timeout; while (Date.now() < deadline) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 40)); } throw new Error(`Timed out: ${label}`); };
async function pageIn(context) { const page = await context.newPage(); await page.goto(origin + '/__local_files__'); await page.waitForFunction(() => !!window.localFiles); return page; }
const initialize = (page, backend = 'auto') => page.evaluate(async backend => { window.library = localFiles.createLocalLibrary({ backend }); await library.ready; return { status: library.status, error: library.error, inspection: library.status === 'ready' ? await library.inspectStorage() : null }; }, backend);
// Catch expected API rejections inside the page as a real caller would. Firefox reports a
// rejected evaluate result as a page error when the only rejection handler lives in Node.
async function invoke(page, method, args) {
  const result = await page.evaluate(async ({ method, args }) => {
    try {
      if (method === 'writeFile') args[1].bytes = Uint8Array.from(args[1].bytes);
      const value = await library[method](...args);
      return { ok: true, value: method === 'readFile' ? { metadata: value.metadata, bytes: [...value.bytes] } : value };
    } catch (error) { return { ok: false, code: error.code, message: error.message, preserved: error.preserved }; }
  }, { method, args });
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.value;
}
const createGame = (page, ns, title = 'Owned game') => invoke(page, 'createGame', [{ ...ns, title }]);
const write = (page, ns, path, bytes, extra = {}) => invoke(page, 'writeFile', [ns, { path, bytes, expectedSha256: digest(bytes), ...extra }]);
const read = (page, ns, path) => invoke(page, 'readFile', [ns, path]);
const dump = page => page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open(localFiles.LOCAL_FILES_DATABASE); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  try { return await new Promise((resolve, reject) => {
    const names = ['meta', 'games', 'files', 'blobs', 'bytes'], tx = db.transaction(names, 'readonly'), result = {};
    for (const name of names) { const r = tx.objectStore(name).getAll(); r.onsuccess = () => { result[name] = name === 'bytes' ? r.result.map(row => ({ ...row, bytes: [...new Uint8Array(row.bytes)] })) : r.result; }; }
    tx.oncomplete = () => resolve(result); tx.onabort = () => reject(tx.error);
  }); } finally { db.close(); }
});
const rejects = async (action, code, label) => { try { await action(); assert.fail('Expected rejection: ' + label); } catch (error) { check(String(error).includes(code), label + ': ' + String(error)); } };

/** Hold only delivery of a real worker's completed write receipt; native bytes still write and verify. */
async function holdWorkerReceipts(page) {
  await page.evaluate(() => {
    library.close(); window.holdFileReceipt = true; window.heldFileReceipts = [];
    const Original = window.Worker;
    window.Worker = class extends Original {
      writeIds = new Set();
      constructor(...args) {
        super(...args);
        this.addEventListener('message', event => {
          if (window.holdFileReceipt && this.writeIds.has(event.data.id) && event.data.ok && event.data.value?.written === true) {
            event.stopImmediatePropagation(); window.heldFileReceipts.push({ worker: this, data: event.data });
          }
        });
      }
      postMessage(value, ...rest) { if (value?.op === 'write') this.writeIds.add(value.id); return super.postMessage(value, ...rest); }
    };
    window.library = localFiles.createLocalLibrary();
  });
  await page.evaluate(() => library.ready);
  equal(await page.evaluate(() => library.status), 'ready', 'receipt interception preserves actual library initialization');
}
async function pendingWrite(page, ns, bytes) {
  await page.evaluate(value => { window.pendingWrite = library.writeFile(value.ns, { path: 'save.bin', bytes: Uint8Array.from(value.bytes), expectedSha256: value.sha256 }).then(result => ({ ok: true, result }), error => ({ ok: false, code: error.code, message: error.message })); }, { ns, bytes, sha256: digest(bytes) });
  await wait(() => page.evaluate(() => heldFileReceipts.length === 1), 'actual OPFS write completed before withheld metadata commit');
  return page.evaluate(() => heldFileReceipts.map(item => item.data.value));
}
async function releaseReceipts(page) { await page.evaluate(() => { holdFileReceipt = false; for (const item of heldFileReceipts.splice(0)) item.worker.dispatchEvent(new MessageEvent('message', { data: item.data })); }); }

const engines = [['chromium', chromium], ['firefox', firefox]];
if (process.env.WUT_TEST_WEBKIT === '1') engines.push(['webkit', webkit]);
const selected = process.env.WUT_TEST_ENGINES?.split(',');
const caseFilter = process.env.WUT_TEST_CASE;
report.selection = { engines: selected ?? null, caseContains: caseFilter ?? null };
if (selected && (selected.length === 0 || selected.some(name => !engines.some(([known]) => known === name)))) throw new Error('Unknown requested browser engine');
const saveReport = async () => { report.assertions = assertions; await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); };
try {
  for (const [name, launcher] of engines.filter(([name]) => !selected || selected.includes(name))) {
    const engine = { name, status: 'running', cases: [], blockedRequests: [], pageErrors: [] }; report.engines.push(engine);
    const options = { headless: true };
    if (name === 'chromium' && process.env.WUT_TEST_CHROMIUM_EXECUTABLE) options.executablePath = process.env.WUT_TEST_CHROMIUM_EXECUTABLE;
    if (name === 'firefox' && process.env.WUT_TEST_FIREFOX_EXECUTABLE) options.executablePath = process.env.WUT_TEST_FIREFOX_EXECUTABLE;
    if (name === 'webkit' && process.env.WUT_TEST_WEBKIT_EXECUTABLE) options.executablePath = process.env.WUT_TEST_WEBKIT_EXECUTABLE;
    const browser = await launcher.launch(options); engine.version = browser.version(); engine.options = options;
    async function observeContext(context, title) {
      await context.route('**/*', route => { const url = new URL(route.request().url()); if (url.origin === origin) return route.continue(); engine.blockedRequests.push(url.href); return route.abort(); });
      context.on('page', page => page.on('pageerror', error => engine.pageErrors.push({ case: title, error: String(error) })));
    }
    async function runCase(title, body, requiresOpfs = false) {
      if (caseFilter && !title.includes(caseFilter)) return;
      const observed = { title, status: 'running', started: new Date().toISOString() }, before = assertions; engine.cases.push(observed);
      if (requiresOpfs && engine.opfsUnavailable === true) {
        observed.status = 'unavailable'; observed.reason = 'This actual Linux WebKit runtime exposes no OPFS in the window or worker. IndexedDB cases still run.'; observed.assertions = 0; observed.finished = new Date().toISOString(); await saveReport(); return;
      }
      await saveReport(); console.log(JSON.stringify({ engine: name, case: title, status: 'running' }));
      const context = await browser.newContext();
      await observeContext(context, title);
      let timer;
      try { await Promise.race([body(context, observed), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Case exceeded its 45-second deadline')), 45000); })]); observed.status = 'passed'; }
      catch (error) { observed.status = 'failed'; observed.error = String(error.stack || error); }
      finally { clearTimeout(timer); observed.assertions = assertions - before; observed.finished = new Date().toISOString(); await context.close(); await saveReport(); console.log(JSON.stringify({ engine: name, case: title, status: observed.status, error: observed.error })); }
    }
    try {
      for (const backend of ['auto', 'indexeddb']) {
        await runCase(`${backend}: binary write/reopen, exact profile/game namespaces and per-game deletion`, async (context, evidence) => {
          const page = await pageIn(context), initialized = await initialize(page, backend); evidence.initialized = initialized;
          equal(initialized.status, 'ready', 'actual library opens');
          if (backend === 'auto') {
            evidence.windowStorageApis = await page.evaluate(() => ({ getDirectory: typeof navigator.storage?.getDirectory === 'function', estimate: typeof navigator.storage?.estimate === 'function' }));
            engine.opfsUnavailable = name === 'webkit' && evidence.windowStorageApis.getDirectory === false;
            equal(initialized.inspection.backend, engine.opfsUnavailable ? 'indexeddb' : 'opfs', 'actual selected byte backend matches observed runtime capability');
            if (engine.opfsUnavailable) check(initialized.inspection.backendReason.includes('OPFS is unavailable in this worker.'), 'worker independently reports absent OPFS');
            else check(['sync-access-handle', 'writable-stream'].includes(initialized.inspection.workerFileMethod), 'actual worker method observed');
          } else equal(initialized.inspection.backend, 'indexeddb', 'explicit fallback byte backend');
          for (const ns of [A, B, C]) await createGame(page, ns);
          const values = [[0, 255, 128, 1, 2, 3], [41, 42], [88, 99]];
          for (const [index, ns] of [A, B, C].entries()) { const metadata = await write(page, ns, 'saves/level.bin', values[index]); equal(metadata.sha256, digest(values[index]), 'independent expected SHA-256'); }
          await write(page, A, 'empty.dat', []); equal((await read(page, A, 'empty.dat')).bytes, [], 'empty binary file is represented exactly');
          if (initialized.inspection.backend === 'opfs') await page.evaluate(async () => {
            const root = await navigator.storage.getDirectory(), dir = await root.getDirectoryHandle('wut-local-files-test-unrelated', { create: true });
            const file = await dir.getFileHandle('sentinel.bin', { create: true }), stream = await file.createWritable();
            await stream.write(Uint8Array.from([4, 2, 0, 255])); await stream.close();
          });
          await page.evaluate(() => library.close()); await page.close();
          const reopened = await pageIn(context); evidence.reopened = await initialize(reopened, backend === 'auto' ? 'indexeddb' : 'auto');
          equal(evidence.reopened.inspection.backend, initialized.inspection.backend, 'stored backend does not silently change with requested preference');
          for (const [index, ns] of [A, B, C].entries()) equal((await read(reopened, ns, 'saves/level.bin')).bytes, values[index], 'exact binary survives new document and library instance');
          const result = await reopened.evaluate(ns => library.deleteGame(ns), A); evidence.deletion = result; equal(result.committed, true, 'game deletion metadata commits');
          await rejects(() => read(reopened, A, 'saves/level.bin'), 'does not exist', 'deleted game is absent');
          equal((await read(reopened, B, 'saves/level.bin')).bytes, values[1], 'same game ID in other profile survives');
          equal((await read(reopened, C, 'saves/level.bin')).bytes, values[2], 'other game in same profile survives');
          if (initialized.inspection.backend === 'opfs') equal(await reopened.evaluate(async () => {
            const root = await navigator.storage.getDirectory(), dir = await root.getDirectoryHandle('wut-local-files-test-unrelated');
            return [...new Uint8Array(await (await (await dir.getFileHandle('sentinel.bin')).getFile()).arrayBuffer())];
          }), [4, 2, 0, 255], 'an unrelated actual OPFS namespace survives owned per-game deletion');
          evidence.storage = await reopened.evaluate(() => library.inspectStorage());
          equal(evidence.storage.estimateScope, 'entire-origin', 'quota reporting names actual scope'); equal(evidence.storage.persistenceGuarantee, false, 'no unconditional persistence promise');
          evidence.persistenceRequest = await reopened.evaluate(async () => Promise.race([
            library.requestPersistence().then(value => ({ status: 'resolved', value })),
            new Promise(resolve => setTimeout(() => resolve({ status: 'pending', value: null, observationMs: 1000 }), 1000)),
          ]));
          check(evidence.persistenceRequest.status === 'pending' || [true, false, null].includes(evidence.persistenceRequest.value), 'browser decision is recorded without granting permissions or claiming persistence');
        });
        await runCase(`${backend}: cross-context commits and stale-revision conflict preserve bytes`, async (context, evidence) => {
          const a = await pageIn(context); await initialize(a, backend); await createGame(a, A);
          const b = await pageIn(context); await initialize(b, backend);
          await Promise.all([write(a, A, 'a.bin', [1, 2]), write(b, A, 'b.bin', [3, 4])]);
          equal((await a.evaluate(ns => library.listFiles(ns), A)).map(row => row.path), ['a.bin', 'b.bin'], 'both concurrent distinct-file writes remain committed');
          const old = await write(a, A, 'save.bin', [5]), current = await write(b, A, 'save.bin', [6], { expectedRevision: old.revision });
          await rejects(() => write(a, A, 'save.bin', [7], { expectedRevision: old.revision }), 'changed since', 'stale update is rejected');
          equal((await read(a, A, 'save.bin')).bytes, [6], 'conflicting update cannot erase winning bytes'); evidence.previousRevision = old.revision; evidence.committedRevision = current.revision;
        });
        await runCase(`${backend}: checked export/import and invalid archives leave prior game unchanged`, async (context, evidence) => {
          const page = await pageIn(context); await initialize(page, backend); await createGame(page, A); await createGame(page, B);
          await write(page, A, 'save.bin', [1, 2, 3]); await write(page, B, 'unrelated.bin', [9]);
          const archive = await page.evaluate(async ns => (await library.exportGame(ns)).text(), A); evidence.exportBytes = Buffer.byteLength(archive);
          await page.evaluate(async ({ ns, archive }) => library.importGame(ns, new Blob([archive]), { replace: true }), { ns: B, archive });
          equal((await read(page, B, 'save.bin')).bytes, [1, 2, 3], 'import reads exact hash-verified bytes');
          const invalid = [];
          for (const mutation of [value => { value.version = 2; }, value => { value.files.push({ ...value.files[0] }); },
            value => { value.files[0].path = '../escape.bin'; }, value => { value.files[0].sha256 = '0'.repeat(64); },
            value => { value.files[0].base64 = '!!!!'; }, value => { value.files[0].size = 32 * 1024 * 1024 + 1; },
            value => { value.unrecognized = true; }]) { const value = JSON.parse(archive); mutation(value); invalid.push(JSON.stringify(value)); }
          for (const value of invalid) {
            const result = await page.evaluate(async ({ ns, archive }) => { try { await library.importGame(ns, new Blob([archive]), { replace: true }); return { accepted: true }; } catch (error) { return { accepted: false, code: error.code, status: library.status }; } }, { ns: A, archive: value });
            equal(result.accepted, false, 'malformed/future/hash-mismatched import rejected'); equal(result.status, 'ready', 'rejected import preserves usable committed store');
            equal(await page.evaluate(async ns => (await library.exportGame(ns)).text(), A), archive, 'invalid import changes no committed game bytes or manifest');
          }
          for (const path of ['/absolute', '../parent', 'a/../b', 'a\\b', 'a//b', 'a/./b', '%2e%2e/x', 'C:/file', 'a\u0000b'])
            await rejects(() => write(page, A, path, [8]), 'path', 'unsafe logical path rejected');
          evidence.invalidImportsRejected = invalid.length; equal((await read(page, B, 'save.bin')).bytes, [1, 2, 3], 'unrelated imported game survives all invalid requests');
        });
      }
      await runCase('new library automatically uses IndexedDB when the OPFS worker is unavailable', async (context, evidence) => {
        const page = await pageIn(context);
        await page.evaluate(() => { window.Worker = class { constructor() { throw new DOMException('Owned first-use worker availability fault', 'NotSupportedError'); } }; });
        evidence.initialized = await initialize(page); equal(evidence.initialized.status, 'ready', 'new unavailable-OPFS library can initialize'); equal(evidence.initialized.inspection.backend, 'indexeddb', 'automatic fallback is explicit in stored header');
        await createGame(page, A); await write(page, A, 'save.bin', [6, 7]);
        const reopened = await pageIn(context); evidence.reopened = await initialize(reopened); equal(evidence.reopened.inspection.backend, 'indexeddb', 'existing fallback stays pinned when OPFS returns'); equal((await read(reopened, A, 'save.bin')).bytes, [6, 7], 'automatic fallback preserves actual committed bytes');
      });
      await runCase('OPFS unavailable on reopen blocks rather than replacing committed library with empty IndexedDB', async (context, evidence) => {
        const a = await pageIn(context); equal((await initialize(a)).inspection.backend, 'opfs', 'actual OPFS baseline'); await createGame(a, A); await write(a, A, 'save.bin', [8, 7, 6]);
        const before = await dump(a); await a.evaluate(() => library.close());
        const b = await pageIn(context); await b.evaluate(() => { window.Worker = class { constructor() { throw new DOMException('Owned worker availability fault', 'NotSupportedError'); } }; });
        evidence.blocked = await initialize(b); equal(evidence.blocked.status, 'blocked', 'existing OPFS cannot silently fallback'); equal(await dump(b), before, 'backend failure preserves exact metadata');
        const c = await pageIn(context); await initialize(c); equal((await read(c, A, 'save.bin')).bytes, [8, 7, 6], 'original OPFS bytes remain after availability returns');
      }, true);
      await runCase('future committed schema is preserved and blocks new writes', async (context, evidence) => {
        const page = await pageIn(context); await initialize(page, 'indexeddb'); await createGame(page, A); await write(page, A, 'save.bin', [4, 5]); await page.evaluate(() => library.close());
        await page.evaluate(async () => { const db = await new Promise(resolve => { const r = indexedDB.open(localFiles.LOCAL_FILES_DATABASE); r.onsuccess = () => resolve(r.result); }); await new Promise((resolve, reject) => { const tx = db.transaction('meta', 'readwrite'), store = tx.objectStore('meta'), r = store.get('header'); r.onsuccess = () => store.put({ ...r.result, schema: 2 }); tx.oncomplete = resolve; tx.onabort = () => reject(tx.error); }); db.close(); });
        const before = await dump(page); evidence.reopen = await initialize(page); equal(evidence.reopen.status, 'blocked', 'future schema fails closed'); equal(evidence.reopen.error.code, 'future-schema', 'specific future schema reason');
        await rejects(() => createGame(page, B), 'newer', 'future schema prevents bootstrap writes'); equal(await dump(page), before, 'unknown schema bytes are preserved');
      });
      await runCase('versionchange during a held real OPFS startup probe stays blocked', async (context, evidence) => {
        const page = await pageIn(context); const seed = await initialize(page);
        equal(seed.inspection.backend, 'opfs', 'actual existing OPFS library for startup race'); await createGame(page, A); await write(page, A, 'save.bin', [3, 1, 4]);
        const before = await dump(page); await page.evaluate(() => {
          library.close(); window.holdStartupProbe = true; window.heldStartupProbes = [];
          const Original = window.Worker;
          window.Worker = class extends Original {
            probeIds = new Set();
            constructor(...args) {
              super(...args); this.addEventListener('message', event => {
                if (holdStartupProbe && this.probeIds.has(event.data.id) && event.data.ok && event.data.value?.worker === true) {
                  event.stopImmediatePropagation(); heldStartupProbes.push({ worker: this, data: event.data });
                }
              });
            }
            postMessage(value, ...rest) { if (value?.op === 'probe') this.probeIds.add(value.id); return super.postMessage(value, ...rest); }
          };
          // Existing header still requires OPFS, so this probe occurs after metadata opens.
          window.library = localFiles.createLocalLibrary({ backend: 'indexeddb' });
        });
        await wait(() => page.evaluate(() => heldStartupProbes.length === 1), 'real startup probe held after existing header read');
        equal(await page.evaluate(() => library.status), 'loading', 'pending real probe has not published readiness');
        evidence.probe = await page.evaluate(() => heldStartupProbes[0].data.value);
        const upgrader = await pageIn(context); evidence.databaseVersion = await upgrader.evaluate(async () => {
          const db = await new Promise((resolve, reject) => {
            const request = indexedDB.open(localFiles.LOCAL_FILES_DATABASE, 2);
            request.onupgradeneeded = () => {}; request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
          }); const version = db.version; db.close(); return version;
        });
        equal(evidence.databaseVersion, 2, 'actual IndexedDB versionchange completed');
        evidence.beforeLateProbe = await page.evaluate(() => ({ status: library.status, error: library.error }));
        equal(evidence.beforeLateProbe.status, 'blocked', 'versionchange immediately blocks old initialization');
        await page.evaluate(async () => { holdStartupProbe = false; for (const item of heldStartupProbes.splice(0)) item.worker.dispatchEvent(new MessageEvent('message', { data: item.data })); await library.ready; });
        evidence.afterLateProbe = await page.evaluate(() => ({ status: library.status, error: library.error }));
        equal(evidence.afterLateProbe.status, 'blocked', 'late probe cannot revive a version-invalidated connection');
        equal(evidence.afterLateProbe.error, evidence.beforeLateProbe.error, 'first blocking reason remains authoritative');
        await rejects(() => createGame(page, B), 'another version', 'blocked instance admits no bootstrap writes');
        equal(await dump(upgrader), before, 'versionchange and late probe preserve exact records');
        const descriptor = { libraryId: before.meta[0].libraryId, generation: before.files[0].generation, blob: before.files[0].blobId };
        equal(await upgrader.evaluate(async value => {
          const root = await navigator.storage.getDirectory(), owned = await root.getDirectoryHandle('wut-local-files-v1');
          const lib = await owned.getDirectoryHandle(value.libraryId), game = await lib.getDirectoryHandle(value.generation);
          return [...new Uint8Array(await (await (await game.getFileHandle(value.blob)).getFile()).arrayBuffer())];
        }, descriptor), [3, 1, 4], 'original physical OPFS bytes survive blocked initialization');
      }, true);
      await runCase('actual completed but uncommitted OPFS write recovers after writer document closes', async (context, evidence) => {
        const writer = await pageIn(context); await initialize(writer); await createGame(writer, A); await createGame(writer, B); await write(writer, A, 'save.bin', [1]); await write(writer, B, 'save.bin', [9]);
        await holdWorkerReceipts(writer); evidence.completedWorkerWrites = await pendingWrite(writer, A, [2, 3, 4]);
        const observer = await pageIn(context); await initialize(observer); const before = await dump(observer); evidence.stagedBeforeClose = before.blobs.filter(row => row.state === 'staged'); equal(evidence.stagedBeforeClose.length, 1, 'actual durable staged record exists');
        evidence.whileActive = await observer.evaluate(() => library.recover()); equal(evidence.whileActive.active, 1, 'recovery does not steal active writer ownership'); equal((await read(observer, A, 'save.bin')).bytes, [1], 'uncommitted bytes are not visible');
        await writer.close();
        await wait(async () => { evidence.recovery = await observer.evaluate(() => library.recover()); return (await observer.evaluate(() => library.inspectStorage())).stagedWrites === 0; }, 'closed writer staging safely retired');
        equal((await read(observer, A, 'save.bin')).bytes, [1], 'old committed save survives interruption'); equal((await read(observer, B, 'save.bin')).bytes, [9], 'recovery preserves unrelated profile');
        equal((await dump(observer)).blobs.filter(row => row.state !== 'live').length, 0, 'known uncommitted bytes cleaned without promoting them');
      }, true);
      await runCase('deletion and recreation reject a late writer without deleting the replacement game', async (context, evidence) => {
        const writer = await pageIn(context); await initialize(writer); const original = await createGame(writer, A); await createGame(writer, B); await write(writer, A, 'save.bin', [1]); await write(writer, B, 'save.bin', [9]);
        await holdWorkerReceipts(writer); evidence.completedWorkerWrites = await pendingWrite(writer, A, [2]);
        const other = await pageIn(context); await initialize(other); evidence.deletion = await other.evaluate(ns => library.deleteGame(ns), A);
        evidence.recoveryWhileWriterActive = await other.evaluate(() => library.recover()); equal(evidence.recoveryWhileWriterActive.active, 1, 'retired but active writer is reported and not cleaned');
        const replacement = await createGame(other, A, 'Replacement'); await write(other, A, 'save.bin', [7]);
        check(replacement.generation !== original.generation, 'recreated game has a new durable generation');
        await releaseReceipts(writer); evidence.lateWrite = await writer.evaluate(() => pendingWrite); equal(evidence.lateWrite.ok, false, 'old generation cannot publish'); equal(evidence.lateWrite.code, 'conflict', 'late writer explicitly conflicts');
        equal((await read(other, A, 'save.bin')).bytes, [7], 'replacement file survives late completion'); equal((await read(other, B, 'save.bin')).bytes, [9], 'unrelated profile survives deletion and late completion');
      }, true);
      engine.status = engine.cases.every(item => ['passed', 'unavailable'].includes(item.status)) && engine.pageErrors.length === 0 && engine.blockedRequests.length === 0 ? 'passed' : 'failed';
    } finally { await browser.close(); }
    for (const backend of ['auto', 'indexeddb']) {
      const title = `${backend}: committed bytes survive an actual browser-process relaunch`, before = assertions;
      if (caseFilter && !title.includes(caseFilter)) continue;
      const observed = { title, status: 'running', started: new Date().toISOString(), launches: 0 }; engine.cases.push(observed); await saveReport();
      console.log(JSON.stringify({ engine: name, case: title, status: 'running' }));
      const profile = await mkdtemp(join(tmpdir(), `wut-local-files-${name}-`)); let context;
      try {
        context = await launcher.launchPersistentContext(profile, options); observed.launches++; await observeContext(context, title);
        const first = await pageIn(context); observed.seed = await initialize(first, backend); equal(observed.seed.status, 'ready', 'persistent context library opens');
        const game = await createGame(first, A); await write(first, A, 'save.bin', [0, 64, 128, 255]);
        const header = (await dump(first)).meta; await context.close(); context = undefined;
        context = await launcher.launchPersistentContext(profile, options); observed.launches++; await observeContext(context, title);
        const second = await pageIn(context); observed.reopen = await initialize(second, backend === 'auto' ? 'indexeddb' : 'auto');
        equal(observed.reopen.status, 'ready', 'new process opens committed library'); equal(observed.reopen.inspection.backend, observed.seed.inspection.backend, 'process relaunch preserves exact backend');
        equal((await dump(second)).meta, header, 'process relaunch preserves original library identity');
        equal((await second.evaluate(() => library.listGames()))[0].generation, game.generation, 'process relaunch preserves game generation');
        equal((await read(second, A, 'save.bin')).bytes, [0, 64, 128, 255], 'actual committed bytes survive browser-process restart');
        observed.status = 'passed';
      } catch (error) { observed.status = 'failed'; observed.error = String(error.stack || error); }
      finally { await context?.close(); await rm(profile, { recursive: true, force: true }); observed.assertions = assertions - before; observed.finished = new Date().toISOString(); await saveReport(); console.log(JSON.stringify({ engine: name, case: title, status: observed.status, error: observed.error })); }
    }
    engine.status = engine.cases.length > 0 && engine.cases.every(item => ['passed', 'unavailable'].includes(item.status)) && engine.pageErrors.length === 0 && engine.blockedRequests.length === 0 ? 'passed' : 'failed';
  }
  report.status = report.engines.every(engine => engine.status === 'passed') ? 'passed' : 'failed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack || error); }
finally {
  report.sourcesUnchanged = true;
  for (const source of report.sources) if (createHash('sha256').update(await readFile(join(root, source.path))).digest('hex') !== source.sha256) report.sourcesUnchanged = false;
  if (!report.sourcesUnchanged) report.status = 'failed';
  report.finished = new Date().toISOString(); report.assertions = assertions;
  await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await server.close(); console.log(JSON.stringify({ status: report.status, assertions, report: join(output, 'report.json'), engines: report.engines.map(engine => ({ name: engine.name, version: engine.version, status: engine.status, cases: engine.cases.map(item => ({ title: item.title, status: item.status, error: item.error })) })) }, null, 2));
}
if (report.status !== 'passed') process.exitCode = 1;
