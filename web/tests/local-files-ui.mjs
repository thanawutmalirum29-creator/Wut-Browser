import { webTools } from './helpers/web-tools.mjs';
import { pagesHeaders } from './helpers/pages-headers.mjs';
import { chromium, firefox, webkit } from 'playwright';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, open, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), dist = join(root, 'dist');
const output = resolve(process.env.WUT_LOCAL_FILES_UI_EVIDENCE || join(root, 'test-results/local-files-ui'));
await mkdir(output, { recursive: true });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const inputs = ['src/main.ts', 'src/i18n.ts', 'package.json', 'package-lock.json', 'public/_headers', 'public/sw-source.js', 'scripts/build-shell.mjs', 'tests/local-files-ui.mjs'];
for (const directory of ['src/storage', 'src/library']) for (const name of (await readdir(join(root, directory))).sort()) inputs.push(`${directory}/${name}`);
const sourceHashes = async () => Object.fromEntries(await Promise.all(inputs.map(async path => [path, digest(await readFile(join(root, path)))])));
const report = { schema: 1, started: new Date().toISOString(), status: 'running',
  scope: 'Actual built Wut UI; native file choosers/downloads, real OPFS or IndexedDB, same-origin concurrent pages and actual browser-process reopen. Owned data only. Desktop engines with responsive viewport and injected touch, not physical iOS/Safari. No external game or file execution.',
  sources: await sourceHashes(), shell: JSON.parse(await readFile(join(dist, 'shell-manifest.json'), 'utf8')), engines: [] };
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const headerRules = pagesHeaders(await readFile(join(dist, '_headers'), 'utf8'));
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  for (const item of headerRules) if (item.path.endsWith('*') ? url.pathname.startsWith(item.path.slice(0, -1)) : url.pathname === item.path) for (const [key, value] of Object.entries(item.headers)) res.setHeader(key, value);
  if (url.pathname.endsWith('/index.html')) { res.writeHead(301, { Location: url.pathname.slice(0, -10) + url.search }).end(); return; }
  const path = resolve(dist, '.' + decodeURIComponent(url.pathname));
  if (path !== dist && !path.startsWith(dist + '/')) { res.writeHead(403).end(); return; }
  try { const actual = (await stat(path)).isDirectory() ? join(path, 'index.html') : path; const bytes = await readFile(actual); res.setHeader('Content-Type', mime[extname(actual)] || 'application/octet-stream'); res.end(bytes); }
  catch { res.writeHead(404).end(); }
});
const sockets = new Set(); server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); const port = server.address().port, origin = `http://127.0.0.1:${port}`; report.origin = origin;
async function stopOrigin() { if (server.listening) await new Promise((resolve, reject) => { server.close(error => error ? reject(error) : resolve()); for (const socket of sockets) socket.destroy(); }); }
async function startOrigin() { if (!server.listening) await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', () => { server.off('error', reject); resolve(); }); }); }
let assertions = 0;
const equal = (actual, expected, label) => { assert.deepEqual(actual, expected, label); assertions++; };
const check = (actual, label) => { assert.ok(actual, label); assertions++; };
const wait = async (predicate, label, timeout = 15000) => { const until = Date.now() + timeout; while (Date.now() < until) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 60)); } throw new Error(`Timed out: ${label}`); };
const idle = page => wait(async () => await page.locator('[data-local-library]').getAttribute('data-busy') === 'false' && !await page.locator('[data-lf-controls]').isDisabled(), 'ready library controls');
async function show(page) { await page.locator('[data-nav="localFiles"]').click(); await wait(async () => await page.locator('[data-local-library]').getAttribute('data-state') === 'ready', 'real library ready'); await idle(page); }
const selected = (page, id) => wait(async () => await page.locator('[data-local-library]').getAttribute('data-selected-game') === id && await page.locator(`[data-lf-game-id="${id}"]`).getAttribute('aria-pressed') === 'true' && !await page.locator('[data-lf-controls]').isDisabled(), 'selected exact game and completed native read');
async function select(page, id) { await page.locator(`[data-lf-game-id="${id}"]`).click(); await selected(page, id); await idle(page); }
async function create(page, title) { await page.locator('[data-lf-new-name]').fill(title); await page.locator('[data-lf-new-name]').press('Enter'); await idle(page); await wait(async () => await page.locator('[data-lf-game-title]').innerText() === title, 'created folder title'); return page.locator('[data-local-library]').getAttribute('data-selected-game'); }
async function choose(page, selector, payload) { const event = page.waitForEvent('filechooser'); await page.locator(selector).click(); const chooser = await event; equal(chooser.isMultiple(), false, 'actual chooser accepts one file'); await chooser.setFiles(payload); }
async function prepare(page, bytes, path = 'saves/slot.bin', filename = 'slot.bin', type = 'application/octet-stream') {
  await choose(page, '[data-lf-file]', { name: filename, mimeType: type, buffer: Buffer.from(bytes) });
  await wait(async () => await page.locator('[data-lf-computed-hash]').innerText() === digest(bytes), 'actual selected bytes hashed');
  await page.locator('[data-lf-path]').fill(path); return digest(bytes);
}
async function store(page, bytes, path = 'saves/slot.bin', replace = false) {
  await prepare(page, bytes, path); await page.locator('[data-lf-store]').click();
  if (replace) { await page.locator('[data-lf-dialog]').waitFor({ state: 'visible' }); await page.locator('[data-lf-confirm]').click(); }
  await idle(page); equal(await page.locator('[data-lf-status]').getAttribute('data-result'), 'stored', 'actual UI commit succeeds');
}
const fileRow = (page, path) => page.locator('[data-lf-file-path]').filter({ has: page.getByRole('heading', { name: path, exact: true }) });
async function download(page, locator, name) { const event = page.waitForEvent('download'); await locator.click(); const item = await event, path = join(output, name); await item.saveAs(path); equal(await item.failure(), null, 'browser download completes'); await idle(page); return { bytes: await readFile(path), filename: item.suggestedFilename(), path }; }
const fileDownload = (page, path, name) => download(page, fileRow(page, path).locator('[data-lf-file-action="download"]'), name);
const archiveDownload = (page, name) => download(page, page.locator('[data-lf-action="export"]'), name);
async function archiveChoice(page, bytes) { await choose(page, '[data-lf-archive]', { name: 'owned-game.json', mimeType: 'application/json', buffer: Buffer.from(bytes) }); }
async function confirmAction(page, action) { await page.locator(action).click(); await page.locator('[data-lf-dialog]').waitFor({ state: 'visible' }); await page.locator('[data-lf-confirm]').click(); await idle(page); }
async function setLanguage(page, language) { await page.locator('[data-nav="settings"]').click(); await page.locator('#language').selectOption(language); await wait(async () => await page.locator('html').getAttribute('lang') === language, 'actual persisted language'); await show(page); }
async function ownedSnapshot(page) { return page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => { const request = indexedDB.open('wut-web-local-files'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
  try { return await new Promise((resolve, reject) => { const tables = ['meta', 'games', 'files', 'blobs', 'bytes'], tx = db.transaction(tables), result = {}; for (const name of tables) { const request = tx.objectStore(name).getAll(); request.onsuccess = () => { result[name] = name === 'bytes' ? request.result.map(row => ({ ...row, bytes: [...new Uint8Array(row.bytes)] })) : request.result; }; } tx.oncomplete = () => resolve(result); tx.onabort = () => reject(tx.error); }); } finally { db.close(); }
}); }

const engines = [['chromium', chromium], ['firefox', firefox]]; if (process.env.WUT_TEST_WEBKIT === '1') engines.push(['webkit', webkit]);
const requested = process.env.WUT_TEST_ENGINES?.split(',');
try {
  for (const [name, launcher] of engines) {
    if (requested && !requested.includes(name)) continue;
    const result = { engine: name, status: 'running', started: new Date().toISOString(), pageErrors: [], offOriginRequests: [], screenshots: [], downloads: [], steps: [] }; report.engines.push(result); const initial = assertions;
    const profile = await mkdtemp(join(tmpdir(), `wut-library-ui-${name}-`)); let context, page, documentReference;
    const options = { headless: true, viewport: { width: 1360, height: 1050 }, locale: 'en-US', acceptDownloads: true, hasTouch: true };
    const executable = process.env[`WUT_TEST_${name.toUpperCase()}_EXECUTABLE`]; if (executable) options.executablePath = executable;
    const observe = async () => {
      context.on('request', request => { const url = new URL(request.url()); if (url.origin !== origin && !['about:', 'blob:', 'data:'].includes(url.protocol)) result.offOriginRequests.push(url.origin); });
      await context.route('**/*', route => { const url = new URL(route.request().url()); if (url.origin === origin || ['about:', 'blob:', 'data:'].includes(url.protocol)) return route.continue(); return route.abort(); });
      context.on('page', page => page.on('pageerror', error => result.pageErrors.push(String(error))));
    };
    const step = async (title, task) => { result.steps.push({ title, status: 'running' }); console.log(JSON.stringify({ engine: name, step: title })); await task(); result.steps.at(-1).status = 'passed'; };
    try {
      context = await launcher.launchPersistentContext(profile, options); result.version = context.browser().version(); await observe(); page = await context.newPage();
      equal((await page.goto(origin + '/')).status(), 200, 'actual built product responds'); await webTools(page); await setLanguage(page, 'en');
      equal(await page.locator('[data-local-library]').getAttribute('lang'), 'en', 'library follows actual English setting');
      await step('same-document view retains two actual owned playground panes', async () => {
        await page.locator('[data-nav="workspace"]').click(); await page.locator('#open-playground').click(); await page.locator('#open-playground').click();
        await wait(async () => page.frames().filter(frame => frame.url().startsWith(origin + '/lab/')).length === 2, 'two real lab frames');
        const frames = page.frames().filter(frame => frame.url().startsWith(origin + '/lab/'));
        result.livePanes = [];
        for (const frame of frames) { await frame.locator('#document').waitFor(); result.livePanes.push(await frame.locator('#document').innerText()); }
        await frames[0].locator('#marker').fill('owned-library-preserve'); await frames[0].locator('#save').click();
        documentReference = await page.evaluateHandle(() => document);
        result.documentObservations = [{ stage: 'initial', timeOrigin: await page.evaluate(() => performance.timeOrigin) }];
        await page.evaluate(() => { window.ownedLibraryFrames = [...document.querySelectorAll('.pane iframe')]; });
        await show(page); await page.evaluate(() => { window.ownedLibraryElement = document.querySelector('[data-local-library]'); });
      });
      let alpha, beta, firstArchive, latestBytes = Buffer.from([11, 19, 0, 255]), inert = Buffer.from('<!doctype html><script>window.uploadedProgramRan=true;fetch("https://example.invalid/owned-negative")</script>');
      await step('native file chooser, digest preflight, inert HTML and exact downloads', async () => {
        alpha = await create(page, 'Owned Alpha');
        await page.locator('[data-lf-name]').fill('Owned Alpha renamed'); await page.locator('[data-lf-name]').press('Enter'); await idle(page);
        equal(await page.locator('[data-lf-game-title]').innerText(), 'Owned Alpha renamed', 'native keyboard rename');
        const bytes = Buffer.from([0, 64, 128, 255, 10, 13, 19]); const hash = await prepare(page, bytes);
        await page.locator('[data-lf-hash]').fill('0'.repeat(64)); await page.locator('[data-lf-store]').click(); await idle(page);
        equal(await page.locator('[data-lf-file-path]').count(), 0, 'wrong trusted digest publishes no file'); equal(await page.locator('[data-lf-status]').getAttribute('data-result'), 'error', 'digest mismatch visible');
        await page.locator('[data-lf-hash]').fill(hash); await page.locator('[data-lf-store]').click(); await idle(page);
        const saved = await fileDownload(page, 'saves/slot.bin', `${name}-original.bin`); equal(saved.bytes, bytes, 'native download equals all supplied binary bytes'); result.downloads.push({ path: saved.path, sha256: digest(saved.bytes) });
        await prepare(page, inert, 'assets/inert.html', 'inert.html', 'text/html'); await page.locator('[data-lf-store]').click(); await idle(page);
        equal(await page.evaluate(() => window.uploadedProgramRan ?? false), false, 'uploaded HTML is never executed');
        equal((await fileDownload(page, 'assets/inert.html', `${name}-inert.html`)).bytes, inert, 'inert HTML download preserves data');
        const largePath = join(profile, 'owned-oversize.bin'), handle = await open(largePath, 'w'); await handle.truncate(32 * 1024 * 1024 + 1); await handle.close();
        await choose(page, '[data-lf-file]', largePath); await wait(async () => await page.locator('[data-lf-status]').getAttribute('data-result') === 'error', 'oversize preflight rejects');
        equal(await page.locator('[data-lf-computed-hash]').innerText(), '—', 'oversize input is not hashed'); equal(await page.locator('[data-lf-file-path]').count(), 2, 'oversize input preserves files');
        firstArchive = (await archiveDownload(page, `${name}-alpha-archive.json`)).bytes; const decoded = JSON.parse(firstArchive);
        equal(decoded.format, 'wut-local-files', 'actual backup format'); equal(decoded.version, 1, 'actual backup schema'); equal(decoded.files.length, 2, 'complete game backup');
        for (const file of decoded.files) equal(digest(Buffer.from(file.base64, 'base64')), file.sha256, 'backup contains actual SHA-bound bytes');
      });
      await step('two game folders, invalid archive preservation and explicit replacement cancellation', async () => {
        beta = await create(page, 'Owned Beta'); await store(page, Buffer.from([9, 8, 7]));
        const before = (await archiveDownload(page, `${name}-beta-before.json`)).bytes;
        const invalid = JSON.parse(firstArchive); invalid.files[0].sha256 = '0'.repeat(64); await archiveChoice(page, Buffer.from(JSON.stringify(invalid)));
        await confirmAction(page, '[data-lf-import]'); equal(await page.locator('[data-lf-status]').getAttribute('data-result'), 'error', 'invalid archive rejection is visible');
        equal((await archiveDownload(page, `${name}-beta-after-invalid.json`)).bytes, before, 'invalid archive leaves exact game archive unchanged');
        await select(page, alpha); await prepare(page, Buffer.from([4, 4])); await page.locator('[data-lf-store]').click(); await page.locator('[data-lf-dialog]').waitFor({ state: 'visible' });
        check((await page.locator('[data-lf-confirm-details]').innerText()).includes('Displayed file revision'), 'overwrite names captured displayed revision');
        await page.locator('[data-lf-cancel]').click(); await idle(page); equal(await page.locator('[data-lf-status]').getAttribute('data-result'), 'cancelled', 'overwrite has an actual cancellation path');
        equal((await fileDownload(page, 'saves/slot.bin', `${name}-after-cancel.bin`)).bytes, Buffer.from([0, 64, 128, 255, 10, 13, 19]), 'cancel preserves original file');
      });
      await step('folder selection survives a concurrent refresh during a real pointer press', async () => {
        await select(page, beta);
        const other = await context.newPage(); await other.goto(origin + '/'); await show(other); await select(other, alpha);
        const button = await page.locator(`[data-lf-game-id="${alpha}"]`).elementHandle();
        const label = await button.evaluateHandle(element => element.firstChild);
        const box = await button.boundingBox(); check(box !== null, 'folder button has actual pointer coordinates');
        await page.evaluate(id => {
          window.ownedLibrarySelectionEvents = [];
          const observe = event => { if (event.target.closest('[data-lf-game-id]')?.dataset.lfGameId === id) ownedLibrarySelectionEvents.push({ type: event.type, trusted: event.isTrusted }); };
          for (const type of ['pointerdown', 'pointerup', 'click']) document.addEventListener(type, observe, true);
          window.finishOwnedLibrarySelection = () => { for (const type of ['pointerdown', 'pointerup', 'click']) document.removeEventListener(type, observe, true); };
        }, alpha);
        try {
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
          await other.locator('[data-lf-name]').fill('Owned Alpha while selecting'); await other.locator('[data-lf-name]').press('Enter'); await idle(other);
          await wait(async () => await page.locator(`[data-lf-game-id="${alpha}"]`).innerText() === 'Owned Alpha while selecting', 'concurrent committed title actually rendered while pressed');
          const retained = await button.evaluate((element, id) => element === document.querySelector(`[data-lf-game-id="${id}"]`) && element.isConnected, alpha);
          const retainedLabel = await label.evaluate((node, id) => node === document.querySelector(`[data-lf-game-id="${id}"]`).firstChild && node.isConnected, alpha);
          await page.mouse.up(); await idle(page);
          result.selectionRefresh = { retained, retainedLabel, selected: await page.locator('[data-local-library]').getAttribute('data-selected-game'), events: await page.evaluate(() => ownedLibrarySelectionEvents) };
          equal(result.selectionRefresh.retained, true, 'a refreshed folder retains its native button through the press');
          equal(result.selectionRefresh.retainedLabel, true, 'a refreshed folder retains the pressed Text node');
          await selected(page, alpha);
          result.selectionRefresh.selected = await page.locator('[data-local-library]').getAttribute('data-selected-game');
          result.selectionRefresh.events = await page.evaluate(() => ownedLibrarySelectionEvents);
          equal(result.selectionRefresh.selected, alpha, 'the single real click selects its exact original folder');
          equal(result.selectionRefresh.events, [{ type: 'pointerdown', trusted: true }, { type: 'pointerup', trusted: true }, { type: 'click', trusted: true }], 'one native click survives the concurrent refresh without replay');
          equal(await page.locator('[data-lf-game-title]').innerText(), 'Owned Alpha while selecting', 'selection reads the newly committed folder revision');
          equal((await fileDownload(page, 'saves/slot.bin', `${name}-selection-refresh.bin`)).bytes, Buffer.from([0, 64, 128, 255, 10, 13, 19]), 'folder refresh preserves its exact file bytes');
        } finally { await page.mouse.up(); await page.evaluate(() => finishOwnedLibrarySelection()); await other.close(); }
      });
      await step('concurrent UI writes reject stale overwrite, file deletion and game deletion', async () => {
        const other = await context.newPage(); await other.goto(origin + '/'); await show(other); await select(other, alpha);
        await prepare(page, Buffer.from([2, 2])); await page.locator('[data-lf-store]').click(); await page.locator('[data-lf-dialog]').waitFor({ state: 'visible' });
        await store(other, latestBytes, 'saves/slot.bin', true); await page.locator('[data-lf-confirm]').click(); await idle(page);
        equal(await page.locator('[data-lf-status]').getAttribute('data-result'), 'error', 'stale overwrite rejected'); check((await page.locator('[data-lf-status]').innerText()).includes('displayed revision changed'), 'conflict explained to the user');
        equal((await fileDownload(page, 'saves/slot.bin', `${name}-winning-write.bin`)).bytes, latestBytes, 'winning concurrent bytes survive');
        await fileRow(page, 'saves/slot.bin').locator('[data-lf-file-action="remove"]').click(); await page.locator('[data-lf-dialog]').waitFor({ state: 'visible' });
        latestBytes = Buffer.from([7, 31, 63, 127, 255]); await store(other, latestBytes, 'saves/slot.bin', true);
        await page.locator('[data-lf-confirm]').click(); await idle(page); equal(await page.locator('[data-lf-status]').getAttribute('data-result'), 'error', 'stale exact-file deletion rejected');
        equal((await fileDownload(page, 'saves/slot.bin', `${name}-after-stale-delete.bin`)).bytes, latestBytes, 'new file survives stale delete');
        await page.locator('[data-lf-action="delete-game"]').click(); await page.locator('[data-lf-dialog]').waitFor({ state: 'visible' });
        await other.locator('[data-lf-name]').fill('Owned Alpha final'); await other.locator('[data-lf-name]').press('Enter'); await idle(other);
        await page.locator('[data-lf-confirm]').click(); await idle(page); equal(await page.locator('[data-lf-status]').getAttribute('data-result'), 'error', 'stale exact-game deletion rejected');
        equal(await page.locator('[data-lf-game-id]').count(), 2, 'both games survive stale destructive request');
        // Hold only delivery of a completed native, read-only scoped transaction.
        // The real metadata and file requests still run. This exposes the interval
        // between a background games read and publication of its files in the UI.
        const revisionDetails = page.locator('[data-lf-game] details');
        if (!await revisionDetails.evaluate(element => element.open)) await revisionDetails.locator('summary').click();
        await page.locator('[data-lf-game-revision]').waitFor({ state: 'visible' });
        const displayed = await page.locator('[data-lf-game-revision]').innerText();
        check(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(displayed), 'the old revision is nonempty and actually visible before the held read');
        await page.evaluate(() => {
          const originalTransaction = IDBDatabase.prototype.transaction, originalGetAll = IDBIndex.prototype.getAll, scoped = new WeakSet();
          window.holdOwnedLibraryReads = true; window.heldOwnedLibraryReads = [];
          IDBDatabase.prototype.transaction = function(...args) {
            const tx = originalTransaction.apply(this, args);
            if (this.name === 'wut-web-local-files' && tx.mode === 'readonly') tx.addEventListener('complete', event => {
              if (holdOwnedLibraryReads && scoped.has(tx)) { event.stopImmediatePropagation(); heldOwnedLibraryReads.push(tx); }
            }, true);
            return tx;
          };
          IDBIndex.prototype.getAll = function(...args) { if (this.objectStore.name === 'files' && this.name === 'namespace') scoped.add(this.objectStore.transaction); return originalGetAll.apply(this, args); };
          window.releaseOwnedLibraryReads = () => {
            holdOwnedLibraryReads = false; IDBDatabase.prototype.transaction = originalTransaction; IDBIndex.prototype.getAll = originalGetAll;
            for (const tx of heldOwnedLibraryReads.splice(0)) tx.dispatchEvent(new Event('complete'));
          };
        });
        await other.locator('[data-lf-name]').fill('Owned Alpha held-read final'); await other.locator('[data-lf-name]').press('Enter'); await idle(other);
        await wait(() => page.evaluate(() => heldOwnedLibraryReads.length > 0), 'actual scoped read completion is held');
        equal(await page.locator('[data-lf-game-revision]').innerText(), displayed, 'old revision remains actually displayed while native read receipt is held');
        const actual = (await ownedSnapshot(page)).games.find(game => game.gameId === alpha).revision; check(actual !== displayed, 'other actual UI committed a newer game revision');
        await page.locator('[data-lf-action="delete-game"]').click(); await page.locator('[data-lf-dialog]').waitFor({ state: 'visible' });
        result.heldReadGuard = { displayed, actual, heldCompletions: await page.evaluate(() => heldOwnedLibraryReads.length), confirmation: await page.locator('[data-lf-confirm-details]').innerText() };
        check(result.heldReadGuard.confirmation.includes(displayed) && !result.heldReadGuard.confirmation.includes(actual), 'destructive confirmation uses only the revision actually displayed');
        await page.locator('[data-lf-confirm]').click(); await page.evaluate(() => releaseOwnedLibraryReads()); await idle(page);
        equal(await page.locator('[data-lf-status]').getAttribute('data-result'), 'error', 'held-read destructive request conflicts with newer committed revision');
        equal(await page.locator('[data-lf-game-id]').count(), 2, 'background refresh cannot authorize deletion of unseen revision');
        await other.close();
      });
      await step('valid archive import and scoped file/game deletion preserve unrelated panes and data', async () => {
        await select(page, beta); await archiveChoice(page, firstArchive); await confirmAction(page, '[data-lf-import]');
        equal(await page.locator('[data-lf-status]').getAttribute('data-result'), 'imported', 'valid archive committed through actual confirmation'); equal(await page.locator('[data-lf-file-path]').count(), 2, 'entire archive visible');
        equal((await fileDownload(page, 'assets/inert.html', `${name}-restored-inert.html`)).bytes, inert, 'archive restores exact inert bytes');
        await fileRow(page, 'assets/inert.html').locator('[data-lf-file-action="remove"]').click(); await page.locator('[data-lf-dialog]').waitFor({ state: 'visible' }); await page.locator('[data-lf-cancel]').click(); await idle(page);
        equal(await page.locator('[data-lf-file-path]').count(), 2, 'file-delete cancellation preserves both files');
        await confirmAction(page, '[data-lf-file-path="assets/inert.html"] [data-lf-file-action="remove"]'); equal(await page.locator('[data-lf-file-path]').count(), 1, 'only chosen file removed');
        check((await page.locator('[data-lf-status]').innerText()).includes('cleanup') || (await page.locator('[data-lf-status]').innerText()).includes('blobs'), 'delete result distinguishes cleanup');
        await page.locator('[data-lf-action="delete-game"]').click(); await page.locator('[data-lf-dialog]').waitFor({ state: 'visible' }); await page.locator('[data-lf-cancel]').click(); await idle(page);
        equal(await page.locator('[data-lf-game-id]').count(), 2, 'game-delete cancellation preserves folders');
        await confirmAction(page, '[data-lf-action="delete-game"]'); equal(await page.locator('[data-lf-game-id]').count(), 1, 'only selected game removed');
        await select(page, alpha); equal((await fileDownload(page, 'saves/slot.bin', `${name}-surviving-game.bin`)).bytes, latestBytes, 'other game bytes survive deletion');
        await page.locator('[data-lf-action="recover"]').click(); await idle(page); equal(await page.locator('[data-lf-status]').getAttribute('data-result'), 'recovered', 'explicit owned recovery completed');
        result.documentObservations.push({ stage: 'after-recovery', timeOrigin: await page.evaluate(() => performance.timeOrigin) });
        equal(await page.evaluate(original => original === document && ownedLibraryFrames.every((frame, index) => frame === document.querySelectorAll('.pane iframe')[index]), documentReference), true, 'all live iframe nodes and the exact native main Document retained');
        const frames = page.frames().filter(frame => frame.url().startsWith(origin + '/lab/')); equal(await Promise.all(frames.map(frame => frame.locator('#document').innerText())), result.livePanes, 'both iframe documents unchanged');
        await page.locator('[data-nav="workspace"]').click(); await frames[0].locator('#read').click(); check((await frames[0].locator('#result').innerText()).includes('owned-library-preserve'), 'unrelated lab storage survives cleanup'); await show(page);
        const snapshot = await ownedSnapshot(page); equal(snapshot.games.map(game => game.profileId), ['local-owner'], 'single owned namespace only'); result.backend = snapshot.meta[0].backend; result.game = { id: alpha, generation: snapshot.games[0].generation, revision: snapshot.games[0].revision, expectedSha256: digest(latestBytes) };
      });
      await step('honest native persistence, English/Thai responsive controls and retained view', async () => {
        const persist = page.locator('[data-lf-action="persist"]');
        if (await persist.isEnabled()) {
          const started = Date.now(); await persist.click(); await wait(async () => await page.locator('[data-lf-persistence]').getAttribute('data-result') !== 'pending' || await page.locator('[data-lf-persistence]').getAttribute('data-observation') === 'five-second-window-ended', 'bounded persistence observation', 7000);
          result.persistence = { status: await page.locator('[data-lf-persistence]').getAttribute('data-result'), observedMs: Date.now() - started, explanation: await page.locator('[data-lf-persistence]').innerText() };
          if (result.persistence.status === 'pending') { equal(await persist.isDisabled(), true, 'pending native request cannot be duplicated'); check(result.persistence.observedMs >= 4900, 'pending observation really waits for its declared window'); await page.locator('[data-lf-action="refresh"]').click(); await idle(page); equal(await persist.isDisabled(), true, 'refresh does not replay persistence'); }
        } else { result.persistence = { status: 'unavailable', explanation: await page.locator('[data-lf-persistence]').innerText() }; check(result.persistence.explanation.length > 0, 'unsupported persistence is visible'); }
        await page.evaluate(() => window.scrollTo(0, 0)); const en = join(output, `${name}-library-en.png`); await page.screenshot({ path: en, fullPage: true }); result.screenshots.push(en);
        await setLanguage(page, 'th'); await page.setViewportSize({ width: 390, height: 844 });
        equal(await page.locator('[data-local-library]').getAttribute('lang'), 'th', 'Thai library rendered'); equal(await page.locator('[data-lf-copy="title"]').innerText(), 'คลังไฟล์เกมในเครื่อง', 'actual Thai heading');
        check(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), '390px product has no horizontal overflow');
        await page.locator('[data-lf-action="refresh"]').tap(); await idle(page); equal(await page.locator('[data-lf-status]').getAttribute('data-result'), 'ready', 'actual injected touch activates native control');
        await page.evaluate(() => window.scrollTo(0, 0)); const th = join(output, `${name}-library-th-390.png`); await page.screenshot({ path: th, fullPage: true }); result.screenshots.push(th);
        await page.locator('[data-lf-path]').fill('retained/draft.bin'); await page.locator('[data-lf-action="close"]').click(); await show(page);
        equal(await page.locator('[data-lf-path]').inputValue(), 'retained/draft.bin', 'closing/reopening view retains unsubmitted draft');
        result.documentObservations.push({ stage: 'after-view-reopen', timeOrigin: await page.evaluate(() => performance.timeOrigin) });
        equal(await page.evaluate(original => ownedLibraryElement === document.querySelector('[data-local-library]') && original === document, documentReference), true, 'same mounted view and exact native Document survive close/reopen');
      });
      await step('actual browser-process reopen and stopped-origin offline file download', async () => {
        await context.close(); context = await launcher.launchPersistentContext(profile, options); await observe(); page = await context.newPage(); await page.goto(origin + '/'); await show(page); await select(page, alpha);
        equal(await page.locator('html').getAttribute('lang'), 'th', 'actual process reopen retains language'); equal((await fileDownload(page, 'saves/slot.bin', `${name}-process-reopen.bin`)).bytes, latestBytes, 'actual process reopen preserves file bytes');
        const snapshot = await ownedSnapshot(page); equal(snapshot.games[0].generation, result.game.generation, 'process reopen preserves exact game generation'); equal(snapshot.meta[0].backend, result.backend, 'process reopen preserves stored backend');
        await context.unroute('**/*');
        result.offlineShell = await page.evaluate(async () => { const registration = await navigator.serviceWorker.ready; return new Promise((resolve, reject) => { const channel = new MessageChannel(), timeout = setTimeout(() => reject(new Error('shell not ready')), 15000); channel.port1.onmessage = event => { clearTimeout(timeout); channel.port1.close(); event.data.ready ? resolve(event.data) : reject(new Error('shell incomplete')); }; registration.active.postMessage({ type: 'WUT_SHELL_STATUS' }, [channel.port2]); }); });
        equal(result.offlineShell.build, report.shell.build, 'exact built shell acknowledges offline readiness'); await page.reload(); await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
        await stopOrigin(); equal(server.listening, false, 'real owned origin listener stopped'); let unreachable = false; try { await fetch(origin + '/uncached-independent', { signal: AbortSignal.timeout(5000) }); } catch { unreachable = true; } equal(unreachable, true, 'independent uncached network request fails');
        equal(await page.evaluate(async () => { try { await fetch('/uncached-library-' + crypto.randomUUID(), { cache: 'no-store', signal: AbortSignal.timeout(5000) }); return false; } catch { return true; } }), true, 'uncached browser request fails');
        await page.reload(); await show(page); await select(page, alpha); equal((await fileDownload(page, 'saves/slot.bin', `${name}-offline.bin`)).bytes, latestBytes, 'real offline lazy view/worker reads exact persisted bytes');
        result.offlineMethod = 'unrouted-stopped-owned-listener-and-sockets'; await startOrigin();
      });
      await step('future owned schema visibly blocks UI and preserves exact records', async () => {
        await page.goto(origin + '/');
        await page.evaluate(async () => { const db = await new Promise((resolve, reject) => { const request = indexedDB.open('wut-web-local-files'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); }); try { await new Promise((resolve, reject) => { const tx = db.transaction('meta', 'readwrite'), store = tx.objectStore('meta'), request = store.get('header'); request.onsuccess = () => store.put({ ...request.result, schema: 99 }); tx.oncomplete = resolve; tx.onabort = () => reject(tx.error); }); } finally { db.close(); } });
        const before = await ownedSnapshot(page); await page.locator('[data-nav="localFiles"]').click(); await wait(async () => await page.locator('[data-local-library]').getAttribute('data-state') === 'blocked', 'future-schema failure visible');
        equal(await page.locator('[data-lf-new-name]').isDisabled(), true, 'blocked library cannot bootstrap another store'); check((await page.locator('[data-lf-state]').innerText()).includes('future-schema'), 'visible exact blocked reason'); equal(await ownedSnapshot(page), before, 'blocked UI preserves all exact future records');
      });
      equal(result.pageErrors, [], 'no page JavaScript errors'); equal(result.offOriginRequests, [], 'no off-origin requests'); result.status = 'passed';
    } catch (error) { result.status = 'failed'; result.error = String(error.stack || error); const failure = join(output, `${name}-failure.png`); await page?.screenshot({ path: failure, fullPage: true }).catch(() => {}); result.screenshots.push(failure); }
    finally { await context?.close(); await startOrigin(); await rm(profile, { recursive: true, force: true }); result.finished = new Date().toISOString(); result.assertions = assertions - initial; await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
  }
  report.sourcesAfter = await sourceHashes(); equal(report.sourcesAfter, report.sources, 'source/test inputs unchanged during actual UI tests'); report.status = report.engines.length && report.engines.every(engine => engine.status === 'passed') ? 'passed' : 'failed';
} finally { await stopOrigin(); report.assertions = assertions; report.finished = new Date().toISOString(); await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify({ status: report.status, assertions, engines: report.engines.map(({ engine, status, assertions, error }) => ({ engine, status, assertions, error })), report: join(output, 'report.json') }, null, 2));
if (report.status !== 'passed') process.exitCode = 1;
