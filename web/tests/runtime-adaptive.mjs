import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { chromium, firefox, webkit } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(process.env.WUT_RUNTIME_ADAPTIVE_EVIDENCE || join(root, '../../web-test-tools', `runtime-adaptive-${Date.now()}`));
await mkdir(output, { recursive: true });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const sourcePath = join(root, 'src/runtime/adaptive.ts'), source = await readFile(sourcePath, 'utf8');
const compiled = stripTypeScriptTypes(source, { mode: 'strip' });
const { createOwnedPresentationPolicy: create, readOwnedDeviceHints: hints, OWNED_PRESENTATION_LIMITS: limits } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));
const report = { schema: 1, status: 'running', started: new Date().toISOString(), sourceSha256: digest(source), testSha256: digest(await readFile(fileURLToPath(import.meta.url))),
  scope: 'Pure bounded-policy traces plus optional actual native rAF/Canvas2D sampling of the same module. The sampling page is an owned diagnostic, not integrated runtime UI or physical-device evidence. No system RAM/GPU/thermal/external-game metrics, accounts or network services.', limits, cases: [], engines: [] };
let assertions = 0;
const equal = (actual, expected, label) => { assert.deepEqual(actual, expected, label); assertions++; };
const check = (actual, label) => { assert.ok(actual, label); assertions++; };
const throws = (action, pattern, label) => { assert.throws(action, pattern, label); assertions++; };
function clock(policy) {
  let now = 0;
  return { get now() { return now; }, set now(value) { now = value; },
    feed(duration, gap = 16, draw = 1) { const until = now + duration; while (now < until) { now += gap; policy.observe({ nowMs: now, rafGapMs: gap, drawDurationMs: draw, visible: true }); } return policy.getState(); },
    sample(values) { now += 16; return policy.observe({ nowMs: now, rafGapMs: 16, drawDurationMs: 1, visible: true, ...values }); },
  };
}
function test(name, work) { const entry = { name, status: 'running' }, before = assertions; report.cases.push(entry); work(); entry.status = 'passed'; entry.assertions = assertions - before; }
let server;
try {
  test('missing/coarse hints retain null and do not imply RAM or an instance cap', () => {
    equal(hints({ hardwareConcurrency: 8 }), { hardwareConcurrency: 8, deviceMemory: null }, 'missing memory remains unknown');
    equal(hints({ hardwareConcurrency: NaN, deviceMemory: -1 }), { hardwareConcurrency: null, deviceMemory: null }, 'invalid hints are not fabricated');
    equal(hints({ get hardwareConcurrency() { throw new Error('unavailable'); }, deviceMemory: 0.5 }), { hardwareConcurrency: null, deviceMemory: 0.5 }, 'throwing property does not hide another available hint');
    const policy = create(hints(null)); equal(policy.choose('auto', 500).target, 30, 'unknown hardware creates no fixed instance limit');
    equal(policy.getState().unavailable, { totalProcessMemoryBytes: null, gpuDurationMs: null, thermalStatus: null, externalGameFps: null }, 'unmeasured systems remain null');
  });
  test('coarse hints affect only presentation under actual instance load', () => {
    const policy = create({ hardwareConcurrency: 4, deviceMemory: null });
    equal(policy.choose('auto', 1).target, 30, 'one instance starts at30'); equal(policy.choose('auto', 4).target, 15, 'exposed coarse hint lowers loaded presenter');
    equal(policy.getState().liveInstances, 4, 'all live instances remain counted'); equal(policy.getState().reason, 'coarse-hints-with-live-instances', 'reason identifies heuristic source');
    equal(policy.choose('auto', 1).target, 15, 'lower instance count is not an instant recovery'); const time = clock(policy); time.feed(7000); equal(policy.getTarget(), 15, 'clean interval must reach recovery dwell'); time.feed(2500); equal(policy.getTarget(), 30, 'fresh clean window can recover after workload decrease');
  });
  test('manual Battery15/Balanced30/Performance60 override every coarse or measured input', () => {
    const policy = create({ hardwareConcurrency: 1, deviceMemory: 0.5 }), time = clock(policy);
    for (const [mode, target] of [['battery', 15], ['balanced', 30], ['performance', 60]]) { equal(policy.choose(mode, 100).target, target, 'explicit manual choice'); time.feed(5000, 50, 30); equal(policy.getTarget(), target, 'pressure never overrides manual choice'); policy.reset('visibility'); equal(policy.getTarget(), target, 'visibility reset never changes manual choice'); }
    equal(policy.choose('auto', 100).target, 15, 'return to Auto uses exposed hints, not stale manual samples'); equal(policy.getState().sampleCount, 0, 'choice transition discards prior timing window');
  });
  test('isolated stalls do not lower Auto; sustained pressure does', () => {
    const policy = create(hints(null)); policy.choose('auto', 1); const time = clock(policy);
    time.feed(1500); time.sample({ rafGapMs: 100, drawDurationMs: 80 }); time.feed(2500); equal(policy.getTarget(), 30, 'single stall is not sustained pressure');
    time.feed(1000, 50, 25); equal(policy.getTarget(), 30, 'one second of pressure is insufficient'); const state = time.feed(2500, 50, 25);
    equal(state.target, 15, 'sustained measured pressure lowers Auto'); equal(state.reason, 'sustained-own-frame-pressure', 'reason is measured own work'); check(state.lastChangeMs - state.pressureSinceMs >= limits.pressureHoldMs, 'actual trace obeys pressure dwell');
  });
  test('recovery is delayed and neutral windows cannot manufacture stability', () => {
    const policy = create(hints(null)); policy.choose('auto', 1); const time = clock(policy); time.feed(4000, 50, 25); equal(policy.getTarget(), 15, 'trace starts pressure-reduced');
    time.feed(7000); equal(policy.getTarget(), 15, 'seven clean seconds cannot complete clean-window plus recovery hold');
    time.feed(3000, 40, 12); equal(policy.getTarget(), 15, 'neutral measurements reset stability instead of recovering'); equal(policy.getState().recoverySinceMs, null, 'neutral window breaks recovery streak');
    time.feed(11000); equal(policy.getTarget(), 30, 'long fresh clean interval recovers'); equal(policy.getState().reason, 'sustained-own-frame-recovery', 'recovery provenance retained');
  });
  test('visibility and clock discontinuities clear evidence without promising recovery', () => {
    const policy = create(hints(null)); policy.choose('auto', 1); const time = clock(policy); time.feed(4000, 50, 25);
    time.sample({ visible: false }); equal(policy.getState().sampleCount, 0, 'hidden observation clears timing history'); equal(policy.getTarget(), 15, 'hiding does not reset reduced target');
    time.now += 60_000; time.sample({ rafGapMs: 60_000 }); equal(policy.getState().measured.rafGapP90Ms, null, 'first visible callback excludes hidden gap'); equal(policy.getTarget(), 15, 'resume cannot count hidden time as recovery');
    time.feed(7000); equal(policy.getTarget(), 15, 'fresh visible hold still required'); time.feed(3000); equal(policy.getTarget(), 30, 'visible clean measurements eventually recover');
    time.now += 60_000; time.sample(); equal(policy.getState().sampleCount, 1, 'unannounced large clock gap starts a new timing window'); equal(policy.getState().measured.rafGapP90Ms, null, 'discontinuity is not frame-pressure evidence');
  });
  test('invalid observations interrupt pressure/recovery evidence and never fabricate a reading', () => {
    const policy = create(hints(null)); policy.choose('auto', 1); const time = clock(policy); time.feed(1500, 50, 25);
    const invalid = [{ nowMs: NaN }, { rafGapMs: Infinity }, { drawDurationMs: -1 }, { drawDurationMs: NaN }, { rafGapMs: 0 }, { rafGapMs: null, drawDurationMs: null }];
    for (const value of invalid) { time.sample(value); equal(policy.getState().sampleCount, 0, 'invalid sample clears proof window'); equal(policy.getTarget(), 30, 'invalid value never lowers target'); }
    equal(policy.getState().rejectedSamples, invalid.length, 'rejections explicitly counted'); equal(policy.getState().measured.drawDurationP90Ms, null, 'missing/invalid is not zero drawing cost');
    time.feed(1200, 50, 25); equal(policy.getTarget(), 30, 'rejected interval cannot bridge pressure dwell'); time.feed(2400, 50, 25); equal(policy.getTarget(), 15, 'later valid sustained pressure still works');
    time.feed(5000); time.sample({ drawDurationMs: Infinity }); time.feed(5000); equal(policy.getTarget(), 15, 'invalid interval cannot bridge recovery dwell');
  });
  test('no drawing measurement cannot certify recovery and the window is bounded', () => {
    const policy = create(hints(null)); policy.choose('auto', 1); const time = clock(policy); time.feed(4000, 50, 25); time.feed(15000, 16, null);
    equal(policy.getTarget(), 15, 'RAF alone does not prove cheap owned drawing'); equal(policy.getState().measured.drawDurationP90Ms, null, 'unobserved drawing remains null');
    time.feed(120_000, 5, 1); check(policy.getState().sampleCount <= limits.maxSamples, 'dense long-running history is bounded'); check(policy.getState().observedWindowMs <= limits.windowMs, 'time history is bounded too'); equal(policy.getTarget(), 30, 'high-rate valid evidence can recover without unbounded history');
  });
  test('preserved WebKit slow-callback trace lowers Auto without a dense sample window', () => {
    // Actual foreground observations from Web CI 49014867834. This is a
    // deterministic regression replay, separate from the live browser demo.
    const captured = [
      [87,null,0], [175,88,0], [233,58,1], [249,16,null], [265,16,null],
      [281,16,0], [297,16,null], [313,16,null], [329,16,0], [345,16,null],
      [361,16,null], [377,16,0], [393,16,null], [410,17,null], [426,16,0],
      [442,16,null], [458,16,null], [474,16,0], [490,16,null], [506,16,null],
      [522,16,0], [538,16,null], [554,16,null], [571,17,0], [587,16,null],
      [603,16,null], [619,16,0], [635,16,null], [651,16,null], [667,16,0],
      [683,16,null], [699,16,null], [715,16,0], [731,16,null], [748,17,null],
      [764,16,0], [780,16,null], [796,16,null], [812,16,0], [828,16,null],
      [844,16,null], [860,16,0], [876,16,null], [893,17,null], [909,16,0],
      [925,16,null], [941,16,null], [957,16,0], [973,16,null], [989,16,null],
      [1005,16,0], [1021,16,null], [1037,16,null], [1054,17,0], [1070,16,null],
      [1086,16,null], [1102,16,0], [1118,16,null], [1134,16,null], [1150,16,24],
      [1406,256,24], [1682,276,24], [1956,274,24], [2184,228,24], [2468,284,24],
      [2768,300,24], [3008,240,24], [3300,292,24], [3575,275,24], [3885,310,24],
      [4168,283,24], [4467,299,24], [4735,268,24], [5034,299,24], [5331,297,24],
      [5648,317,24], [5954,306,24], [6245,291,24], [6547,302,24], [6862,315,24],
      [7165,303,24], [7498,333,24], [7789,291,24], [8043,254,24], [8388,345,24]
    ];
    const policy = create({ hardwareConcurrency: 4, deviceMemory: null }); policy.choose('auto', 1);
    let reduction = null;
    for (const [nowMs, rafGapMs, drawDurationMs] of captured) {
      const state = policy.observe({ nowMs, rafGapMs, drawDurationMs, visible: true });
      if (state.target === 15) reduction ??= state;
    }
    const state = policy.getState();
    equal(state.target, 15, 'real captured 228–345 ms callback pressure is not blocked by dense minimum');
    check(reduction !== null && reduction.lastChangeMs - reduction.pressureSinceMs >= limits.pressureHoldMs, 'captured pressure still observes the full hold');
    equal(state.reason, 'sustained-own-frame-pressure', 'reduction retains measured pressure provenance');
    check(state.sampleCount < limits.minimumSamples, 'regression exercises a genuinely sparse window');
    check(state.observedWindowMs <= limits.windowMs, 'sparse eligibility does not expand the history');
    equal(state.rejectedSamples, 0, 'the preserved actual observations are valid');
  });
  test('isolated slow callbacks and insufficient sparse time coverage never lower Auto', () => {
    for (const [duration, gap] of [[1800, 1800], [600, 300], [900, 300]]) {
      const policy = create(hints(null)); policy.choose('auto', 1); const time = clock(policy);
      time.feed(duration, gap, 24);
      equal(policy.getTarget(), 30, 'one stall or a short sequence cannot lower Auto');
      equal(policy.getState().pressureSinceMs, null, 'insufficient sparse observations do not start a pressure hold');
      time.feed(4000); equal(policy.getTarget(), 30, 'later clean observations cannot extend an isolated stall into pressure');
    }
  });
  test('every sparse gap must be measured and slow; cheap sparse drawing cannot certify recovery', () => {
    for (const interruptingGap of [null, 40]) {
      const policy = create(hints(null)); policy.choose('auto', 1); const time = clock(policy);
      for (let index = 0; index < 30; index++) { time.now += 300; policy.observe({ nowMs: time.now, rafGapMs: index % 3 === 2 ? interruptingGap : 300, drawDurationMs: 1, visible: true }); }
      equal(policy.getTarget(), 30, 'unknown or below-threshold gaps break sparse pressure qualification');
      equal(policy.getState().pressureSinceMs, null, 'mixed sparse window cannot accumulate a pressure hold');
      check(policy.getState().sampleCount < limits.minimumSamples, 'mixed case cannot use dense eligibility');
    }
    const policy = create(hints(null)); policy.choose('auto', 1); const time = clock(policy);
    time.feed(6000, 300, null);
    equal(policy.getTarget(), 15, 'actual slow native gaps are pressure evidence even when drawing is unmeasured');
    equal(policy.getState().measured.drawDurationP90Ms, null, 'unmeasured drawing stays null');
    for (let index = 0; index < 40; index++) { time.now += 300; policy.observe({ nowMs: time.now, rafGapMs: null, drawDurationMs: 1, visible: true }); }
    equal(policy.getTarget(), 15, 'cheap sparse drawing without native-gap evidence cannot certify recovery');
    equal(policy.getState().recoverySinceMs, null, 'sparse samples cannot start dense recovery hold');
    time.feed(11000, 16, null); equal(policy.getTarget(), 15, 'even dense clean gaps without drawing cannot certify recovery');
    time.feed(11000, 16, 1); equal(policy.getTarget(), 30, 'full dense measured recovery still works');
  });
  test('hidden and invalid observations interrupt sparse pressure proof', () => {
    const policy = create(hints(null)); policy.choose('auto', 1); const time = clock(policy);
    time.feed(2100, 300, 24); equal(policy.getTarget(), 30, 'initial sparse evidence has not completed pressure hold');
    time.sample({ visible: false }); equal(policy.getState().sampleCount, 0, 'hidden lifecycle clears sparse evidence');
    time.now += 60_000; time.sample({ rafGapMs: 60_000 });
    time.feed(2100, 300, 24); equal(policy.getTarget(), 30, 'hidden interval cannot bridge sparse pressure hold');
    time.sample({ drawDurationMs: NaN }); equal(policy.getState().sampleCount, 0, 'invalid observation clears sparse evidence');
    time.feed(2100, 300, 24); equal(policy.getTarget(), 30, 'invalid interval cannot bridge sparse pressure hold');
    time.feed(2500, 300, 24); equal(policy.getTarget(), 15, 'fresh sustained valid sparse observations eventually lower Auto');
  });
  test('explicit modes retain priority under sparse sustained native pressure', () => {
    const policy = create(hints(null)), time = clock(policy);
    for (const [mode, target] of [['battery', 15], ['balanced', 30], ['performance', 60]]) {
      policy.choose(mode, 8); time.feed(7000, 300, 24);
      equal(policy.getTarget(), target, 'sparse pressure never overrides explicit presentation mode');
      equal(policy.getState().pressureSinceMs, null, 'manual mode does not accumulate an automatic pressure transition');
    }
  });
  test('invalid choices and non-monotonic timestamps preserve safe explicit state', () => {
    const policy = create(hints(null)); const original = policy.getState();
    throws(() => policy.choose('turbo', 1), /unknown-presentation-mode/, 'reject unrecognized mode'); throws(() => policy.choose('auto', -1), /invalid-live-instance-count/, 'reject invalid live count'); equal(policy.getState(), original, 'invalid choice has no state mutation');
    policy.choose('performance', 1); const time = clock(policy); time.feed(1000); time.sample({ nowMs: time.now - 100 }); equal(policy.getTarget(), 60, 'clock reversal preserves manual selection'); equal(policy.getState().sampleCount, 0, 'clock reversal removes stale timing window');
  });

  if (process.env.WUT_ADAPTIVE_BROWSER_DEMO === '1') {
    const client = `import {createOwnedPresentationPolicy,readOwnedDeviceHints} from '/adaptive.js';
const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d'),policy=createOwnedPresentationPolicy(readOwnedDeviceHints());
policy.choose('auto',1); let previous=null,lastPaint=-Infinity,drawIndex=0;
const raw=[],states=[]; const note=document.querySelector('output');
const phases=[],visibilityEvents=[];
window.ownedAdaptiveDiagnostic=()=>({hints:readOwnedDeviceHints(),visible:!document.hidden,
 documentVisibility:document.visibilityState,focused:document.hasFocus(),state:policy.getState(),
 phases,visibilityEvents,raw,states});
document.addEventListener('visibilitychange',()=>{visibilityEvents.push({at:performance.now(),state:document.visibilityState});if(visibilityEvents.length>20)visibilityEvents.shift();});
async function phase(name,stop,maxMs,stress){
 const started=performance.now(); let firstRecovery=null,received=0;
 const observation={name,started,maxMs,stress,status:'running'};phases.push(observation);
 return await new Promise((resolve,reject)=>{
  const fail=reason=>{observation.status='failed';observation.reason=reason;observation.elapsedMs=performance.now()-started;observation.received=received;observation.state=policy.getState();reject(new Error(reason));};
  const timeout=setTimeout(()=>fail(name+'-native-RAF-timeout'),maxMs+3000);
  function frame(now){
   if(observation.status!=='running')return;
   const gap=previous===null?null:now-previous; previous=now; let drawing=null;
   if(now-lastPaint>=1000/policy.getTarget()){
    const begin=performance.now(); let passes=0;
    do {for(let i=0;i<100;i++){ctx.fillStyle=((drawIndex+i)%2)?'#4ddbbb':'#182231';ctx.fillRect((i*31+drawIndex)%320,(i*17)%180,12,12);}passes++;} while(stress && performance.now()-begin<24);
    drawing=performance.now()-begin;lastPaint=now;drawIndex++;
   }
   const state=policy.observe({nowMs:now,rafGapMs:gap,drawDurationMs:drawing,visible:!document.hidden}); received++;
   raw.push({phase:name,nowMs:now,rafGapMs:gap,drawDurationMs:drawing,target:state.target});if(raw.length>2000)raw.shift();
   if(state.recoverySinceMs!==null)firstRecovery??=state.recoverySinceMs;
   if(received%15===0)states.push({phase:name,at:now,...state});
   note.textContent=name+' · target '+state.target+' · own rAF p90 '+state.measured.rafGapP90Ms+' · own drawing p90 '+state.measured.drawDurationP90Ms;
   if(stop(state,now-started)){clearTimeout(timeout);Object.assign(observation,{status:'passed',elapsedMs:now-started,received,state,firstRecovery});resolve({name,elapsedMs:now-started,received,state,firstRecovery});}
   else if(now-started>maxMs){clearTimeout(timeout);fail(name+'-criterion-not-reached');}
   else requestAnimationFrame(frame);
  }requestAnimationFrame(frame);
 });
}
window.runOwnedAdaptiveDemo=async()=>{
 const warm=await phase('warm',(state,ms)=>ms>=1000,2500,false);
 const pressure=await phase('pressure',state=>state.target===15,7000,true);
 const recovery=await phase('recovery',state=>state.target===30,15000,false);
 return {hints:readOwnedDeviceHints(),visible:!document.hidden,warm,pressure,recovery,raw,states,unavailable:policy.getState().unavailable,
 measurement:'Actual native rAF gaps and performance.now around owned Canvas2D calls/loop only; not GPU execution time',productIntegration:false};
};`;
    server = createServer((request, response) => {
      response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'");
      response.setHeader('X-Content-Type-Options', 'nosniff');
      if (request.url === '/') { response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><meta charset="utf-8"><title>Owned adaptive presentation sampling</title><h1>Owned Canvas2D sampling</h1><p>This measures this disposable page only.</p><canvas width="320" height="180"></canvas><output></output><script type="module" src="/client.js"></script>'); }
      else if (request.url === '/adaptive.js') { response.setHeader('Content-Type', 'text/javascript'); response.end(compiled); }
      else if (request.url === '/client.js') { response.setHeader('Content-Type', 'text/javascript'); response.end(client); }
      else response.writeHead(404).end();
    });
    await new Promise(done => server.listen(0, '127.0.0.1', done)); const origin = `http://127.0.0.1:${server.address().port}`;
    const requested = process.env.WUT_TEST_ENGINES?.split(',') ?? ['chromium', 'firefox', 'webkit'];
    for (const [engine, launcher] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
      if (!requested.includes(engine)) continue;
      const entry = { engine, status: 'running', pageErrors: [], offOriginRequests: [] }, first = assertions; report.engines.push(entry);
      const options = { headless: true }; const executable = process.env['WUT_TEST_' + engine.toUpperCase() + '_EXECUTABLE']; if (executable) options.executablePath = executable;
      let browser, context, page;
      try {
        browser = await launcher.launch(options); entry.version = browser.version(); context = await browser.newContext({ viewport: { width: 1000, height: 700 }, ignoreHTTPSErrors: false });
        context.on('request', request => { if (new URL(request.url()).origin !== origin) entry.offOriginRequests.push(request.url()); });
        await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
        page = await context.newPage(); page.on('pageerror', error => entry.pageErrors.push(String(error)));
        await page.goto(origin); await page.waitForFunction(() => typeof window.runOwnedAdaptiveDemo === 'function');
        // This diagnostic qualifies foreground presentation only. Activate the
        // real page and require its real lifecycle state; never override it.
        await page.bringToFront();
        await page.waitForFunction(() => document.visibilityState === 'visible');
        entry.preconditions = await page.evaluate(() => ({ visibility: document.visibilityState, focused: document.hasFocus(), source: 'actual page after bringToFront' }));
        console.log(JSON.stringify({ engine, step: 'actual own RAF/drawing pressure and recovery sampling' })); entry.observation = await page.evaluate(() => runOwnedAdaptiveDemo());
        const value = entry.observation; equal(value.visible, true, 'actual page is visible'); equal(value.warm.state.target, 30, 'real sampling begins at Auto30');
        equal(value.pressure.state.target, 15, 'real owned drawing pressure lowers presentation to15'); equal(value.pressure.state.reason, 'sustained-own-frame-pressure', 'actual transition has pressure reason');
        check(value.pressure.state.lastChangeMs - value.pressure.state.pressureSinceMs >= limits.pressureHoldMs, 'actual pressure respects dwell');
        check(value.raw.some(sample => sample.phase === 'pressure' && sample.drawDurationMs > limits.pressureDrawingMs), 'real synchronous drawing exceeded declared pressure threshold');
        equal(value.recovery.state.target, 30, 'actual clean measured window recovers30'); check(value.recovery.firstRecovery !== null, 'actual clean recovery streak observed');
        check(value.recovery.state.lastChangeMs - value.recovery.firstRecovery >= limits.recoveryHoldMs, 'actual recovery respects long dwell');
        equal(value.unavailable, { totalProcessMemoryBytes: null, gpuDurationMs: null, thermalStatus: null, externalGameFps: null }, 'demo does not manufacture broader metrics');
        equal(entry.pageErrors, [], 'no unexpected browser errors'); equal(entry.offOriginRequests, [], 'no off-origin requests');
        const screenshot = join(output, `${engine}-adaptive.png`); await page.screenshot({ path: screenshot, fullPage: true }); entry.screenshot = { path: screenshot, sha256: digest(await readFile(screenshot)) }; entry.status = 'passed';
      } catch (error) {
        entry.status = 'failed'; entry.error = String(error.stack || error);
        // Retain the actual native callback/drawing observations even if a
        // criterion throws. A failure is never replaced by generated timing.
        if (page && !page.isClosed()) {
          try { entry.failureObservation = await page.evaluate(() => typeof window.ownedAdaptiveDiagnostic === 'function' ? window.ownedAdaptiveDiagnostic() : { visible: !document.hidden, documentVisibility: document.visibilityState, diagnosticUnavailable: true }); }
          catch (capture) { entry.failureObservationError = String(capture); }
          try { const path = join(output, `${engine}-adaptive-failure.png`); await page.screenshot({ path, fullPage: true }); entry.failureScreenshot = { path, sha256: digest(await readFile(path)) }; }
          catch (capture) { entry.failureScreenshotError = String(capture); }
        }
      }
      finally { await context?.close(); await browser?.close(); entry.assertions = assertions - first; await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
    }
  }
  equal(digest(await readFile(sourcePath)), report.sourceSha256, 'owned policy source unchanged throughout tests'); equal(digest(await readFile(fileURLToPath(import.meta.url))), report.testSha256, 'test source unchanged throughout execution');
  report.status = report.cases.every(entry => entry.status === 'passed') && report.engines.every(entry => entry.status === 'passed') ? 'passed' : 'failed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack || error); }
finally { if (server) await new Promise(done => server.close(done)); report.assertions = assertions; report.finished = new Date().toISOString(); await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify({ status: report.status, assertions, policyCases: report.cases.length, engines: report.engines.map(({ engine, version, status, error }) => ({ engine, version, status, error })), report: join(output, 'report.json') }, null, 2));
if (report.status !== 'passed') process.exitCode = 1;
