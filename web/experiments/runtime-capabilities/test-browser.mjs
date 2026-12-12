import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { PREFIX, ASSETS, staticHeaders } from './serve.mjs';
import { SIMD_PROGRAM } from './simd-manifest.mjs';
import { GPU_INPUTS, GPU_OUTPUTS, expectedShared } from './contract.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const output = resolve(process.env.WUT_CAPABILITY_EVIDENCE || join(root, 'test-results-browser'));
await mkdir(output, { recursive:true }); if ((await readdir(output)).length) throw new Error('Use a fresh evidence path; earlier attempts must remain.');
const sources = [...ASSETS, 'build-fixture.mjs', 'simd.wat', 'serve.mjs', 'test-host.mjs', 'test-browser.mjs'];
const sha = value => createHash('sha256').update(value).digest('hex');
const hashes = Object.fromEntries(await Promise.all(sources.map(async name => [name, sha(await readFile(join(root, name)))])));
let assertions = 0;
const equal = (a, b, label) => { assert.deepEqual(a, b, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
const report = { schema:1, status:'running', started:new Date().toISOString(), hashes, engines:[],
  scope:'Manual owned capability probes only. Actual SIMD outputs, conditional WebGPU adapter/device/16-u32 compute/readback, real isolated/non-isolated local HTTP headers and actual SAB/Atomics Worker challenge. No physical Safari/iOS, GPU hardware, performance, external game or production change claim.' };
const fixture = { holdNextWorker:0, corruptNextSimd:0, oversizedNextSimd:0, crashNextWorker:0, malformedNextWorker:null, held:[], events:[] };
async function serverFor(isolated) {
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname, name = path === PREFIX ? 'index.html' : path.startsWith(PREFIX) ? path.slice(PREFIX.length) : null;
    if (request.method !== 'GET' || !ASSETS.includes(name)) { response.writeHead(404).end(); return; }
    let bytes = await readFile(join(root, name)); response.writeHead(200, staticHeaders(isolated, name));
    if (name === 'probe-worker.mjs' && fixture.holdNextWorker) { fixture.holdNextWorker--; fixture.held.push({ response, bytes, released:false }); fixture.events.push({ type:'actual-owned-worker-http-held', index:fixture.held.length - 1, isolated, at:Date.now() }); return; }
    if (name === 'probe-worker.mjs' && fixture.crashNextWorker) { fixture.crashNextWorker--; bytes = Buffer.from('throw new Error("owned-capability-script-error-fixture");'); fixture.events.push({ type:'explicit-owned-script-error-fixture', at:Date.now() }); }
    if (name === 'probe-worker.mjs' && fixture.malformedNextWorker) {
      const mode = fixture.malformedNextWorker; fixture.malformedNextWorker = null;
      const mutation = mode === 'array-worker-id' ? 'message.workerId = [message.workerId];' : mode === 'cyclic-message' ? 'message.probePayload = message;' : 'message.probePayload = 1n;';
      bytes = Buffer.from('self.onmessage = event => { const request = event.data, message = { schema:1, type:"result", kind:request.kind, jobId:request.jobId, workerId:crypto.randomUUID(), result:{ status:"failed", supported:null, executionVerified:false, reason:"explicit-malformed-boundary-fixture", details:null } }; ' + mutation + ' self.postMessage(message); };');
      fixture.events.push({ type:'explicit-malformed-message-fixture', mode, at:Date.now() });
    }
    if (name === 'simd.wasm' && fixture.corruptNextSimd) { fixture.corruptNextSimd--; bytes = Buffer.from(bytes); bytes[0] ^= 1; fixture.events.push({ type:'explicit-owned-byte-corruption-fixture', at:Date.now() }); }
    if (name === 'simd.wasm' && fixture.oversizedNextSimd) { fixture.oversizedNextSimd--; bytes = Buffer.concat([bytes, Buffer.from([0])]); fixture.events.push({ type:'explicit-owned-byte-bound-fixture', at:Date.now() }); }
    response.end(bytes);
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  return { server, origin:`http://127.0.0.1:${server.address().port}`, isolated };
}
const normal = await serverFor(false), isolated = await serverFor(true), origins = [normal.origin, isolated.origin];
const releaseHeld = () => { for (const [index, item] of fixture.held.entries()) if (!item.released) { item.released = true; fixture.events.push({ type:'actual-held-http-released', index, alreadyDestroyed:item.response.destroyed, at:Date.now() }); item.response.end(item.bytes); } };
const waitServer = async predicate => { const deadline = Date.now() + 15000; while (!predicate()) { if (Date.now() > deadline) throw new Error('actual-server-observation-deadline'); await new Promise(done => setTimeout(done, 10)); } };
const receipt = (page, kind) => page.locator(`.probe[data-kind="${kind}"] .receipt`).textContent().then(JSON.parse);
const native = page => page.evaluate(() => structuredClone(window.__capNative));
const run = async (page, kind) => {
  const prior = await page.locator(`.probe[data-kind="${kind}"] .receipt`).textContent();
  await page.locator(`.run[data-kind="${kind}"]`).click();
  await page.waitForFunction(({ kind, prior }) => { const value = document.querySelector(`.probe[data-kind="${kind}"] .receipt`).textContent; if (value === prior || value === '—') return false; return ['execution-verified','unavailable','null-adapter','failed','cancelled'].includes(JSON.parse(value).status); }, { kind, prior }, { timeout:20000 });
  return receipt(page, kind);
};
function checkSimd(value, label) {
  equal([value.status, value.supported, value.executionVerified, value.workerTerminated], ['execution-verified', true, true, true], label + ': actual SIMD execution verified then native Worker terminated');
  equal([value.details.moduleSha256, value.details.moduleBytes, value.details.inputs, value.details.outputs], [SIMD_PROGRAM.sha256, 69, [7,-5,2147483647], [10,-2,-2147483646]], label + ': fixed bytes and actual known outputs including overflow');
  equal([value.details.importCount, value.details.memoryExported], [0, false], label + ': no imported capabilities or memory');
  check(value.workerId !== value.jobId && typeof value.workerId === 'string', label + ': actual Worker UUID differs from request identity');
}
const forbiddenKeys = new Set(['vendor','architecture','device','description','adapterInfo','userAgent','cookies','cookie','password','gpuModel']);
function noIdentifiers(value) { if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) { check(!forbiddenKeys.has(key), 'exported owned receipt omits identifying field ' + key); noIdentifiers(child); } }
try {
  const selected = process.env.WUT_CAPABILITY_ENGINES?.split(',') ?? ['chromium','firefox','webkit'];
  if (!selected.length || selected.some(value => !['chromium','firefox','webkit'].includes(value))) throw new Error('invalid-capability-test-engine-selection');
  for (const [engine, launcher] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    if (!selected.includes(engine)) continue;
    const startCount = assertions, entry = { engine, status:'running', capabilities:[], cases:[], visualObservations:[], errors:[], consoleErrors:[], offOriginRequests:[], nonGetRequests:[], actualWorkerEvents:0 };
    report.engines.push(entry); fixture.events = []; fixture.held = []; let browser, context, page, isolatedPage;
    console.log(JSON.stringify({ phase:'engine-started', engine }));
    try {
      const executablePath = process.env['WUT_TEST_' + engine.toUpperCase() + '_EXECUTABLE'];
      browser = await launcher.launch({ headless:true, ...(executablePath ? { executablePath } : {}) }); entry.version = browser.version();
      context = await browser.newContext({ ignoreHTTPSErrors:false, acceptDownloads:true, viewport:{ width:1100, height:950 } }); context.setDefaultTimeout(15000);
      context.on('request', request => { if (!origins.includes(new URL(request.url()).origin) && !request.url().startsWith('blob:')) entry.offOriginRequests.push(request.url()); if (request.method() !== 'GET') entry.nonGetRequests.push(request.method()); });
      await context.route('**/*', route => origins.includes(new URL(route.request().url()).origin) || route.request().url().startsWith('blob:') ? route.continue() : route.abort());
      await context.addInitScript(() => {
        const observed = window.__capNative = { workers:[], holdResults:false, heldResultCount:0, releasedResultCount:0 }, held = [], records = new WeakMap(), wrappers = new WeakMap(), sharedRefs = new WeakMap();
        const NativeWorker = Worker, add = NativeWorker.prototype.addEventListener, remove = NativeWorker.prototype.removeEventListener, terminate = NativeWorker.prototype.terminate, postMessage = NativeWorker.prototype.postMessage;
        window.Worker = new Proxy(NativeWorker, { construct(target, args) {
          const worker = Reflect.construct(target, args), record = { url:String(args[0]), name:args[1]?.name ?? '', terminateCalls:0, messages:[], errors:[] }; records.set(worker, record); observed.workers.push(record);
          Reflect.apply(add, worker, ['message', event => {
            let data, serializationError = null;
            try { JSON.stringify(event.data); data = structuredClone(event.data); }
            catch(error) { serializationError = error.name; data = { schema:event.data?.schema, type:event.data?.type, kind:event.data?.kind, jobId:typeof event.data?.jobId === 'string' ? event.data.jobId : null, workerId:typeof event.data?.workerId === 'string' ? event.data.workerId : null, extraPayloadType:typeof event.data?.probePayload }; }
            record.messages.push({ at:performance.now(), isTrusted:event.isTrusted, data, serializationError });
            if(event.data?.type==='result' && sharedRefs.has(worker)) { const view=new Int32Array(sharedRefs.get(worker));record.shared.after=Array.from({ length:view.length },(_,index)=>Atomics.load(view,index)); }
          }]);
          Reflect.apply(add, worker, ['error', event => { record.errors.push({ isTrusted:event.isTrusted, type:event.type }); }]); return worker;
        } });
        NativeWorker.prototype.addEventListener = function(type, callback, options) {
          if (type !== 'message' || typeof callback !== 'function') return Reflect.apply(add, this, [type, callback, options]);
          const wrapper = event => { if (observed.holdResults && event.data?.type === 'result') { held.push({ worker:this, callback, event }); observed.heldResultCount++; } else callback.call(this, event); };
          wrappers.set(callback, wrapper); return Reflect.apply(add, this, [type, wrapper, options]);
        };
        NativeWorker.prototype.removeEventListener = function(type, callback, options) { return Reflect.apply(remove, this, [type, type === 'message' ? wrappers.get(callback) ?? callback : callback, options]); };
        NativeWorker.prototype.terminate = function(...args) { const record = records.get(this); if (record) record.terminateCalls++; return Reflect.apply(terminate, this, args); };
        NativeWorker.prototype.postMessage = function(message,...args) { const record=records.get(this);if(record && typeof SharedArrayBuffer==='function' && message?.shared instanceof SharedArrayBuffer) { const view=new Int32Array(message.shared);sharedRefs.set(this,message.shared);record.shared={ bytes:message.shared.byteLength,before:Array.from({ length:view.length },(_,index)=>Atomics.load(view,index)) }; } return Reflect.apply(postMessage,this,[message,...args]); };
        window.__releaseCapabilityResults = () => { observed.holdResults = false; for (const item of held.splice(0)) { observed.releasedResultCount++; item.callback.call(item.worker, item.event); } return observed.releasedResultCount; };
      });
      const make = async server => {
        const value = await context.newPage(); value.on('pageerror', error => entry.errors.push(String(error))); value.on('worker', () => entry.actualWorkerEvents++); value.on('console', message => { if (message.type() === 'error') entry.consoleErrors.push(message.text()); });
        const response = await value.goto(server.origin + PREFIX); equal(response.status(), 200, 'actual static owned page opens'); equal(response.headers()['content-security-policy'], staticHeaders(server.isolated, 'index.html')['Content-Security-Policy'], 'actual strict CSP header');
        equal(response.headers()['cross-origin-opener-policy'] ?? null, server.isolated ? 'same-origin' : null, 'actual COOP presence matches context'); equal(response.headers()['cross-origin-embedder-policy'] ?? null, server.isolated ? 'require-corp' : null, 'actual COEP presence matches context');
        await value.waitForFunction(() => document.querySelector('h1').textContent.length > 0); return value;
      };
      const observeVisual = async (value, label) => {
        const observation = await value.evaluate(() => ({ rootBackground:getComputedStyle(document.documentElement).backgroundColor,
          probeBorderRadius:getComputedStyle(document.querySelector('.probe')).borderRadius, inlineStyles:document.querySelectorAll('style').length,
          externalStyles:[...document.styleSheets].filter(sheet=>sheet.href).map(sheet=>({ href:sheet.href, rules:sheet.cssRules.length })),
          visibleProbe:document.querySelector('.probe').getBoundingClientRect().width>0 && document.querySelector('.probe').getBoundingClientRect().height>0 }));
        equal(observation.rootBackground,'rgb(12, 23, 40)','actual external stylesheet sets page background: '+label);
        equal(observation.probeBorderRadius,'16px','actual external stylesheet sets visible panel geometry: '+label);
        equal(observation.inlineStyles,0,'application has no inline stylesheet: '+label); equal(observation.externalStyles.length,1,'one actual external application stylesheet: '+label);
        equal(observation.externalStyles[0].href,new URL('style.css',value.url()).href,'actual stylesheet comes from owned module: '+label); check(observation.externalStyles[0].rules>0 && observation.visibleProbe,'external CSS parsed and UI panel has actual geometry: '+label);
        // Playwright WebKit unconditionally injects inline body{} for screenshot animation sync,
        // even with caret:'initial'/animations:'allow'. The retained native diagnostic proves
        // this is rejected by both strict CSP policies. Keep all behavior tests and avoid that
        // optional artifact operation; never relax CSP, patch Playwright or filter console errors.
        const capture=engine!=='webkit';
        entry.visualObservations.push({ label, ...observation, screenshot: capture ? engine+'-'+label+'.png' : null,
          omittedReason:capture ? null : 'playwright-webkit-screenshot-injects-inline-style-blocked-by-unchanged-csp' });
        if(capture) await value.screenshot({ path:join(output,engine+'-'+label+'.png'),fullPage:true,caret:'initial',animations:'allow' });
      };
      page = await make(normal);
      equal(await page.locator('html').getAttribute('lang'), 'th', 'actual Thai interface'); equal((await native(page)).workers, [], 'no automatic Worker probe on page load');
      await page.locator('#language').selectOption('en'); equal(await page.locator('h1').textContent(), 'Execute small local capability checks', 'actual English interface');
      const normalContext = JSON.parse(await page.locator('#context').textContent()); equal(normalContext.crossOriginIsolated, false, 'normal real origin is not cross-origin isolated');
      const noShared = await run(page, 'shared-memory'); equal([noShared.status, noShared.reason, noShared.executionVerified], ['unavailable','isolated-shared-memory-context-required',false], 'normal document refuses SAB without isolation'); equal((await native(page)).workers.length, 0, 'unsupported shared-memory check creates no Worker'); entry.capabilities.push({ context:'normal', result:noShared });
      const simd = await run(page, 'simd'); checkSimd(simd, 'normal UI'); entry.capabilities.push({ context:'normal', result:simd });
      const gpu = await run(page, 'webgpu');
      check(['execution-verified','unavailable','null-adapter'].includes(gpu.status), 'actual WebGPU path either verifies output or honestly reports unavailable/null adapter');
      equal(gpu.workerTerminated, true, 'actual GPU probe Worker terminated after result');
      if (gpu.status === 'execution-verified') {
        equal([gpu.supported, gpu.executionVerified, gpu.details.adapterAcquired, gpu.details.deviceAcquired], [true,true,true,true], 'actual GPU adapter and device granted');
        equal([gpu.details.inputs, gpu.details.outputs, gpu.details.bufferBytes, gpu.details.dispatchWorkgroups], [GPU_INPUTS,GPU_OUTPUTS,64,4], 'actual GPU readback matches all16 fixed outputs');
        equal([gpu.details.destroyedBuffers, gpu.details.deviceDestroyCalled], [2,true], 'completed GPU path explicitly destroys both buffers and device');
        check(gpu.details.isFallbackAdapter === null || typeof gpu.details.isFallbackAdapter === 'boolean', 'optional nonidentifying fallback flag only');
      } else { equal(gpu.executionVerified, false, 'unavailable GPU never claims execution passed'); equal(gpu.details.outputs, null, 'no fabricated GPU readback'); if (gpu.status === 'null-adapter') equal([gpu.supported,gpu.details.adapterAcquired,gpu.details.deviceAcquired], [true,false,false], 'actual null adapter distinguished from API absence'); }
      entry.capabilities.push({ context:'normal', result:gpu });

      isolatedPage = await make(isolated); await isolatedPage.locator('#language').selectOption('en');
      const actualIsolation = JSON.parse(await isolatedPage.locator('#context').textContent()); entry.isolatedContext = actualIsolation;
      const shared = await run(isolatedPage, 'shared-memory');
      if (actualIsolation.crossOriginIsolated && actualIsolation.sharedArrayBufferApi && actualIsolation.atomicsApi) {
        equal([shared.status, shared.supported, shared.executionVerified, shared.workerTerminated], ['execution-verified',true,true,true], 'actual isolated page/Worker shared-memory execution');
        equal(shared.details.crossOriginIsolated, true, 'Worker also actually isolated'); equal(shared.details.sharedBytes,16,'fixed shared byte bound');
        equal(shared.details.observed, expectedShared(shared.details.observed[2]), 'actual shared Atomics challenge read back from same page memory');
      } else { equal([shared.status, shared.executionVerified], ['unavailable',false], 'unsupported isolation/API context remains honest'); }
      entry.capabilities.push({ context:'isolated-headers', result:shared });
      equal((await native(isolatedPage)).workers.length, shared.status === 'execution-verified' ? 1 : 0, 'only explicit supported shared request creates a Worker');
      entry.isolatedNative=await native(isolatedPage);
      if(shared.status==='execution-verified') { const observed=entry.isolatedNative.workers[0];equal(observed.terminateCalls,1,'actual shared-memory Worker terminate called once');equal(observed.shared.bytes,16,'native postMessage passed real16byte SharedArrayBuffer');equal(observed.shared.before.slice(1),[0,0,0],'actual page memory initially contains only its own challenge');equal(observed.shared.after,expectedShared(observed.shared.before[0]),'independent passive observer reads actual shared page memory modified by Worker');equal(observed.shared.after,shared.details.observed,'page memory equals actual Worker result'); }
      await observeVisual(isolatedPage,'isolated');
      await isolatedPage.close(); isolatedPage = null; await page.bringToFront();

      // Delay the original real HTTP body, not Worker output or program state.
      const beforeHeld = (await native(page)).workers.length, heldIndex = fixture.held.length; fixture.holdNextWorker = 1;
      await page.locator('.run[data-kind="simd"]').click(); await waitServer(() => fixture.held.length === heldIndex + 1);
      const pending = await receipt(page, 'simd'); equal(pending.status, 'running', 'real Worker preparation is pending');
      equal((await native(page)).workers.length, beforeHeld + 1, 'one actual native Worker object for pending request');
      equal(await page.locator('.run[data-kind="webgpu"]').isDisabled(), true, 'UI admits only one bounded probe at a time');
      await page.locator('#cancel').click(); const cancelled = await receipt(page, 'simd'); equal([cancelled.status,cancelled.executionVerified,cancelled.workerTerminated], ['cancelled',false,true], 'explicit cancel terminates actual pending Worker');
      equal((await native(page)).workers.at(-1).terminateCalls,1,'pending native Worker terminate called once'); releaseHeld();
      const recovered = await run(page, 'simd'); checkSimd(recovered,'fresh explicit request after cancellation'); check(recovered.jobId !== cancelled.jobId, 'new user request has fresh identity');
      entry.cases.push({ name:'actual-http-held-worker-cancellation', pending, cancelled, recovered, originalWorker:(await native(page)).workers[beforeHeld] });

      // Hold delivery of an already received, real trusted result to its original listener.
      await page.evaluate(() => { window.__capNative.holdResults = true; }); const beforeLate = (await native(page)).workers.length;
      await page.locator('.run[data-kind="simd"]').click(); await page.waitForFunction(() => window.__capNative.heldResultCount === 1);
      const actualLateWorker = (await native(page)).workers.at(-1), actualLate = actualLateWorker.messages.find(value => value.data.type === 'result');
      equal([actualLate.isTrusted, actualLate.data.result.status], [true,'execution-verified'], 'delayed fixture contains a genuinely executed native Worker result');
      await page.locator('#cancel').click(); const lateCancelled = await receipt(page,'simd');
      equal(await page.evaluate(() => window.__releaseCapabilityResults()),1,'one actual previously received event delivered late');
      equal(await receipt(page,'simd'),lateCancelled,'late original completion cannot replace cancellation');
      equal((await native(page)).workers.length,beforeLate + 1,'late completion creates no replacement Worker'); equal((await native(page)).workers.at(-1).terminateCalls,1,'late result Worker terminated exactly once');
      entry.cases.push({ name:'actual-result-delivery-delay-fixture', deliveryOnlyFixture:true, actualTrustedResult:actualLate, cancelled:lateCancelled });

      fixture.corruptNextSimd = 1; const corrupt = await run(page,'simd'); equal([corrupt.status,corrupt.reason,corrupt.executionVerified],['failed','owned-simd-integrity-mismatch',false],'corrupt owned bytes fail closed before compilation/execution');
      fixture.oversizedNextSimd = 1; const oversized = await run(page,'simd'); equal([oversized.status,oversized.reason,oversized.executionVerified],['failed','owned-simd-byte-bound',false],'oversized owned response fails bounded streaming check');
      fixture.crashNextWorker = 1; const crashed = await run(page,'simd'); equal([crashed.status,crashed.reason,crashed.executionVerified],['failed','owned-worker-error',false],'actual native Worker script exception is reported without false result'); equal((await native(page)).workers.at(-1).errors,[{ isTrusted:true, type:'error' }],'actual trusted native Worker error observed');
      const malformed = [];
      for (const mode of ['array-worker-id','cyclic-message','bigint-message']) {
        fixture.malformedNextWorker = mode; const value = await run(page,'simd'), actual = (await native(page)).workers.at(-1);
        equal([value.status,value.reason,value.executionVerified,value.workerTerminated],['failed','invalid-owned-worker-message',false,true],'explicit malformed native-message fixture fails closed: '+mode);
        equal(actual.messages[0].isTrusted,true,'malformed payload arrived from a real native Worker message');
        if (mode !== 'array-worker-id') equal(actual.messages[0].serializationError,'TypeError','actual cyclic/BigInt serialization error recorded without escaping handler');
        malformed.push({ mode, result:value, actual });
      }
      // Actual 15-second timer, with a real pending owned script response. No clock mock or shorter test timeout.
      const deadlineHeldIndex=fixture.held.length, deadlineWorkerIndex=(await native(page)).workers.length;
      fixture.holdNextWorker=1;
      await page.evaluate(() => document.querySelector('.run[data-kind="webgpu"]').addEventListener('click',event=>{
        window.__capDeadlineStart={ atMs:performance.now(), isTrusted:event.isTrusted };
      },{ capture:true,once:true }));
      const deadlineHostStart=performance.now();
      await page.locator('.run[data-kind="webgpu"]').click(); await waitServer(()=>fixture.held.length===deadlineHeldIndex+1);
      equal((await receipt(page,'webgpu')).status,'running','actual held preparation remains active before deadline');
      console.log(JSON.stringify({phase:'actual-deadline-wait',engine,requestedMs:15000}));
      await page.waitForFunction(()=>{
        const value=JSON.parse(document.querySelector('.probe[data-kind="webgpu"] .receipt').textContent);
        return value.status==='failed' && value.reason==='requested-browser-deadline-exceeded';
      },null,{timeout:25000});
      const deadlineResult=await receipt(page,'webgpu'), deadlineTiming=await page.evaluate(()=>({ ...window.__capDeadlineStart,elapsedMs:performance.now()-window.__capDeadlineStart.atMs }));
      deadlineTiming.hostElapsedMs=performance.now()-deadlineHostStart;
      equal(deadlineTiming.isTrusted,true,'deadline starts with actual trusted user click'); check(deadlineTiming.elapsedMs>=15000,'actual browser monotonic elapsed reaches unchanged15second deadline'); check(deadlineTiming.hostElapsedMs>=15000,'independent host monotonic elapsed reaches15seconds');
      equal([deadlineResult.status,deadlineResult.reason,deadlineResult.executionVerified,deadlineResult.workerTerminated],['failed','requested-browser-deadline-exceeded',false,true],'stalled owned Worker fails and terminates without verified result');
      equal((await native(page)).workers[deadlineWorkerIndex].terminateCalls,1,'deadline terminates exact actual Worker once');
      releaseHeld(); equal(await receipt(page,'webgpu'),deadlineResult,'late held script delivery does not rewrite deadline failure');
      entry.cases.push({name:'real-requested-15000ms-preparation-deadline',timing:deadlineTiming,result:deadlineResult,worker:(await native(page)).workers[deadlineWorkerIndex]});
      const finalSimd = await run(page,'simd'); checkSimd(finalSimd,'explicit recovery after rejected owned fixtures');
      check(finalSimd.jobId!==deadlineResult.jobId,'subsequent explicit probe receives a fresh request after deadline');
      entry.cases.push({ name:'owned-failure-fixtures-and-recovery', corrupt, oversized, crashed, malformed, finalSimd });

      const requestBoundary = await page.evaluate(async () => {
        const worker = new Worker(new URL('./probe-worker.mjs', location.href), { type:'module', name:'owned-protocol-boundary-test' }), jobId = crypto.randomUUID(), received = [];
        try { return await new Promise((resolve,reject) => {
          const timer=setTimeout(()=>reject(new Error('owned-request-boundary-deadline')),15000);
          worker.addEventListener('error',event=>{ event.preventDefault();clearTimeout(timer);reject(new Error('owned-boundary-worker-error')); });
          worker.addEventListener('message',event=>{ received.push({ isTrusted:event.isTrusted, data:structuredClone(event.data) }); if(event.data?.type==='result') { clearTimeout(timer);resolve({ jobId,received }); } });
          worker.postMessage({ schema:1,type:'run',kind:'simd',jobId:[jobId] });
          worker.postMessage({ schema:1,type:'run',kind:'simd',jobId });
        }); } finally { worker.terminate(); }
      });
      check(requestBoundary.received.every(value=>value.isTrusted && typeof value.data.jobId==='string' && value.data.jobId===requestBoundary.jobId),'actual Worker ignores array-coerced request identity and accepts subsequent real string request');
      equal(requestBoundary.received.at(-1).data.result.status,'execution-verified','valid request after malformed request executes actual owned SIMD'); equal(requestBoundary.received.at(-1).data.result.details.outputs,[10,-2,-2147483646],'request boundary proof retains real known SIMD outputs');
      entry.cases.push({ name:'actual-worker-request-id-boundary', ...requestBoundary });

      const reentrant = await page.evaluate(async () => {
        const { CapabilityRunner } = await import('./runner.mjs'), runner = new CapabilityRunner(), before = window.__capNative.workers.length;
        let invalid; try { runner.start('apk'); } catch(error) { invalid = error.message; }
        const stop = runner.subscribe(snapshot => { if (snapshot.activeJobId) runner.close(); });
        const handle = runner.start('simd'), result = await handle.done; stop(); let closed; try { runner.start('simd'); } catch(error) { closed = error.message; }
        return { before, after:window.__capNative.workers.length, invalid, closed, result, state:runner.snapshot() };
      });
      equal(reentrant.invalid,'unsupported-owned-probe','unknown/APK probe rejected'); equal(reentrant.closed,'runner-closed','closed runner rejects late admission'); equal([reentrant.result.status,reentrant.result.workerTerminated],['cancelled',false],'synchronous subscriber close cancels before Worker exists'); equal(reentrant.after,reentrant.before,'reentrant close creates no Worker'); equal(reentrant.state.activeJobId,null,'reentrant close releases active slot');
      entry.cases.push({ name:'actual-subscriber-reentrant-close', ...reentrant });

      const downloadEvent = page.waitForEvent('download'); await page.locator('#download').click(); const downloaded = await downloadEvent, downloadedPath = join(output, engine + '-local-report.json'); await downloaded.saveAs(downloadedPath);
      equal(await downloaded.failure(),null,'actual local report download succeeds'); const downloadedReport = JSON.parse(await readFile(downloadedPath,'utf8'));
      equal(downloadedReport.physicalDeviceTest,'not_tested','export does not claim physical iOS qualification'); equal(downloadedReport.results.length,3,'only latest owned check per kind exported'); equal(downloadedReport.results.find(value=>value.kind==='simd'),finalSimd,'actual latest execution receipt exported unchanged'); noIdentifiers(downloadedReport);
      await observeVisual(page,'ui');
      const allNative = await native(page); check(allNative.workers.every(worker=>worker.terminateCalls===1),'every actual native Worker terminated once on completion/cancel/failure'); check(allNative.workers.flatMap(worker=>worker.messages).every(value=>value.isTrusted),'all captured completions/progress are native trusted events');
      equal(entry.errors,[],'no unhandled page errors'); equal(entry.consoleErrors,[],'strict console-error gate with no filtering'); equal(entry.offOriginRequests,[],'no attempted off-origin traffic'); equal(entry.nonGetRequests,[],'no upload/non-GET request');
      entry.native = allNative; entry.serverEvents = structuredClone(fixture.events); entry.status='passed';
    } catch(error) { entry.status='failed'; entry.error=String(error.stack||error); if(page && !page.isClosed()) { entry.failureNative=await native(page).catch(()=>null); if(engine==='webkit') await writeFile(join(output,engine+'-failure-ui.txt'),(await page.locator('body').innerText().catch(()=>'' )).slice(0,32768)); else await page.screenshot({ path:join(output,engine+'-failure.png'),fullPage:true,caret:'initial',animations:'allow' }).catch(()=>{}); } }
    finally { releaseHeld(); await context?.close(); await browser?.close(); entry.assertions=assertions-startCount; }
    await writeFile(join(output,'report.json'),JSON.stringify(report,null,2)+'\n'); console.log(JSON.stringify({ phase:'engine-finished', engine, status:entry.status, assertions:entry.assertions, capabilityResults:entry.capabilities.map(value=>({ context:value.context, kind:value.result.kind, status:value.result.status })) }));
  }
  for(const [name,digest] of Object.entries(hashes)) equal(sha(await readFile(join(root,name))),digest,'frozen source unchanged '+name);
  report.status=report.engines.every(value=>value.status==='passed')?'passed':'failed';
} catch(error) { report.status='failed'; report.error=String(error.stack||error); }
finally { releaseHeld(); for(const value of [normal,isolated]) { value.server.closeAllConnections(); await new Promise(done=>value.server.close(done)); } report.finished=new Date().toISOString(); report.assertions=assertions; await writeFile(join(output,'report.json'),JSON.stringify(report,null,2)+'\n'); }
console.log(JSON.stringify({status:report.status,assertions,report:join(output,'report.json')})); if(report.status!=='passed') process.exitCode=1;
