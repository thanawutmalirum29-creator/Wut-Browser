import { chromium } from '/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { installRuntimeVisibilityWitness } from '../../Wut-Browser-web-soak/web/tests/runtime-visibility-witness.mjs';

const out = new URL('./visibility-probe-report.json', import.meta.url);
const helper = new URL('../../Wut-Browser-web-soak/web/tests/runtime-visibility-witness.mjs', import.meta.url);
const report = { schema:1, scope:'Two actual blank localhost pages and native bringToFront operations; no game, Worker, performance benchmark, fabricated visibility event or API replacement.', started:new Date().toISOString(), observations:[], pageErrors:[], offOriginRequests:[] };
report.helperSha256 = createHash('sha256').update(await readFile(helper)).digest('hex');
let browser, server;
try {
  server = createServer((request,response) => { response.writeHead(200, {'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store'}); response.end('<!doctype html><title>Owned visibility observation</title><main>Blank owned page</main>'); });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({headless:true, executablePath:process.env.WUT_TEST_CHROMIUM_EXECUTABLE});
  report.browserVersion = browser.version();
  const context = await browser.newContext({ignoreHTTPSErrors:false});
  context.on('request', request => { if (new URL(request.url()).origin !== origin) report.offOriginRequests.push(request.url()); });
  await context.addInitScript(installRuntimeVisibilityWitness);
  const a = await context.newPage(); a.on('pageerror', error=>report.pageErrors.push(String(error)));
  await a.goto(origin + '/a');
  await a.evaluate(() => { const w = globalThis.__wutRuntimeVisibilityWitness; w.active=true; w.startedAtMs=performance.now(); w.startedVisible=!document.hidden; });
  const read = page => page.evaluate(() => ({ visible:!document.hidden, visibilityState:document.visibilityState, witness:structuredClone(globalThis.__wutRuntimeVisibilityWitness) }));
  report.observations.push({phase:'page-a-active', a:await read(a)});
  const b = await context.newPage(); b.on('pageerror', error=>report.pageErrors.push(String(error)));
  await b.goto(origin + '/b');
  await b.evaluate(() => { const w=globalThis.__wutRuntimeVisibilityWitness; w.active=true; w.startedAtMs=performance.now(); w.startedVisible=!document.hidden; });
  await b.bringToFront();
  await b.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  report.observations.push({phase:'actual-page-b-bringToFront', a:await read(a), b:await read(b)});
  await a.bringToFront();
  await a.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  report.observations.push({phase:'actual-page-a-bringToFront', a:await read(a), b:await read(b)});
  const events = report.observations.flatMap(item => [item.a,item.b].filter(Boolean).flatMap(state=>state.witness.events));
  assert(events.every(event => event.isTrusted));
  assert.deepEqual(report.pageErrors, []); assert.deepEqual(report.offOriginRequests, []);
  report.actualHiddenTransitionObserved = events.some(event=>!event.visible);
  report.negativeControl = report.actualHiddenTransitionObserved ? 'Native hidden event observed in actual witness; no API or event fabrication.' : 'Not demonstrated: headless Chromium kept both documents visible during real bringToFront operations. No claim that a hidden-transition negative control passed.';
  report.status = 'completed-native-observation-only';
} catch(error) { report.status='failed'; report.error=String(error.stack||error); process.exitCode=1; }
finally { await browser?.close(); if(server) await new Promise(done=>server.close(done)); report.finished=new Date().toISOString(); await writeFile(out, JSON.stringify(report,null,2)+'\n'); }
console.log(JSON.stringify({status:report.status, started:report.started, finished:report.finished, actualHiddenTransitionObserved:report.actualHiddenTransitionObserved, helperSha256:report.helperSha256}));
