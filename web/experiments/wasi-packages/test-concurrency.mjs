import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { PACKAGE_ID, TRUSTED_PACKAGES } from './catalog.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const output = resolve(process.env.WUT_PACKAGE_CAS_EVIDENCE || join(root, 'test-results-concurrency'));
await mkdir(output, { recursive: true });
const prefix = '/experiments/wasi-packages/';
const files = ['catalog.mjs', 'validation.mjs', 'store.mjs', 'session.mjs', 'worker.mjs', ...TRUSTED_PACKAGES.map(entry => 'packages/' + entry.filename)];
const allowed = new Map(files.map(file => [prefix + file, join(root, file)]));
allowed.set('/experiments/wasi-preview1/console-host.mjs', join(root, '../wasi-preview1/console-host.mjs'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sourceFiles = [...files, 'test-concurrency.mjs', '../wasi-preview1/console-host.mjs'];
const hashes = Object.fromEntries(await Promise.all(sourceFiles.map(async name => [name, hash(await readFile(join(root, name)))])));
const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  response.setHeader('X-Content-Type-Options', 'nosniff'); response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'GET') { response.writeHead(405).end(); return; }
  if (path === prefix) { response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><html><head><meta charset="utf-8"><title>Owned concurrent package fixture</title></head><body>Owned package concurrency fixture</body></html>'); return; }
  const file = allowed.get(path); if (!file) { response.writeHead(404).end(); return; }
  response.setHeader('Content-Type', file.endsWith('.mjs') ? 'text/javascript' : 'application/json'); response.end(await readFile(file));
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + server.address().port;
const report = { schema: 1, status: 'running', started: new Date().toISOString(), hashes, engines: [],
  scope: 'Two actual same-origin browser pages, separate real IndexedDB connections and overlapping package operations. Only delivery of an already completed real inspect() observation is gated. No IDB request/result/commit is mocked. IDB serializes conflicting writes; parallel CPU execution is not claimed. No production/PWA/iOS qualification.' };
let assertions = 0;
const eq = (actual, expected, label) => { assert.deepEqual(actual, expected, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
const selected = (process.env.WUT_PACKAGE_CAS_ENGINES || 'chromium,firefox,webkit').split(',');
assert.ok(selected.length && new Set(selected).size === selected.length && selected.every(name => ['chromium', 'firefox', 'webkit'].includes(name)), 'valid explicit engines');

async function prepare(page, writer) {
  await page.goto(origin + prefix);
  return page.evaluate(async writer => {
    const { OwnedPackageStore, DATABASE_NAME } = await import('./store.mjs');
    const { downloadPackage } = await import('./validation.mjs');
    const { runInstalled } = await import('./session.mjs');
    const transactions = new WeakMap(), connections = new WeakMap(), trace = [], state = { writer, pageId: crypto.randomUUID(), dropped: 0, trace, held: null, outcome: null, pending: false, phaseStart: 0 };
    const record = value => { if (trace.length < 256) trace.push({ ...value, at: performance.now() }); else state.dropped++; };
    const originalTransaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function(...args) {
      const tx = Reflect.apply(originalTransaction, this, args);
      if (this.name === DATABASE_NAME) {
        if (!connections.has(this)) connections.set(this, crypto.randomUUID());
        const id = crypto.randomUUID(); transactions.set(tx, id);
        record({ type: 'transaction-created', id, connectionId: connections.get(this), mode: tx.mode, stores: [...tx.objectStoreNames] });
        tx.addEventListener('complete', () => record({ type: 'transaction-completed', id }));
        tx.addEventListener('abort', () => record({ type: 'transaction-aborted', id, error: tx.error?.name ?? null }));
      }
      return tx;
    };
    const originalGet = IDBObjectStore.prototype.get, originalPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.get = function(...args) {
      const request = Reflect.apply(originalGet, this, args), id = transactions.get(this.transaction);
      if (id && this.name === 'active') request.addEventListener('success', () => record({ type: 'actual-active-read', id, value: request.result ? { ...request.result } : null }));
      return request;
    };
    IDBObjectStore.prototype.put = function(value, ...args) {
      const request = Reflect.apply(originalPut, this, [value, ...args]), id = transactions.get(this.transaction);
      if (id) record({ type: 'actual-put-request', id, store: this.name, packageId: value.id, version: value.version ?? null });
      return request;
    };
    const store = new OwnedPackageStore(), realInspect = store.inspect.bind(store);
    const bytes = new Map(await Promise.all(['1.0.0', '2.0.0'].map(async version => [version, await downloadPackage(version)])));
    let armed = false, release, pendingPromise;
    // The original method completes its actual readonly IDB transaction before
    // this gate holds delivery. Its returned value is never fabricated/edited.
    store.inspect = async () => {
      const value = await realInspect();
      if (armed) {
        armed = false; state.held = structuredClone(value); record({ type: 'completed-observation-held', active: { ...value.active } });
        await new Promise(resolve => { release = resolve; });
      }
      return value;
    };
    window.ownedCas = Object.assign(state, {
      async inspect() { const value = await realInspect(); const active = value.active.version ? await store.readActive() : null; return { ...value, activeSha256: active?.packageSha256 ?? null }; },
      install(version) { return store.install(bytes.get(version)); },
      note(value) { return store.writeNote(value); },
      run: async () => runInstalled(await store.readActive()).promise,
      arm() { if (armed || state.pending) throw new Error('gate-already-armed'); armed = true; state.held = null; state.outcome = null; state.phaseStart = trace.length; },
      begin(kind, version) {
        if (!armed || state.pending) throw new Error('gate-not-ready'); state.pending = true;
        record({ type: 'operation-started', kind, version: version ?? null });
        const operation = kind === 'rollback' ? store.rollback() : store.install(bytes.get(version));
        pendingPromise = operation.then(value => { state.outcome = { status: 'fulfilled', value }; }, error => { state.outcome = { status: 'rejected', error: error.message }; }).finally(() => { state.pending = false; });
      },
      release() { if (!release) throw new Error('observation-not-held'); const resolve = release; release = null; record({ type: 'observation-delivery-released' }); resolve(); },
      async settled() { await pendingPromise; return state.outcome; },
      evidence() { return { writer, pageId: state.pageId, held: state.held, outcome: state.outcome, trace: trace.slice(state.phaseStart), dropped: state.dropped }; },
    });
    return { writer, pageId: state.pageId };
  }, writer);
}
const inspect = page => page.evaluate(() => ownedCas.inspect());
const waitHeld = page => page.waitForFunction(() => !!ownedCas.held && ownedCas.pending, null, { timeout: 15000 });
const release = page => page.evaluate(() => ownedCas.release());
const evidence = page => page.evaluate(() => ownedCas.evidence());
async function settled(page) { await page.waitForFunction(() => ownedCas.outcome !== null && !ownedCas.pending, null, { timeout: 15000 }); return page.evaluate(() => ownedCas.outcome); }
function abortedStaleWriter(value, revision) {
  const ids = value.trace.filter(event => event.type === 'transaction-created' && event.mode === 'readwrite' && event.stores.includes('packages') && event.stores.includes('active')).map(event => event.id);
  eq(ids.length, 1, 'stale operation attempted one actual write transaction');
  const events = value.trace.filter(event => event.id === ids[0]);
  check(events.some(event => event.type === 'actual-active-read' && event.value?.revision === revision), 'stale writer actually read the newer committed revision inside its write transaction');
  check(events.some(event => event.type === 'transaction-aborted'), 'actual stale write transaction aborted');
  eq(events.some(event => event.type === 'transaction-completed'), false, 'stale write transaction did not commit');
  eq(events.some(event => event.type === 'actual-put-request'), false, 'stale comparison prevented package and active writes');
}
try {
  for (const [engine, launcher] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    if (!selected.includes(engine)) continue;
    const start = assertions, row = { engine, status: 'running', cases: [], pageErrors: [], offOriginRequests: [], unexpectedMethods: [] }; report.engines.push(row);
    let browser;
    try {
      const executablePath = process.env['WUT_TEST_' + engine.toUpperCase() + '_EXECUTABLE'];
      browser = await launcher.launch({ headless: true, ...(executablePath ? { executablePath } : {}) }); row.version = browser.version();
      for (const scenario of ['stale-install', 'simultaneous-install', 'stale-rollback']) {
        const context = await browser.newContext({ ignoreHTTPSErrors: false }), begin = assertions;
        const result = { scenario, status: 'running' }; row.cases.push(result);
        context.on('request', request => { if (new URL(request.url()).origin !== origin) row.offOriginRequests.push(request.url()); if (request.method() !== 'GET') row.unexpectedMethods.push(request.method()); });
        await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
        const a = await context.newPage(), b = await context.newPage(); for (const page of [a, b]) page.on('pageerror', error => row.pageErrors.push(String(error)));
        try {
          const identities = await Promise.all([prepare(a, 'A'), prepare(b, 'B')]); check(identities[0].pageId !== identities[1].pageId, 'two actual browser documents'); result.documents = identities;
          await a.evaluate(async () => { await ownedCas.install('1.0.0'); await ownedCas.note('seed app data'); });
          if (scenario === 'stale-rollback') await a.evaluate(() => ownedCas.install('2.0.0'));
          const baseline = await inspect(a); eq(await inspect(b), baseline, 'separate page connection reads the same actual initial database'); result.baseline = baseline;
          await a.evaluate(scenario => { ownedCas.arm(); ownedCas.begin(scenario === 'stale-rollback' ? 'rollback' : 'install', '1.0.0'); }, scenario); await waitHeld(a);
          let winner, failedPage = a;
          if (scenario === 'simultaneous-install') {
            await b.evaluate(() => { ownedCas.arm(); ownedCas.begin('install', '2.0.0'); }); await waitHeld(b);
            const held = await Promise.all([evidence(a), evidence(b)]);
            eq(held.map(item => item.held.active), [baseline.active, baseline.active], 'both overlapping installs hold the same already-completed real database observation');
            await Promise.all([release(a), release(b)]);
            const outcomes = await Promise.all([settled(a), settled(b)]); result.concurrentOutcomes = outcomes;
            eq(outcomes.filter(value => value.status === 'fulfilled').length, 1, 'exactly one competing activation commits');
            eq(outcomes.filter(value => value.status === 'rejected').map(value => value.error), ['package-state-conflict'], 'the stale competing activation rejects specifically');
            const winnerIndex = outcomes.findIndex(value => value.status === 'fulfilled'); failedPage = winnerIndex === 0 ? b : a;
            winner = await inspect(winnerIndex === 0 ? a : b);
            eq(winner.active.version, winnerIndex === 0 ? '1.0.0' : '2.0.0', 'active package belongs to the actual successful writer');
            eq(winner.active.revision, baseline.active.revision + 1, 'two competing requests commit only one revision');
            eq(winner.note, baseline.note, 'competing activation preserves app data');
          } else {
            const held = await evidence(a); eq(held.held.active, baseline.active, 'stale operation captured the real earlier active revision');
            await b.evaluate(async scenario => { await ownedCas.install('2.0.0'); await ownedCas.note('winner data after ' + scenario); }, scenario);
            winner = await inspect(b); eq(winner.active.version, '2.0.0', 'other connection committed actual v2 before stale delivery');
            eq(winner.active.revision, baseline.active.revision + 1, 'winner increments the real revision once');
            await release(a); eq(await settled(a), { status: 'rejected', error: 'package-state-conflict' }, 'stale install/rollback rejects after the newer actual commit');
          }
          eq(await inspect(a), winner, 'writer A observes exact winning pointer, package hash and note');
          eq(await inspect(b), winner, 'writer B observes the same committed state');
          result.writers = await Promise.all([evidence(a), evidence(b)]); result.winner = winner;
          const failedIndex = failedPage === a ? 0 : 1; abortedStaleWriter(result.writers[failedIndex], winner.active.revision);
          for (const writer of result.writers) eq(writer.dropped, 0, 'bounded actual transaction trace is complete');
          const connectionIds = result.writers.map(writer => new Set(writer.trace.filter(event => event.type === 'transaction-created').map(event => event.connectionId)));
          eq(connectionIds.map(ids => ids.size), [1, 1], 'one actual cached connection observed for each writer');
          check([...connectionIds[0]].every(id => !connectionIds[1].has(id)), 'writers use distinct actual IDB connection objects');
          const nextVersion = winner.active.version === '1.0.0' ? '2.0.0' : '1.0.0';
          await failedPage.evaluate(version => ownedCas.install(version), nextVersion);
          const recovered = await inspect(failedPage), catalog = TRUSTED_PACKAGES.find(entry => entry.version === nextVersion);
          eq([recovered.active.version, recovered.active.previousVersion, recovered.active.revision], [nextVersion, winner.active.version, winner.active.revision + 1], 'previously aborted connection can commit a fresh valid operation');
          eq(recovered.note, winner.note, 'fresh activation after conflict preserves winning app data');
          const run = await failedPage.evaluate(() => ownedCas.run()); result.recoveryRun = run;
          eq([run.status, run.version, run.stdout, run.exitCode, run.packageSha256], ['completed', nextVersion, catalog.expectedStdout, 0, catalog.packageSha256], 'actual Worker executes the newly committed installed package after conflict');
          result.recoveredWriter = await evidence(failedPage);
          const recoveryTransaction = result.recoveredWriter.trace.filter(event => event.type === 'transaction-created' && event.mode === 'readwrite' && event.stores.includes('packages') && event.stores.includes('active')).at(-1);
          check(recoveryTransaction && result.recoveredWriter.trace.some(event => event.id === recoveryTransaction.id && event.type === 'transaction-completed'), 'fresh post-conflict write actually commits');
          eq(recoveryTransaction.connectionId, [...connectionIds[failedIndex]][0], 'fresh commit uses the exact same observed connection that aborted');
          result.recovered = recovered; result.status = 'passed';
        } catch (error) { result.status = 'failed'; result.error = String(error.stack || error); result.writers = await Promise.all([evidence(a).catch(error => ({ observationError: String(error) })), evidence(b).catch(error => ({ observationError: String(error) }))]); }
        finally { await context.close(); result.assertions = assertions - begin; await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
      }
      eq(row.pageErrors, [], 'no unexpected page errors'); eq(row.offOriginRequests, [], 'no off-origin requests'); eq(row.unexpectedMethods, [], 'no data uploads');
      row.status = row.cases.every(value => value.status === 'passed') ? 'passed' : 'failed';
    } catch (error) { row.status = 'failed'; row.error = String(error.stack || error); }
    finally { await browser?.close(); row.assertions = assertions - start; }
  }
  for (const file of sourceFiles) eq(hash(await readFile(join(root, file))), hashes[file], 'source immutable during concurrency run: ' + file);
  report.status = report.engines.length > 0 && report.engines.every(row => row.status === 'passed') ? 'passed' : 'failed';
} finally {
  server.closeAllConnections(); await new Promise(done => server.close(done)); report.assertions = assertions; report.finished = new Date().toISOString(); await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ status: report.status, assertions, engines: report.engines.map(({ engine, status, cases, error }) => ({ engine, status, error, cases: cases.map(({ scenario, status, error }) => ({ scenario, status, error })) })), report: join(output, 'report.json') }, null, 2));
if (report.status !== 'passed') process.exitCode = 1;
