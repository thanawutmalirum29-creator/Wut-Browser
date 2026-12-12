import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFile, writeFile, appendFile, mkdir, stat } from 'node:fs/promises';
import { resolve, dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const snapshot = resolve(here, '../runtime-adaptive-sparse-final-b8d8d5df');
const dist = join(snapshot, 'dist'), output = join(here, 'evidence');
await mkdir(output, { recursive: true });
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const inventory = JSON.parse(await readFile(join(snapshot, 'snapshot.json'), 'utf8'));
const report = { schema: 1, status: 'running', started: new Date().toISOString(), build: inventory.build,
  scope: 'Owned Orbit Catch only, desktop headless Chromium, 1/2/4/8 actual Workers/WASM; actual admission confirmations and UI tab/pane operations; bounded 30-minute eight-running-Worker soak. No public game, physical device, installed PWA, background process or crash recovery qualification.',
  harnessSha256: sha(await readFile(fileURLToPath(import.meta.url))), snapshotManifestSha256: sha(await readFile(join(snapshot, 'snapshot.json'))),
  physicalSafariTest: 'not_tested', targetSoakMs: 30 * 60 * 1000, populations: [], admissions: [], switches: [], checkpoints: [],
  pageErrors: [], browserConsoleErrors: [], offOriginRequests: [], failedWorkerClosures: [],
  metrics: { processRamBytes: null, rendererRamBytes: null, totalDeviceRamBytes: null, cpuUsagePercent: null, gpuUsagePercent: null,
    whyUnavailable: 'This harness does not have verified OS-process attribution or system resource sampling; no inferred or fabricated values. WASM linear-memory bytes are not RAM.' },
};
let assertions = 0, browser, page, server, closing = false;
const equal = (actual, expected, label) => { assert.deepEqual(actual, expected, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
const flush = async () => { report.assertions = assertions; await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); };
const event = async value => { const record = { at: new Date().toISOString(), ...value }; await appendFile(join(output, 'events.ndjson'), JSON.stringify(record) + '\n'); console.log(JSON.stringify(record)); };
async function verifyDistribution() { for (const [path, digest] of Object.entries(inventory.files)) equal(sha(await readFile(join(dist, path))), digest, 'immutable distribution: ' + path); }
const rules = []; let rule;
for (const line of (await readFile(join(dist, '_headers'), 'utf8')).split('\n')) {
  if (line.startsWith('/')) { rule = { path: line.trim(), headers: {} }; rules.push(rule); }
  else if (rule && /^\s+\S/.test(line)) { const [name, ...value] = line.trim().split(':'); rule.headers[name] = value.join(':').trim(); }
}
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml' };
const workers = [], workerById = new Map();
const ids = () => page.locator('.game').evaluateAll(elements => elements.map(element => element.dataset.instance));
const selected = () => page.locator('.strip [aria-selected="true"]').getAttribute('data-instance');
async function select(index) { await page.locator('.strip button').nth(index).click(); }
function validSave(value) { return value?.schema === 1 && value.runtime === 'wut-orbit-v1' && ['x', 'y', 'vx', 'vy', 'elapsedSeconds', 'score', 'misses'].every(key => typeof value[key] === 'number' && Number.isFinite(value[key])); }
async function save(index, label) {
  await select(index);
  const ready = page.waitForEvent('download'); await page.locator('.game').nth(index).locator('.save-game').click();
  const download = await ready, path = join(output, label + '.json'); await download.saveAs(path);
  equal(await download.failure(), null, 'actual Worker save download succeeds');
  const value = JSON.parse(await readFile(path, 'utf8')); check(validSave(value), 'actual owned WASM save response valid'); return value;
}
async function allSaves(label) {
  const result = [];
  for (let index = 0; index < 8; index++) result.push(await save(index, label + '-' + (index + 1)));
  return result;
}
async function retained(expected, label) {
  equal(await ids(), expected, label + ': all exact game UUIDs retained');
  equal(page.workers().length, expected.length, label + ': actual live Worker count');
  for (const id of expected) {
    const worker = workerById.get(id); check(page.workers().includes(worker), label + ': same actual Worker object retained');
    const state = await worker.evaluate(() => ({ name: self.name, pathname: new URL(self.location.href).pathname }));
    equal(state, { name: 'wut-owned-orbit', pathname: '/runtime/orbit-worker.js' }, label + ': actual retained worker responds');
  }
  equal(report.failedWorkerClosures, [], label + ': no live worker terminated');
  equal(report.pageErrors, [], label + ': no page errors');
  equal(report.offOriginRequests, [], label + ': no attempted external traffic');
}
try {
  await verifyDistribution();
  server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    for (const item of rules) if (item.path.endsWith('*') ? url.pathname.startsWith(item.path.slice(0, -1)) : url.pathname === item.path) for (const [name, value] of Object.entries(item.headers)) response.setHeader(name, value);
    const path = resolve(dist, '.' + decodeURIComponent(url.pathname));
    if (path !== dist && !path.startsWith(dist + '/')) { response.writeHead(403).end(); return; }
    try { const actual = (await stat(path)).isDirectory() ? join(path, 'index.html') : path; response.setHeader('Content-Type', mime[extname(actual)] || 'application/octet-stream'); response.end(await readFile(actual)); }
    catch { response.writeHead(404).end(); }
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`; report.origin = origin;
  browser = await chromium.launch({ headless: true, ...(process.env.WUT_TEST_CHROMIUM_EXECUTABLE ? { executablePath: process.env.WUT_TEST_CHROMIUM_EXECUTABLE } : {}) });
  report.browser = { engine: 'chromium', version: browser.version() };
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, acceptDownloads: true, ignoreHTTPSErrors: false }); context.setDefaultTimeout(15000);
  context.on('request', request => { const url = new URL(request.url()); if (url.origin !== origin && !['blob:', 'data:', 'about:'].includes(url.protocol)) report.offOriginRequests.push(url.origin); });
  await context.route('**/*', route => { const url = new URL(route.request().url()); return url.origin === origin || ['blob:', 'data:', 'about:'].includes(url.protocol) ? route.continue() : route.abort(); });
  page = await context.newPage();
  page.on('pageerror', error => report.pageErrors.push(String(error)));
  page.on('crash', () => report.pageErrors.push('actual-page-crash'));
  page.on('console', message => { if (message.type() === 'error') report.browserConsoleErrors.push(message.text()); });
  page.on('worker', worker => { workers.push(worker); worker.on('close', () => { if (!closing) report.failedWorkerClosures.push({ url: worker.url(), at: new Date().toISOString() }); }); });
  let pendingAdmission = null;
  page.on('dialog', async dialog => {
    const item = { at: new Date().toISOString(), type: dialog.type(), message: dialog.message(), accepted: false, requestIndex: pendingAdmission?.index ?? null };
    report.admissions.push(item);
    if (pendingAdmission?.expected && dialog.type() === 'confirm' && dialog.message().startsWith(`This device hint recommends up to ${pendingAdmission.recommendation} sample instances.`)) {
      await dialog.accept(); item.accepted = true; pendingAdmission.seen++;
    } else { item.unexpected = true; await dialog.dismiss(); }
  });
  equal((await page.goto(origin + '/runtime/')).status(), 200, 'real immutable runtime opens');
  report.hints = await page.evaluate(() => ({ deviceMemory: typeof navigator.deviceMemory === 'number' ? navigator.deviceMemory : null, hardwareConcurrency: typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : null, visible: !document.hidden }));
  check(report.hints.visible, 'actual runtime starts foreground');
  const recommendation = report.hints.deviceMemory !== null && report.hints.deviceMemory <= 4 ? 2 : 4;
  report.observedRecommendation = recommendation;
  const pausedStates = [];
  for (let index = 0; index < 8; index++) {
    const existingWorkers = page.workers(); pendingAdmission = { index: index + 1, expected: index >= recommendation, recommendation, seen: 0 };
    await page.locator('#add-game').click();
    await page.waitForFunction(expected => document.querySelectorAll('.game').length === expected && [...document.querySelectorAll('.game .status')].every(element => element.textContent.includes('65,536')), index + 1);
    equal(pendingAdmission.seen, pendingAdmission.expected ? 1 : 0, 'each over-budget instance needs its own actual accepted warning');
    pendingAdmission = null;
    const identities = await ids(); check(new Set(identities).size === index + 1, 'distinct real session UUIDs');
    const added = page.workers().filter(worker => !existingWorkers.includes(worker)); equal(added.length, 1, 'one real new Worker for one admitted game'); workerById.set(identities[index], added[0]);
    await page.locator('.game').nth(index).locator('.pause-game').click();
    equal(await page.locator('.game').nth(index).locator('.pause-game').innerText(), 'Resume', 'new owned instance explicitly paused for exact-state comparison');
    pausedStates.push(await save(index, `population-${index + 1}-new-save`));
    if ([1, 2, 4, 8].includes(index + 1)) {
      await retained(identities, `population${index + 1}`);
      const states = []; for (let item = 0; item <= index; item++) states.push(await save(item, `population-${index + 1}-proof-${item + 1}`));
      equal(states, pausedStates, 'population growth retains every existing paused Worker save');
      const observation = { count: index + 1, ids: identities, actualWorkerObjects: page.workers().length, savedStateSha256: states.map(value => sha(JSON.stringify(value))), actualBudget: await page.locator('#runtime-budget-status').innerText() };
      report.populations.push(observation); await flush(); await event({ phase: 'population-pass', instances: index + 1, acceptedWarnings: report.admissions.length });
    }
  }
  const expectedIds = await ids(); equal(report.admissions.length, 8 - recommendation, 'exact number of required risk dialogs');
  check(report.admissions.every(item => item.accepted && !item.unexpected), 'every warning accepted by its actual explicit dialog');
  for (let index = 0; index < 100; index++) {
    const paneCount = index < 50 ? 2 : 4;
    if (index === 0 || index === 50) await page.locator('#layout').selectOption(String(paneCount));
    const target = index % 8; await select(target);
    equal(await selected(), expectedIds[target], 'actual tab click selects exact requested instance');
    equal(await ids(), expectedIds, 'tab switching preserves all eight IDs');
    equal(await page.locator('.game:not([hidden])').count(), paneCount, 'actual requested 2/4 pane population');
    report.switches.push({ index: index + 1, targetId: expectedIds[target], paneCount });
  }
  equal(await allSaves('after-100-switches'), pausedStates, '100 actual tab switches and 2/4 pane changes preserve every paused save exactly');
  await retained(expectedIds, 'after100switches');
  await page.screenshot({ path: join(output, 'eight-workers-four-panes-before-soak.png'), fullPage: true });
  report.stressStatus = 'passed'; await flush(); await event({ phase: 'stress-pass', instances: 8, switches: 100, assertions });
  for (let index = 0; index < 8; index++) { await select(index); await page.locator('.game').nth(index).locator('.pause-game').click(); }
  equal(await page.locator('.pause-game').allTextContents(), Array(8).fill('Pause'), 'all eight real Workers now running');
  await page.locator('#layout').selectOption('4'); await select(0);
  const started = performance.now(); report.soakStarted = new Date().toISOString(); report.soakStatus = 'running'; report.soakElapsedMs = 0;
  let previousStates = pausedStates, nextCheck = started + 60_000, checkpoint = 0;
  await flush(); await event({ phase: 'soak-started', targetMs: report.targetSoakMs, instances: 8 });
  while (performance.now() - started < report.targetSoakMs) {
    // Await in bounded slices; no giant wait obscures a live failure or report.
    await new Promise(done => setTimeout(done, Math.min(5000, Math.max(1, nextCheck - performance.now()))));
    if (report.pageErrors.length || report.failedWorkerClosures.length || report.offOriginRequests.length) throw new Error('live-soak-failure');
    report.soakElapsedMs = performance.now() - started;
    if (performance.now() < nextCheck && report.soakElapsedMs < report.targetSoakMs) continue;
    checkpoint++;
    await retained(expectedIds, 'soak-checkpoint-' + checkpoint);
    const states = await allSaves('soak-' + checkpoint);
    for (let index = 0; index < 8; index++) check(states[index].elapsedSeconds > previousStates[index].elapsedSeconds, 'each retained running Worker advances actual simulation state');
    previousStates = states;
    equal(await page.locator('.pause-game').allTextContents(), Array(8).fill('Pause'), 'soak does not pause or discard any game');
    const paneCount = checkpoint % 2 ? 2 : 4; await page.locator('#layout').selectOption(String(paneCount)); await select(checkpoint % 8);
    equal(await page.locator('.game:not([hidden])').count(), paneCount, 'soak checkpoint uses actual 2/4 panes');
    const entry = { index: checkpoint, at: new Date().toISOString(), elapsedMs: performance.now() - started, ids: await ids(), actualLiveWorkers: page.workers().length,
      paneCount, visible: await page.evaluate(() => !document.hidden), budget: await page.locator('#runtime-budget-status').innerText(), simulationElapsedSeconds: states.map(value => value.elapsedSeconds), stateSha256: states.map(value => sha(JSON.stringify(value))) };
    check(entry.visible, 'soak page remains actually foreground'); report.checkpoints.push(entry); report.soakElapsedMs = entry.elapsedMs;
    if ([5, 15, 30].includes(checkpoint)) await page.screenshot({ path: join(output, 'soak-' + checkpoint + '-minutes.png'), fullPage: true });
    await flush(); await event({ phase: 'soak-checkpoint', checkpoint, elapsedMs: entry.elapsedMs, liveWorkers: entry.actualLiveWorkers, pageErrors: report.pageErrors.length, paneCount });
    nextCheck = started + (checkpoint + 1) * 60_000;
  }
  check(report.soakElapsedMs >= report.targetSoakMs, 'actual monotonic elapsed time reaches full30minutes');
  await retained(expectedIds, 'after-full30minutes');
  await verifyDistribution(); equal(sha(await readFile(fileURLToPath(import.meta.url))), report.harnessSha256, 'harness unchanged throughout actual soak');
  report.soakStatus = 'passed'; report.status = 'passed';
} catch (error) {
  report.status = 'failed'; if (report.soakStatus === 'running') report.soakStatus = 'failed'; report.error = String(error.stack || error);
  if (page && !page.isClosed()) await page.screenshot({ path: join(output, 'failure.png'), fullPage: true }).catch(() => {});
} finally {
  closing = true; await browser?.close(); if (server) await new Promise(done => server.close(done));
  report.finished = new Date().toISOString(); await flush();
  await event({ phase: 'finished', status: report.status, stressStatus: report.stressStatus, soakStatus: report.soakStatus, elapsedMs: report.soakElapsedMs ?? 0, assertions, report: join(output, 'report.json') });
}
if (report.status !== 'passed') process.exitCode = 1;
