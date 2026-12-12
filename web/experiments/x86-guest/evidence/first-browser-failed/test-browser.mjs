import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { startServer, SERVED_FILES } from './server.mjs';
import { LIMITS, ASSETS } from './contract.mjs';

const engines = { chromium, firefox, webkit }, selected = (process.env.WUT_X86_ENGINES || 'chromium,firefox,webkit').split(',');
assert(selected.length && new Set(selected).size === selected.length && selected.every(name => engines[name]), 'explicit supported engine selection');
const output = process.env.WUT_X86_EVIDENCE; assert(output && resolve(output) === output, 'explicit absolute evidence directory');
await mkdir(output, { recursive: false });
const root = fileURLToPath(new URL('./', import.meta.url)), hash = bytes => createHash('sha256').update(bytes).digest('hex');
const inputs = [...SERVED_FILES, 'server.mjs', 'build-guest.mjs', 'test-browser.mjs'], hashes = Object.fromEntries(await Promise.all(inputs.map(async path => [path, hash(await readFile(join(root, path)))])));
let assertions = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
const wait = async (test, label) => { const end = performance.now() + 20000; while (!await test()) { if (performance.now() >= end) throw new Error('test-observation-deadline: ' + label); await new Promise(resolve => setTimeout(resolve, 20)); } };
const list = page => page.evaluate(async () => (await import('./main.mjs')).controller.list());
const card = (page, id) => page.locator('.guest[data-instance="' + id + '"]');
const native = page => page.evaluate(() => structuredClone(window.__nativeGuests));
const current = async (page, id) => (await list(page)).find(row => row.id === id);
const ready = async (page, id, state) => wait(async () => { const row = await current(page, id); return !!row && row.state === state && !row.busy; }, 'guest ' + id + ' ' + state);
async function click(page, id, action, state) { await card(page, id).locator('[data-action="' + action + '"]').click(); await ready(page, id, state); }
const report = { schema: 1, status: 'running', started: new Date().toISOString(), hashes, engines: [],
  scope: 'Two original owned 16-bit x86 counter guests in real page-created Workers. Pinned upstream CPU, SHA-verified ROM/WASM, actual UART/memory, pause/resume/native same-guest snapshot, explicit close and bounded lifecycle fault fixtures. No external OS/game/APK, physical iOS, live process RAM or performance claim. Upstream nested timer Workers are not counted as page-created guest Workers.' };
try {
  for (const name of selected) {
    const before = assertions, server = await startServer({ fixtures: true });
    const row = { engine: name, status: 'running', phase: 'startup', pageErrors: [], console: [], offOriginRequests: [], nonGetRequests: [], observations: [] }; report.engines.push(row);
    let browser, context, page;
    try {
      const executablePath = process.env['WUT_TEST_' + name.toUpperCase() + '_EXECUTABLE'];
      browser = await engines[name].launch({ headless: true, ...(executablePath ? { executablePath } : {}) }); row.version = browser.version();
      context = await browser.newContext({ viewport: { width: 1100, height: 920 } }); context.setDefaultTimeout(20000);
      context.on('request', request => {
        const url = new URL(request.url());
        if (url.origin !== server.origin && !['blob:', 'about:', 'data:'].includes(url.protocol)) row.offOriginRequests.push(url.href);
        if (request.method() !== 'GET') row.nonGetRequests.push({ url: url.href, method: request.method() });
      });
      await context.route('**/*', route => { const url = new URL(route.request().url()); return url.origin === server.origin || ['blob:', 'about:', 'data:'].includes(url.protocol) ? route.continue() : route.abort(); });
      await context.addInitScript(() => {
        const Native = Worker, originalAdd = Worker.prototype.addEventListener, originalPost = Worker.prototype.postMessage, originalTerminate = Worker.prototype.terminate;
        window.__nativeGuests = []; window.__actualGuestWorkers = []; window.__heldNativeSnapshots = []; window.__holdNextNativeSnapshot = false;
        window.Worker = new Proxy(Native, { construct(target, args) {
          const worker = Reflect.construct(target, args), record = { url: String(args[0]), terminateCalls: 0, posted: [], messages: [] };
          window.__actualGuestWorkers.push(worker); window.__nativeGuests.push(record);
          Reflect.apply(originalAdd, worker, ['message', event => {
            const data = event.data; record.messages.push({ trusted: event.isTrusted, type: data?.type ?? null, id: data?.id ?? null, workerId: data?.workerId ?? null, state: data?.state ?? null, counter: data?.counter ?? null, instructions: data?.instructions ?? null, error: data?.error ?? null, snapshotBytes: data?.snapshot?.byteLength ?? null, snapshotSha256: data?.snapshotSha256 ?? null });
          }]);
          worker.postMessage = function(message, ...rest) { record.posted.push({ command: message.command, id: message.id, snapshotBytes: message.snapshot?.byteLength ?? null }); return Reflect.apply(originalPost, this, [message, ...rest]); };
          worker.terminate = function(...rest) { record.terminateCalls++; return Reflect.apply(originalTerminate, this, rest); };
          worker.addEventListener = function(type, listener, options) {
            if (type !== 'message' || typeof listener !== 'function') return Reflect.apply(originalAdd, this, [type, listener, options]);
            return Reflect.apply(originalAdd, this, [type, event => {
              if (window.__holdNextNativeSnapshot && event.isTrusted && event.data?.snapshot instanceof ArrayBuffer) {
                window.__holdNextNativeSnapshot = false; window.__heldNativeSnapshots.push({ event, listener, worker: this }); return;
              }
              return Reflect.apply(listener, this, [event]);
            }, options]);
          };
          return worker;
        } });
      });
      page = await context.newPage(); page.on('pageerror', error => row.pageErrors.push({ phase: row.phase, message: String(error) }));
      page.on('console', message => { if (['warning', 'error'].includes(message.type())) row.console.push({ phase: row.phase, type: message.type(), text: message.text(), location: message.location() }); });
      await page.goto(server.url); await page.waitForFunction(() => document.querySelector('#status').textContent.length > 0);
      eq(await list(page), [], 'no guest boots automatically'); eq(await native(page), [], 'no page-created Worker before explicit start');
      const documentHandle = await page.evaluateHandle(() => document);
      await page.locator('#create').click(); await wait(async () => (await list(page))[0]?.state === 'RUNNING' && !(await list(page))[0].busy, 'first real x86 boot'); const first = (await list(page))[0];
      await page.locator('#create').click(); await wait(async () => (await list(page)).length === 2 && (await list(page)).every(value => value.state === 'RUNNING' && !value.busy), 'second real x86 boot'); const second = (await list(page))[1];
      const originals = [first.id, second.id];
      eq((await list(page)).map(value => value.observation.counter), [0, 0], 'two actual fresh guest RAM counters');
      check(first.workerId !== second.workerId && first.id !== second.id, 'distinct native guest identities');
      check((await list(page)).every(value => value.observation.stdout === 'WUT-X86 READY\n' && value.observation.romSha256 === ASSETS.rom.sha256), 'real UART boot bytes and verified owned ROM');
      eq(await page.locator('#create').isDisabled(), true, 'UI communicates experimental two-instance bound');
      eq(await page.evaluate(async () => { try { await (await import('./main.mjs')).controller.create(); return null; } catch (error) { return error.message; } }), 'experimental-two-instance-bound', 'third admission rejected by real controller');
      eq((await native(page)).length, 2, 'rejected third guest creates no native Worker');
      const firstWorkerHandle = await page.evaluateHandle(() => window.__actualGuestWorkers[0]);
      await click(page, first.id, 'inputI', 'RUNNING'); await click(page, first.id, 'inputI', 'RUNNING'); await click(page, first.id, 'pause', 'PAUSED');
      const firstPaused = await current(page, first.id);
      eq([firstPaused.observation.counter, firstPaused.observation.running], [2, false], 'public stop API pauses real CPU at count2');
      for (let i = 0; i < 5; i++) await click(page, second.id, 'inputI', 'RUNNING');
      await click(page, first.id, 'inspect', 'PAUSED');
      eq((await current(page, first.id)).observation.instructions, firstPaused.observation.instructions, 'paused CPU executes no instructions while sibling receives real inputs');
      eq((await current(page, second.id)).observation.counter, 5, 'second guest memory independent at count5');
      await click(page, first.id, 'snapshot', 'PAUSED'); const saved = await current(page, first.id);
      check(saved.snapshot.bytes > 1000000 && saved.snapshot.bytes <= LIMITS.snapshotBytes, 'actual bounded native snapshot bytes'); eq(saved.snapshot.counter, 2, 'snapshot captures real guest count2');
      await click(page, first.id, 'resume', 'RUNNING'); await click(page, first.id, 'inputI', 'RUNNING'); eq((await current(page, first.id)).observation.counter, 3, 'resumed CPU advances to count3');
      eq(await card(page, first.id).locator('[data-action="restore"]').isDisabled(), true, 'restore requires explicit pause');
      await click(page, first.id, 'pause', 'PAUSED'); await click(page, first.id, 'restore', 'PAUSED');
      eq((await current(page, first.id)).observation.counter, 2, 'native restore actually returns guest RAM from3 to2');
      await click(page, first.id, 'resume', 'RUNNING'); await click(page, first.id, 'inputQ', 'RUNNING'); eq((await current(page, first.id)).observation.stdout.endsWith('COUNT=2\n'), true, 'restored real UART executes Q and prints2');
      await click(page, first.id, 'pause', 'PAUSED'); await click(page, second.id, 'inspect', 'RUNNING'); eq((await current(page, second.id)).observation.counter, 5, 'first restore does not touch sibling RAM');
      const postedBeforeInvalid = (await native(page)).reduce((sum, worker) => sum + worker.posted.length, 0);
      eq(await page.evaluate(async id => { try { await (await import('./main.mjs')).controller.command(id, 'input', 'arbitrary-code'); return null; } catch (error) { return error.message; } }, second.id), 'invalid-input-or-paused', 'arbitrary input rejected by actual controller');
      eq((await native(page)).reduce((sum, worker) => sum + worker.posted.length, 0), postedBeforeInvalid, 'invalid input never reaches guest Worker');
      await page.locator('#language').selectOption('en'); eq(await page.locator('html').getAttribute('lang'), 'en', 'real English UI'); await page.locator('#language').selectOption('th');
      eq(await page.evaluate(handle => document === handle, documentHandle), true, 'language preserves actual Document');
      eq(await page.evaluate(handle => window.__actualGuestWorkers[0] === handle, firstWorkerHandle), true, 'controls/language keep the same native guest Worker');
      eq((await list(page)).map(value => value.id), originals, 'retained original guest instance IDs');
      eq((await current(page, first.id)).snapshot, saved.snapshot, 'language and state controls preserve saved snapshot metadata');
      const geometry = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, heights: [...document.querySelectorAll('button,select,summary')].map(node => node.getBoundingClientRect().height), externalCss: getComputedStyle(document.body).backgroundColor, guestColumns: getComputedStyle(document.querySelector('#guests')).gridTemplateColumns }));
      check(geometry.heights.every(height => height >= 44), 'visible native controls have44 CSSpixel target height'); check(geometry.scrollWidth <= geometry.width, 'desktop two-guest layout has no horizontal overflow'); row.layout = geometry;
      row.observations.push({ phase: 'two-real-guests-and-native-restore', guests: await list(page), nativeWorkers: await native(page) });
      if (name !== 'webkit') await page.screenshot({ path: join(output, name + '-ui.png'), fullPage: true, caret: 'initial', animations: 'allow' });
      await card(page, first.id).locator('[data-action="close"]').click(); eq((await list(page)).map(value => value.id), [second.id], 'close deletes only one volatile guest/snapshot'); eq((await native(page)).map(value => value.terminateCalls), [1, 0], 'close terminates first actual Worker once only');
      await click(page, second.id, 'inputQ', 'RUNNING'); eq((await current(page, second.id)).observation.counter, 5, 'sibling still executes after first close');
      await page.locator('#create').click(); await wait(async () => (await list(page)).length === 2 && (await list(page))[1].state === 'RUNNING' && !(await list(page))[1].busy, 'fresh guest after close'); const fresh = (await list(page))[1];
      check(fresh.id !== first.id && fresh.workerId !== first.workerId, 'new admission uses new real identities'); eq([fresh.observation.counter, fresh.snapshot], [0, null], 'close does not restore live state or snapshot automatically');
      for (const entry of await list(page)) await card(page, entry.id).locator('[data-action="close"]').click();

      row.phase = 'reentrant-loading-close'; const nativeBefore = (await native(page)).length;
      const loading = await page.evaluate(async () => { const { OwnedX86Controller } = await import('./controller.mjs'); const control = new OwnedX86Controller(); control.subscribe(rows => { if (rows[0]?.state === 'LOADING') control.close(rows[0].id); }); let error; try { await control.create(); } catch (e) { error = e.message; } const after = control.list(); control.closeAll(); return { error, after }; });
      eq(loading, { error: 'guest-closed-before-worker', after: [] }, 'synchronous LOADING subscriber cancels before Worker construction'); eq((await native(page)).length, nativeBefore, 'no leaked Worker from reentrant initial close');

      row.phase = 'reentrant-pending-control-close';
      const pending = await page.evaluate(async () => { const { OwnedX86Controller } = await import('./controller.mjs'); const control = new OwnedX86Controller(), id = await control.create(); const worker = window.__nativeGuests.at(-1); const countBefore = worker.posted.length; control.subscribe(rows => { if (rows[0]?.busy && rows[0].state === 'RUNNING') control.close(id); }); let error; try { await control.command(id, 'input', 'I'); } catch (e) { error = e.message; } const result = { error, after: control.list(), countBefore, countAfter: worker.posted.length, termination: worker.terminateCalls }; control.closeAll(); return result; });
      eq(pending.error, 'guest-closed', 'synchronous pending control close rejects operation'); eq(pending.after, [], 'pending close leaves no instance'); eq(pending.countBefore, pending.countAfter, 'reentrant close prevents late input postMessage'); eq(pending.termination, 1, 'real pending-control Worker terminated once');

      row.phase = 'late-native-snapshot-after-close';
      await page.evaluate(async () => {
        const { OwnedX86Controller } = await import('./controller.mjs'); const control = new OwnedX86Controller(), id = await control.create(); await control.command(id, 'input', 'II'); await control.command(id, 'pause');
        window.__snapshotControl = { control, id, messages: 0, result: null }; control.subscribe(() => { window.__snapshotControl.messages++; });
        window.__holdNextNativeSnapshot = true; window.__snapshotControl.promise = control.command(id, 'snapshot').then(value => { window.__snapshotControl.result = { status: 'fulfilled' }; }, error => { window.__snapshotControl.result = { status: 'rejected', error: error.message }; });
      });
      await wait(() => page.evaluate(() => window.__heldNativeSnapshots.length === 1), 'actual trusted snapshot is delivered but held by explicit test-only listener gate');
      const late = await page.evaluate(async () => {
        const state = window.__snapshotControl, held = window.__heldNativeSnapshots.shift(); const witness = { trusted: held.event.isTrusted, bytes: held.event.data.snapshot.byteLength, counter: held.event.data.counter, sha256: held.event.data.snapshotSha256 };
        state.control.close(state.id); await state.promise; const publishesBeforeRelease = state.messages; Reflect.apply(held.listener, held.worker, [held.event]); await Promise.resolve(); const result = { witness, result: state.result, after: state.control.list(), publishesBeforeRelease, publishesAfterRelease: state.messages, termination: window.__nativeGuests.at(-1).terminateCalls }; state.control.closeAll(); delete window.__snapshotControl; return result;
      });
      check(late.witness.trusted && late.witness.bytes > 1000000 && late.witness.counter === 2, 'gate holds an actual native snapshot, not fabricated state');
      eq(late.result, { status: 'rejected', error: 'guest-closed' }, 'close rejects real in-flight snapshot operation'); eq(late.after, [], 'closed snapshot cannot resurrect record'); eq(late.publishesAfterRelease, late.publishesBeforeRelease, 'late trusted event publishes no stale state'); eq(late.termination, 1, 'snapshot owner terminated exactly once'); row.observations.push({ phase: row.phase, gate: 'Only listener delivery is delayed; actual trusted event and unchanged ArrayBuffer retained.', ...late });

      row.phase = 'corrupt-owned-rom'; server.arm('corrupt', 'owned-counter.rom'); await page.locator('#create').click(); await wait(async () => (await list(page))[0]?.state === 'FAILED' && !(await list(page))[0].busy, 'actual modified ROM is rejected'); const corrupt = (await list(page))[0];
      eq(corrupt.error, 'asset-integrity-rejected', 'same-size changed HTTP ROM fails actual browser SHA check'); eq(corrupt.observation, null, 'corrupt ROM produces no boot/counter claim'); eq((await native(page)).at(-1).terminateCalls, 1, 'corrupt-load Worker terminated once'); row.observations.push({ phase: row.phase, result: corrupt }); await card(page, corrupt.id).locator('[data-action="close"]').click();

      row.phase = 'close-during-native-load'; const heldIndex = server.held.length; server.arm('hold', 'guest-worker.mjs'); await page.locator('#create').click(); await wait(() => server.held.length === heldIndex + 1, 'native Worker script response is actually held'); const heldGuest = (await list(page))[0]; await card(page, heldGuest.id).locator('[data-action="close"]').click();
      eq(await list(page), [], 'close during actual loading removes instance'); eq((await native(page)).at(-1).terminateCalls, 1, 'loading Worker is terminated exactly once'); server.release(heldIndex);
      // A normal subsequent boot is the useful scheduler boundary for the late
      // response; it does not retry or rescue the cancelled guest.
      await page.locator('#create').click(); await wait(async () => (await list(page))[0]?.state === 'RUNNING' && !(await list(page))[0].busy, 'fresh explicit guest after load cancellation'); const afterCancel = (await list(page))[0]; check(afterCancel.id !== heldGuest.id, 'cancelled guest is not silently reused'); eq(afterCancel.observation.counter, 0, 'subsequent explicit boot really works'); await card(page, afterCancel.id).locator('[data-action="close"]').click();

      row.phase = 'actual-15000ms-deadline'; const timedIndex = server.held.length; server.arm('hold', 'guest-worker.mjs'); const hostStart = performance.now(), pageStart = await page.evaluate(() => performance.now()); await page.locator('#create').click();
      await wait(() => server.held.length === timedIndex + 1, 'deadline actual script response held'); await wait(async () => (await list(page))[0]?.state === 'FAILED' && !(await list(page))[0].busy, 'unchanged parent15s deadline terminates stalled Worker');
      const hostElapsedMs = performance.now() - hostStart, pageElapsedMs = await page.evaluate(start => performance.now() - start, pageStart), timed = (await list(page))[0];
      eq(timed.error, 'guest-operation-deadline', 'actual parent deadline error'); check(hostElapsedMs >= 15000 && pageElapsedMs >= 15000, 'real monotonic request timer duration'); eq((await native(page)).at(-1).terminateCalls, 1, 'timeout terminates actual stalled Worker once'); eq(timed.observation, null, 'timeout does not fabricate guest execution'); server.release(timedIndex); await card(page, timed.id).locator('[data-action="close"]').click();
      row.observations.push({ phase: row.phase, hostElapsedMs, pageElapsedMs, result: timed });
      await page.locator('#create').click(); await wait(async () => (await list(page))[0]?.state === 'RUNNING' && !(await list(page))[0].busy, 'new explicit admission after timed-out guest'); const last = (await list(page))[0]; await click(page, last.id, 'inputZ', 'RUNNING'); eq((await current(page, last.id)).observation.counter, 0, 'post-timeout actual CPU input works'); await page.locator('#close-all').click(); eq(await list(page), [], 'close all releases all records/snapshots');
      eq(await page.locator('#create').isDisabled(), true, 'closed controller does not accept late admissions');
      row.nativeWorkers = await native(page); check(row.nativeWorkers.every(value => value.terminateCalls === 1), 'every created top-level owned Worker terminates exactly once');
      eq(row.pageErrors, [], 'no uncaught page errors'); eq(row.console.filter(value => value.type === 'error'), [], 'no unexpected console errors or CSP violations'); eq(row.offOriginRequests, [], 'no off-origin request attempted'); eq(row.nonGetRequests, [], 'no outbound mutation request');
      row.status = 'passed';
    } catch (error) {
      row.status = 'failed'; row.error = String(error.stack || error);
      if (page) { row.nativeWorkers = await native(page).catch(() => []); row.lastUi = await page.locator('body').innerText().catch(() => 'unavailable'); }
    } finally {
      if (page) await page.evaluate(async () => (await import('./main.mjs')).controller.closeAll()).catch(() => {});
      await context?.close(); await browser?.close(); row.http = server.events; await server.close(); row.assertions = assertions - before;
    }
  }
  for (const [path, expected] of Object.entries(hashes)) eq(hash(await readFile(join(root, path))), expected, 'source unchanged during qualification: ' + path);
  report.status = report.engines.every(value => value.status === 'passed') && report.engines.length === selected.length ? 'passed' : 'failed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack || error); }
finally {
  report.assertions = assertions; report.finished = new Date().toISOString(); await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: report.status, assertions, engines: report.engines.map(({ engine, status, assertions, error }) => ({ engine, status, assertions, error })), report: join(output, 'report.json') }, null, 2)); if (report.status !== 'passed') process.exitCode = 1;
}
