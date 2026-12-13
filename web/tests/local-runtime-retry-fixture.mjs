import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { engines, observe, appReady, shellReady, wait, framePath, labReady } from './local-runtime-support.mjs';

// Separate disposable profile: its deliberate one-entry cache eviction cannot
// contaminate the untouched complete-shell/cold-offline qualification profile.
export async function qualifyInitialRetry({ name, host, candidate, closure, eq, check }) {
  const profile = await mkdtemp(join(tmpdir(), 'wut-lab-http503-' + name + '-'));
  const result = { kind: 'actual-owned-http503-once', separateDisposableProfile: true, pageErrors: [], console: [], offOriginRequests: [], responses: [], started: new Date().toISOString() };
  const executablePath = process.env['WUT_TEST_' + name.toUpperCase() + '_EXECUTABLE']; let context;
  try {
    context = await engines[name].launchPersistentContext(profile, { headless: true, viewport: { width: 1320, height: 1000 }, ignoreHTTPSErrors: false, ...(executablePath ? { executablePath } : {}) }); result.browser = context.browser().version();
    await observe(context, host.origin, result); const page = await context.newPage();
    page.on('response', response => { if (new URL(response.url()).pathname === '/' + closure.entry) result.responses.push({ url: response.url(), status: response.status(), fromServiceWorker: response.fromServiceWorker() }); });
    await page.goto(host.origin); await appReady(page, '0.3.3'); await shellReady(page, candidate.manifest.build); await page.reload(); await appReady(page, '0.3.3');
    await page.locator('[data-nav="settings"]').click(); await page.locator('#language').selectOption('en'); await page.locator('[data-nav="home"]').click(); await page.locator('#open-owned-runtime').click();
    await wait(() => page.frames().some(frame => framePath(frame) === '/runtime/'), 'real Orbit before HTTP failure'); const orbit = page.frames().find(frame => framePath(frame) === '/runtime/');
    await orbit.locator('#add-game').click(); await wait(async () => (await orbit.locator('.game .status').innerText()).includes('65,536'), 'Orbit real WASM before retry'); await orbit.locator('.pause-game').click();
    const parentDocument = await page.evaluateHandle(() => document), orbitDocument = await orbit.evaluateHandle(() => document), orbitId = await orbit.locator('.game').getAttribute('data-instance');
    const workerBefore = await orbit.evaluate(() => __ownedWorkerObservations.map(({ url, terminateCalls }) => ({ url, terminateCalls })));
    eq(workerBefore.length, 1, 'one actual Orbit Worker exists before the failed Lab'); eq(workerBefore[0].terminateCalls, 0, 'Orbit Worker is still alive');
    result.cacheEviction = await page.evaluate(async ({ build, path }) => { const name = 'wut-web-shell:/:' + build, cache = await caches.open(name), response = await cache.match(path); if (!response) throw new Error('missing-precondition-cached-lab-html'); const bytes = await response.arrayBuffer(), sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join(''); const deleted = await cache.delete(path); return { name, path, originalSha256: sha256, deleted, absent: !await cache.match(path) }; }, { build: candidate.manifest.build, path: '/' + closure.entry });
    eq(result.cacheEviction.originalSha256, closure.files.find(file => file.path === 'runtime-library/index.html').sha256, 'fault evicts the exact originally integrity-checked Lab HTML');
    eq([result.cacheEviction.deleted, result.cacheEviction.absent], [true, true], 'fixture removes only its one native cache entry');
    const requestStart = host.requests.length, faultStart = host.faults.length; host.failLabOnce('/' + closure.entry);
    await page.locator('[data-nav="home"]').click(); await page.locator('#open-local-runtime-lab').click();
    await page.locator('#retry-local-runtime-lab').waitFor({ state: 'visible' }); eq(await page.locator('#retry-local-runtime-lab').isEnabled(), true, 'HTTP failure exposes a real enabled retry control');
    await wait(() => result.responses.some(value => value.status === 503), 'actual browser HTTP 503 response observed');
    eq(host.faults.length - faultStart, 1, 'actual origin sends exactly one armed HTTP 503');
    const failedFrame = page.frames().find(frame => framePath(frame) === '/' + closure.entry), failedDocument = await failedFrame.evaluateHandle(() => document), failedElement = await page.locator('#local-runtime-lab').elementHandle();
    eq(await failedFrame.title(), 'Owned initial-load HTTP 503 fixture', 'failed frame contains actual origin response, not a mocked result');
    eq(await failedFrame.evaluate(() => __ownedWorkerObservations.length), 0, 'failed initial Lab created no Hello Worker');
    const navigationRequests = () => host.requests.slice(requestStart).filter(value => value.path === '/' + closure.entry);
    eq(navigationRequests().map(value => value.status), [503], 'failed initial navigation has one real HTTP request');
    await page.locator('[data-nav="settings"]').click(); await page.locator('[data-nav="home"]').click(); await page.locator('#open-local-runtime-lab').click();
    eq(await failedFrame.evaluate(original => original === document, failedDocument), true, 'changing views does not retry or replace failed initial Document');
    eq(navigationRequests().map(value => value.status), [503], 'returning to the failed Lab makes no automatic retry request');
    eq(await page.evaluate(original => original === document, parentDocument), true, 'failed navigation preserves launcher Document'); eq(await orbit.evaluate(original => original === document, orbitDocument), true, 'failed navigation preserves Orbit Document');
    await page.locator('#retry-local-runtime-lab').click();
    await wait(() => page.frames().some(frame => frame !== failedFrame && framePath(frame) === '/' + closure.entry), 'explicit retry creates only a new Lab frame'); const recovered = page.frames().find(frame => frame !== failedFrame && framePath(frame) === '/' + closure.entry); await labReady(recovered);
    await wait(async () => await page.locator('#retry-local-runtime-lab').isHidden() && await page.locator('#retry-local-runtime-lab').isDisabled(), 'successful initialized Lab disables and hides retry');
    eq(await page.locator('#local-runtime-lab').count(), 1, 'only one Lab frame after recovery'); eq(failedFrame.isDetached(), true, 'only failed frame is detached');
    eq(navigationRequests().map(value => value.status), [503, 200], 'user retry makes exactly one real successful HTTP navigation');
    eq(await recovered.locator('html').getAttribute('lang'), 'en', 'recovered UI uses real first-open language handler'); eq(await recovered.evaluate(() => __ownedWorkerObservations.length), 0, 'recovery never auto-runs Hello');
    eq(await page.evaluate(original => original === document, parentDocument), true, 'retry retains exact launcher Document'); eq(await orbit.evaluate(original => original === document, orbitDocument), true, 'retry retains exact Orbit Document'); eq(await orbit.locator('.game').getAttribute('data-instance'), orbitId, 'retry retains existing game instance');
    eq(await orbit.evaluate(() => __ownedWorkerObservations.map(({ url, terminateCalls }) => ({ url, terminateCalls }))), workerBefore, 'retry never creates or terminates another Orbit Worker');
    const recoveredDocument = await recovered.evaluateHandle(() => document);
    // Explicit synthetic stale-event probes, separate from the trusted click:
    // a loaded frame must not be replaceable through the old retry listener.
    await page.locator('#retry-local-runtime-lab').evaluate(button => button.dispatchEvent(new Event('click')));
    await failedElement.evaluate(element => element.dispatchEvent(new Event('load')));
    eq(await page.locator('#local-runtime-lab-recovery').isHidden(), true, 'late event from removed failed frame cannot change current recovery state');
    eq(await recovered.evaluate(original => original === document, recoveredDocument), true, 'loaded frame ignores stale retry event'); eq(navigationRequests().map(value => value.status), [503, 200], 'stale retry event cannot reload a loaded Lab');
    result.originResponses = navigationRequests(); result.faultResponses = host.faults.slice(faultStart); result.retainedOrbitId = orbitId; result.workerBefore = workerBefore; result.workerAfter = await orbit.evaluate(() => __ownedWorkerObservations.map(({ url, terminateCalls }) => ({ url, terminateCalls })));
    eq(result.pageErrors, [], 'actual HTTP-error response and recovery have no uncaught product error'); eq(result.offOriginRequests, [], 'retry fixture stays on owned local origin');
    check(result.responses.some(value => value.status === 200), 'browser observed successful retry response'); result.status = 'passed'; return result;
  } catch (error) { result.status = 'failed'; result.error = String(error.stack || error); return result; }
  finally { await context?.close(); await rm(profile, { recursive: true, force: true }); result.profileRemoved = true; result.finished = new Date().toISOString(); }
}
