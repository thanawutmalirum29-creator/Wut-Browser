import { chromium, firefox } from 'playwright';
import { createServer } from 'vite';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const started = new Date().toISOString();
const output = resolve(process.env.WUT_WEB_STORAGE_EVIDENCE || join(tmpdir(), `wut-web-storage-${Date.now()}`));
await mkdir(output, { recursive: true });
const sourceSha256 = createHash('sha256').update(await readFile(join(root, 'src/model.ts'))).digest('hex');
const report = { schema: 1, started, scope: 'Real IndexedDB, two same-origin windows, disposable headless desktop contexts; owned loopback traffic only.', sourceSha256, engines: [], status: 'running' };
const harness = '<!doctype html><meta charset="utf-8"><title>Owned launcher storage test</title><h1>Owned launcher storage test</h1><script type="module">import * as model from "/src/model.ts"; window.model = model;</script>';
const server = await createServer({ root, configFile: false, logLevel: 'error', server: { host: '127.0.0.1', port: 0 }, plugins: [{
  name: 'owned-storage-harness',
  configureServer(vite) { vite.middlewares.use((req, res, next) => {
    if (req.url?.split('?')[0] !== '/__storage_test__') return next();
    res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(harness);
  }); },
}] });
await server.listen();
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
report.origin = origin;
const wait = async (fn, message) => {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) { if (await fn()) return; await new Promise(done => setTimeout(done, 30)); }
  throw new Error(`Timed out: ${message}`);
};
async function pageIn(context) {
  const page = await context.newPage(); await page.goto(origin + '/__storage_test__');
  await page.waitForFunction(() => !!window.model); return page;
}
const initialize = page => page.evaluate(async () => { window.store = model.createLauncherStore(); await store.ready; return { status: store.status, error: store.error }; });
const rows = page => page.evaluate(async () => {
  const db = await new Promise((ok, fail) => { const request = indexedDB.open(model.DATABASE_NAME); request.onsuccess = () => ok(request.result); request.onerror = () => fail(request.error); });
  try { return await new Promise((ok, fail) => { const request = db.transaction('records').objectStore('records').getAll(); request.onsuccess = () => ok({ version: db.version, records: request.result }); request.onerror = () => fail(request.error); }); }
  finally { db.close(); }
});
const putRows = (page, records) => page.evaluate(async records => {
  const db = await new Promise((ok, fail) => { const request = indexedDB.open(model.DATABASE_NAME); request.onsuccess = () => ok(request.result); request.onerror = () => fail(request.error); });
  try { await new Promise((ok, fail) => { const tx = db.transaction('records', 'readwrite'); for (const record of records) tx.objectStore('records').put(record); tx.oncomplete = ok; tx.onabort = () => fail(tx.error); }); }
  finally { db.close(); }
}, records);

try {
  for (const [name, launcher] of [['chromium', chromium], ['firefox', firefox]]) {
    const engine = { name, status: 'running', cases: [], blockedRequests: [], pageErrors: [] };
    report.engines.push(engine);
    const options = { headless: true };
    if (name === 'chromium' && process.env.WUT_TEST_CHROMIUM_EXECUTABLE) options.executablePath = process.env.WUT_TEST_CHROMIUM_EXECUTABLE;
    if (name === 'firefox' && process.env.WUT_TEST_FIREFOX_EXECUTABLE) options.executablePath = process.env.WUT_TEST_FIREFOX_EXECUTABLE;
    const browser = await launcher.launch(options); engine.version = browser.version(); engine.options = options;
    async function runCase(title, body) {
      const observed = { title, status: 'running' }; engine.cases.push(observed);
      const context = await browser.newContext();
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin === origin) return route.continue();
        engine.blockedRequests.push(url.href); return route.abort();
      });
      context.on('page', page => page.on('pageerror', error => { engine.pageErrors.push({ case: title, error: String(error) }); }));
      try { await body(context, observed); observed.status = 'passed'; }
      catch (error) { observed.status = 'failed'; observed.error = String(error.stack || error); }
      finally { await context.close(); }
    }
    try {
      await runCase('concurrent windows preserve committed cards, fields, settings and history', async (context, evidence) => {
        const a = await pageIn(context), b = await pageIn(context);
        assert.equal((await initialize(a)).status, 'ready'); assert.equal((await initialize(b)).status, 'ready');
        const [alpha, beta] = await Promise.all([
          a.evaluate(url => store.addCard({ name: 'Owned Alpha', url }), origin + '/alpha'),
          b.evaluate(url => store.addCard({ name: 'Owned Beta', url }), origin + '/beta'),
        ]);
        await wait(async () => (await a.evaluate(() => store.state.cards.length)) === 3 && (await b.evaluate(() => store.state.cards.length)) === 3, 'automatic cross-window metadata sync');
        await Promise.all([
          a.evaluate(id => store.updateCard(id, { name: 'Alpha renamed' }), alpha.id),
          b.evaluate(id => store.updateCard(id, { favorite: true }), alpha.id),
          a.evaluate(() => store.updateSettings({ lang: 'th' })),
          b.evaluate(() => store.updateSettings({ theme: 'dark' })),
        ]);
        await wait(async () => a.evaluate(id => store.state.cards.some(card => card.id === id && card.name === 'Alpha renamed' && card.favorite) && store.state.settings.lang === 'th' && store.state.settings.theme === 'dark', alpha.id), 'both independent patches and preferences synchronized');
        await Promise.all([
          a.evaluate(({ id, url }) => store.recordLaunchAttempt({ cardId: id, name: 'Alpha renamed', url }), { id: alpha.id, url: alpha.url }),
          b.evaluate(url => store.recordLaunchAttempt({ cardId: null, name: 'Typed owned address', url }), origin + '/typed'),
        ]);
        const current = await a.evaluate(() => store.exportData());
        assert.equal(current.cards.length, 3); assert.equal(current.history.length, 2);
        assert.equal(current.cards.find(card => card.id === alpha.id).favorite, true);
        assert.equal(current.cards.find(card => card.id === alpha.id).name, 'Alpha renamed');
        assert.deepEqual(current.settings, { lang: 'th', theme: 'dark', performance: 'auto' });
        assert.equal(new Set(current.cards.map(card => card.order)).size, 3);
        assert.ok(current.history.every(entry => entry.navigationObserved === false && entry.kind === 'launch-attempt'));
        await a.evaluate(id => store.updateCard(id, { pinned: true }), alpha.id);
        await b.evaluate(id => store.moveCard(id, 'up'), beta.id);
        const moved = await b.evaluate(() => store.exportData());
        assert.equal(moved.cards.filter(card => !card.pinned)[0].id, beta.id);
        assert.equal(moved.cards.find(card => card.id === alpha.id).order, current.cards.find(card => card.id === alpha.id).order);
        evidence.observed = { cardCount: current.cards.length, historyCount: current.history.length, concurrentFields: current.cards.find(card => card.id === alpha.id), settings: current.settings, pinnedOrderUnchanged: true, automaticCrossWindowSync: true };
        const before = await rows(a);
        for (const invalid of [{ ...moved, schema: 999 }, { ...moved, cards: moved.cards.map((card, index) => index ? card : { ...card, url: 'javascript:alert(1)' }) }]) {
          const result = await a.evaluate(async data => { try { await store.importData(data); return { accepted: true }; } catch (error) { return { accepted: false, code: error.code, status: store.status }; } }, invalid);
          assert.equal(result.accepted, false); assert.equal(result.status, 'ready'); assert.deepEqual(await rows(a), before);
        }
        evidence.invalidImportsPreservedExactRows = true;
      });
      await runCase('future row schema preserves every record and blocks later writes', async (context, evidence) => {
        const page = await pageIn(context); assert.equal((await initialize(page)).status, 'ready');
        await putRows(page, [{ key: 'future-owned-marker', schema: 2, kind: 'future-kind', value: { exact: 'retain this row' } }]);
        const before = await rows(page);
        const result = await page.evaluate(async () => {
          try { await store.refresh(); } catch {}
          let rejected = false; try { await store.updateSettings({ lang: 'th' }); } catch { rejected = true; }
          return { status: store.status, error: store.error, rejected };
        });
        assert.equal(result.status, 'blocked'); assert.equal(result.error.code, 'future-schema'); assert.equal(result.rejected, true); assert.deepEqual(await rows(page), before);
        evidence.observed = result; evidence.exactRowsPreserved = true;
      });
      await runCase('malformed saved URL preserves every record and blocks later writes', async (context, evidence) => {
        const page = await pageIn(context); assert.equal((await initialize(page)).status, 'ready');
        const initial = await rows(page); const original = initial.records.find(row => row.kind === 'card');
        await putRows(page, [{ ...original, value: { ...original.value, url: 'javascript:alert(1)' } }]);
        const before = await rows(page);
        const result = await page.evaluate(async () => {
          try { await store.refresh(); } catch {}
          let rejected = false; try { await store.addCard({ name: 'Replacement', url: location.origin }); } catch { rejected = true; }
          return { status: store.status, error: store.error, rejected };
        });
        assert.equal(result.status, 'blocked'); assert.equal(result.error.code, 'corrupt'); assert.equal(result.rejected, true); assert.deepEqual(await rows(page), before);
        evidence.observed = result; evidence.exactRowsPreserved = true;
      });
      await runCase('future database version remains intact when old launcher opens', async (context, evidence) => {
        const page = await pageIn(context);
        await page.evaluate(async () => { await new Promise((ok, fail) => {
          const request = indexedDB.open(model.DATABASE_NAME, 2);
          request.onupgradeneeded = () => request.result.createObjectStore('records', { keyPath: 'key' }).put({ key: 'future', schema: 2, kind: 'future', value: 'exact future data' });
          request.onsuccess = () => { request.result.close(); ok(); }; request.onerror = () => fail(request.error);
        }); });
        const before = await rows(page), result = await initialize(page);
        assert.equal(result.status, 'blocked'); assert.equal(result.error.code, 'future-schema'); assert.deepEqual(await rows(page), before);
        evidence.observed = result; evidence.databaseVersion = before.version; evidence.exactRowsPreserved = true;
      });
      await runCase('a pending commit cannot erase another window\'s database-version blocker', async (context, evidence) => {
        const a = await pageIn(context), b = await pageIn(context); assert.equal((await initialize(a)).status, 'ready');
        await a.evaluate(async () => {
          const db = await new Promise((ok, fail) => { const request = indexedDB.open(model.DATABASE_NAME, 1); request.onsuccess = () => ok(request.result); request.onerror = () => fail(request.error); });
          window.holdStorageLock = true;
          const tx = db.transaction('records', 'readwrite'), records = tx.objectStore('records');
          const keepActive = () => { const request = records.get('meta'); request.onsuccess = () => { if (holdStorageLock) keepActive(); }; }; keepActive();
          db.onversionchange = () => db.close();
          window.releaseStorageLock = () => { holdStorageLock = false; db.close(); };
          window.pendingWrite = store.addCard({ name: 'Commit before upgrade', url: location.origin + '/queued' });
        });
        await b.evaluate(() => { window.upgrade = new Promise((ok, fail) => {
          const request = indexedDB.open(model.DATABASE_NAME, 2);
          request.onupgradeneeded = () => request.transaction.objectStore('records').put({ key: 'future-version-marker', schema: 2, kind: 'future', value: 'preserve after upgrade' });
          request.onsuccess = () => { request.result.close(); ok(); }; request.onerror = () => fail(request.error);
        }); });
        await wait(() => a.evaluate(() => store.status === 'blocked' && store.error?.code === 'future-schema'), 'live versionchange marks old store blocked');
        evidence.beforeCommit = await a.evaluate(() => ({ status: store.status, error: store.error }));
        await a.evaluate(() => { releaseStorageLock(); });
        await Promise.all([a.evaluate(() => pendingWrite), b.evaluate(() => upgrade)]);
        evidence.afterCommit = await a.evaluate(() => ({ status: store.status, error: store.error }));
        evidence.saved = await rows(b);
        assert.equal(evidence.saved.version, 2); assert.ok(evidence.saved.records.some(row => row.value?.name === 'Commit before upgrade'));
        assert.equal(evidence.afterCommit.status, 'blocked', 'a prior commit must not advertise an upgraded, closed database as writable');
        assert.equal(evidence.afterCommit.error?.code, 'future-schema');
      });
      await runCase('a late initial read cannot erase another window\'s database-version blocker', async (context, evidence) => {
        const a = await pageIn(context), b = await pageIn(context); assert.equal((await initialize(a)).status, 'ready');
        await a.evaluate(async () => {
          store.close();
          const db = await new Promise((ok, fail) => { const request = indexedDB.open(model.DATABASE_NAME, 1); request.onsuccess = () => ok(request.result); request.onerror = () => fail(request.error); });
          window.holdStorageLock = true;
          const tx = db.transaction('records', 'readwrite'), records = tx.objectStore('records');
          const keepActive = () => { const request = records.get('meta'); request.onsuccess = () => { if (holdStorageLock) keepActive(); }; }; keepActive();
          db.onversionchange = () => db.close();
          window.releaseStorageLock = () => { holdStorageLock = false; db.close(); };
          window.store = model.createLauncherStore();
        });
        await b.evaluate(() => { window.upgrade = new Promise((ok, fail) => {
          const request = indexedDB.open(model.DATABASE_NAME, 2);
          request.onupgradeneeded = () => request.transaction.objectStore('records').put({ key: 'future-version-marker', schema: 2, kind: 'future', value: 'preserve after initial read' });
          request.onsuccess = () => { request.result.close(); ok(); }; request.onerror = () => fail(request.error);
        }); });
        await wait(() => a.evaluate(() => store.status === 'blocked' && store.error?.code === 'future-schema'), 'versionchange blocks the initializing store');
        evidence.beforeRead = await a.evaluate(() => ({ status: store.status, error: store.error }));
        await a.evaluate(() => { releaseStorageLock(); });
        await Promise.all([a.evaluate(() => store.ready), b.evaluate(() => upgrade)]);
        evidence.afterRead = await a.evaluate(() => ({ status: store.status, error: store.error }));
        evidence.saved = await rows(b);
        assert.equal(evidence.saved.version, 2); assert.ok(evidence.saved.records.some(row => row.value === 'preserve after initial read'));
        assert.equal(evidence.afterRead.status, 'blocked'); assert.equal(evidence.afterRead.error?.code, 'future-schema');
      });
      await runCase('game identities survive reload, cloning and a large import', async (context, evidence) => {
        const page = await pageIn(context);
        assert.equal((await initialize(page)).status, 'ready');
        const result = await page.evaluate(async () => {
          const first = await store.addCard({name:'Orbit', icon:'🪐', group:'Owned', url:location.origin + '/orbit'});
          for (let count = 1; count < 8; count++) await store.cloneCard(first.id);
          const backup = await store.exportData();
          const next = 1 + Math.max(...backup.cards.map(c => c.order));
          for (let order = next; order < next + 505; order++) {
            backup.cards.push({...first, id: crypto.randomUUID(), gameId:first.id, order});
          }
          await store.importData(backup);
          store.close();
          window.store = model.createLauncherStore();
          await store.ready;
          const family = store.state.cards.filter(card => (card.gameId ?? card.id) === first.id);
          return { unique: new Set(family.map(card => card.id)).size,
            labels: family.every(card => card.group === 'Owned' && card.icon === '🪐') };
        });
        evidence.cloneRestore = result;
        assert.deepEqual(result, {unique:513, labels:true});
      });
      await runCase('closing a committed store from its observer still settles the mutation', async (context, evidence) => {
        const page = await pageIn(context); assert.equal((await initialize(page)).status, 'ready');
        const result = await page.evaluate(async () => {
          store.subscribe(() => { if (store.state.cards.some(card => card.name === 'Close after commit')) store.close(); });
          const pending = store.addCard({ name: 'Close after commit', url: location.origin + '/close' });
          return Promise.race([
            pending.then(card => ({ settlement: 'resolved', id: card.id }), error => ({ settlement: 'rejected', error: String(error) })),
            new Promise(done => setTimeout(() => done({ settlement: 'timeout' }), 1000)),
          ]);
        });
        const saved = await rows(page); evidence.observed = result;
        evidence.committedRowPresent = saved.records.some(row => row.kind === 'card' && row.value.name === 'Close after commit');
        assert.equal(evidence.committedRowPresent, true, 'the successful IndexedDB commit remains durable');
        assert.equal(result.settlement, 'resolved', 'close from a commit observer must not leave a committed mutation unresolved');
      });
      engine.status = engine.cases.every(item => item.status === 'passed') && engine.blockedRequests.length === 0 && engine.pageErrors.length === 0 ? 'passed' : 'failed';
    } finally { await browser.close(); }
  }
  const finalSource = createHash('sha256').update(await readFile(join(root, 'src/model.ts'))).digest('hex');
  report.sourceUnchanged = finalSource === sourceSha256;
  report.status = report.engines.every(engine => engine.status === 'passed') && report.sourceUnchanged ? 'passed' : 'failed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack || error); }
finally {
  await server.close(); report.finished = new Date().toISOString();
  await writeFile(join(output, 'storage-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, sourceUnchanged: report.sourceUnchanged, engines: report.engines.map(engine => ({ name: engine.name, version: engine.version, status: engine.status, cases: engine.cases.map(item => ({ title: item.title, status: item.status, error: item.error })) })), report: join(output, 'storage-report.json') }, null, 2));
  if (report.status !== 'passed') process.exitCode = 1;
}
