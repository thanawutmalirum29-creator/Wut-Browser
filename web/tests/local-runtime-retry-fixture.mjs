import { webTools } from './helpers/web-tools.mjs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { engines, observe, appReady, shellReady, wait, framePath, labReady, staticOrigin, hash } from './local-runtime-support.mjs';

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
    await page.goto(host.origin); await appReady(page, '0.5.9'); await shellReady(page, candidate.manifest.build); await page.reload(); await appReady(page, '0.5.9');
    await webTools(page);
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
    eq(await failedFrame.title(), 'Wut Browser unavailable', 'real origin HTTP failure becomes only the fixed inert worker document');
    eq(await failedFrame.locator('script,img').count(), 0, 'unverified origin error markup cannot execute or load resources');
    eq(host.requests.slice(requestStart).filter(value => value.path.startsWith('/owned-unverified-error-')), [], 'origin error script and image are never requested');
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

// Actual service worker + owned HTTP server. Faults are served by the origin,
// never browser route mocks. This profile is separate from cold-offline proof.
export async function qualifyShellRecovery({ name, candidate, closure, eq, check }) {
  const workerSource = await readFile(join(candidate.snapshot, 'sw.js'), 'utf8');
  const configuration = JSON.parse(/^const SHELL = (\{.*\});$/m.exec(workerSource)[1]);
  const stable = configuration.channels.stable, previewCache = 'wut-web-shell:/:' + configuration.build;
  const stableCache = 'wut-web-rollback:/:' + stable.build, lab = '/' + closure.entry;
  const expected = (assets, path) => assets.find(asset => asset.path === path).integrity;
  const digest = integrity => Buffer.from(integrity.slice(7), 'base64').toString('hex');
  const file = path => join(candidate.snapshot, path.slice(1) + (path.endsWith('/') ? 'index.html' : ''));
  const faults = new Map();
  const result = { status:'running', workerSha256:hash(workerSource), steps:[], pageErrors:[], console:[], offOriginRequests:[], origin:'', responses:[], started:new Date().toISOString() };
  const host = await staticOrigin(candidate, { beforeResponse:async ({ request, response, url, observed }) => {
    if (url.pathname === '/sw.js') observed.serviceWorker = request.headers['service-worker'] || null;
    const fault = faults.get(url.pathname); if (!fault) return false;
    const contentType = fault.contentType || (url.pathname.endsWith('.js') || url.pathname.endsWith('.mjs') ? 'text/javascript' : url.pathname.endsWith('.json') ? 'application/json' : 'text/html; charset=utf-8');
    fault.requests = (fault.requests || 0) + 1;
    if (fault.headers) for (const [key,value] of Object.entries(fault.headers)) response.setHeader(key,value);
    if (fault.kind === 'redirect') { observed.status = 302; response.writeHead(302,{Location:'/owned-unverified-redirect'}).end(); return true; }
    if (fault.kind === 'hold') {
      observed.status = 200; response.writeHead(200,{'Content-Type':contentType,'Cache-Control':'no-store'});
      response.write(fault.bytes.subarray(0, Math.min(32, fault.bytes.length)));
      (fault.waiters ??= []).push(() => { if (!response.destroyed) response.end(fault.bytes.subarray(Math.min(32, fault.bytes.length))); });
      response.on('close', () => { if (!response.writableEnded) { observed.aborted = true; fault.aborted = (fault.aborted || 0) + 1; } });
      return true;
    }
    observed.status = fault.status || 200;
    response.writeHead(observed.status,{'Content-Type':contentType,'Cache-Control':'no-store'}).end(fault.bytes);
    return true;
  } });
  result.origin = host.origin;
  let browser;
  const step = async (title, task) => {
    result.phase = title; const row = {title,status:'running'}; result.steps.push(row);
    try { await task(); row.status = 'passed'; } catch (error) { row.status = 'failed'; throw error; }
  };
  try {
    const executablePath = process.env['WUT_TEST_' + name.toUpperCase() + '_EXECUTABLE'];
    browser = await engines[name].launch({headless:true,...(name === 'chromium' ? {chromiumSandbox:true} : {}),...(executablePath ? {executablePath} : {})});
    result.browser = browser.version();
    const context = await browser.newContext({viewport:{width:1320,height:1000}});
    // No route interception: these checks must go through the real worker and origin.
    await observe(context, host.origin, result, false);
    const page = await context.newPage();
    page.on('response', response => result.responses.push({path:new URL(response.url()).pathname,status:response.status(),fromServiceWorker:response.fromServiceWorker(),csp:response.headers()['content-security-policy'] || ''}));
    await page.goto(host.origin); await appReady(page,'0.5.9'); await shellReady(page,configuration.build); await page.reload(); await appReady(page,'0.5.9');
    await webTools(page);
    eq(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL), host.origin + '/sw.js', 'recovery uses actual root controller');
    const document = await page.evaluateHandle(() => window.document);
    const controller = await page.evaluateHandle(() => navigator.serviceWorker.controller);
    await page.evaluate(() => localStorage.setItem('owned-recovery-sentinel','keep-this-exact-value'));
    const control = data => page.evaluate(data => new Promise((resolve,reject) => {
      const channel = new MessageChannel(), timer = setTimeout(() => reject(Error('worker-reply-timeout')),15000);
      channel.port1.onmessage = event => { clearTimeout(timer); channel.port1.close(); resolve(event.data); };
      navigator.serviceWorker.controller.postMessage(data,[channel.port2]);
    }), data);
    const selected = async () => (await control({type:'WUT_CHANNELS'})).active;
    const choose = async channel => eq(await control({type:'WUT_CHOOSE_CHANNEL',build:configuration.build,channel}),{ok:true}, 'explicit test protocol chooses ' + channel);
    const evict = async (cache,path) => eq(await page.evaluate(async ({cache,path}) => (await caches.open(cache)).delete(path),{cache,path}),true,'one exact cached asset was present before eviction');
    const cached = (cache,path) => page.evaluate(async ({cache,path}) => {
      const response = await (await caches.open(cache)).match(path); if (!response) return null;
      const bytes = await response.arrayBuffer(); return {sha256:[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join(''),csp:response.headers.get('Content-Security-Policy'),contentType:response.headers.get('Content-Type')};
    },{cache,path});
    const read = (path,count = 1) => page.evaluate(async ({path,count}) => Promise.all(Array.from({length:count},async () => {
      try { const response = await fetch(path,{cache:'no-store'}), bytes = await response.arrayBuffer(); return {status:response.status,sha256:[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('')}; }
      catch { return {failed:true}; }
    })),{path,count});
    const navigation = async path => {
      await page.evaluate(path => {
        document.querySelector('#owned-recovery-probe')?.remove();
        const frame = document.createElement('iframe'); frame.id = 'owned-recovery-probe';
        window.__ownedRecoveryNavigation = [];
        for (const type of ['load','error']) frame.addEventListener(type,event => __ownedRecoveryNavigation.push({type,trusted:event.isTrusted}));
        frame.src = path; document.body.append(frame);
      },path);
      await page.waitForFunction(() => __ownedRecoveryNavigation.some(event => event.type === 'load'));
      const frame = page.frames().find(frame => framePath(frame) === path);
      check(frame,'native navigation committed at the requested canonical path');
      return frame;
    };
    const removeProbe = () => page.evaluate(() => document.querySelector('#owned-recovery-probe')?.remove());
    const assertUnavailable = async frame => {
      eq(await frame.title(),'Wut Browser unavailable','failed navigation loads only the constant safe document');
      eq(await frame.locator('script,img,iframe').count(),0,'failed navigation never contains active origin markup');
      eq(await page.evaluate(() => window.__ownedUnverifiedExecuted || false),false,'unverified origin script never executes');
      const response = result.responses.filter(row => row.path === framePath(frame)).at(-1);
      eq(response.status,503,'real worker response is HTTP503');
      check(response.csp.includes("default-src 'none'") && response.csp.includes('sandbox'),'error document has restrictive script and sandbox policy');
      await removeProbe();
    };
    const workerScriptCheck = row => row.path === '/sw.js' && row.method === 'GET' && row.status === 200 && row.serviceWorker === 'script';
    // Browsers may independently revalidate the unchanged worker during these
    // requests. Keep that native trace; it is not a fallback asset download.
    const pathsSince = start => host.requests.slice(start).filter(row => !workerScriptCheck(row)).map(row => row.path);
    const sentinel = async () => {
      eq(await page.evaluate(original => original === window.document,document),true,'repair keeps the launcher Document');
      eq(await page.evaluate(() => localStorage.getItem('owned-recovery-sentinel')),'keep-this-exact-value','repair keeps owned data');
    };

    await step('concurrent-preview-miss-has-one-verified-download',async () => {
      const path = '/lab/playground.js', bytes = await readFile(file(path)); await evict(previewCache,path);
      const fault = {kind:'hold',bytes}; faults.set(path,fault);
      const pending = read(path,2); await wait(() => fault.waiters?.length === 1,'one held origin body for concurrent Preview reads');
      eq(fault.requests,1,'concurrent requests share exactly one repair'); fault.waiters[0]();
      eq(await pending,[{status:200,sha256:hash(bytes)},{status:200,sha256:hash(bytes)}],'both callers receive complete independent verified bodies');
      faults.delete(path); eq((await cached(previewCache,path)).sha256,digest(expected(configuration.assets,path)),'repair cache contains only the pinned Preview hash');
    });
    await step('gzip-repair-preserves-native-response-semantics',async () => {
      const path = '/lab/playground.js', bytes = await readFile(file(path)), compressed = gzipSync(bytes);
      await evict(previewCache,path);
      faults.set(path,{kind:'body',bytes:compressed,headers:{'Content-Encoding':'gzip','Content-Length':String(compressed.length)}});
      const exact = [{status:200,sha256:hash(bytes)}];
      eq(await read(path),exact,'real gzip origin response verifies decoded pinned bytes');
      eq(await read(path),exact,'cached original response still decodes to exact bytes');
      eq(faults.get(path).requests,1,'compressed repair was cached after one real request'); faults.delete(path);
      eq((await cached(previewCache,path)).contentType,'text/javascript','repaired script preserves its real MIME type');
      const frame = await navigation('/lab/'); await frame.waitForFunction(() => document.getElementById('document').textContent.length === 36);
      check((await frame.locator('#document').innerText()).length === 36,'cached compressed script actually executes in its owned page'); await removeProbe();
    });
    await step('modified-navigation-is-inert-and-retry-fetches-again',async () => {
      await evict(previewCache,lab);
      faults.set(lab,{kind:'body',bytes:Buffer.from('<!doctype html><title>Unverified origin code</title><script>parent.__ownedUnverifiedExecuted=true</script>'),headers:{'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; frame-ancestors 'self'"}});
      await assertUnavailable(await navigation(lab)); eq(await cached(previewCache,lab),null,'modified200 was never cached');
      eq(faults.get(lab).requests,1,'invalid origin response was really requested once'); faults.delete(lab);
      const frame = await navigation(lab); await labReady(frame); await removeProbe();
      eq((await cached(previewCache,lab)).sha256,digest(expected(configuration.assets,lab)),'fresh explicit retry repairs exact Preview bytes');
    });
    await step('redirect-is-rejected-without-following',async () => {
      await evict(previewCache,lab); const start = host.requests.length; faults.set(lab,{kind:'redirect'});
      await assertUnavailable(await navigation(lab)); eq(pathsSince(start),[lab],'redirect target was never requested');
      eq(await cached(previewCache,lab),null,'redirect response was never cached'); faults.delete(lab);
      const frame = await navigation(lab); await labReady(frame); await removeProbe();
    });
    await step('body-timeout-aborts-and-clears-the-flight',async () => {
      await evict(previewCache,lab); const fault = {kind:'hold',bytes:await readFile(file(lab))}; faults.set(lab,fault);
      const started = Date.now(); await assertUnavailable(await navigation(lab)); result.bodyTimeoutMs = Date.now()-started;
      check(result.bodyTimeoutMs >= 9000 && result.bodyTimeoutMs < 15000,'deadline bounds the body after real response headers');
      await wait(() => fault.aborted === 1,'timed-out real origin request is aborted'); eq(await cached(previewCache,lab),null,'partial timed-out body was never cached');
      faults.delete(lab); const frame = await navigation(lab); await labReady(frame); await removeProbe();
      eq((await cached(previewCache,lab)).sha256,digest(expected(configuration.assets,lab)),'timeout does not poison a later explicit repair');
    });
    await step('stopped-origin-is-inert-and-online-retry-keeps-data',async () => {
      await evict(previewCache,lab); await host.stop(); eq(host.listening,false,'actual listener and sockets stopped');
      await assertUnavailable(await navigation(lab)); eq(await cached(previewCache,lab),null,'offline failure is not cached');
      await host.start(); const frame = await navigation(lab); await labReady(frame); await removeProbe();
      eq(await selected(),'preview','offline recovery never changes channel'); await sentinel();
    });
    await step('held-preview-response-cannot-cross-a-channel-change',async () => {
      const path = '/lab/playground.js'; await evict(previewCache,path);
      const fault = {kind:'hold',bytes:await readFile(file(path))}; faults.set(path,fault);
      const pending = read(path); await wait(() => fault.waiters?.length === 1,'Preview repair held before selection change');
      await choose('stable'); fault.waiters[0]();
      eq(await pending,[{failed:true}],'old-channel in-flight bytes are refused after selection changes'); faults.delete(path);
      eq((await cached(previewCache,path)).sha256,digest(expected(configuration.assets,path)),'old request repairs only the Preview cache');
      eq(await selected(),'stable','repair never changes the committed selection');
      eq(await read(path),[{status:200,sha256:digest(expected(stable.assets,path))}],'next request uses only selected Stable bytes');
    });
    await step('corrupt-stable-bundle-never-falls-back-to-current-assets',async () => {
      const path = '/lab/'; await evict(stableCache,path); const start = host.requests.length;
      faults.set(stable.path,{kind:'body',bytes:Buffer.from('{}')});
      eq(await read(path,2),[{failed:true},{failed:true}],'corrupt pinned bundle rejects both Stable requests');
      eq(pathsSince(start),[stable.path],'Stable repair downloads only its pinned bundle once');
      eq(await cached(stableCache,path),null,'invalid bundle never supplies Stable bytes'); faults.delete(stable.path);
      eq(await selected(),'stable','failed Stable repair preserves selection');
    });
    await step('wrong-preview-policy-build-fails-closed',async () => {
      await evict(previewCache,'/'); await evict(previewCache,'/network/direct-worker.js');
      const payload = JSON.parse(await readFile(file(stable.path),'utf8'));
      // Receiver-only patches can share the exact launcher with the latest
      // release. Supply a different, genuine released HTML response in that case.
      const expectedRoot = digest(expected(configuration.assets,'/'));
      const path = digest(expected(stable.assets,'/')) === expectedRoot ? '/lab/' : '/';
      const wrong = Buffer.from(payload[path],'base64');
      eq(hash(wrong),digest(expected(stable.assets,path)),'wrong response comes from the pinned release');
      check(hash(wrong) !== expectedRoot,'wrong HTML differs from the pinned Preview policy source');
      faults.set('/',{kind:'body',bytes:wrong}); const start = host.requests.length;
      eq(await read('/lab/'),[{failed:true}],'wrong-build200 cannot become the policy source');
      eq(pathsSince(start),[stable.path,'/'],'wrong policy source is downloaded and rejected before any asset fallback');
      eq(await cached(previewCache,'/'),null,'wrong policy bytes were not cached'); eq(await cached(stableCache,'/lab/'),null,'missing verified policy cannot publish a Stable response'); faults.delete('/');
    });
    await step('stable-repair-retains-its-bytes-and-stricter-worker-policy',async () => {
      const start = host.requests.length, expectedHash = digest(expected(stable.assets,'/lab/'));
      eq(await read('/lab/',2),[{status:200,sha256:expectedHash},{status:200,sha256:expectedHash}],'recovered Stable responses retain released bytes');
      eq(pathsSince(start),[stable.path,'/','/network/direct-worker.js'],'only pinned bundle and explicit Preview policy sources are downloaded');
      const worker = await cached(stableCache,'/network/direct-worker.js'), policy = await cached(previewCache,'/network/direct-worker.js'), rootPolicy = await cached(previewCache,'/');
      eq(worker.sha256,digest(expected(stable.assets,'/network/direct-worker.js')),'Stable worker body comes from the release bundle');
      eq(worker.csp,policy.csp,'Stable worker retains exact verified direct-worker policy');
      check(worker.csp.includes("default-src 'none'") && worker.csp !== rootPolicy.csp,'worker never inherits the broader app CSP');
      eq(await selected(),'stable','successful Stable repair preserves selection'); await choose('preview'); await sentinel();
    });
    await step('recovery-has-no-unexpected-errors-or-external-traffic',async () => {
      const negative = new Map([['held-preview-response-cannot-cross-a-channel-change',{path:'/lab/playground.js',maximum:2}],['corrupt-stable-bundle-never-falls-back-to-current-assets',{path:'/lab/',maximum:4}],['wrong-preview-policy-build-fails-closed',{path:'/lab/',maximum:2}]]);
      result.expectedRejectionDiagnostics = (result.pageErrorObservations || []).filter(row => negative.has(row.phase) && row.pageUrl === page.url() &&
        (row.message === 'Response served by service worker is an error' || row.message === 'Cannot load .' || row.message === 'FetchEvent.respondWith received an error: TypeError: Load failed' ||
          row.message === 'Fetch API cannot load ' + host.origin + negative.get(row.phase).path + '.'));
      for (const [phase,{maximum}] of negative) check(result.expectedRejectionDiagnostics.filter(row => row.phase === phase).length <= maximum,'bounded native rejection diagnostics for ' + phase);
      eq((result.pageErrorObservations || []).filter(row => !result.expectedRejectionDiagnostics.includes(row)),[],'only exact native diagnostics from deliberate subresource refusals are accepted');
      eq(result.offOriginRequests,[],'all actual recovery traffic stays on the owned origin');
      result.nativeWorkerChecks = host.requests.filter(row => row.path === '/sw.js');
      check(result.nativeWorkerChecks.every(workerScriptCheck),'only successful browser worker-script requests are separated from repair traffic');
      eq(await page.evaluate(async () => { const registration = await navigator.serviceWorker.getRegistration('/'); return {controller:navigator.serviceWorker.controller.scriptURL,waiting:registration.waiting?.scriptURL || null}; }),{controller:host.origin+'/sw.js',waiting:null},'native checks do not replace the controller or activate another build');
      eq(await page.evaluate(original => original === navigator.serviceWorker.controller,controller),true,'the exact native controlling worker object is retained');
      eq(await control({type:'WUT_SHELL_STATUS'}),{type:'WUT_SHELL_STATUS',ready:true,build:configuration.build},'the retained controller acknowledges the unchanged complete build');
      eq(await selected(),'preview','test restores channel through normal worker protocol'); await sentinel();
    });
    result.status = 'passed';
  } catch (error) { result.status = 'failed'; result.error = String(error.stack || error); }
  finally { result.originRequests = host.requests; await browser?.close(); await host.stop(); result.finished = new Date().toISOString(); }
  return result;
}
