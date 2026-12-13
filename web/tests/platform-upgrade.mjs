import { chromium, firefox, webkit } from 'playwright';
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

// Real, built releases only. Never manufacture a new worker/build identifier or
// substitute successful storage/install results. The plan and copies are evidence.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const planPath = process.env.WUT_PLATFORM_UPGRADE_PLAN;
if (!planPath || !isAbsolute(planPath)) throw new Error('Set WUT_PLATFORM_UPGRADE_PLAN to an absolute JSON plan path.');
const planBytes = await readFile(planPath), plan = JSON.parse(planBytes);
const versions = ['0.1.1', '0.1.2', '0.3.0'];
assert.equal(plan.schema, 1, 'known upgrade plan schema');
assert.deepEqual(plan.distributions.map(item => item.version), versions, 'explicit three-version order');
const output = resolve(process.env.WUT_PLATFORM_UPGRADE_EVIDENCE || join(root, '../../web-test-tools', `platform-upgrade-${Date.now()}`));
assert.ok(output !== root && !output.startsWith(root + sep), 'evidence stays outside the source worktree');
await mkdir(output, { recursive: true });
assert.equal((await readdir(output)).length, 0, 'use a fresh evidence directory; retain previous failures');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const report = {
  schema: 1, status: 'running', started: new Date().toISOString(),
  scope: 'Immutable built same-origin Web 0.1.1 → 0.1.2 → 0.3.0; actual manual Service Worker update UI, owned launcher/lab/local-file data, browser-process restarts and stopped-origin reads. No accounts, public games, physical Safari or installed-device claim.',
  planSha256: hash(planBytes), harnessSha256: hash(await readFile(fileURLToPath(import.meta.url))),
  distributions: [], engines: [], externalNavigationAllowed: false, storageResultsMocked: false,
};
await writeFile(join(output, 'input-plan.json'), planBytes);
let assertions = 0;
const equal = (actual, expected, label) => { assert.deepEqual(actual, expected, label); assertions++; };
const check = (actual, label) => { assert.ok(actual, label); assertions++; };
async function wait(predicate, label, timeout = 20_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (await predicate()) return; await new Promise(done => setTimeout(done, 75)); }
  throw new Error(`Timed out: ${label}`);
}
async function inventory(directory) {
  const result = [];
  async function walk(path) {
    for (const name of (await readdir(path)).sort()) {
      const file = join(path, name), info = await lstat(file);
      assert.ok(!info.isSymbolicLink(), 'distribution must not contain symlinks');
      if (info.isDirectory()) await walk(file);
      else { assert.ok(info.isFile(), 'only regular distribution files'); const bytes = await readFile(file); result.push({ path: relative(directory, file).split(sep).join('/'), bytes: bytes.length, sha256: hash(bytes) }); }
    }
  }
  await walk(directory); result.sort((a, b) => a.path.localeCompare(b.path)); return result;
}
const treeHash = files => hash(Buffer.from(files.map(file => `${file.path}\0${file.bytes}\0${file.sha256}\n`).join('')));
function headerRules(text) {
  const rules = []; let current;
  for (const line of text.split('\n')) {
    if (line.startsWith('/')) { current = { path: line.trim(), headers: {} }; rules.push(current); }
    else if (current && /^\s+\S/.test(line)) { const [name, ...value] = line.trim().split(':'); current.headers[name] = value.join(':').trim(); }
  }
  return rules;
}
async function snapshot(item) {
  assert.ok(isAbsolute(item.dist), 'distribution paths must be absolute');
  assert.match(item.build, /^[0-9a-f]{24}$/, 'pin an actual generated shell build');
  const source = resolve(item.dist), files = await inventory(source), sourceHash = treeHash(files);
  if (item.treeSha256 !== undefined) equal(sourceHash, item.treeSha256, `pinned ${item.version} complete tree`);
  const destination = join(output, 'snapshots', item.version); await mkdir(destination, { recursive: true });
  for (const file of files) { const target = join(destination, file.path); await mkdir(dirname(target), { recursive: true }); await copyFile(join(source, file.path), target); await chmod(target, 0o444); }
  equal(await inventory(source), files, `${item.version} source stayed fixed during snapshot`);
  equal(await inventory(destination), files, `${item.version} snapshot is byte-identical`);
  const manifestBytes = await readFile(join(destination, 'shell-manifest.json')), manifest = JSON.parse(manifestBytes);
  equal(manifest.schema, 1, `${item.version} manifest schema`); equal(manifest.base, '/', `${item.version} same-origin root scope`); equal(manifest.build, item.build, `${item.version} actual build pin`);
  const workerBytes = await readFile(join(destination, 'sw.js')), match = workerBytes.toString().match(/const SHELL = (.+);\nconst PREFIX/);
  check(match, `${item.version} generated worker configuration`); const shell = JSON.parse(match[1]);
  equal(shell.build, item.build, `${item.version} worker/build agreement`); equal(shell.base, '/', `${item.version} worker scope`);
  equal(shell.assets.filter(asset => asset.path !== '/shell-manifest.json'), manifest.assets, `${item.version} complete generated asset agreement`);
  equal(new Set(shell.assets.map(asset => asset.path)).size, shell.assets.length, `${item.version} unique worker asset paths`);
  for (const asset of shell.assets) {
    const url = new URL(asset.path, 'https://owned.invalid');
    check(url.origin === 'https://owned.invalid' && url.pathname === asset.path && !url.search && !url.hash && !asset.path.includes('index.html'), `${item.version} canonical owned asset path`);
    const path = resolve(destination, '.' + asset.path);
    check(path === destination || path.startsWith(destination + sep), `${item.version} asset contained in snapshot`);
    const actual = (await stat(path)).isDirectory() ? join(path, 'index.html') : path;
    equal('sha256-' + createHash('sha256').update(await readFile(actual)).digest('base64'), asset.integrity, `${item.version} exact SRI ${asset.path}`);
  }
  const summary = { version: item.version, source, snapshot: destination, build: item.build, treeSha256: sourceHash, fileCount: files.length, files, manifestSha256: hash(manifestBytes), workerSha256: hash(workerBytes), sriAssetCount: shell.assets.length };
  report.distributions.push(summary);
  return { ...summary, manifest, rules: headerRules(await readFile(join(destination, '_headers'), 'utf8')) };
}

const distributions = [];
for (const item of plan.distributions) distributions.push(await snapshot(item));
let serving = distributions[0];
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
const requests = [], sockets = new Set();
const server = createServer(async (request, response) => {
  const deployment = serving, url = new URL(request.url, 'http://127.0.0.1');
  requests.push({ version: deployment.version, method: request.method, path: url.pathname });
  for (const rule of deployment.rules) if (rule.path.endsWith('*') ? url.pathname.startsWith(rule.path.slice(0, -1)) : rule.path === url.pathname) for (const [name, value] of Object.entries(rule.headers)) response.setHeader(name, value);
  if (url.pathname.endsWith('/index.html')) { response.writeHead(301, { Location: url.pathname.slice(0, -10) + url.search }).end(); return; }
  if (url.pathname === '/owned-upgrade-target') { response.setHeader('Content-Type', 'text/html; charset=utf-8'); response.end('<!doctype html><title>Owned upgrade target</title><h1>Owned launcher history target</h1><p>No external navigation or account.</p>'); return; }
  try {
    const path = resolve(deployment.snapshot, '.' + decodeURIComponent(url.pathname));
    if (path !== deployment.snapshot && !path.startsWith(deployment.snapshot + sep)) { response.writeHead(403).end(); return; }
    const actual = (await stat(path)).isDirectory() ? join(path, 'index.html') : path;
    response.setHeader('Content-Type', mime[extname(actual)] || 'application/octet-stream'); response.end(await readFile(actual));
  } catch { response.writeHead(404).end(); }
});
server.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); });
await new Promise(done => server.listen(0, '127.0.0.1', done));
const port = server.address().port, origin = `http://127.0.0.1:${port}`; report.origin = origin;
async function stopOrigin() { if (server.listening) await new Promise((done, reject) => { server.close(error => error ? reject(error) : done()); for (const socket of sockets) socket.destroy(); }); }
async function startOrigin() { if (!server.listening) await new Promise((done, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', () => { server.off('error', reject); done(); }); }); }

const settings = page => page.locator('[data-nav="settings"]').click();
async function launcherReady(page, version) {
  await wait(async () => (await page.locator('.version').innerText()).startsWith(version + ' ') && await page.locator('.card').count() >= 1, `rendered launcher ${version}`);
  equal(await page.locator('#storage-warning').isVisible(), false, `${version} launcher storage is readable`);
}
async function workerStatus(page, target = 'active') {
  return page.evaluate(async target => {
    const registration = await navigator.serviceWorker.getRegistration('/'), worker = registration?.[target];
    if (!worker) return null;
    return new Promise((resolve, reject) => {
      const channel = new MessageChannel(), timer = setTimeout(() => { channel.port1.close(); reject(new Error('owned-worker-status-timeout')); }, 10_000);
      channel.port1.onmessage = event => { clearTimeout(timer); channel.port1.close(); resolve({ ...event.data, state: worker.state, script: worker.scriptURL }); };
      worker.postMessage({ type: 'WUT_SHELL_STATUS' }, [channel.port2]);
    });
  }, target);
}
async function readyShell(page, build) {
  await wait(async () => { const status = await workerStatus(page); return status?.ready === true && status.build === build && status.state === 'activated'; }, 'exact installed shell readiness', 40_000);
  const status = await workerStatus(page); equal(status.build, build, 'actual active worker build'); equal(status.ready, true, 'complete shell is cached'); return status;
}
async function download(page, control, engine, label) {
  const waiting = page.waitForEvent('download'); await control.click(); const item = await waiting;
  const path = join(output, `${engine}-${label}`); await item.saveAs(path); equal(await item.failure(), null, `${label} actual browser download`);
  const bytes = await readFile(path); return { path, bytes, sha256: hash(bytes), suggestedFilename: item.suggestedFilename() };
}
async function launcherExport(page, engine, label) { await settings(page); const result = await download(page, page.locator('#export-data'), engine, `${label}-launcher.json`); return { ...result, value: JSON.parse(result.bytes) }; }
const labFrames = page => page.frames().filter(frame => {
  // Firefox can expose a newly attached frame before it has a URL. This is only
  // a readiness observation; require the exact owned URL before using its DOM.
  try { const url = new URL(frame.url()); return url.origin === origin && url.pathname === '/lab/'; } catch { return false; }
});
async function openPanes(page, count = 2) {
  await page.locator('[data-nav="workspace"]').click();
  while (await page.locator('#panes iframe').count() < count) await page.locator('#open-playground').click();
  await wait(async () => labFrames(page).length === count, 'actual owned lab documents');
  const frames = labFrames(page);
  for (const frame of frames) await frame.locator('#document').waitFor(); return frames;
}
async function liveReceipt(page) {
  const result = await page.evaluate(() => {
    window.__ownedUpgradeDocument ??= crypto.randomUUID();
    window.__ownedUpgradeFrames ??= [...document.querySelectorAll('#panes iframe')];
    return { token: window.__ownedUpgradeDocument, timeOrigin: performance.timeOrigin, framesSame: window.__ownedUpgradeFrames.every((frame, index) => frame === document.querySelectorAll('#panes iframe')[index]), frameCount: document.querySelectorAll('#panes iframe').length };
  });
  result.documents = await Promise.all(labFrames(page).map(frame => frame.locator('#document').innerText())); return result;
}
// A native Document reference proves retention directly. WebKit's observed
// timeOrigin getter can differ by 1 ms for an otherwise identical live document;
// keep every raw clock value as evidence rather than use an arbitrary epsilon.
// No clock, navigation, service-worker or storage API is replaced.
const retainedDocuments = new WeakMap();
async function captureLiveReceipt(page) {
  const document = await page.evaluateHandle(() => window.document);
  const receipt = await liveReceipt(page);
  equal(await page.evaluate(retained => retained === window.document, document), true, 'capture belongs to the actual current Document');
  retainedDocuments.set(receipt, document); return receipt;
}
async function observeLiveReceipt(page, expected, label, observations) {
  const document = retainedDocuments.get(expected);
  if (!document) throw new Error('Missing captured native Document reference');
  const actual = await liveReceipt(page);
  const observation = { label, expectedTimeOrigin: expected.timeOrigin, actual, sameDocumentReference: false, referenceError: null };
  try { observation.sameDocumentReference = await page.evaluate(retained => retained === window.document, document); }
  catch (error) { observation.referenceError = String(error.message || error); }
  observations.push(observation); return observation;
}
async function assertLiveReceipt(page, expected, label, observations) {
  const observation = await observeLiveReceipt(page, expected, label, observations);
  check(Number.isFinite(observation.actual.timeOrigin), label + ': actual clock observation remains available');
  equal(observation.sameDocumentReference, true, label + ': actual native Document is unchanged');
  const { timeOrigin: actualClock, ...actualIdentity } = observation.actual;
  const { timeOrigin: expectedClock, ...expectedIdentity } = expected;
  equal(actualIdentity, expectedIdentity, label);
}
async function readLab(frame, marker, durableOnly = false) {
  // Clear only the owned lab's displayed result, then demand a fresh real button
  // response. No cookie/storage API or successful read value is replaced.
  await frame.locator('#result').evaluate(node => node.replaceChildren()); await frame.locator('#read').click();
  await wait(async () => { try { return typeof JSON.parse(await frame.locator('#result').innerText()).documentId === 'string'; } catch { return false; } }, 'fresh actual lab readback');
  const result = JSON.parse(await frame.locator('#result').innerText());
  equal(result.documentId, await frame.locator('#document').innerText(), 'fresh response belongs to current lab document');
  for (const key of ['localStorage', 'indexedDB', 'cacheStorage']) equal(result[key], marker, `durable owned lab ${key}`);
  if (!durableOnly) for (const key of ['cookie', 'sessionStorage']) equal(result[key], marker, `same browsing session lab ${key}`);
  return { ...result, freshResultClearedBeforeRead: true, sessionFieldsRequired: !durableOnly };
}
async function localSnapshot(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('wut-web-local-files'); request.onupgradeneeded = () => { request.transaction.abort(); reject(new Error('expected existing owned local library')); }; request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    try { return await new Promise((resolve, reject) => { const tables = ['meta', 'games', 'files', 'blobs', 'bytes'], tx = db.transaction(tables), result = {}; for (const name of tables) { const read = tx.objectStore(name).getAll(); read.onsuccess = () => { result[name] = name === 'bytes' ? read.result.map(row => ({ ...row, bytes: [...new Uint8Array(row.bytes)] })) : read.result; }; } tx.oncomplete = () => resolve(result); tx.onabort = () => reject(tx.error); }); } finally { db.close(); }
  });
}
const libraryIdle = page => wait(async () => await page.locator('[data-local-library]').getAttribute('data-busy') === 'false' && !await page.locator('[data-lf-controls]').isDisabled(), 'ready library UI');
async function showLibrary(page) { await page.locator('[data-nav="localFiles"]').click(); await wait(async () => await page.locator('[data-local-library]').getAttribute('data-state') === 'ready', 'actual local library ready'); await libraryIdle(page); }
async function selectGame(page, id) { await page.locator(`[data-lf-game-id="${id}"]`).click(); await libraryIdle(page); await wait(async () => await page.locator('[data-local-library]').getAttribute('data-selected-game') === id, 'exact selected game'); }
async function createGame(page, title) { await page.locator('[data-lf-new-name]').fill(title); await page.locator('[data-lf-new-name]').press('Enter'); await libraryIdle(page); await wait(async () => await page.locator('[data-lf-game-title]').innerText() === title, 'actual game creation'); return page.locator('[data-local-library]').getAttribute('data-selected-game'); }
async function choose(page, selector, payload) { const waiting = page.waitForEvent('filechooser'); await page.locator(selector).click(); const chooser = await waiting; equal(chooser.isMultiple(), false, 'native one-file chooser'); await chooser.setFiles(payload); }
async function storeFile(page, path, bytes, mimeType) {
  await choose(page, '[data-lf-file]', { name: path.split('/').at(-1), mimeType, buffer: bytes });
  await wait(async () => await page.locator('[data-lf-computed-hash]').innerText() === hash(bytes), 'real selected byte digest');
  await page.locator('[data-lf-path]').fill(path); await page.locator('[data-lf-hash]').fill(hash(bytes)); await page.locator('[data-lf-store]').click(); await libraryIdle(page);
  equal(await page.locator('[data-lf-status]').getAttribute('data-result'), 'stored', 'actual checked file commit');
}
const fileControl = (page, path) => page.locator('[data-lf-file-path]').filter({ has: page.getByRole('heading', { name: path, exact: true }) }).locator('[data-lf-file-action="download"]');
const orbitSave = { schema: 1, runtime: 'wut-orbit-v1', x: 0.25, y: 0.5, vx: 0.125, vy: -0.125, score: 7, misses: 2, elapsedSeconds: 12.5 };
const fileBytes = Buffer.from([0, 255, 1, 2, 10, 13, 64, 128, 254, 0, 42]);
const orbitBytes = Buffer.from(JSON.stringify(orbitSave) + '\n');
async function capture(page, result, label) { const path = join(output, `${result.engine}-${label}.png`); await page.screenshot({ path, fullPage: true }); result.screenshots.push({ path, sha256: hash(await readFile(path)) }); }

const selectedEngines = process.env.WUT_TEST_ENGINES?.split(',') ?? ['chromium', 'firefox', 'webkit'];
check(selectedEngines.length > 0 && new Set(selectedEngines).size === selectedEngines.length && selectedEngines.every(name => ['chromium', 'firefox', 'webkit'].includes(name)), 'explicit supported engine selection');
report.requestedEngines = selectedEngines;
try {
  for (const [name, launcher] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    if (!selectedEngines.includes(name)) continue;
    serving = distributions[0]; await startOrigin();
    const initial = assertions, result = { engine: name, status: 'running', started: new Date().toISOString(), steps: [], updates: [], screenshots: [], offOriginRequests: [], pageErrors: [], processLaunches: 0, liveIdentityObservations: [] };
    report.engines.push(result);
    const profile = await mkdtemp(join(tmpdir(), `wut-platform-upgrade-${name}-`)); let context, page, sibling, external;
    const options = { headless: true, viewport: { width: 1360, height: 1050 }, locale: 'en-US', acceptDownloads: true, ignoreHTTPSErrors: false };
    const executable = process.env[`WUT_TEST_${name.toUpperCase()}_EXECUTABLE`]; if (executable) options.executablePath = executable;
    const guard = route => { const url = new URL(route.request().url()); return url.origin === origin || ['about:', 'blob:', 'data:'].includes(url.protocol) ? route.continue() : route.abort(); };
    const launch = async guarded => {
      context = await launcher.launchPersistentContext(profile, options); result.processLaunches++; result.version = context.browser().version();
      context.setDefaultTimeout(15_000); context.setDefaultNavigationTimeout(25_000);
      context.on('request', request => { const url = new URL(request.url()); if (url.origin !== origin && !['about:', 'blob:', 'data:'].includes(url.protocol)) result.offOriginRequests.push(url.href); });
      context.on('page', observed => observed.on('pageerror', error => result.pageErrors.push(String(error))));
      if (guarded) await context.route('**/*', guard); page = await context.newPage();
    };
    const step = async (title, work) => { const entry = { title, status: 'running', started: new Date().toISOString() }; result.steps.push(entry); console.log(JSON.stringify({ engine: name, step: title })); await work(); entry.status = 'passed'; entry.finished = new Date().toISOString(); };
    let expectedLauncher, libraryBaseline, gameIds, archives, originalSibling;
    const marker = `owned-upgrade-${name}-${randomUUID()}`;
    async function verifyLauncher(label) {
      equal(await page.locator('html').getAttribute('lang'), 'th', `${label} Thai setting retained`); equal(await page.locator('html').getAttribute('data-theme'), 'dark', `${label} dark setting retained`);
      await settings(page); equal(await page.locator('#performance').inputValue(), 'battery', `${label} performance preference retained`);
      const exported = await launcherExport(page, name, label); equal(exported.value, expectedLauncher, `${label} exact actual launcher export`);
      await page.locator('[data-nav="history"]').click(); equal(await page.locator('#history-list li').count(), 1, `${label} history row retained`); check((await page.locator('#history-list').innerText()).includes('Owned upgrade card'), `${label} actual history UI`);
      return { exportSha256: exported.sha256, path: exported.path };
    }
    async function verifyLibrary(label) {
      await showLibrary(page); equal(await page.locator('[data-lf-game-id]').count(), 2, `${label} both exact game identities retained`);
      const receipts = [];
      for (const [index, id] of gameIds.entries()) {
        await selectGame(page, id);
        for (const [path, bytes] of [['saves/owned.bin', fileBytes], ['saves/orbit-v1.json', orbitBytes]]) {
          const downloaded = await download(page, fileControl(page, path), name, `${label}-game-${index}-${path.split('/').at(-1)}`); await libraryIdle(page); equal(downloaded.bytes, bytes, `${label} exact ${id}/${path} UI download`); receipts.push({ gameId: id, file: path, sha256: downloaded.sha256, path: downloaded.path });
        }
        const archive = await download(page, page.locator('[data-lf-action="export"]'), name, `${label}-game-${index}-archive.json`); await libraryIdle(page); equal(archive.bytes, archives[index], `${label} entire archive byte-identical`); receipts.push({ gameId: id, archiveSha256: archive.sha256, path: archive.path });
      }
      equal(await localSnapshot(page), libraryBaseline, `${label} exact metadata, generations, revisions, backend and indexed bytes unchanged`); return receipts;
    }
    async function verifyRuntime(label) {
      const runtime = await context.newPage(); await runtime.goto(origin + '/runtime/?lang=en');
      equal(await runtime.locator('.game').count(), 0, `${label} new runtime never invents live instances`);
      await runtime.locator('#open-local-saves').click(); await runtime.locator(`[data-saved-game="${gameIds[0]}"]`).waitFor();
      equal(await runtime.locator('[data-saved-game]').count(), 2, `${label} both migrated owned saves discoverable through UI`);
      await runtime.locator(`[data-saved-game="${gameIds[0]}"]`).click();
      await wait(async () => await runtime.locator('.game').count() === 1 && (await runtime.locator('.game .status').innerText()).includes('65,536'), `${label} actual WASM worker restores bounded saved data`);
      equal(await runtime.locator('.game .pause-game').innerText(), 'Resume', `${label} migrated save opens paused`);
      const saved = await download(runtime, runtime.locator('.game .save-game'), name, `${label}-runtime-save.json`); equal(JSON.parse(saved.bytes), orbitSave, `${label} actual worker state equals imported owned save`);
      await capture(runtime, result, `${label}-runtime`); await runtime.close(); equal(await localSnapshot(page), libraryBaseline, `${label} runtime readback does not mutate either library folder`);
      return { savedGameId: gameIds[0], paused: true, exactState: true, downloadSha256: saved.sha256, path: saved.path };
    }
    async function upgrade(next, previous) {
      const entry = { from: previous.version, to: next.version, started: new Date().toISOString(), status: 'running' }; result.updates.push(entry);
      await openPanes(page); const before = await captureLiveReceipt(page); await assertLiveReceipt(sibling, originalSibling, 'old independent launcher remains alive before next deployment', result.liveIdentityObservations);
      entry.requesterBefore = before; serving = next; await settings(page); await page.locator('#check-update').click();
      await wait(async () => await page.locator('#update-banner').isVisible() && (await workerStatus(page, 'waiting'))?.build === next.build, `real waiting ${next.version} worker`, 40_000);
      entry.waiting = await workerStatus(page, 'waiting'); entry.activeBeforeDecision = await workerStatus(page);
      equal(entry.waiting.state, 'installed', 'candidate is installed and waiting'); equal(entry.waiting.ready, true, 'candidate complete cache acknowledged'); equal(entry.activeBeforeDecision.build, previous.build, 'prior active worker retained before decision');
      await assertLiveReceipt(page, before, 'waiting update does not reload requester or either live pane', result.liveIdentityObservations); await assertLiveReceipt(sibling, originalSibling, 'waiting update preserves old launcher and live pane', result.liveIdentityObservations);
      await page.locator('#update-banner [data-update]').click(); await page.locator('#dialog').waitFor({ state: 'visible' });
      entry.disclosure = await page.locator('#dialog').innerText();
      check(entry.disclosure.includes('มุมมองที่ฝังอยู่ในหน้านี้จะปิดและต้องเปิดใหม่') && entry.disclosure.includes('Launcher หน้าต่างอื่นจะไม่ถูกสั่งโหลดใหม่'), 'actual localized dialog discloses requester pane loss and other-client preservation');
      await capture(page, result, `${next.version}-update-confirmation`); await page.locator('[data-cancel]').click();
      await assertLiveReceipt(page, before, 'canceled activation preserves requester and panes', result.liveIdentityObservations); equal((await workerStatus(page, 'waiting')).build, next.build, 'cancellation leaves actual candidate waiting');
      await page.locator('#update-banner [data-update]').click(); const navigation = page.waitForNavigation({ waitUntil: 'domcontentloaded' }); await page.locator('#dialog-form button[type="submit"]').click(); await navigation;
      await launcherReady(page, next.version); entry.activeAfterDecision = await readyShell(page, next.build);
      check(await page.evaluate(token => window.__ownedUpgradeDocument !== token, before.token), 'only explicit accepted activation reloads requester'); equal(await page.locator('#panes iframe').count(), 0, 'disclosed requester reload does not pretend its live panes survived');
      await assertLiveReceipt(sibling, originalSibling, 'accepted update does not reload other live launcher/pane', result.liveIdentityObservations); equal(await external.title(), 'Owned upgrade target', 'owned separate target remains open');
      const oldAsset = distributions[0].manifest.assets.find(asset => /^\/assets\/.*\.js$/.test(asset.path));
      entry.oldAsset = await sibling.evaluate(async path => { const response = await fetch(path), bytes = await response.arrayBuffer(); return { status: response.status, sha256: [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('') }; }, oldAsset.path);
      equal(entry.oldAsset.status, 200, 'old hashed asset request succeeds'); equal(entry.oldAsset.sha256, hash(await readFile(join(distributions[0].snapshot, oldAsset.path.slice(1)))), 'exact old hashed asset stays readable for old live client');
      entry.launcher = await verifyLauncher(`after-${next.version}`);
      const frames = await openPanes(page); entry.lab = await readLab(frames[0], marker);
      entry.status = 'passed'; entry.finished = new Date().toISOString();
    }
    try {
      await launch(true); equal((await page.goto(origin + '/')).status(), 200, 'actual baseline document'); await launcherReady(page, '0.1.1');
      const capabilities = await page.evaluate(() => ({ secureContext: isSecureContext, serviceWorker: 'serviceWorker' in navigator, indexedDB: typeof indexedDB !== 'undefined', cacheStorage: 'caches' in window })); result.capabilities = capabilities;
      check(Object.values(capabilities).every(Boolean), 'engine supports required real update/storage primitives');
      await step('native Document retention rejects an actual same-URL reload', async () => {
        const control = await context.newPage(); await control.goto(origin + '/owned-upgrade-target?document-identity-control');
        const before = await captureLiveReceipt(control);
        await assertLiveReceipt(control, before, 'unchanged control document is accepted', result.liveIdentityObservations);
        await control.reload({ waitUntil: 'domcontentloaded' });
        const rejected = await observeLiveReceipt(control, before, 'same-URL reload negative control', result.liveIdentityObservations);
        check(rejected.actual.token !== before.token, 'real reload creates a new owned document nonce');
        equal(rejected.sameDocumentReference, false, 'real reload cannot pass the retained native Document check');
        // Firefox exposes the stale object through Page.adoptNode; WebKit
        // explicitly refuses adoption across Documents. Both were observed in
        // this real reload control, after successful same-document comparison.
        check(rejected.referenceError === null || /context.*destroyed|JSHandles can be evaluated only in the context|Cannot find context|Target page.*closed|Unable to adopt element handle from a different document|Protocol error \(Page\.adoptNode\):[\s\S]*Cannot find object with id/i.test(rejected.referenceError), 'negative control reports a real invalidated native reference');
        result.documentReloadNegativeControl = { before, after: rejected.actual, sameUrlReload: true, rejected: true, referenceError: rejected.referenceError };
        await control.close();
      });
      await step('0.1.1 actual UI seeds preferences, launch history, owned storage and live panes', async () => {
        await page.locator('#add-site').click(); await page.locator('#site-name').fill('Owned upgrade card'); await page.locator('#site-url').fill(origin + '/owned-upgrade-target'); await page.locator('#dialog-form button[type="submit"]').click();
        const card = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Owned upgrade card', exact: true }) }); await card.waitFor(); await card.locator('[data-card-action="pin"]').click(); await wait(async () => await page.locator('.card h3').first().innerText() === 'Owned upgrade card', 'actual pin committed');
        const opened = context.waitForEvent('page'); await card.locator('[data-launch]').click(); external = await opened; await external.waitForLoadState(); equal(await external.title(), 'Owned upgrade target', 'owned launch target loaded'); equal(await external.evaluate(() => window.opener), null, 'separate opener remains isolated');
        await settings(page); await page.locator('#language').selectOption('th'); await page.locator('#theme').selectOption('dark'); await page.locator('#performance').selectOption('battery'); await wait(async () => await page.locator('html').getAttribute('lang') === 'th' && await page.locator('html').getAttribute('data-theme') === 'dark', 'real preference commits');
        const exported = await launcherExport(page, name, 'baseline-0.1.1'); expectedLauncher = exported.value;
        equal(expectedLauncher.settings, { lang: 'th', theme: 'dark', performance: 'battery' }, 'all requested preferences persisted'); equal(expectedLauncher.history.length, 1, 'one owned request history'); equal(expectedLauncher.history[0].navigationObserved, false, 'history retains honest launch-attempt semantics'); equal(expectedLauncher.history[0].kind, 'launch-attempt', 'history does not claim observed authentication/navigation');
        const frames = await openPanes(page); await frames[0].locator('#marker').fill(marker); await frames[0].locator('#save').click(); await wait(async () => { try { return JSON.parse(await frames[0].locator('#result').innerText()).cacheStorage === marker; } catch { return false; } }, 'actual lab bytes committed'); result.labSeed = await readLab(frames[1], marker);
        result.baselineWorker = await readyShell(page, distributions[0].build);
        sibling = await context.newPage(); await sibling.goto(origin + '/'); await launcherReady(sibling, '0.1.1'); await openPanes(sibling, 1); originalSibling = await captureLiveReceipt(sibling); result.oldClient = originalSibling;
        await capture(page, result, '0.1.1-live-panes');
      });
      await step('actual manual 0.1.1 → 0.1.2 update with old live client retained', () => upgrade(distributions[1], distributions[0]));
      await step('0.1.2 native file chooser and archive import create durable owned library data', async () => {
        await showLibrary(page); const first = await createGame(page, 'Owned migration bytes');
        await storeFile(page, 'saves/owned.bin', fileBytes, 'application/octet-stream'); await storeFile(page, 'saves/orbit-v1.json', orbitBytes, 'application/json');
        const sourceArchive = await download(page, page.locator('[data-lf-action="export"]'), name, '0.1.2-source-archive.json'); await libraryIdle(page);
        const second = await createGame(page, 'Owned replace target'); await storeFile(page, 'old/replace.bin', Buffer.from([99]), 'application/octet-stream');
        const revision = page.locator('[data-lf-game-revision]'), details = revision.locator('xpath=ancestor::details');
        if (!await details.evaluate(node => node.open)) await details.locator('summary').click();
        await revision.waitFor({ state: 'visible' }); const displayedRevision = await revision.innerText();
        check(/^[0-9a-f-]{36}$/.test(displayedRevision), 'replacement revision is nonempty and actually visible');
        await choose(page, '[data-lf-archive]', { name: 'owned-archive.json', mimeType: 'application/json', buffer: sourceArchive.bytes }); await page.locator('[data-lf-import]').click(); await page.locator('[data-lf-dialog]').waitFor({ state: 'visible' });
        check((await page.locator('[data-lf-confirm-details]').innerText()).includes(displayedRevision), 'archive replacement confirms exact displayed revision'); await page.locator('[data-lf-confirm]').click(); await libraryIdle(page); equal(await page.locator('[data-lf-status]').getAttribute('data-result'), 'imported', 'real archive replacement committed');
        await page.locator('[data-lf-name]').fill('Owned restored archive'); await page.locator('[data-lf-name]').press('Enter'); await libraryIdle(page);
        gameIds = [first, second]; archives = [];
        for (const [index, id] of gameIds.entries()) { await selectGame(page, id); const archived = await download(page, page.locator('[data-lf-action="export"]'), name, `0.1.2-game-${index}-archive.json`); await libraryIdle(page); archives.push(archived.bytes); }
        libraryBaseline = await localSnapshot(page); equal(libraryBaseline.games.map(game => game.profileId), ['local-owner', 'local-owner'], 'only the two owned local namespaces'); result.librarySeed = { gameIds, backend: libraryBaseline.meta[0].backend, snapshotSha256: hash(Buffer.from(JSON.stringify(libraryBaseline))), archiveSha256: archives.map(hash), files: [{ path: 'saves/owned.bin', sha256: hash(fileBytes) }, { path: 'saves/orbit-v1.json', sha256: hash(orbitBytes) }] };
        await writeFile(join(output, `${name}-0.1.2-library-snapshot.json`), JSON.stringify(libraryBaseline, null, 2) + '\n'); await verifyLibrary('baseline-0.1.2'); await capture(page, result, '0.1.2-library');
      });
      await step('actual manual 0.1.2 → 0.3.0 update and unchanged old live panes', () => upgrade(distributions[2], distributions[1]));
      await step('0.3.0 actual UI reads exact older files/archives and opens the imported bounded save', async () => {
        result.candidateFiles = await verifyLibrary('after-0.3.0'); result.runtimeMigration = await verifyRuntime('after-0.3.0'); await capture(page, result, '0.3.0-library');
        await assertLiveReceipt(sibling, originalSibling, 'original 0.1.1 live document survives both accepted requester updates', result.liveIdentityObservations);
        result.shellCacheInventory = await page.evaluate(async () => { const result = []; for (const name of await caches.keys()) if (name.startsWith('wut-web-shell:')) result.push({ name, urls: (await (await caches.open(name)).keys()).map(request => request.url) }); return result; });
        check(result.shellCacheInventory.every(cache => cache.urls.every(url => new URL(url).origin === origin && !url.includes('/owned-upgrade-target'))), 'shell caches contain only owned static resources, never history target or external game');
      });
      await step('whole browser process restart preserves durable data and recreates documents honestly', async () => {
        await context.close(); await launch(true); await page.goto(origin + '/'); await launcherReady(page, '0.3.0'); await readyShell(page, distributions[2].build);
        equal(await page.locator('#panes iframe').count(), 0, 'process restart does not claim live pane survival'); result.processRestart = { launcher: await verifyLauncher('process-restart'), files: await verifyLibrary('process-restart') };
        const frames = await openPanes(page); result.processRestart.lab = await readLab(frames[0], marker, true); result.processRestart.runtime = await verifyRuntime('process-restart');
      });
      await step('cold browser restart with real origin listener and sockets stopped', async () => {
        await context.close(); await stopOrigin(); equal(server.listening, false, 'owned origin is actually stopped');
        let unreachable = false; try { await fetch(origin + '/uncached-host-control-' + randomUUID(), { signal: AbortSignal.timeout(5000) }); } catch { unreachable = true; } equal(unreachable, true, 'independent uncached host request cannot reach origin');
        // No request interception during offline navigation: it bypasses the real
        // Service Worker path in the qualified Firefox protocol. No offline mock.
        await launch(false); const response = await page.goto(origin + '/'); equal(response.status(), 200, 'cold offline navigation is served by actual retained shell'); await launcherReady(page, '0.3.0'); await readyShell(page, distributions[2].build);
        const uncached = await page.evaluate(async () => { try { await fetch('/uncached-browser-control-' + crypto.randomUUID(), { cache: 'no-store', signal: AbortSignal.timeout(5000) }); return { failed: false }; } catch (error) { return { failed: true, name: error.name }; } }); equal(uncached.failed, true, 'uncached browser request fails while cached product works');
        result.offline = { method: 'cold-process-unrouted-stopped-owned-listener-and-sockets', hostNegative: unreachable, browserNegative: uncached, navigatorOnLine: await page.evaluate(() => navigator.onLine), launcher: await verifyLauncher('cold-offline'), files: await verifyLibrary('cold-offline') };
        const frames = await openPanes(page); result.offline.lab = await readLab(frames[0], marker, true); result.offline.runtime = await verifyRuntime('cold-offline'); await showLibrary(page); await capture(page, result, 'cold-offline-library');
      });
      equal(result.offOriginRequests, [], 'zero attempted off-origin requests throughout every process'); equal(result.pageErrors, [], 'no unexpected product page errors'); result.status = 'passed';
    } catch (error) {
      result.status = 'failed'; result.error = String(error.stack || error);
      if (result.steps.at(-1)?.status === 'running') result.steps.at(-1).status = 'failed';
      await capture(page, result, 'failure').catch(() => {});
    } finally {
      await context?.close(); await startOrigin(); await rm(profile, { recursive: true, force: true }); result.ownedProfileRemoved = true;
      result.assertions = assertions - initial; result.finished = new Date().toISOString(); await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
    }
  }
  for (const distribution of distributions) equal(treeHash(await inventory(distribution.snapshot)), distribution.treeSha256, `immutable ${distribution.version} snapshot unchanged after all engines`);
  equal(hash(await readFile(fileURLToPath(import.meta.url))), report.harnessSha256, 'harness source unchanged during execution');
  report.fullThreeEngineAcceptance = report.engines.length === 3 && report.engines.every(engine => engine.status === 'passed');
  report.status = report.engines.length && report.engines.every(engine => engine.status === 'passed') ? 'passed' : 'failed';
} finally {
  await stopOrigin(); report.assertions = assertions; report.finished = new Date().toISOString(); report.requestCount = requests.length;
  await writeFile(join(output, 'requests.json'), JSON.stringify(requests, null, 2) + '\n');
  await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ status: report.status, assertions, engines: report.engines.map(({ engine, version, status, assertions, error }) => ({ engine, version, status, assertions, error })), report: join(output, 'report.json') }, null, 2));
if (report.status !== 'passed') process.exitCode = 1;
