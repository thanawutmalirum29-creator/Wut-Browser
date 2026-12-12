import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { engines, observe, appReady, shellReady, wait, framePath, showLab, labReady, libraryRows, card } from './local-runtime-support.mjs';
import { downloadObservation, classifyDownloadConsole } from './local-runtime-download-observation.mjs';

// This disposable profile alone loses one known cached Download HTML entry.
// It cannot contaminate the independent complete-shell cold-offline profile.
export async function qualifyDownloadRetry({ name, host, candidate, closure, eq, check }) {
  const profile = await mkdtemp(join(tmpdir(), 'wut-download-http503-' + name + '-'));
  const result = { engine: name, kind: 'actual-owned-download-http503-once', status: 'running', separateDisposableProfile: true, pageErrors: [], console: [], offOriginRequests: [], started: new Date().toISOString() };
  const path = '/local-runtime/' + closure.build + '/download-manager/';
  const executablePath = process.env['WUT_TEST_' + name.toUpperCase() + '_EXECUTABLE'];
  const requestStart = host.requests.length, faultStart = host.faults.length; let context, observation;
  try {
    host.setBuild(candidate);
    context = await engines[name].launchPersistentContext(profile, { headless: true, viewport: { width: 1320, height: 1000 }, ignoreHTTPSErrors: false, ...(executablePath ? { executablePath } : {}) }); result.browser = context.browser().version();
    await observe(context, host.origin, result, false); observation = downloadObservation(context, host.origin, result);
    const page = await context.newPage(); await page.goto(host.origin); await appReady(page, '0.2.1'); await shellReady(page, candidate.manifest.build); await page.reload(); await appReady(page, '0.2.1');
    await page.locator('[data-nav=settings]').click(); await page.locator('#language').selectOption('en'); await page.locator('[data-nav=home]').click();
    observation.begin('retry-orbit', 'orbit', candidate); await page.locator('#open-owned-runtime').click();
    await wait(() => page.frames().some(frame => framePath(frame) === '/runtime/'), 'actual Orbit before failed Download navigation');
    const orbit = page.frames().find(frame => framePath(frame) === '/runtime/');
    await orbit.locator('#add-game').click(); await wait(async () => (await orbit.locator('.game .status').innerText()).includes('65,536'), 'actual Orbit WASM before retry'); await orbit.locator('.pause-game').click(); await observation.complete(page);
    const parentDocument = await page.evaluateHandle(() => document), orbitDocument = await orbit.evaluateHandle(() => document), orbitId = await orbit.locator('.game').getAttribute('data-instance');
    const workerBefore = await orbit.evaluate(() => __ownedWorkerObservations.map(({ url, terminateCalls }) => ({ url, terminateCalls })));
    eq(workerBefore.length, 1, 'one actual game Worker before failed Download'); eq(workerBefore[0].terminateCalls, 0, 'game Worker is still alive');
    observation.begin('retry-library', 'library', candidate); const library = await showLab(page); await observation.complete(page);
    await library.locator('#new-label').fill('Keep this Library row'); await library.locator('#create').click(); await labReady(library);
    const saved = (await libraryRows(library))[0]; await card(library, saved.instanceId).locator('.note-input').fill('Keep this note'); await card(library, saved.instanceId).locator('[data-action=saveNote]').click(); await labReady(library);
    const savedRows = await libraryRows(library), libraryDocument = await library.evaluateHandle(() => document);
    await card(library, saved.instanceId).locator('.label-input').fill('Keep this unsaved draft');
    result.cacheEviction = await page.evaluate(async ({ build, path }) => {
      const name = 'wut-web-shell:/:' + build, cache = await caches.open(name), response = await cache.match(path); if (!response) throw new Error('missing-precondition-cached-download-html');
      const bytes = await response.arrayBuffer(), sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
      return { name, path, originalSha256: sha256, deleted: await cache.delete(path), absent: !await cache.match(path) };
    }, { build: candidate.manifest.build, path });
    eq(result.cacheEviction.originalSha256, closure.files.find(file => file.path === 'download-manager/index.html').sha256, 'one evicted Download HTML matches actual integrity-checked source');
    eq([result.cacheEviction.deleted, result.cacheEviction.absent], [true, true], 'exactly the targeted native cache entry is absent');
    const navigationStart = host.requests.length;
    result.preparationRequests = host.requests.slice(requestStart, navigationStart).filter(value => value.path === path);
    eq(result.preparationRequests.map(value => value.status), [200], 'actual shell preparation fetched this HTML before targeted eviction');
    result.navigationStart = navigationStart;
    host.failDownloadOnce(path); observation.begin('retry-download503', 'downloads', candidate, { expectedStatus: 503 });
    await page.locator('#open-local-downloads').click(); await page.locator('#retry-local-downloads').waitFor({ state: 'visible' });
    eq(await page.locator('#retry-local-downloads').isEnabled(), true, 'actual failed initial load exposes explicit Retry');
    const failedFrame = page.frames().find(frame => framePath(frame) === path), failedDocument = await failedFrame.evaluateHandle(() => document), failedElement = await page.locator('#local-downloads').elementHandle();
    eq(await failedFrame.title(), 'Owned initial Download HTTP 503 fixture', 'actual server error Document was displayed'); await observation.complete(page);
    eq(await failedFrame.evaluate(() => __ownedWorkerObservations.length), 0, 'error response never creates a Hello Worker');
    const navigations = () => host.requests.slice(navigationStart).filter(value => value.path === path);
    eq(navigations().map(value => value.status), [503], 'one actual armed origin failure, no retry loop');
    await page.locator('#show-runtime-library').click(); await page.locator('#open-local-downloads').click();
    eq(await failedFrame.evaluate(original => original === document, failedDocument), true, 'changing inner views keeps failed Document until explicit retry'); eq(navigations().map(value => value.status), [503], 'view return performs no automatic retry');
    observation.begin('retry-download200', 'downloads', candidate); await page.locator('#retry-local-downloads').click();
    await wait(() => page.frames().some(frame => frame !== failedFrame && framePath(frame) === path), 'explicit retry replaces only failed Download iframe');
    const recovered = page.frames().find(frame => frame !== failedFrame && framePath(frame) === path);
    await wait(async () => !await recovered.locator('#create').isDisabled() && await recovered.locator('#status').getAttribute('data-state') !== 'working', 'recovered Download initialized'); await observation.complete(page);
    await wait(async () => await page.locator('#retry-local-downloads').isHidden() && await page.locator('#retry-local-downloads').isDisabled(), 'ready frame disables and hides Retry');
    eq(await page.locator('#local-downloads').count(), 1, 'exactly one Download frame after retry'); eq(failedFrame.isDetached(), true, 'failed frame alone detached'); eq(navigations().map(value => value.status), [503, 200], 'explicit click produces exactly one actual successful navigation');
    eq(await recovered.locator('html').getAttribute('lang'), 'en', 'new Download uses actual first-open language handler'); eq(await recovered.evaluate(() => __ownedWorkerObservations.length), 0, 'retry only initializes UI, not execution');
    eq(await page.evaluate(original => original === document, parentDocument), true, 'retry retains native parent Document'); eq(await library.evaluate(original => original === document, libraryDocument), true, 'retry retains native Library Document'); eq(await orbit.evaluate(original => original === document, orbitDocument), true, 'retry retains native game Document');
    eq(await orbit.locator('.game').getAttribute('data-instance'), orbitId, 'actual game instance unchanged'); eq(await orbit.evaluate(() => __ownedWorkerObservations.map(({ url, terminateCalls }) => ({ url, terminateCalls }))), workerBefore, 'game Worker is never replaced or terminated');
    eq(await libraryRows(library), savedRows, 'Library record and note unchanged'); eq(await card(library, saved.instanceId).locator('.label-input').inputValue(), 'Keep this unsaved draft', 'actual unsaved sibling draft retained');
    const recoveredDocument = await recovered.evaluateHandle(() => document);
    // These two explicitly synthetic stale-event probes supplement the actual
    // trusted Retry click above; they are not claimed as real navigation input.
    await page.locator('#retry-local-downloads').evaluate(button => button.dispatchEvent(new Event('click'))); await failedElement.evaluate(element => element.dispatchEvent(new Event('load')));
    eq(await page.locator('#local-downloads-recovery').isHidden(), true, 'late failed-frame event cannot change healthy recovery UI'); eq(await recovered.evaluate(original => original === document, recoveredDocument), true, 'late synthetic retry cannot replace loaded Document'); eq(navigations().map(value => value.status), [503, 200], 'late synthetic events make no network request');
    result.syntheticStaleEventControls = ['inactive retry click', 'removed failed iframe load']; result.retainedOrbitId = orbitId; result.workerBefore = workerBefore;
    await observation.flush(); result.consoleClassification = classifyDownloadConsole(result, host.origin);
    eq(result.pageErrors, [], 'no uncaught error during real failed navigation and explicit recovery'); eq(result.offOriginRequests, [], 'all retry traffic stays on owned origin'); check(result.documentResponses.some(response => response.url === host.origin + path && response.status === 503), 'native browser observed actual 503');
    result.status = 'passed'; return result;
  } catch (error) { result.status = 'failed'; result.error = String(error.stack || error); return result; }
  finally { await observation?.flush(); await context?.close(); result.requests = host.requests.slice(requestStart); result.faults = host.faults.slice(faultStart); await rm(profile, { recursive: true, force: true }); result.profileRemoved = true; result.finished = new Date().toISOString(); }
}
