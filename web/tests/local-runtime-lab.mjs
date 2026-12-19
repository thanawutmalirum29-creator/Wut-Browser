import { webTools } from './helpers/web-tools.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { localRuntimeSnapshot } from '../scripts/local-runtime-files.mjs';
import { TRUSTED_PACKAGES } from '../experiments/wasi-packages/catalog.mjs';
import { qualifyInitialRetry, qualifyShellRecovery } from './local-runtime-retry-fixture.mjs';
import { hash, engines, selectEngines, inventory, frozenBuild, staticOrigin, wait, shellStatus, shellReady, appReady, labReady, framePath, showLab, libraryRows, packageState, card, runHello, observe } from './local-runtime-support.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), output = process.env.WUT_LOCAL_RUNTIME_LAB_EVIDENCE;
assert.ok(output && isAbsolute(output) && !resolve(output).startsWith(root + sep), 'explicit evidence folder outside source');
await mkdir(output, { recursive: true }); assert.equal((await readdir(output)).length, 0, 'preserve all earlier attempts');
const selected = selectEngines(process.env.WUT_LOCAL_RUNTIME_LAB_ENGINES), closure = localRuntimeSnapshot();
const candidate = await frozenBuild(resolve(process.env.WUT_LOCAL_RUNTIME_LAB_DIST || join(root, 'dist')), join(output, 'snapshot'));
let assertions = 0; const eq = (actual, expected, label) => { assert.deepEqual(actual, expected, label); assertions++; }, check = (value, label) => { assert.ok(value, label); assertions++; };
const sources = ['tests/local-runtime-lab.mjs', 'tests/local-runtime-support.mjs', 'tests/local-runtime-retry-fixture.mjs', 'scripts/local-runtime-files.mjs'];
const sourceHashes = Object.fromEntries(await Promise.all(sources.map(async path => [path, hash(await readFile(join(root, path)))])));
const report = { schema: 1, status: 'running', started: new Date().toISOString(), sources: sourceHashes, candidate, closure: { ...closure, files: closure.files.map(file => ({ path: file.path, bytes: file.bytes.length, sha256: file.sha256 })) }, engines: [], scope: 'Built Web0.6.1 opt-in UI, exact qualified owned module closure, actual installed Hello WASM in native Workers, Wut-only profile data and cooperative Web Locks, retained native Documents and Orbit Worker, actual browser process restart and stopped-origin offline. Synthetic prior-cache allowlist fixture is separate from released-build migration. No external cookies, real games, physical iOS, performance or live-process restoration claim.' };
eq(candidate.files.filter(file => file.path.startsWith('local-runtime/')).map(file => file.path).sort(), closure.files.map(file => `local-runtime/${closure.build}/${file.path}`).sort(), 'only 16 explicitly allowlisted production files ship');
for (const file of closure.files) {
  const path = `local-runtime/${closure.build}/${file.path}`, built = candidate.files.find(value => value.path === path);
  eq([built.bytes, built.sha256], [file.bytes.length, file.sha256], 'exact owned source bytes: ' + file.path);
  const route = '/' + (path.endsWith('/index.html') ? path.slice(0, -10) : path), asset = candidate.manifest.assets.find(asset => asset.path === route);
  eq(asset?.integrity, 'sha256-' + Buffer.from(file.sha256, 'hex').toString('base64'), 'every Lab file belongs to integrity checked offline shell');
}
eq(await readFile(join(candidate.snapshot, '_headers'), 'utf8'), await readFile(join(root, 'public/_headers'), 'utf8'), 'existing production headers remain unchanged');
const host = await staticOrigin(candidate), origin = host.origin;
const workers = frame => frame.evaluate(() => structuredClone(window.__ownedWorkerObservations));
const nativeDocument = frame => frame.evaluateHandle(() => document);
const checkHello = (receipt, row, label) => {
  const expected = TRUSTED_PACKAGES.find(value => value.version === row.version), result = receipt.job?.result;
  eq([receipt.state, receipt.lockHeld, receipt.instanceId, receipt.profileId], ['INACTIVE', false, row.instanceId, row.profileId], label + ': durable profile and released native lock');
  eq([receipt.job?.state, result?.status, result?.version, result?.packageSha256, result?.moduleSha256, result?.stdout, result?.exitCode], ['STOPPED', 'completed', row.version, expected.packageSha256, expected.moduleSha256, expected.expectedStdout, 0], label + ': real installed pinned WASM result');
  eq([result.linearMemoryBytes, result.filesystem, result.network], [65536, false, false], label + ': exact small owned runtime capabilities');
};
try {
  for (const name of selected) {
    await host.start(); const before = assertions, profile = await mkdtemp(join(tmpdir(), 'wut-integrated-lab-' + name + '-'));
    const row = { engine: name, status: 'running', pageErrors: [], console: [], offOriginRequests: [], launches: [], receipts: [] }; report.engines.push(row);
    let context, page, frame, second;
    const executablePath = process.env['WUT_TEST_' + name.toUpperCase() + '_EXECUTABLE'];
    const launch = async guarded => { context = await engines[name].launchPersistentContext(profile, { headless: true, acceptDownloads: true, viewport: { width: 1320, height: 1000 }, ignoreHTTPSErrors: false, ...(executablePath ? { executablePath } : {}) }); row.launches.push({ at: new Date().toISOString(), version: context.browser().version(), existingProfile: row.launches.length > 0 }); await observe(context, origin, row, guarded); page = await context.newPage(); };
    try {
      row.initialLoadRetry = await qualifyInitialRetry({ name, host, candidate, closure, eq, check });
      eq(row.initialLoadRetry.status, 'passed', 'separate actual HTTP503/retry fixture passes: ' + (row.initialLoadRetry.error ?? ''));
      row.shellRecovery = await qualifyShellRecovery({ name, candidate, closure, eq, check });
      eq(row.shellRecovery.status, 'passed', 'separate pinned shell recovery fixture passes: ' + (row.shellRecovery.error ?? ''));
      await launch(true); eq((await page.goto(origin)).status(), 200, 'actual built launcher loads'); await appReady(page, '0.6.1'); await shellReady(page, candidate.manifest.build);
      await page.reload(); await appReady(page, '0.6.1');
      await webTools(page, true);
      eq(await page.locator('#local-runtime-lab').count(), 0, 'Lab iframe does not exist before explicit opt-in');
      eq((await workers(page)).filter(value => value.url.includes('/local-runtime/')).length, 0, 'opt-in entry does not start a Hello Worker');
      const launcherLanguage = async language => {
        await page.locator('[data-nav="settings"]').click();
        await page.locator('#language').selectOption(language);
        // Settings commit asynchronously to IndexedDB before render().
        await page.waitForFunction(lang => document.documentElement.lang === lang, language);
        await page.locator('[data-nav="home"]').click();
      };
      await launcherLanguage('en');
      check((await page.locator('#runtime-lab-entry').innerText()).includes('APK'), 'English opt-in entry discloses external runtime limits');
      // Retain a real existing Orbit Worker alongside the newly integrated Lab.
      await page.locator('#open-owned-runtime').click(); await wait(() => page.frames().some(frame => framePath(frame) === '/runtime/'), 'existing Orbit frame');
      const orbit = page.frames().find(frame => framePath(frame) === '/runtime/'); await orbit.locator('#add-game').click();
      await wait(async () => (await orbit.locator('.game .status').innerText()).includes('65,536'), 'actual Orbit WASM Worker ready'); await orbit.locator('.pause-game').click();
      const orbitDocument = await nativeDocument(orbit), orbitId = await orbit.locator('.game').getAttribute('data-instance'), orbitWorkers = await workers(orbit), parentDocument = await nativeDocument(page);
      frame = await showLab(page); await wait(async () => await frame.locator('html').getAttribute('lang') === 'en', 'actual initial inner language');
      eq(await page.locator('#local-runtime-lab').getAttribute('sandbox'), 'allow-scripts allow-same-origin', 'owned frame grants only its required script/storage capabilities');
      eq(framePath(frame), '/' + closure.entry, 'launcher opens exact content addressed closure');
      const labDocument = await nativeDocument(frame); row.documentObservations = [{ stage: 'initial', parent: await page.evaluate(() => performance.timeOrigin), lab: await frame.evaluate(() => performance.timeOrigin), orbit: await orbit.evaluate(() => performance.timeOrigin) }];
      await frame.locator('#install-v1').click(); await labReady(frame); eq(await frame.locator('#active-version').innerText(), '1.0.0', 'UI installed actual v1 package');
      await frame.locator('#new-label').fill('Owned Alpha'); await frame.locator('#create').click(); await labReady(frame);
      let saved = await libraryRows(frame); eq(saved.length, 1, 'actual saved definition'); const alpha = saved[0];
      await card(frame, alpha.instanceId).locator('.note-input').fill('Only Alpha note <b>inert</b>'); await card(frame, alpha.instanceId).locator('[data-action="saveNote"]').click(); await labReady(frame);
      eq(await card(frame, alpha.instanceId).locator('.note-input').inputValue(), 'Only Alpha note <b>inert</b>', 'profile note remains literal text');
      const firstRun = await runHello(frame, alpha.instanceId); checkHello(firstRun, alpha, 'built v1'); row.receipts.push(firstRun);
      await card(frame, alpha.instanceId).locator('[data-action="clone"]').click(); await labReady(frame); saved = await libraryRows(frame); eq(saved.length, 2, 'clone adds saved definition'); const clone = saved.find(value => value.instanceId !== alpha.instanceId);
      check(clone.profileId !== alpha.profileId, 'clone has independent Wut data identity'); eq(clone.note, '', 'clone never copies another profile note');
      await frame.locator('#install-v2').click(); await labReady(frame); await frame.locator('#new-version').selectOption('2.0.0'); await frame.locator('#new-label').fill('Owned Beta'); await frame.locator('#create').click(); await labReady(frame);
      const beta = (await libraryRows(frame)).find(value => value.version === '2.0.0'), secondRun = await runHello(frame, beta.instanceId); checkHello(secondRun, beta, 'built v2'); row.receipts.push(secondRun);
      await frame.locator('#install-v1').click(); await labReady(frame);
      await card(frame, alpha.instanceId).locator('.label-input').fill('Unsaved label draft'); await card(frame, alpha.instanceId).locator('.note-input').fill('Unsaved note draft');
      await page.locator('[data-nav="localFiles"]').click(); await wait(async () => await page.locator('[data-local-library]').getAttribute('data-state') === 'ready', 'existing local files UI still works');
      await launcherLanguage('th');
      check((await page.locator('#runtime-lab-entry').innerText()).includes('ทดลอง'), 'Thai opt-in entry is real'); await showLab(page);
      eq(await frame.evaluate(original => original === document, labDocument), true, 'navigation retains exact native Lab Document');
      eq(await page.evaluate(original => original === document, parentDocument), true, 'navigation retains exact native launcher Document');
      eq(await orbit.evaluate(original => original === document, orbitDocument), true, 'navigation retains existing native Orbit Document');
      eq(await orbit.locator('.game').getAttribute('data-instance'), orbitId, 'existing Orbit instance identity retained');
      const laterOrbitWorkers = await workers(orbit); eq(laterOrbitWorkers.map(({ url, terminateCalls }) => ({ url, terminateCalls })), orbitWorkers.map(({ url, terminateCalls }) => ({ url, terminateCalls })), 'no Orbit Worker replaced or terminated by Lab navigation');
      eq(await card(frame, alpha.instanceId).locator('.label-input').inputValue(), 'Unsaved label draft', 'unsaved label is not reset by navigation');
      eq(await card(frame, alpha.instanceId).locator('.note-input').inputValue(), 'Unsaved note draft', 'unsaved note is not reset by navigation');
      eq(await frame.locator('html').getAttribute('lang'), 'en', 'already-open Lab retains its initial language without reloading');
      await frame.locator('#language').selectOption('th'); eq(await frame.locator('html').getAttribute('lang'), 'th', 'Lab has actual own Thai language control');
      row.documentObservations.push({ stage: 'after-navigation', parent: await page.evaluate(() => performance.timeOrigin), lab: await frame.evaluate(() => performance.timeOrigin), orbit: await orbit.evaluate(() => performance.timeOrigin), labVisibility: await frame.evaluate(() => document.visibilityState) });
      // Hold a real native Web Lock from a second built Lab document. This is a
      // lock-conflict fixture, not a simulated active guest or a fake Worker.
      second = await context.newPage(); await second.goto(origin); await appReady(second, '0.6.1'); const other = await showLab(second);
      eq(await other.locator('html').getAttribute('lang'), 'th', 'fresh Lab follows current Thai host setting');
      await other.evaluate(async profileId => { const { profileLockName } = await import('./locks.mjs'); let acquired; const ready = new Promise(done => { acquired = done; }); window.__lockFixture = {}; window.__lockFixture.promise = navigator.locks.request(profileLockName(profileId), { mode: 'exclusive' }, async () => { acquired(); await new Promise(done => { window.__lockFixture.release = done; }); }); await ready; }, clone.profileId);
      const heldLock = await frame.evaluate(() => navigator.locks.query()); check(heldLock.held.some(value => value.mode === 'exclusive'), 'other actual document holds native exclusive lock');
      const beforeDelete = await libraryRows(frame), installed = await packageState(frame), beforeWorkers = (await workers(frame)).length;
      await card(frame, clone.instanceId).locator('[data-action="run"]').click(); await labReady(frame); check((await frame.locator('#status').innerText()).includes('profile-in-use'), 'built UI run refuses profile owned by another page');
      eq((await workers(frame)).length, beforeWorkers, 'lock refusal does not create a Worker');
      await card(frame, clone.instanceId).locator('[data-action="delete"]').click(); await frame.locator('#confirm-delete').click(); await labReady(frame); check((await frame.locator('#status').innerText()).includes('profile-in-use'), 'scoped delete refuses actual held lock'); eq(await libraryRows(frame), beforeDelete, 'locked profile data retained');
      await other.evaluate(async () => { window.__lockFixture.release(); await window.__lockFixture.promise; });
      await card(frame, clone.instanceId).locator('[data-action="delete"]').click(); await frame.locator('#cancel-delete').click(); eq(await libraryRows(frame), beforeDelete, 'cancel deletion keeps all definitions');
      await card(frame, clone.instanceId).locator('[data-action="delete"]').click(); await frame.locator('#confirm-delete').click(); await labReady(frame);
      const expectedRows = beforeDelete.filter(value => value.instanceId !== clone.instanceId); eq(await libraryRows(frame), expectedRows, 'actual scoped deletion preserves other rows and notes'); eq(await packageState(frame), installed, 'scoped profile deletion preserves installed package bytes');
      row.lockFixture = { kind: 'actual-native-lock-held-by-second-built-document', held: heldLock, before: beforeDelete, after: expectedRows, installed };
      await second.close(); second = null;
      const observed = await workers(frame); check(observed.length >= 2 && observed.every(value => value.terminateCalls === 1 && value.messages.some(message => message.trusted && message.type === 'result')), 'actual Hello Workers completed and terminated once'); row.workers = observed;
      eq(row.pageErrors, [], 'online integration has no uncaught page errors');
      // Chromium reports this for the existing trusted Orbit frame too. Same
      // origin + scripts is intentionally not an adversarial-code boundary.
      // Preserve platform warnings; successful API/output assertions, not an
      // empty warning list, establish support. Actual online errors still fail.
      row.trustedFrameWarnings = row.console.filter(value => value.type === 'warning' && value.text === 'An iframe which has both allow-scripts and allow-same-origin for its sandbox attribute can escape its sandboxing.');
      eq(row.console.filter(value => value.type === 'error'), [], 'no online console errors');
      await context.close(); context = null; await host.stop(); eq(host.listening, false, 'actual origin listener and sockets stopped');
      let hostOffline = false; try { await fetch(origin + '/uncached-' + randomUUID(), { signal: AbortSignal.timeout(4000) }); } catch { hostOffline = true; } eq(hostOffline, true, 'host uncached negative control fails offline');
      await launch(false); const cold = await page.goto(origin); eq(cold.status(), 200, 'actual cold process loads cached app shell'); await appReady(page, '0.6.1');
      const status = await shellStatus(page, 'controller'); eq([status?.build, status?.ready, status?.state], [candidate.manifest.build, true, 'activated'], 'actual root controller acknowledges exact complete shell');
      frame = await showLab(page); eq(await libraryRows(frame), expectedRows, 'browser process restart preserves exact saved Wut profiles'); eq(await packageState(frame), installed, 'cold offline reads exact installed package state and bytes');
      eq((await workers(frame)).length, 0, 'saved definitions do not restore or auto-start a runtime');
      const coldRun = await runHello(frame, alpha.instanceId); checkHello(coldRun, alpha, 'cold offline explicit run'); check(coldRun.jobId !== firstRun.jobId && coldRun.job.result.workerId !== firstRun.job.result.workerId, 'explicit offline run creates fresh actual job and Worker'); row.receipts.push(coldRun);
      // A current content-addressed route must work directly, including the HTML
      // alias, with the server really gone. No test-only service worker is used.
      const direct = await context.newPage(); const directResponse = await direct.goto(origin + '/' + closure.entry + 'index.html'); eq(directResponse.status(), 200, 'offline canonical Lab HTML alias resolves through owned root worker'); await labReady(direct); eq(await libraryRows(direct), expectedRows, 'direct offline Lab uses same Wut-only durable data'); await direct.close();
      const negative = await page.evaluate(async () => { try { await fetch('/uncached-owned-negative-' + crypto.randomUUID(), { cache: 'no-store', signal: AbortSignal.timeout(4000) }); return false; } catch { return true; } }); eq(negative, true, 'uncached browser negative control fails offline');
      row.offline = { hostOffline, browserNegative: negative, fromServiceWorker: cold.fromServiceWorker(), controller: status, restartedSavedRows: expectedRows };
      // Explicit synthetic prior-manifest fixture exercises the newly added
      // compatibility branch. It is NOT a released earlier Lab/version.
      const priorHash = '0123456789abcdef01234567', priorPrefix = '/local-runtime/' + priorHash + '/', ownedPath = priorPrefix + 'runtime-library/main.mjs', unknownPath = priorPrefix + 'runtime-library/unlisted.mjs', priorHtml = priorPrefix + 'runtime-library/';
      const priorBytes = await readFile(join(candidate.snapshot, 'local-runtime', closure.build, 'runtime-library/main.mjs'), 'utf8');
      await page.evaluate(async ({ ownedPath, unknownPath, priorHtml, priorBytes }) => { const name = 'wut-web-shell:/:test-owned-prior-manifest'; const cache = await caches.open(name); const manifest = { schema: 1, base: '/', build: 'test-owned-prior-manifest', assets: [{ path: ownedPath }, { path: priorHtml }] }; await cache.put('/shell-manifest.json', new Response(JSON.stringify(manifest), { headers: { 'Content-Type': 'application/json' } })); await cache.put(ownedPath, new Response(priorBytes, { headers: { 'Content-Type': 'text/javascript' } })); await cache.put(unknownPath, new Response('must-not-be-exposed')); await cache.put(priorHtml, new Response('<!doctype html><title>Owned prior-cache fixture</title><p>Explicit test fixture</p>', { headers: { 'Content-Type': 'text/html' } })); }, { ownedPath, unknownPath, priorHtml, priorBytes });
      eq(row.pageErrors, [], 'no product page errors before deliberate prior-manifest network rejection');
      row.phase = 'prior-manifest-negative-control';
      const priorRead = await page.evaluate(async ({ ownedPath, unknownPath }) => { const response = await fetch(ownedPath); const bytes = await response.arrayBuffer(); let refused = false; try { await fetch(unknownPath); } catch { refused = true; } return { status: response.status, sha256: [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join(''), refused }; }, { ownedPath, unknownPath });
      eq(priorRead, { status: 200, sha256: hash(priorBytes), refused: true }, 'prior exact manifest exposes listed owned bytes only, never unlisted cache entry');
      const priorPage = await context.newPage(); eq((await priorPage.goto(origin + priorHtml + 'index.html')).status(), 200, 'prior manifest canonical owned HTML route remains available'); eq(await priorPage.title(), 'Owned prior-cache fixture', 'actual prior manifest HTML fixture bytes'); await priorPage.close();
      await page.evaluate(() => caches.delete('wut-web-shell:/:test-owned-prior-manifest'));
      row.priorManifestFixture = { synthetic: true, releasedUpgradeClaim: false, paths: { ownedPath, unknownPath, priorHtml }, ...priorRead };
      // WPE reports the intentionally rejected SW respondWith/network promise as
      // pageerror even though the requesting fetch was caught. Keep both raw
      // events, constrain them to this exact offline negative-control interval,
      // and never filter unrelated exceptions or failures of the listed bytes.
      row.expectedNegativeControlErrors = (row.pageErrorObservations ?? []).filter(value => value.phase === 'prior-manifest-negative-control' && value.pageUrl === page.url() &&
        (value.message === 'FetchEvent.respondWith received an error: TypeError: Load failed' || value.message.startsWith('Fetch API cannot load ') && value.message.endsWith(unknownPath + '.')));
      check(row.expectedNegativeControlErrors.length <= 2, 'at most the two observed native offline-rejection diagnostics');
      eq((row.pageErrorObservations ?? []).filter(value => !row.expectedNegativeControlErrors.includes(value)), [], 'no unexpected product page errors');
      eq(row.offOriginRequests, [], 'all traffic stayed on owned local origin'); row.status = 'passed';
    } catch (error) { row.status = 'failed'; row.error = String(error.stack || error); if (page && name === 'chromium') await page.screenshot({ path: join(output, name + '-failure.png'), fullPage: true }).catch(() => {}); }
    finally { await context?.close(); await rm(profile, { recursive: true, force: true }); row.ownedProfileRemoved = true; row.assertions = assertions - before; await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
  }
  eq(await inventory(candidate.snapshot), candidate.files, 'frozen built distribution unchanged');
  for (const [path, expected] of Object.entries(sourceHashes)) eq(hash(await readFile(join(root, path))), expected, 'harness/source unchanged: ' + path);
  eq(localRuntimeSnapshot(), closure, 'single experimental module source unchanged while tested');
  report.status = report.engines.length === selected.length && report.engines.every(row => row.status === 'passed') ? 'passed' : 'failed';
} finally { await host.stop(); report.assertions = assertions; report.finished = new Date().toISOString(); await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify({ status: report.status, assertions, engines: report.engines.map(({ engine, status, assertions, error }) => ({ engine, status, assertions, error })), report: join(output, 'report.json') }, null, 2));
if (report.status !== 'passed') process.exitCode = 1;
