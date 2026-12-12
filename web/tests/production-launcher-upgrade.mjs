import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { chromium, firefox, webkit } from 'playwright';

// The deployed 0.1.0 may jump straight to the candidate. The separate library
// chain starts at 0.1.1 and cannot establish this older worker's activation path.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const baseline = process.env.WUT_PRODUCTION_UPGRADE_BASE_DIST;
const candidate = process.env.WUT_PRODUCTION_UPGRADE_CANDIDATE_DIST;
const candidateBuild = process.env.WUT_PRODUCTION_UPGRADE_CANDIDATE_BUILD;
const output = process.env.WUT_PRODUCTION_UPGRADE_EVIDENCE;
assert.ok([baseline, candidate, output].every(value => value && isAbsolute(value)), 'explicit absolute build/evidence paths');
assert.match(candidateBuild, /^[a-f0-9]{24}$/, 'pin the actual candidate shell');
assert.ok(resolve(output) !== root && !resolve(output).startsWith(root + sep), 'evidence outside source');
await mkdir(output, { recursive: true }); assert.equal((await readdir(output)).length, 0, 'retain every earlier attempt');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
let assertions = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
const report = { schema: 1, status: 'running', started: new Date().toISOString(), harnessSha256: hash(await readFile(fileURLToPath(import.meta.url))),
  scope: 'Real published-build Web0.1.0 directly to the actual candidate; owned launcher history/preferences and lab data, manual activation/cancel, old live client, real browser restarts and cold stopped-origin recovery. No real game/account or physical iOS result.', builds: [], engines: [] };
async function inventory(directory) {
  const result = [];
  async function walk(path) { for (const entry of await readdir(path, { withFileTypes: true })) {
    const file = join(path, entry.name); check(!entry.isSymbolicLink(), 'no symlinks in input distribution');
    if (entry.isDirectory()) await walk(file);
    else { const bytes = await readFile(file); result.push({ path: relative(directory, file).split(sep).join('/'), bytes: bytes.length, sha256: hash(bytes) }); }
  } }
  await walk(directory); return result.sort((a, b) => a.path.localeCompare(b.path));
}
for (const [version, source, build] of [['0.1.0', baseline, '639d1c2675a1028ef41f0419'], ['0.2.0', candidate, candidateBuild]]) {
  const files = await inventory(source), snapshot = join(output, 'snapshots', version);
  for (const file of files) { const target = join(snapshot, file.path); await mkdir(dirname(target), { recursive: true }); await copyFile(join(source, file.path), target); }
  eq(await inventory(snapshot), files, 'actual distribution copied byte for byte');
  const manifest = JSON.parse(await readFile(join(snapshot, 'shell-manifest.json')));
  eq([manifest.schema, manifest.base, manifest.build], [1, '/', build], 'actual fixed shell identity');
  const rules = []; let rule;
  for (const line of (await readFile(join(snapshot, '_headers'), 'utf8')).split('\n')) {
    if (line.startsWith('/')) { rule = { path: line.trim(), headers: {} }; rules.push(rule); }
    else if (rule && /^\s+\S/.test(line)) { const [key, ...value] = line.trim().split(':'); rule.headers[key] = value.join(':').trim(); }
  }
  report.builds.push({ version, source, snapshot, build, files, manifest, rules });
}
let serving = report.builds[0]; const sockets = new Set();
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
const server = createServer(async (request, response) => {
  const deployment = serving, url = new URL(request.url, 'http://127.0.0.1');
  for (const rule of deployment.rules) if (rule.path.endsWith('*') ? url.pathname.startsWith(rule.path.slice(0, -1)) : rule.path === url.pathname) for (const [name, value] of Object.entries(rule.headers)) response.setHeader(name, value);
  if (url.pathname === '/owned-upgrade-target') { response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><title>Owned direct upgrade target</title><h1>Owned test only</h1>'); return; }
  try {
    const path = resolve(deployment.snapshot, '.' + decodeURIComponent(url.pathname));
    if (path !== deployment.snapshot && !path.startsWith(deployment.snapshot + sep)) { response.writeHead(403).end(); return; }
    const actual = (await stat(path)).isDirectory() ? join(path, 'index.html') : path;
    response.setHeader('Content-Type', mime[extname(actual)] || 'application/octet-stream'); response.end(await readFile(actual));
  } catch { response.writeHead(404).end(); }
});
server.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); });
await new Promise(done => server.listen(0, '127.0.0.1', done)); const port = server.address().port, origin = 'http://127.0.0.1:' + port;
const stop = async () => { if (server.listening) await new Promise(done => { server.close(done); for (const socket of sockets) socket.destroy(); }); };
const start = async () => { if (!server.listening) await new Promise(done => server.listen(port, '127.0.0.1', done)); };
async function wait(test, label, timeout = 30000) { const until = Date.now() + timeout; while (Date.now() < until) { if (await test()) return; await new Promise(done => setTimeout(done, 75)); } throw new Error('Timed out: ' + label); }
const settings = page => page.locator('[data-nav="settings"]').click();
const ready = (page, version) => wait(async () => (await page.locator('.version').innerText()).startsWith(version + ' ') && await page.locator('.card').count() >= 1, 'rendered ' + version);
const status = (page, target = 'active') => page.evaluate(async target => {
  const worker = target === 'controller' ? navigator.serviceWorker.controller : (await navigator.serviceWorker.getRegistration('/'))?.[target]; if (!worker) return null;
  return await new Promise((resolve, reject) => { const channel = new MessageChannel(), timer = setTimeout(() => { channel.port1.close(); reject(new Error('shell-status-timeout')); }, 10000);
    channel.port1.onmessage = event => { clearTimeout(timer); channel.port1.close(); resolve({ ...event.data, state: worker.state }); }; worker.postMessage({ type: 'WUT_SHELL_STATUS' }, [channel.port2]); });
}, target);
const shellReady = (page, build) => wait(async () => { const value = await status(page); return value?.ready === true && value.build === build && value.state === 'activated'; }, 'actual cached shell ' + build, 40000);
async function exported(page, engine, label) {
  await settings(page); const pending = page.waitForEvent('download'); await page.locator('#export-data').click(); const download = await pending;
  const path = join(output, engine + '-' + label + '.json'); await download.saveAs(path); eq(await download.failure(), null, 'actual export download'); return JSON.parse(await readFile(path));
}
async function pane(page) {
  await page.locator('[data-nav="workspace"]').click(); await page.locator('#open-playground').click();
  await wait(() => page.frames().some(frame => { try { return new URL(frame.url()).pathname === '/lab/'; } catch { return false; } }), 'real owned frame');
  const frame = page.frames().find(frame => { try { return new URL(frame.url()).pathname === '/lab/'; } catch { return false; } });
  await frame.locator('#document').waitFor(); return frame;
}
const live = page => page.evaluate(() => { window.__directUpgradeDocument ??= crypto.randomUUID(); return { id: window.__directUpgradeDocument, timeOrigin: performance.timeOrigin }; });
async function sameLiveDocument(page, before, reference, label, row) {
  const after = await live(page);
  (row.documentObservations ??= []).push({ label, before, after });
  eq(after.id, before.id, label + ': document nonce');
  eq(await page.evaluate(original => original === document, reference), true, label + ': native Document identity');
}

async function labRead(frame, marker, freshProcess) {
  await frame.locator('#result').evaluate(node => node.replaceChildren()); await frame.locator('#read').click();
  await wait(async () => { try { return !!JSON.parse(await frame.locator('#result').innerText()).documentId; } catch { return false; } }, 'fresh owned marker read');
  const value = JSON.parse(await frame.locator('#result').innerText()); eq(value.documentId, await frame.locator('#document').innerText(), 'actual marker receipt belongs to document');
  for (const key of ['localStorage', 'indexedDB', 'cacheStorage']) eq(value[key], marker, 'retained durable lab ' + key);
  if (!freshProcess) for (const key of ['cookie', 'sessionStorage']) eq(value[key], marker, 'same process lab ' + key);
  return value;
}
try {
  for (const [engine, launcher] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    if (process.env.WUT_TEST_ENGINES && !process.env.WUT_TEST_ENGINES.split(',').includes(engine)) continue;
    serving = report.builds[0]; await start(); const initial = assertions;
    const entry = { engine, status: 'running', pageErrors: [], offOriginRequests: [], processLaunches: 0 }, profile = await mkdtemp(join(tmpdir(), 'wut-direct-upgrade-'));
    report.engines.push(entry); let context, page, sibling, target;
    const executablePath = process.env['WUT_TEST_' + engine.toUpperCase() + '_EXECUTABLE'];
    async function launch(guarded = true) {
      context = await launcher.launchPersistentContext(profile, { headless: true, viewport: { width: 1280, height: 1000 }, acceptDownloads: true, ignoreHTTPSErrors: false, ...(executablePath ? { executablePath } : {}) });
      entry.processLaunches++; entry.version = context.browser().version();
      context.on('request', request => { const url = new URL(request.url()); if (url.origin !== origin && !['blob:', 'data:', 'about:'].includes(url.protocol)) entry.offOriginRequests.push(url.href); });
      context.on('page', current => current.on('pageerror', error => entry.pageErrors.push(String(error))));
      if (guarded) await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      page = await context.newPage();
    }
    const marker = 'owned-production-jump-' + randomUUID(); let expected;
    async function verifyData(label, freshProcess) {
      eq(await exported(page, engine, label), expected, 'exact old launcher data after ' + label);
      eq(await page.locator('html').getAttribute('lang'), 'th', 'Thai preference retained'); eq(await page.locator('html').getAttribute('data-theme'), 'dark', 'theme retained');
      eq(await page.locator('#performance').inputValue(), 'battery', 'presentation preference retained');
      await page.locator('[data-nav="history"]').click(); eq(await page.locator('#history-list li').count(), 1, 'owned request history retained');
      return labRead(await pane(page), marker, freshProcess);
    }
    try {
      await launch(); await page.goto(origin); await ready(page, '0.1.0');
      await page.locator('#add-site').click(); await page.locator('#site-name').fill('Owned direct upgrade'); await page.locator('#site-url').fill(origin + '/owned-upgrade-target'); await page.locator('#dialog-form button[type="submit"]').click();
      const card = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Owned direct upgrade', exact: true }) }); await card.waitFor();
      await card.locator('[data-card-action="favorite"]').click(); await wait(() => card.locator('[data-card-action="favorite"]').getAttribute('aria-pressed').then(value => value === 'true'), 'favorite committed');
      await card.locator('[data-card-action="pin"]').click(); await wait(async () => (await page.locator('.card h3').first().innerText()) === 'Owned direct upgrade', 'pin committed');
      const newPage = context.waitForEvent('page'); await card.locator('[data-launch]').click(); target = await newPage; await target.waitForLoadState(); eq(await target.title(), 'Owned direct upgrade target', 'owned separate target really opened');
      await settings(page); await page.locator('#language').selectOption('th'); await page.locator('#theme').selectOption('dark'); await page.locator('#performance').selectOption('battery');
      expected = await exported(page, engine, 'baseline'); eq(expected.settings, { lang: 'th', theme: 'dark', performance: 'battery' }, 'baseline settings really persisted'); eq(expected.history.length, 1, 'baseline actual request recorded');
      const frame = await pane(page); await frame.locator('#marker').fill(marker); await frame.locator('#save').click();
      await wait(async () => { try { return JSON.parse(await frame.locator('#result').innerText()).cacheStorage === marker; } catch { return false; } }, 'baseline cache write settled');
      entry.seed = await labRead(frame, marker, false); await shellReady(page, report.builds[0].build);
      sibling = await context.newPage(); await sibling.goto(origin); await ready(sibling, '0.1.0'); const oldFrame = await pane(sibling), oldFrameId = await oldFrame.locator('#document').innerText(), siblingBefore = await live(sibling), requesterBefore = await live(page);
      const siblingReference = await sibling.evaluateHandle(() => document), requesterReference = await page.evaluateHandle(() => document);
      serving = report.builds[1]; await settings(page); await page.locator('#check-update').click();
      await wait(async () => (await status(page, 'waiting'))?.build === candidateBuild, 'real newer worker waiting'); await page.locator('#update-banner [data-update]').waitFor();
      await sameLiveDocument(page, requesterBefore, requesterReference, 'finding update does not reload requester', entry); await sameLiveDocument(sibling, siblingBefore, siblingReference, 'finding update does not reload sibling', entry);
      await page.locator('#update-banner [data-update]').click(); await page.locator('#dialog').waitFor(); entry.activationDisclosure = await page.locator('#dialog').innerText(); await page.locator('[data-cancel]').click();
      await sameLiveDocument(page, requesterBefore, requesterReference, 'cancel preserves requester', entry); eq((await status(page, 'waiting')).build, candidateBuild, 'cancel leaves candidate waiting');
      await page.locator('#update-banner [data-update]').click(); const navigation = page.waitForNavigation({ waitUntil: 'domcontentloaded' }); await page.locator('#dialog-form button[type="submit"]').click(); await navigation;
      await ready(page, '0.2.0'); await shellReady(page, candidateBuild); check((await live(page)).id !== requesterBefore.id, 'explicit activation creates the new requester document');
      await sameLiveDocument(sibling, siblingBefore, siblingReference, 'old live client not reloaded by update', entry); eq(await oldFrame.locator('#document').innerText(), oldFrameId, 'old live pane document retained'); eq(await target.title(), 'Owned direct upgrade target', 'external owned target stays open');
      const oldAsset = report.builds[0].manifest.assets.find(asset => /^\/assets\/.*\.js$/.test(asset.path));
      const oldBytes = await sibling.evaluate(async path => { const response = await fetch(path), bytes = await response.arrayBuffer(); return { status: response.status, sha256: [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('') }; }, oldAsset.path);
      eq(oldBytes.status, 200, 'old live client can still fetch old hashed asset'); eq(oldBytes.sha256, hash(await readFile(join(report.builds[0].snapshot, oldAsset.path.slice(1)))), 'old asset bytes retained');
      entry.afterUpdate = await verifyData('direct-update', false);
      await context.close(); await launch(); await page.goto(origin); await ready(page, '0.2.0'); await shellReady(page, candidateBuild); entry.afterProcessRestart = await verifyData('restart', true);
      await context.close(); await stop(); eq(server.listening, false, 'real origin listener stopped');
      let hostOffline = false; try { await fetch(origin + '/uncached-host-' + randomUUID(), { signal: AbortSignal.timeout(4000) }); } catch { hostOffline = true; } eq(hostOffline, true, 'uncached host negative control');
      await launch(false); const coldNavigation = await page.goto(origin); eq(coldNavigation.status(), 200, 'cold process loads from actual offline shell'); await ready(page, '0.2.0');
      const coldController = await page.evaluate(async () => {
        const controller = navigator.serviceWorker.controller, registration = await navigator.serviceWorker.getRegistration('/');
        return { scriptURL: controller?.scriptURL ?? null, state: controller?.state ?? null,
          controlsWithActiveWorker: !!controller && controller === registration?.active, scope: registration?.scope ?? null };
      });
      eq(coldController, { scriptURL: origin + '/sw.js', state: 'activated', controlsWithActiveWorker: true, scope: origin + '/' }, 'cold document is actually controlled by the activated root worker');
      const coldControllerStatus = await status(page, 'controller');
      eq([coldControllerStatus?.ready, coldControllerStatus?.build, coldControllerStatus?.state], [true, candidateBuild, 'activated'], 'cold controlling worker acknowledges the exact ready candidate shell');
      await shellReady(page, candidateBuild);
      const browserOffline = await page.evaluate(async () => { try { await fetch('/uncached-browser-' + crypto.randomUUID(), { cache: 'no-store', signal: AbortSignal.timeout(4000) }); return false; } catch { return true; } }); eq(browserOffline, true, 'uncached browser negative control');
      entry.offline = { method: 'real-stopped-origin-and-sockets-no-routing', hostOffline, browserOffline, navigationFromServiceWorker: coldNavigation.fromServiceWorker(), controller: coldController, controllerStatus: coldControllerStatus, lab: await verifyData('cold-offline', true) };
      await settings(page); const screenshot = join(output, engine + '-production-upgrade-offline.png'); await page.screenshot({ path: screenshot, fullPage: true }); entry.screenshot = { path: screenshot, sha256: hash(await readFile(screenshot)) };
      eq(entry.offOriginRequests, [], 'no off-origin requests'); eq(entry.pageErrors, [], 'no product page errors'); entry.status = 'passed';
    } catch (error) { entry.status = 'failed'; entry.error = String(error.stack || error); await page?.screenshot({ path: join(output, engine + '-failure.png'), fullPage: true }).catch(() => {}); }
    finally { await context?.close(); await rm(profile, { recursive: true, force: true }); entry.ownedProfileRemoved = true; entry.assertions = assertions - initial; await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
  }
  for (const build of report.builds) eq(await inventory(build.snapshot), build.files, 'snapshot unchanged after migration');
  eq(hash(await readFile(fileURLToPath(import.meta.url))), report.harnessSha256, 'harness unchanged during run');
  report.status = report.engines.length && report.engines.every(engine => engine.status === 'passed') ? 'passed' : 'failed';
} finally { await stop(); report.assertions = assertions; report.finished = new Date().toISOString(); await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify({ status: report.status, assertions, engines: report.engines.map(({ engine, version, status, error }) => ({ engine, version, status, error })), report: join(output, 'report.json') }, null, 2));
if (report.status !== 'passed') process.exitCode = 1;
