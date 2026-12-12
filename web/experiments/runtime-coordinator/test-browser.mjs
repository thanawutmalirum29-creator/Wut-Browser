import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { PACKAGE_ID, TRUSTED_PACKAGES } from '../wasi-packages/catalog.mjs';

const root = dirname(fileURLToPath(import.meta.url)), prefix = '/experiments/runtime-coordinator/';
const out = resolve(process.env.WUT_COORDINATOR_EVIDENCE || join(root, 'test-results-browser'));
await mkdir(out, { recursive: true });
const source = ['index.html', 'style.css', 'main.mjs', 'coordinator.mjs', 'wasi-adapter.mjs', 'wasi-worker.mjs', 'test-browser.mjs',
  '../wasi-packages/catalog.mjs', '../wasi-packages/store.mjs', '../wasi-packages/validation.mjs', '../wasi-preview1/console-host.mjs',
  ...TRUSTED_PACKAGES.map(entry => '../wasi-packages/packages/' + entry.filename)];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const hashes = Object.fromEntries(await Promise.all(source.map(async name => [name, hash(await readFile(join(root, name)))])));
const allowed = new Map(source.filter(name => name !== 'test-browser.mjs').map(name => [new URL(name, 'http://localhost' + prefix).pathname, join(root, name)]));
allowed.set(prefix, join(root, 'index.html'));
const workerPath = prefix + 'wasi-worker.mjs';
let holdNextWorkers = 0, crashNextWorkers = 0, held = [], serverEvents = [];
const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname, file = allowed.get(path);
  if (request.method !== 'GET' || !file) { response.writeHead(404).end(); return; }
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  response.setHeader('X-Content-Type-Options', 'nosniff'); response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', file.endsWith('.mjs') ? 'text/javascript' : file.endsWith('.json') ? 'application/json' : file.endsWith('.css') ? 'text/css' : 'text/html');
  if (path === workerPath && crashNextWorkers) {
    crashNextWorkers--; serverEvents.push({ type: 'actual-worker-script-crash', at: Date.now() });
    response.end("throw new Error('owned-coordinator-test-crash');\n"); return;
  }
  const bytes = await readFile(file);
  if (path === workerPath && holdNextWorkers) {
    holdNextWorkers--; held.push({ response, bytes, released: false }); serverEvents.push({ type: 'actual-worker-response-held', index: held.length - 1, at: Date.now() }); return;
  }
  response.end(bytes);
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + server.address().port, url = origin + prefix;
let assertions = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
const waitServer = async predicate => {
  const deadline = Date.now() + 15000;
  while (!predicate()) { if (Date.now() > deadline) throw new Error('owned-server-observation-deadline'); await new Promise(done => setTimeout(done, 10)); }
};
const releaseHeld = () => { for (let index = 0; index < held.length; index++) if (!held[index].released) { const item = held[index]; item.released = true; serverEvents.push({ type: 'held-response-released', index, alreadyDestroyed: item.response.destroyed, at: Date.now() }); item.response.end(item.bytes); } };
const report = { schema: 1, status: 'running', started: new Date().toISOString(), hashes, catalog: TRUSTED_PACKAGES, engines: [],
  scope: 'Experimental bounded preparation coordinator with actual native Workers, pinned installed WASM and actual IDB. Server response holds, one owned script crash and actual-result delivery gates are explicitly test fixtures. Not continuous games, performance/RAM, OS priority, process isolation, physical iOS, PWA/offline or persisted-instance qualification.' };
const inspect = page => page.evaluate(async () => { const { OwnedPackageStore } = await import('../wasi-packages/store.mjs'); const store = new OwnedPackageStore(); try { return await store.inspect(); } finally { await store.close(); } });
const receipt = (value, catalog, label) => {
  eq(value.status, 'completed', label + ': actual command completed');
  eq([value.packageId, value.version, value.packageSha256, value.moduleSha256], [PACKAGE_ID, catalog.version, catalog.packageSha256, catalog.moduleSha256], label + ': exact owned program identities');
  eq([value.stdout, value.stderr, value.exitCode, value.outputBytes], [catalog.expectedStdout, '', 0, Buffer.byteLength(catalog.expectedStdout)], label + ': actual stdout and exit');
  eq([value.linearMemoryBytes, value.granted, value.filesystem, value.network], [65536, ['stdout', 'stderr', 'exit'], false, false], label + ': bounded guest capabilities');
  check(/^[0-9a-f-]{36}$/.test(value.workerId) && value.workerId !== value.id, label + ': actual unique Worker receipt');
};
const probe = page => page.evaluate(() => ({ workers: window.__probe.workers.map(({ heldResult, worker, ...value }) => value), heldResults: window.__probe.held.length, transportErrors: window.__probe.transportErrors }));
const snapshot = page => page.evaluate(() => window.__coordinator.snapshot());
const settled = page => page.waitForFunction(() => { const value = window.__coordinator.snapshot(); return value.preparing === 0 && value.queued === 0 && value.running === 0 && value.instances.every(instance => ['STOPPED', 'FAILED', 'CREATED'].includes(instance.state)); }, null, { timeout: 15000 });
const reset = async (page, options = {}) => {
  holdNextWorkers = 0; crashNextWorkers = 0; releaseHeld(); held = [];
  return page.evaluate(async options => {
    window.__coordinator?.dispose(); await window.__adapter?.close();
    const { RuntimeCoordinator } = await import('./coordinator.mjs'), { OwnedWasiAdapter } = await import('./wasi-adapter.mjs');
    window.__adapter = new OwnedWasiAdapter(); window.__coordinator = new RuntimeCoordinator({ adapter: window.__adapter, ...options });
    window.__probe.holdResults = false; window.__probe.releaseResults(); window.__probe.workers.length = 0; window.__probe.corruptNextPrepare = false; window.__probe.transportErrors.length = 0;
    window.__ids = []; return window.__coordinator.snapshot();
  }, options);
};
const create = (page, count, queued, version = '1.0.0') => page.evaluate(({ count, queued, version, packageId }) => {
  const ids = Array.from({ length: count }, () => window.__coordinator.create({ packageId, version })); window.__ids = ids;
  ids.slice(0, queued).forEach(id => window.__coordinator.enqueue(id)); return ids;
}, { count, queued, version, packageId: PACKAGE_ID });

// Observe the original native timer instead of treating privacy-coarsened
// performance.now() readings as an exact lower bound on its internal clock.
// No delay, clock, callback argument, receiver or returned native ID is changed.
const startTimerWitness = page => page.evaluate(() => {
  const originalSet = window.setTimeout, originalClear = window.clearTimeout, originalTerminate = Worker.prototype.terminate;
  const events = [], requests = [], byId = new Map(); let sequence = 0, lastState = 0, activeRequest = null, overflow = 0;
  const record = value => { const event = { sequence: ++sequence, atMs: performance.now(), activeRequest, ...value }; if (events.length < 128) events.push(event); else overflow++; return event; };
  const unsubscribe = window.__coordinator.subscribe(snapshot => {
    for (const event of snapshot.events) if (event.sequence > lastState) { lastState = event.sequence; record({ kind: 'state', instanceId: event.id, generation: event.generation, state: event.state, reason: event.reason, coordinatorSequence: event.sequence }); }
  });
  window.setTimeout = function(handler, delay, ...args) {
    if (delay !== 2000 || typeof handler !== 'function') return Reflect.apply(originalSet, this, [handler, delay, ...args]);
    const preparing = window.__coordinator.snapshot().instances.filter(value => value.state === 'PREPARING');
    const request = { request: requests.length + 1, instanceId: preparing[0]?.id, generation: preparing[0]?.generation, preparingCount: preparing.length, requestedMs: delay, argumentCount: args.length, nativeId: null };
    requests.push(request); record({ kind: 'request', ...request });
    const nativeId = Reflect.apply(originalSet, this, [function(...callbackArgs) {
      const previous = activeRequest; activeRequest = request.request;
      record({ kind: 'callback-enter', request: request.request, nativeId: request.nativeId, instanceId: request.instanceId, generation: request.generation, thisIsWindow: this === window, argumentCount: callbackArgs.length, state: window.__coordinator.get(request.instanceId).state });
      try { return Reflect.apply(handler, this, callbackArgs); }
      finally { record({ kind: 'callback-exit', request: request.request, nativeId: request.nativeId }); activeRequest = previous; }
    }, delay, ...args]);
    request.nativeId = nativeId; byId.set(nativeId, request); record({ kind: 'return', request: request.request, nativeId }); return nativeId;
  };
  window.clearTimeout = function(...args) {
    const result = Reflect.apply(originalClear, this, args), request = byId.get(args[0]);
    if (request) record({ kind: 'clear-return', request: request.request, nativeId: request.nativeId }); return result;
  };
  Worker.prototype.terminate = function(...args) {
    const before = window.__probe.workers.map(value => value.terminateCalls), result = Reflect.apply(originalTerminate, this, args);
    for (const [index, worker] of window.__probe.workers.entries()) if (worker.terminateCalls !== before[index]) record({ kind: 'terminate-return', number: worker.number, terminateCalls: worker.terminateCalls });
    return result;
  };
  window.__timerWitness = {
    read: () => ({ requests: requests.map(value => ({ ...value })), events: events.map(value => ({ ...value })), overflow }),
    stop() { unsubscribe(); window.setTimeout = originalSet; window.clearTimeout = originalClear; Worker.prototype.terminate = originalTerminate; },
  };
});
const validateTimerWitness = (witness, snapshot) => {
  assert.equal(witness.overflow, 0, 'bounded passive witness did not overflow');
  assert.deepEqual(witness.requests.map(({ instanceId, generation, preparingCount, requestedMs, argumentCount }) => ({ instanceId, generation, preparingCount, requestedMs, argumentCount })), snapshot.instances.map(value => ({ instanceId: value.id, generation: value.generation, preparingCount: 1, requestedMs: 2000, argumentCount: 0 })), 'each exact preparation generation requested the native 2000 ms timer');
  assert(witness.requests.every(value => Number.isSafeInteger(value.nativeId) && value.nativeId > 0));
  assert.deepEqual(witness.requests.map(value => value.request), [1, 2], 'exact two preparation requests; a browser may reuse an already cleared native ID');
  assert.deepEqual(witness.events.map(value => value.sequence), witness.events.map((_, index) => index + 1));
  const one = predicate => { const values = witness.events.filter(predicate); assert.equal(values.length, 1, 'one exact passive event'); return values[0]; };
  const first = witness.requests[0], successor = witness.requests[1];
  for (const request of witness.requests) {
    const prepared = one(value => value.kind === 'state' && value.instanceId === request.instanceId && value.state === 'PREPARING');
    const scheduled = one(value => value.kind === 'request' && value.request === request.request), returned = one(value => value.kind === 'return' && value.request === request.request);
    const cleared = one(value => value.kind === 'clear-return' && value.request === request.request);
    assert(prepared.sequence < scheduled.sequence && scheduled.sequence < returned.sequence && returned.sequence < cleared.sequence);
    assert.deepEqual([returned.nativeId, cleared.nativeId], [request.nativeId, request.nativeId], 'original native ID returned and later cleared');
  }
  const entered = one(value => value.kind === 'callback-enter' && value.request === first.request), exited = one(value => value.kind === 'callback-exit' && value.request === first.request);
  assert.deepEqual([entered.nativeId, entered.instanceId, entered.generation, entered.thisIsWindow, entered.argumentCount, entered.state], [first.nativeId, first.instanceId, first.generation, true, 0, 'PREPARING']);
  assert(one(value => value.kind === 'return' && value.request === first.request).sequence < entered.sequence, 'only the later native callback invokes the original handler');
  const terminated = one(value => value.kind === 'terminate-return' && value.number === 1), failed = one(value => value.kind === 'state' && value.instanceId === first.instanceId && value.state === 'FAILED');
  assert.deepEqual([terminated.activeRequest, terminated.terminateCalls, failed.reason], [first.request, 1, 'preparation-deadline-exceeded']);
  assert(entered.sequence < terminated.sequence && terminated.sequence < exited.sequence && exited.sequence < failed.sequence, 'real native callback aborts and terminates the held Worker before its failed transition');
  assert.equal(witness.events.filter(value => value.kind.startsWith('callback-') && value.request === successor.request).length, 0, 'successful successor never runs its cancelled deadline callback');
  const next = one(value => value.kind === 'request' && value.request === successor.request), running = one(value => value.kind === 'state' && value.instanceId === successor.instanceId && value.state === 'RUNNING_VISIBLE'), cleared = one(value => value.kind === 'clear-return' && value.request === successor.request);
  assert(failed.sequence < next.sequence && running.sequence < cleared.sequence, 'slot returns after failure and successor clears its timer after actual start');
};

try {
  for (const [engine, launcher] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    if (process.env.WUT_COORDINATOR_ENGINES && !process.env.WUT_COORDINATOR_ENGINES.split(',').includes(engine)) continue;
    const before = assertions, entry = { engine, status: 'running', cases: [], pageErrors: [], offOriginRequests: [], unexpectedMethods: [], actualWorkerEvents: 0 };
    report.engines.push(entry); serverEvents = []; let browser, context, page;
    try {
      const executablePath = process.env['WUT_TEST_' + engine.toUpperCase() + '_EXECUTABLE'];
      browser = await launcher.launch({ headless: true, ...(executablePath ? { executablePath } : {}) }); entry.version = browser.version();
      context = await browser.newContext({ ignoreHTTPSErrors: false, viewport: { width: 1100, height: 900 } });
      context.on('request', request => { if (new URL(request.url()).origin !== origin) entry.offOriginRequests.push(request.url()); if (request.method() !== 'GET') entry.unexpectedMethods.push({ url: request.url(), method: request.method() }); });
      await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      // Original native Worker constructor/methods execute. Only observations and
      // an explicit delivery gate for ALREADY RECEIVED trusted result events are added.
      await context.addInitScript(() => {
        const NativeWorker = window.Worker, nativeTerminate = NativeWorker.prototype.terminate, nativePost = NativeWorker.prototype.postMessage, byWorker = new WeakMap();
        const probe = window.__probe = { workers: [], held: [], holdResults: false, corruptNextPrepare: false, transportErrors: [], releaseResults() { const items = this.held.splice(0); for (const { worker, event } of items) worker.onmessage?.call(worker, event); } };
        window.Worker = new Proxy(NativeWorker, { construct(target, args) {
          const worker = Reflect.construct(target, args), record = { number: probe.workers.length + 1, url: String(args[0]), name: args[1]?.name ?? '', createdAt: performance.now(), terminateCalls: 0, sent: [], received: [], errors: [] };
          byWorker.set(worker, record); probe.workers.push(record);
          worker.addEventListener('error', event => record.errors.push({ message: event.message, isTrusted: event.isTrusted, at: performance.now() }));
          worker.addEventListener('message', event => {
            const data = event.data; record.received.push({ type: data?.type, id: data?.id, workerId: data?.workerId, status: data?.status, stdout: data?.stdout, isTrusted: event.isTrusted, at: performance.now() });
            if (probe.holdResults && data?.type === 'result' && data.status === 'completed') { event.stopImmediatePropagation(); probe.held.push({ worker, event }); }
          }); return worker;
        } });
        NativeWorker.prototype.terminate = function(...args) { const record = byWorker.get(this); if (record) { record.terminateCalls++; record.terminatedAt = performance.now(); } return Reflect.apply(nativeTerminate, this, args); };
        NativeWorker.prototype.postMessage = function(data, ...args) {
          const record = byWorker.get(this); if (record) record.sent.push({ type: data?.type, id: data?.id, at: performance.now() });
          if (probe.corruptNextPrepare && data?.type === 'prepare') {
            probe.corruptNextPrepare = false;
            // Test-only input injection. The ORIGINAL native method rejects a
            // function field with a real DataCloneError. Normal owned bytes do
            // not include this field; no exception or Worker result is fabricated.
            try { return Reflect.apply(nativePost, this, [{ ...data, testOnlyNonCloneable() {} }, ...args]); }
            catch (error) { probe.transportErrors.push({ name: error.name, message: error.message, nativeDOMException: error instanceof DOMException, at: performance.now() }); throw error; }
          }
          return Reflect.apply(nativePost, this, [data, ...args]);
        };
      });
      page = await context.newPage(); page.on('pageerror', error => entry.pageErrors.push(String(error))); page.on('worker', () => entry.actualWorkerEvents++);
      await page.goto(url); await page.waitForFunction(() => !document.querySelector('#install-v1').disabled);
      eq(await page.locator('html').getAttribute('lang'), 'th', 'actual Thai default');
      check((await page.locator('h1').textContent()).includes('คิวคำสั่ง'), 'actual Thai title');
      eq(await page.locator('#queue').isDisabled(), true, 'no command before actual installation');
      await page.locator('#language').selectOption('en'); eq(await page.locator('h1').textContent(), 'Local runtime command queue', 'actual English UI');
      for (const [index, version] of ['1.0.0', '2.0.0'].entries()) {
        await page.locator('#install-v' + (index + 1)).click();
        await page.waitForFunction(version => document.querySelector('#active-version').textContent === version && !document.querySelector('#install-v1').disabled, version);
        await page.locator('#queue').click();
        await page.waitForFunction(count => document.querySelectorAll('.instance[data-state="STOPPED"]').length === count, index + 1);
        const row = page.locator('.instance').nth(index), value = JSON.parse(await row.locator('.receipt').textContent());
        receipt(value.result, TRUSTED_PACKAGES[index], 'actual UI v' + (index + 1));
        eq(await row.locator('.stdout').textContent(), TRUSTED_PACKAGES[index].expectedStdout, 'UI displays exact actual stdout');
        eq(value.worker.workerId, value.result.workerId, 'UI result remains associated with actual started Worker');
        await row.locator('[data-action="hide"]').click(); eq(await row.locator('.instance-view').isVisible(), false, 'view hide is actual local geometry');
        await row.locator('[data-action="show"]').click(); eq(await row.locator('.instance-view').isVisible(), true, 'view can return without rerunning command');
      }
      const uiEvents = JSON.parse(await page.locator('#events').textContent());
      eq(uiEvents.filter(event => event.state === 'RUNNING_VISIBLE').length, 2, 'both UI runs required actual started acknowledgements');
      entry.ui = { events: uiEvents, workers: (await probe(page)).workers };
      eq(entry.ui.workers.map(value => value.terminateCalls), [1, 1], 'both completed UI Workers terminated exactly once');
      await page.screenshot({ path: join(out, engine + '-ui.png'), fullPage: true });
      await page.locator('.instance').first().locator('[data-action="forget"]').click(); eq(await page.locator('.instance').count(), 1, 'explicit row removal works');
      await page.locator('#install-v1').click(); await page.waitForFunction(() => document.querySelector('#active-version').textContent === '1.0.0' && !document.querySelector('#install-v1').disabled);
      const note = 'Coordinator-owned note — เก็บไว้';
      await page.evaluate(async note => { const { OwnedPackageStore } = await import('../wasi-packages/store.mjs'); const store = new OwnedPackageStore(); try { await store.writeNote(note); } finally { await store.close(); } }, note);
      const storedBefore = await inspect(page);

      await reset(page, { maxPreparing: 2, maxQueued: 2, maxInstances: 5 });
      entry.bounds = await page.evaluate(() => {
        const errors = []; for (const spec of [{ packageId: 'roblox', version: '1.0.0' }, { packageId: 'wut.owned.hello', version: '3.0.0' }, { packageId: 'wut.owned.hello', version: '1.0.0', url: 'elsewhere' }]) {
          try { window.__coordinator.create(spec); } catch (error) { errors.push(error.message); }
        } return { errors, snapshot: window.__coordinator.snapshot() };
      });
      eq(entry.bounds.errors, Array(3).fill('unsupported-runtime-spec'), 'unknown runtimes/versions/URLs rejected before admission');
      eq(entry.bounds.snapshot.instances.length, 0, 'rejected specs create no rows'); eq((await probe(page)).workers.length, 0, 'rejected specs create no native Workers');
      holdNextWorkers = 3;
      const boundedIds = await create(page, 5, 2);
      await waitServer(() => held.length === 2);
      await page.waitForFunction(() => window.__coordinator.snapshot().preparing === 2);
      const boundary = await page.evaluate(() => {
        const c = window.__coordinator, ids = window.__ids, errors = [];
        c.enqueue(ids[2]); c.enqueue(ids[3]);
        try { c.enqueue(ids[4]); } catch (error) { errors.push(error.message); }
        try { c.create({ packageId: 'wut.owned.hello', version: '1.0.0' }); } catch (error) { errors.push(error.message); }
        return { errors, snapshot: c.snapshot() };
      });
      eq(boundary.errors, ['preparation-queue-full', 'instance-list-full'], 'queue/row bounds reject explicitly');
      eq(boundary.snapshot.instances.map(value => value.state), ['PREPARING', 'PREPARING', 'QUEUED', 'QUEUED', 'CREATED'], 'bounded actual states preserve existing requests');
      eq([boundary.snapshot.preparing, boundary.snapshot.queued], [2, 2], 'two active preparations and two waiting requests');
      eq((await probe(page)).workers.length, 2, 'queued requests have not constructed extra Workers');
      await page.evaluate(() => { window.__coordinator.close(window.__ids[2]); window.__coordinator.enqueue(window.__ids[4]); });
      eq((await snapshot(page)).instances[2].state, 'STOPPED', 'explicit queued cancellation is terminal');
      eq((await probe(page)).workers.length, 2, 'queued cancellation does not create a Worker');
      await page.evaluate(() => window.__coordinator.close(window.__ids[0]));
      await waitServer(() => held.length === 3);
      const middle = await snapshot(page), nativeMiddle = await probe(page);
      eq(middle.instances.map(value => value.state), ['STOPPED', 'PREPARING', 'STOPPED', 'PREPARING', 'QUEUED'], 'closing one preparation advances exactly the next queued request');
      eq([middle.preparing, middle.queued], [2, 1], 'cancelled preparation returns its slot');
      eq(nativeMiddle.workers.map(value => value.terminateCalls).reduce((a, b) => a + b, 0), 1, 'exactly one native Worker terminated by that close');
      holdNextWorkers = 0; releaseHeld(); await settled(page);
      const bounded = await snapshot(page), boundedWorkers = await probe(page);
      eq(bounded.instances.map(value => value.state), Array(5).fill('STOPPED'), 'all bounded requests reach honest terminal states');
      eq([bounded.instances[0].reason, bounded.instances[2].reason], ['explicit-user-close', 'explicit-user-close'], 'cancelled requests remain closed after late source responses');
      eq([bounded.instances[0].result, bounded.instances[2].result], [null, null], 'closed requests do not accept late results');
      eq(bounded.events.filter(value => value.id === boundedIds[2]).map(value => value.state), ['CREATED', 'QUEUED', 'STOPPED'], 'closed queued request never prepared or ran');
      for (const index of [1, 3, 4]) receipt(bounded.instances[index].result, TRUSTED_PACKAGES[0], 'bounded surviving request ' + index);
      eq(new Set([1, 3, 4].map(index => bounded.instances[index].worker.workerId)).size, 3, 'surviving commands each used an independent real Worker identity');
      eq([bounded.preparing, bounded.queued, bounded.running], [0, 0, 0], 'no leaked preparation slot after cancellation');
      eq(boundedWorkers.workers.length, 4, 'one cancelled and three executed Workers; queued cancellation created none');
      eq(boundedWorkers.workers.map(value => value.terminateCalls), [1, 1, 1, 1], 'every bounded-case Worker terminated exactly once');
      entry.cases.push({ name: 'bounded-queue-and-close', boundary, middle, final: bounded, native: boundedWorkers });

      // Actual adapter returns only after a native Worker validated and prepared.
      // Delay that REAL handle delivery, then close its generation before delivery.
      await reset(page, { maxPreparing: 1, maxQueued: 2 });
      await page.evaluate(async () => {
        const { RuntimeCoordinator } = await import('./coordinator.mjs'); window.__coordinator.dispose();
        let release, ordinal = 0; const gate = new Promise(done => { release = done; }); window.__late = { ready: false, delivered: false, release };
        const adapter = window.__adapter;
        window.__coordinator = new RuntimeCoordinator({ maxPreparing: 1, maxQueued: 2, adapter: { id: adapter.id, normalizeSpec: value => adapter.normalizeSpec(value), async prepare(spec, options) {
          const current = ordinal++, handle = await adapter.prepare(spec, options);
          if (current === 0) { window.__late.ready = true; await gate; window.__late.delivered = true; } return handle;
        } } });
      });
      await create(page, 2, 2); await page.waitForFunction(() => window.__late.ready);
      const preparedNative = await probe(page); eq(preparedNative.workers.length, 1, 'late-handle case has exactly one actual prepared Worker');
      eq(preparedNative.workers[0].received.map(value => value.type), ['prepared'], 'real Worker has prepared without executing before start');
      await page.evaluate(() => window.__coordinator.close(window.__ids[0])); await settled(page);
      let lateSnapshot = await snapshot(page); eq(lateSnapshot.instances[0].state, 'STOPPED', 'old generation closed while actual handle delivery was held');
      receipt(lateSnapshot.instances[1].result, TRUSTED_PACKAGES[0], 'sibling before stale handle delivery');
      await page.evaluate(async () => { window.__late.release(); await Promise.resolve(); await Promise.resolve(); });
      await page.waitForFunction(() => window.__late.delivered);
      lateSnapshot = await snapshot(page); const lateNative = await probe(page);
      eq(lateSnapshot.instances[0].reason, 'explicit-user-close', 'stale prepared handle cannot resurrect closed generation');
      eq(lateSnapshot.instances[0].worker, null, 'stale generation has no false started receipt');
      eq(lateNative.workers[0].sent.map(value => value.type), ['prepare'], 'late prepared Worker was never sent start');
      eq(lateNative.workers.map(value => value.terminateCalls), [1, 1], 'late handle close and abort cannot terminate a Worker twice');
      entry.cases.push({ name: 'late-real-prepared-handle', final: lateSnapshot, native: lateNative });

      await reset(page, { maxPreparing: 1, maxQueued: 2 }); crashNextWorkers = 1; await create(page, 2, 2); await settled(page);
      const crashed = await snapshot(page), crashNative = await probe(page);
      eq(crashed.instances[0].state, 'FAILED', 'actual Worker script exception becomes FAILED');
      eq(crashed.instances[0].error, 'owned-worker-crashed-or-blocked', 'actual native error reaches bounded failure code');
      eq(crashed.instances[0].attempt, 1, 'no automatic retry after Worker crash');
      check(crashNative.workers[0].errors.some(value => value.isTrusted && value.message.includes('owned-coordinator-test-crash')), 'actual trusted native Worker error observed');
      eq(crashNative.workers.length, 2, 'crash did not spawn a hidden retry');
      receipt(crashed.instances[1].result, TRUSTED_PACKAGES[0], 'queued sibling after actual crash');
      eq([crashed.preparing, crashed.queued, crashed.running], [0, 0, 0], 'actual crash releases preparation slot');
      await page.evaluate(() => window.__coordinator.recover(window.__ids[0])); await settled(page);
      const recovered = await snapshot(page), recoveryNative = await probe(page);
      eq([recovered.instances[0].id, recovered.instances[0].attempt, recovered.instances[0].generation], [crashed.instances[0].id, 2, 2], 'manual recovery retains instance identity with a new attempt/generation');
      receipt(recovered.instances[0].result, TRUSTED_PACKAGES[0], 'explicit recovered command');
      eq(recovered.events.filter(value => value.id === recovered.instances[0].id).map(value => value.state), ['CREATED', 'QUEUED', 'PREPARING', 'FAILED', 'RECOVERING', 'QUEUED', 'PREPARING', 'RUNNING_VISIBLE', 'STOPPED'], 'explicit failed/recovering lifecycle has no silent recreation');
      eq(recovered.instances[1], crashed.instances[1], 'manual recovery leaves completed sibling state byte-for-byte unchanged');
      eq(recoveryNative.workers.map(value => value.terminateCalls), [1, 1, 1], 'crash, sibling and recovery Workers each terminate once');
      check(recoveryNative.workers[0].name !== recoveryNative.workers[2].name, 'manual recovery constructed a fresh actual Worker command');
      entry.cases.push({ name: 'native-crash-and-manual-recovery', crashed, recovered, native: recoveryNative });

      await reset(page, { maxPreparing: 1, maxQueued: 2 }); await page.evaluate(() => { window.__probe.corruptNextPrepare = true; }); await create(page, 2, 2); await settled(page);
      const transport = await snapshot(page), transportNative = await probe(page);
      eq(transportNative.transportErrors.length, 1, 'one explicitly injected non-cloneable transport input');
      const transportError = transportNative.transportErrors[0];
      eq([transportError.name, transportError.nativeDOMException], ['DataCloneError', true], 'initial native postMessage actually throws DOMException DataCloneError');
      eq([transport.instances[0].state, transport.instances[0].error], ['FAILED', transportError.message.slice(0, 160)], 'synchronous native transport failure remains a visible failure');
      eq(transport.instances[0].attempt, 1, 'synchronous transport error does not automatically retry');
      receipt(transport.instances[1].result, TRUSTED_PACKAGES[0], 'sibling after native DataCloneError');
      eq([transport.preparing, transport.queued, transport.running], [0, 0, 0], 'synchronous postMessage failure returns preparation slot');
      eq(transportNative.workers.length, 2, 'only failed transport Worker and requested sibling are constructed');
      eq(transportNative.workers.map(value => value.terminateCalls), [1, 1], 'initial send cleanup terminates each real Worker once');
      eq(transportNative.workers[0].received, [], 'serialization failure cannot execute the owned program');
      entry.cases.push({ name: 'native-initial-postmessage-datacloneerror', testOnlyInputInjection: true, normalOwnedBytesCauseClaim: false, final: transport, native: transportNative });

      // These are deliberately unsupported adapter-contract fixtures, not real
      // native Worker failures. Each positive sibling still uses the real adapter.
      for (const fixture of ['non-callable-close', 'throwing-cleanup', 'late-throwing-cleanup']) {
        await reset(page, { maxPreparing: 1, maxQueued: 2 });
        await page.evaluate(async fixture => {
          const { RuntimeCoordinator } = await import('./coordinator.mjs'); window.__coordinator.dispose();
          const real = window.__adapter; let ordinal = 0, release; const gate = new Promise(done => { release = done; });
          window.__contract = { fixture, entered: false, cleanupCalls: 0, startCalls: 0, release };
          window.__coordinator = new RuntimeCoordinator({ maxPreparing: 1, maxQueued: 2, adapter: { id: real.id, normalizeSpec: value => real.normalizeSpec(value), async prepare(spec, options) {
            if (ordinal++ > 0) return real.prepare(spec, options);
            window.__contract.entered = true;
            if (fixture === 'non-callable-close') return { close: true };
            const handle = { finished: new Promise(() => {}), start() { window.__contract.startCalls++; return Promise.reject(new Error('fixture-start-rejected')); }, close() { window.__contract.cleanupCalls++; throw new Error('fixture-cleanup-threw'); } };
            if (fixture === 'late-throwing-cleanup') await gate;
            return handle;
          } } });
        }, fixture);
        await create(page, 2, 2);
        if (fixture === 'late-throwing-cleanup') {
          await page.waitForFunction(() => window.__contract.entered); await page.evaluate(() => window.__coordinator.close(window.__ids[0])); await settled(page);
          eq((await snapshot(page)).instances[0].state, 'STOPPED', 'late-contract generation closed before its unsupported handle arrived');
          await page.evaluate(() => window.__contract.release()); await page.waitForFunction(() => window.__coordinator.snapshot().cleanupFailures.length === 1);
        }
        await settled(page);
        const contract = await snapshot(page), contractNative = await probe(page), calls = await page.evaluate(() => ({ cleanup: window.__contract.cleanupCalls, start: window.__contract.startCalls }));
        eq(contract.instances[0].state, 'FAILED', 'unsupported adapter handle cannot be reported as successfully stopped: ' + fixture);
        eq(contract.instances[0].error, fixture === 'non-callable-close' ? 'invalid-prepared-handle' : fixture === 'throwing-cleanup' ? 'fixture-start-rejected' : 'runtime-cleanup-unconfirmed', 'specific contract failure preserved: ' + fixture);
        eq([contract.preparing, contract.queued, contract.running], [0, 0, 0], 'unsupported handle does not leak a preparation slot: ' + fixture);
        receipt(contract.instances[1].result, TRUSTED_PACKAGES[0], 'actual sibling after contract fixture ' + fixture);
        eq(contractNative.workers.length, 1, 'unsupported fixture has no fabricated native Worker; sibling is real: ' + fixture);
        eq(contractNative.workers[0].terminateCalls, 1, 'actual sibling terminates once after contract fixture: ' + fixture);
        if (fixture === 'non-callable-close') { eq(calls, { cleanup: 0, start: 0 }, 'non-callable close never invoked'); eq(contract.cleanupFailures, [], 'invalid shape is reported without inventing a callable cleanup failure'); }
        else {
          eq(calls, { cleanup: 1, start: fixture === 'throwing-cleanup' ? 1 : 0 }, 'throwing cleanup is attempted once, including late delivery');
          eq(contract.instances[0].cleanupError, 'fixture-cleanup-threw', 'unconfirmed cleanup remains visible');
          eq(contract.cleanupFailures.map(value => ({ id: value.id, generation: value.generation, error: value.error })), [{ id: contract.instances[0].id, generation: 1, error: 'fixture-cleanup-threw' }], 'bounded cleanup diagnostic is bound to original generation');
          const rejectedRecovery = await page.evaluate(() => { try { window.__coordinator.recover(window.__ids[0]); } catch (error) { return error.message; } });
          eq(rejectedRecovery, 'previous-cleanup-unconfirmed', 'do not create another runtime after unknown adapter cleanup failed');
          await page.evaluate(() => window.__coordinator.close(window.__ids[0]));
          eq((await snapshot(page)).instances[0].state, 'FAILED', 'repeating close cannot falsely confirm unsupported cleanup');
        }
        entry.cases.push({ name: 'adapter-contract-' + fixture, syntheticAdapterFixture: true, nativeWorkerFailureClaim: false, final: contract, calls, native: contractNative });
      }

      await reset(page, { maxPreparing: 1, maxQueued: 2, prepareTimeoutMs: 2000 }); holdNextWorkers = 1; await startTimerWitness(page);
      const nodeStarted = process.hrtime.bigint();
      await create(page, 2, 2); await waitServer(() => held.length === 1); await settled(page);
      const nodeEndToEndMs = Number(process.hrtime.bigint() - nodeStarted) / 1e6;
      const timeout = await snapshot(page), timeoutNative = await probe(page), timerWitness = await page.evaluate(() => { const value = window.__timerWitness.read(); window.__timerWitness.stop(); return value; });
      entry.timerObservation = { requestedMs: 2000, nodeEndToEndMs, nodeScope: 'Monotonic Node interval from before sending enqueue through receiving the settled observation; includes transport, preparation, successor work and observation queueing. Not an exact measurement of the browser internal timer.', timerWitness };
      eq(timeout.instances[0].error, 'preparation-deadline-exceeded', 'actual requested preparation timer aborts held work');
      eq(timeout.instances[0].state, 'FAILED', 'preparation timeout is a failure rather than fake completion');
      receipt(timeout.instances[1].result, TRUSTED_PACKAGES[0], 'sibling after requested timeout');
      eq(timeoutNative.workers.map(value => value.terminateCalls), [1, 1], 'timed-out Worker and successor each terminate once');
      eq(timeoutNative.workers[0].received, [], 'held native Worker supplies no fabricated prepared/started/result message');
      const began = timeout.events.find(value => value.id === timeout.instances[0].id && value.state === 'PREPARING'), ended = timeout.events.find(value => value.id === timeout.instances[0].id && value.state === 'FAILED');
      entry.timerObservation.browserObservedMs = ended.atMs - began.atMs;
      entry.timerObservation.browserClockScope = 'Unmodified performance.now() PREPARING-to-FAILED readings are diagnostic: exposed clocks may be coarsened/jittered; no epsilon, precision override or fake clock is used.';
      assert.doesNotThrow(() => validateTimerWitness(timerWitness, timeout), 'exact requested native timer/callback/order/identity contract'); assertions++;
      check(nodeEndToEndMs >= 2000, 'independent monotonic end-to-end interval covers the requested wait, including transport and queueing');
      const invalidWitnesses = [
        ['changed-native-delay', value => { value.requests[0].requestedMs = 1000; }],
        ['wrong-generation', value => { value.requests[0].generation++; }],
        ['missing-actual-callback', value => { value.events = value.events.filter(event => event.kind !== 'callback-enter'); }],
        ['failure-before-callback', value => { value.events.find(event => event.kind === 'state' && event.state === 'FAILED').sequence = 0; }],
        ['termination-outside-callback', value => { value.events.find(event => event.kind === 'terminate-return' && event.number === 1).activeRequest = null; }],
        ['successor-deadline-fired', value => { value.events.push({ kind: 'callback-enter', sequence: value.events.length + 1, request: value.requests[1].request }); }],
      ];
      entry.timerObservation.validatorNegativeControls = invalidWitnesses.map(([name, mutate]) => {
        const invalid = structuredClone(timerWitness); mutate(invalid);
        assert.throws(() => validateTimerWitness(invalid, timeout), assert.AssertionError, 'validator rejects synthetic invalid witness: ' + name); assertions++;
        return { name, rejected: true, scope: 'Node-side validator input only; never supplied to the browser or counted as an actual runtime failure.' };
      });
      releaseHeld(); eq((await snapshot(page)).instances[0], timeout.instances[0], 'late response cannot overwrite timeout failure');
      entry.cases.push({ name: 'actual-preparation-timeout', requestedMs: 2000, observedMs: ended.atMs - began.atMs, observation: entry.timerObservation, final: timeout, native: timeoutNative });

      await reset(page, { maxPreparing: 1, maxQueued: 2 }); holdNextWorkers = 1; await create(page, 2, 2); await waitServer(() => held.length === 1);
      await page.evaluate(async () => { const { OwnedPackageStore } = await import('../wasi-packages/store.mjs'), { downloadPackage } = await import('../wasi-packages/validation.mjs'); const store = new OwnedPackageStore(); try { await store.install(await downloadPackage('2.0.0')); } finally { await store.close(); } });
      releaseHeld(); await settled(page); const versionChanged = await snapshot(page);
      receipt(versionChanged.instances[0].result, TRUSTED_PACKAGES[0], 'already prepared pinned v1 after active update');
      eq([versionChanged.instances[1].state, versionChanged.instances[1].error], ['FAILED', 'active-package-changed'], 'queued v1 cannot silently run newly active v2');
      eq((await probe(page)).workers.length, 1, 'version mismatch fails before a new Worker is constructed');
      const updatedId = await page.evaluate(() => { const c = window.__coordinator, id = c.create({ packageId: 'wut.owned.hello', version: '2.0.0' }); c.enqueue(id); return id; });
      await settled(page); const updated = await snapshot(page); receipt(updated.instances.find(value => value.id === updatedId).result, TRUSTED_PACKAGES[1], 'explicit new v2 command');
      eq((await inspect(page)).note, note, 'version changes and coordinator failure preserve package data');
      entry.cases.push({ name: 'queued-version-guard', afterUpdate: versionChanged, final: updated, native: await probe(page) });
      await page.evaluate(async () => { const { OwnedPackageStore } = await import('../wasi-packages/store.mjs'), { downloadPackage } = await import('../wasi-packages/validation.mjs'); const store = new OwnedPackageStore(); try { await store.install(await downloadPackage('1.0.0')); } finally { await store.close(); } });

      await reset(page, { maxPreparing: 1 }); await page.evaluate(() => { window.__probe.holdResults = true; }); await create(page, 1, 1);
      await page.waitForFunction(() => window.__probe.held.length === 1 && window.__coordinator.snapshot().running === 1);
      const visible = await snapshot(page), actualResultHeld = await probe(page);
      eq(visible.instances[0].state, 'RUNNING_VISIBLE', 'actual start acknowledgement precedes delivered completion');
      check(actualResultHeld.workers[0].received.some(value => value.type === 'result' && value.isTrusted && value.stdout === TRUSTED_PACKAGES[0].expectedStdout), 'visibility fixture holds an actual trusted completed result, not fabricated work');
      const visibility = await page.evaluate(() => {
        const c = window.__coordinator, id = window.__ids[0], states = [];
        c.setVisible(id, false); states.push(c.get(id)); c.setDocumentVisible(false); c.setVisible(id, true); states.push(c.get(id)); c.setDocumentVisible(true); states.push(c.get(id));
        let suspension; try { c.suspend(id); } catch (error) { suspension = error.message; }
        return { states, suspension, afterSuspension: c.get(id) };
      });
      eq(visibility.states.map(value => value.state), ['RUNNING_BACKGROUND', 'RUNNING_BACKGROUND', 'RUNNING_VISIBLE'], 'only explicit view/document visibility inputs affect presentation states');
      eq(visibility.states.map(value => value.worker.workerId), Array(3).fill(visible.instances[0].worker.workerId), 'visibility changes preserve actual Worker identity');
      eq(visibility.suspension, 'runtime-suspension-unsupported', 'unsupported suspension is explicit');
      eq(visibility.afterSuspension, visibility.states[2], 'unsupported suspension does not mutate command state');
      eq((await probe(page)).workers[0].terminateCalls, 0, 'no native Worker killed on visibility changes');
      eq((await probe(page)).workers[0].sent.map(value => value.type), ['prepare', 'start'], 'visibility does not send pause/restart commands');
      await page.evaluate(() => { for (let index = 0; index < 300; index++) window.__coordinator.setVisible(window.__ids[0], index % 2 === 0); });
      eq((await snapshot(page)).events.length, 256, 'lifecycle history is bounded at 256 observations');
      await page.evaluate(() => { window.__probe.holdResults = false; window.__probe.releaseResults(); }); await settled(page);
      const visibilityDone = await snapshot(page); receipt(visibilityDone.instances[0].result, TRUSTED_PACKAGES[0], 'actual released owned result');
      eq((await probe(page)).workers[0].terminateCalls, 1, 'actual completion terminates exactly once after visibility changes');
      entry.cases.push({ name: 'presentation-visibility-and-unsupported-suspension', actualResultDeliveryHeld: true, continuousComputationClaim: false, visible, visibility, final: visibilityDone, native: await probe(page) });

      await reset(page, { maxPreparing: 1, maxQueued: 2 }); holdNextWorkers = 1; await create(page, 2, 2); await waitServer(() => held.length === 1);
      await page.evaluate(() => window.__coordinator.dispose()); await settled(page); releaseHeld();
      const disposed = await snapshot(page), disposedNative = await probe(page);
      eq([disposed.disposed, disposed.preparing, disposed.queued, disposed.running], [true, 0, 0, 0], 'explicit disposal closes all admissions and releases slots');
      eq(disposed.instances.map(value => value.state), ['STOPPED', 'STOPPED'], 'explicit disposal closes preparing and queued records');
      eq(disposedNative.workers.length, 1, 'queued request is not prepared during disposal');
      eq(disposedNative.workers[0].terminateCalls, 1, 'explicit disposal terminates actual pending Worker once');
      eq(await page.evaluate(() => { try { window.__coordinator.create({ packageId: 'wut.owned.hello', version: '1.0.0' }); } catch (error) { return error.message; } }), 'coordinator-closed', 'disposed coordinator rejects new creation');
      entry.cases.push({ name: 'explicit-dispose', final: disposed, native: disposedNative });
      const storedAfter = await inspect(page);
      eq([storedAfter.note, storedAfter.installedVersions], [storedBefore.note, storedBefore.installedVersions], 'all lifecycle actions preserve original package data and installed versions');
      eq(entry.pageErrors, [], 'no unhandled page errors'); eq(entry.offOriginRequests, [], 'no off-origin request'); eq(entry.unexpectedMethods, [], 'no uploads or backend requests');
      check(entry.actualWorkerEvents > 0, 'browser automation observed real native Worker creation');
      entry.serverEvents = serverEvents; entry.status = 'passed'; entry.assertions = assertions - before;
      console.log(engine + ': PASS ' + entry.assertions);
    } catch (error) {
      entry.status = 'failed'; entry.error = String(error.stack ?? error); entry.assertions = assertions - before; entry.serverEvents = serverEvents;
      if (page) { entry.failureSnapshot = await snapshot(page).catch(cause => ({ unavailable: String(cause) })); entry.failureNative = await probe(page).catch(cause => ({ unavailable: String(cause) })); entry.failureTimerWitness = await page.evaluate(() => window.__timerWitness?.read() ?? null).catch(cause => ({ unavailable: String(cause) })); await page.screenshot({ path: join(out, engine + '-failure.png'), fullPage: true }).catch(() => {}); }
      console.error(engine + ': FAIL ' + error.message);
    } finally { holdNextWorkers = 0; crashNextWorkers = 0; releaseHeld(); held = []; await context?.close(); await browser?.close(); }
  }
  for (const [name, expected] of Object.entries(hashes)) eq(hash(await readFile(join(root, name))), expected, 'source remained unchanged throughout test: ' + name);
  report.status = report.engines.length && report.engines.every(entry => entry.status === 'passed') ? 'passed' : 'failed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack ?? error); }
finally {
  releaseHeld(); server.closeAllConnections(); await new Promise(done => server.close(done));
  report.finished = new Date().toISOString(); report.assertions = assertions; await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(report.status.toUpperCase() + ': ' + assertions + ' assertions; ' + join(out, 'report.json')); if (report.status !== 'passed') process.exitCode = 1;
}
