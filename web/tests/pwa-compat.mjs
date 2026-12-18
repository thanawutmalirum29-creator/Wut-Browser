import { webTools } from './helpers/web-tools.mjs';
import { pagesHeaders } from './helpers/pages-headers.mjs';
import { chromium, firefox, webkit } from 'playwright';
import { build } from 'vite';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, mkdtemp, rm, readdir, stat } from 'node:fs/promises';
import { dirname, resolve, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), dist = join(root, 'dist');
const output = resolve(process.env.WUT_PWA_COMPAT_EVIDENCE || join(root, 'test-results/pwa-compat'));
await mkdir(output, { recursive: true });
const report = { schema: 1, startedAt: new Date().toISOString(), status: 'running',
  scope: 'Real desktop engines, owned loopback routes and disposable persistent browser profiles. Responsive viewports are not physical devices. No public game or account navigation.',
  physicalSafariOrIOS: 'not_tested', installedHomeScreenApp: 'not_tested', nativeInstallPrompt: 'not_exercised', engines: [], syntheticContextCases: [] };
let assertions = 0;
const equal = (a, b, label) => { assert.deepEqual(a, b, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const wait = async (fn, label, timeout = 15_000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await fn()) return; await new Promise(done => setTimeout(done, 40)); }
  throw new Error('Timed out: ' + label);
};
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const headers = pagesHeaders(await readFile(join(dist, '_headers'), 'utf8'));
async function treeHashes(folder, prefix = '') {
  const rows = [];
  for (const entry of (await readdir(folder, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const name = prefix + entry.name;
    if (entry.isDirectory()) rows.push(...await treeHashes(join(folder, entry.name), name + '/'));
    else if (entry.isFile()) rows.push({ path: name, sha256: hash(await readFile(join(folder, entry.name))) });
  }
  return rows;
}
async function host(result) {
  const sockets = new Set();
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const row = { path: url.pathname, status: 200 }; result.requests.push(row);
    try {
      for (const rule of headers) if (rule.path.endsWith('*') ? url.pathname.startsWith(rule.path.slice(0, -1)) : url.pathname === rule.path)
        for (const [name, value] of Object.entries(rule.headers)) response.setHeader(name, value);
      const canonical = { '/index.html': '/', '/lab/index.html': '/lab/', '/lab': '/lab/',
        '/diagnostics/index.html': '/diagnostics/', '/diagnostics': '/diagnostics/' }[url.pathname];
      if (canonical) { row.status = 301; response.writeHead(301, { Location: canonical + url.search }).end(); return; }
      let file = resolve(dist, '.' + decodeURIComponent(url.pathname));
      if (file !== dist && !file.startsWith(dist + '/')) { row.status = 403; response.writeHead(403).end(); return; }
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
      response.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream');
      response.end(await readFile(file));
    } catch { row.status = 404; response.writeHead(404).end('Owned route absent'); }
  });
  server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  return { origin: `http://127.0.0.1:${server.address().port}`, async stop() {
    if (!server.listening) return;
    const closed = new Promise(done => server.close(done)); for (const socket of sockets) socket.destroy(); await closed;
  } };
}
const readReport = page => page.locator('[data-diag-report]').textContent().then(text => JSON.parse(text));
async function action(page, name) {
  const before = await page.locator('[data-diag-report]').textContent();
  await page.locator(`[data-diag-action="${name}"]`).click();
  await wait(async () => !(await page.locator(`[data-diag-action="${name}"]`).isDisabled()) && await page.locator('[data-diag-report]').textContent() !== before, 'diagnostic action ' + name, 20_000);
  return (await readReport(page)).operations.at(-1).result;
}
const dbRows = page => page.evaluate(async () => {
  const db = await new Promise((ok, fail) => { const r = indexedDB.open('wut-web-launcher', 1); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
  try { return await new Promise((ok, fail) => { const r = db.transaction('records').objectStore('records').getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); }); } finally { db.close(); }
});
async function probeState(page, change = null) {
  return page.evaluate(async change => {
    const request = indexedDB.open('wut-pwa-diagnostics-v1', 1);
    const db = await new Promise((ok, fail) => { request.onsuccess = () => ok(request.result); request.onerror = () => fail(request.error); });
    let checkpoint, unrelated;
    try {
      if (change) await new Promise((ok, fail) => { const t = db.transaction('probes', 'readwrite'), s = t.objectStore('probes');
        if (change.kind === 'sentinel') s.put({ exact: change.value }, 'unrelated-test-key');
        if (change.kind === 'invalid') s.put({ unexpected: change.value }, 'checkpoint');
        if (change.kind === 'restore') s.put(change.value, 'checkpoint');
        t.oncomplete = ok; t.onabort = () => fail(t.error); });
      [checkpoint, unrelated] = await Promise.all(['checkpoint', 'unrelated-test-key'].map(key => new Promise((ok, fail) => {
        const r = db.transaction('probes').objectStore('probes').get(key); r.onsuccess = () => ok(r.result ?? null); r.onerror = () => fail(r.error);
      })));
    } finally { db.close(); }
    return { checkpoint, unrelated };
  }, change);
}
async function opfsSentinel(page, value = null) {
  return page.evaluate(async value => {
    if (typeof navigator.storage?.getDirectory !== 'function' || typeof FileSystemFileHandle === 'undefined' || typeof FileSystemFileHandle.prototype.createWritable !== 'function') return { supported: false };
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('wut-pwa-diagnostics', { create: true });
    const file = await dir.getFileHandle('unrelated-owned-test.txt', { create: true });
    if (value !== null) { const writer = await file.createWritable(); await writer.write(value); await writer.close(); }
    return { supported: true, value: await (await file.getFile()).text() };
  }, value);
}

try {
  report.dist = await treeHashes(dist);
  const shell = JSON.parse(await readFile(join(dist, 'shell-manifest.json'), 'utf8'));
  report.shellBuild = shell.build;
  const diagAsset = shell.assets.find(asset => asset.path === '/diagnostics/');
  equal(diagAsset?.integrity, 'sha256-' + createHash('sha256').update(await readFile(join(dist, 'diagnostics/index.html'))).digest('base64'), 'diagnostic canonical route hashes exact HTML');
  check(!shell.assets.some(asset => /\/index\.html$/.test(asset.path)), 'no redirecting HTML names in cache requests');
  const manifest = JSON.parse(await readFile(join(dist, 'manifest.webmanifest'), 'utf8'));
  equal(manifest.display, 'standalone', 'standalone requested'); equal(manifest.orientation, 'any', 'no orientation lock');
  const contextBuild = await build({ configFile: false, logLevel: 'error', build: { write: false,
    lib: { entry: join(root, 'src/install-context.ts'), formats: ['es'] } } });
  const contextModule = contextBuild[0].output.find(file => file.type === 'chunk').code;
  const { contextFromSignals } = await import('data:text/javascript;base64,' + Buffer.from(contextModule).toString('base64'));
  for (const [modes, legacy, fullscreen, expected] of [
    [['browser'], null, false, false], [['browser'], false, true, false], [['fullscreen'], false, true, false],
    [['standalone'], null, false, true], [['minimal-ui'], null, false, true], [['window-controls-overlay'], null, false, true],
    [['browser'], true, false, true], [[], null, false, false], [['standalone', 'fullscreen'], true, true, true],
  ]) {
    const result = contextFromSignals(modes, legacy, fullscreen);
    equal(result.runningAsApp, expected, 'synthetic current-context classification'); equal(result.installationElsewhere, 'unknown', 'no installed-app inventory inferred');
    report.syntheticContextCases.push({ modes, legacy, fullscreen, observed: result, scope: 'Pure signal mapping; not installed-app or device evidence' });
  }
  const selected = (process.env.WUT_PWA_COMPAT_ENGINES || 'chromium,firefox').split(',');
  for (const name of selected) {
    const launcher = { chromium, firefox, webkit }[name]; check(launcher, 'known selected engine');
    const firstAssertion = assertions;
    const result = { name, status: 'running', requests: [], pageErrors: [], consoleErrors: [], offOriginRequests: [], screenshots: [], startedAt: new Date().toISOString() };
    report.engines.push(result);
    const server = await host(result), origin = server.origin;
    const profile = await mkdtemp(join(tmpdir(), `wut-pwa-compat-${name}-`));
    let context, page;
    const executablePath = process.env[`WUT_TEST_${name.toUpperCase()}_EXECUTABLE`];
    const options = { headless: true, ignoreHTTPSErrors: false, viewport: { width: 1180, height: 900 }, locale: 'en-US', ...(executablePath ? { executablePath } : {}) };
    result.launch = { headless: true, ignoreHTTPSErrors: false, customSecurityBypassFlags: [], defaultLaunchFlags: 'Playwright defaults', persistentProfile: 'new disposable task-owned directory', executablePath: executablePath ?? 'Playwright-managed binary' };
    async function launch() {
      context = await launcher.launchPersistentContext(profile, options);
      result.version = context.browser().version();
      await context.route('**/*', route => { if (new URL(route.request().url()).origin === origin) return route.continue(); result.offOriginRequests.push(route.request().url()); return route.abort(); });
      context.on('page', attach); for (const tab of context.pages()) attach(tab);
      page = context.pages()[0] || await context.newPage();
    }
    function attach(tab) { tab.on('pageerror', error => result.pageErrors.push(String(error))); tab.on('console', message => { if (message.type() === 'error') result.consoleErrors.push(message.text().slice(0, 500)); }); }
    async function capture(label) {
      await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
      const path = join(output, `${name}-${label}.png`); await page.screenshot({ path, fullPage: true });
      result.screenshots.push({ file: `${name}-${label}.png`, sha256: hash(await readFile(path)) });
    }
    try {
      await launch();
      const response = await page.goto(origin + '/'); equal(response.status(), 200, 'actual app response');
      await webTools(page);
      check(response.headers()['content-security-policy'].includes("script-src 'self'"), 'actual strict script CSP');
      check(!response.headers()['content-security-policy'].split(/[;\s]+/).includes("'unsafe-eval'"), 'JavaScript eval remains prohibited; owned WASM token is distinct');
      await page.locator('.card').first().waitFor();
      await page.locator('[data-nav="settings"]').click();
      await page.locator('#language').selectOption('en');
      await wait(() => page.locator('#install-context').innerText().then(value => value.includes('browser tab')), 'honest browser context');
      equal(await page.locator('#install-reported').isVisible(), false, 'no fabricated install event');
      const initiallyInstallable = await page.locator('#install-settings').isVisible();
      await page.evaluate(() => window.dispatchEvent(new Event('beforeinstallprompt')));
      equal(await page.locator('#install-settings').isVisible(), initiallyInstallable, 'plain synthetic event cannot create install affordance');
      await page.locator('#apple-install-help summary').click();
      equal(await page.locator('#apple-install-help li').count(), 5, 'five actual A2HS instruction steps');
      check((await page.locator('#apple-install-help').innerText()).includes('Open as Web App'), 'current Apple option qualified when shown');
      check((await page.locator('#apple-install-help').innerText()).includes('View More'), 'iPad Share submenu is explained');
      await capture('install-help-en');
      await page.locator('#language').selectOption('th');
      await wait(() => page.getAttribute('html', 'lang').then(value => value === 'th'), 'Thai UI applied');
      check((await page.locator('#apple-install-help').innerText()).includes('หน้าจอโฮม'), 'Thai A2HS instructions rendered');
      await capture('install-help-th');
      await page.locator('#language').selectOption('en');
      await page.locator('[data-nav="workspace"]').click();
      await page.locator('#open-playground').click(); await page.locator('#open-playground').click();
      await wait(() => page.frames().filter(frame => frame.url().includes('/lab/')).length === 2, 'two owned panes');
      const frames = page.frames().filter(frame => frame.url().includes('/lab/'));
      await Promise.all(frames.map(frame => frame.locator('#document').waitFor()));
      const documents = await Promise.all(frames.map(frame => frame.locator('#document').innerText()));
      check(documents[0] !== documents[1], 'two genuinely different documents');
      const mainDocument = randomUUID(); await page.evaluate(value => window.__ownedMainDocument = value, mainDocument);
      const beforeRows = await dbRows(page);
      await page.locator('[data-nav="settings"]').click(); await page.locator('#diagnostics-link').click();
      await page.locator('[data-diag-action="run"]').waitFor();
      equal(await page.locator('[data-diag-report]').isVisible(), false, 'no automatic diagnostic operations');
      equal(await page.locator('[data-diag-action="download"]').isDisabled(), true, 'no fabricated downloadable report');
      equal(await page.evaluate(() => window.__ownedMainDocument), mainDocument, 'same top-level document');
      equal(await Promise.all(frames.map(frame => frame.locator('#document').innerText())), documents, 'diagnostics preserves both live panes');
      const caps = await action(page, 'run'); result.capabilities = caps;
      equal(caps.capabilities.checks.worker.status, 'passed', 'real owned Worker challenge');
      equal(caps.capabilities.snapshot.apiExposed.webAssembly, true, 'WASM API exposure recorded');
      check(['passed', 'blocked_or_failed'].includes(caps.capabilities.checks.wasm.status), 'CSP failure is not platform unavailable');
      equal(caps.capabilities.snapshot.wasmSimd, 'not_probed', 'no unsupported SIMD claim');
      equal(caps.capabilities.snapshot.wasiRuntime, 'not_bundled', 'no invented WASI runtime');
      equal((await readReport(page)).context.runningAsApp, false, 'actual desktop browser context remains browser');
      equal(await dbRows(page), beforeRows, 'capability checks leave exact launcher rows intact');
      const beforeWrite = await action(page, 'read');
      equal(beforeWrite.indexedDB.status, 'absent', 'initial read does not seed an IDB marker');
      check(['absent', 'unavailable'].includes(beforeWrite.opfs.status), 'initial read does not seed an OPFS marker');
      const written = await action(page, 'write'); result.write = written;
      equal(written.indexedDB.status, 'write_read_passed', 'actual IDB write/read');
      equal(written.readback.indexedDB.status, 'present', 'owned IDB checkpoint present');
      if (written.opfsWrite.status === 'written') { equal(written.readback.opfs.status, 'present', 'actual OPFS checkpoint present'); equal(written.readback.markersMatch, true, 'IDB and OPFS marker identity'); }
      else check(['unavailable', 'write_api_unavailable', 'blocked_or_failed'].includes(written.opfsWrite.status), 'unsupported OPFS reported honestly');
      const validProbe = (await probeState(page)).checkpoint;
      const sentinel = 'owned-unrelated-' + randomUUID();
      await probeState(page, { kind: 'sentinel', value: sentinel });
      result.opfsSentinel = await opfsSentinel(page, sentinel);
      await page.evaluate(async value => { localStorage.setItem('wut-compat-unrelated', value); const cache = await caches.open('wut-compat-unrelated-cache'); await cache.put('/owned-unrelated-response', new Response(value)); }, sentinel);
      for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1024, height: 1366 }]) {
        await page.setViewportSize(viewport);
        const size = await page.evaluate(() => ({ innerWidth, scroll: document.documentElement.scrollWidth,
          panelWidth: document.querySelector('.diagnostics').clientWidth, panelScroll: document.querySelector('.diagnostics').scrollWidth,
          viewport: document.querySelector('meta[name="viewport"]').content }));
        check(size.scroll <= size.innerWidth + 1, 'no page horizontal overflow at ' + JSON.stringify(viewport));
        check(size.panelScroll <= size.panelWidth + 1, 'no diagnostic horizontal overflow');
        const viewportOptions = new Set(size.viewport.split(',').map(value => value.trim()));
        check(['width=device-width', 'viewport-fit=cover', 'initial-scale=1', 'minimum-scale=1',
          'maximum-scale=1', 'user-scalable=no'].every(value => viewportOptions.has(value)),
          'preserve safe areas and the fixed game scale across viewport changes');
        await capture(`diagnostics-${viewport.width}x${viewport.height}`);
      }
      await page.setViewportSize(options.viewport);
      await page.locator('[data-diag-language]').selectOption('th');
      equal(await page.locator('.diagnostics').getAttribute('lang'), 'th', 'diagnostic Thai language semantics');
      await capture('diagnostics-th');
      await page.locator('[data-diag-language]').selectOption('en');
      const downloadPromise = page.waitForEvent('download'); await page.locator('[data-diag-action="download"]').click();
      const download = await downloadPromise; const downloadPath = join(output, `${name}-owner-report.json`); await download.saveAs(downloadPath);
      const exported = await readFile(downloadPath, 'utf8'), exportedJson = JSON.parse(exported);
      for (const text of [validProbe.marker, sentinel, 'Wolvesville', origin]) check(!exported.includes(text), 'private/test content omitted from downloadable report');
      equal(exportedJson.privacy.automaticUpload, false, 'no automatic telemetry');
      equal(exportedJson.limits.physicalSafariOrIOSVerified, false, 'physical device evidence not invented');
      equal(exportedJson.context.installationElsewhere, 'unknown', 'installation elsewhere remains unknown');
      result.ownerReport = { file: `${name}-owner-report.json`, sha256: hash(exported) };
      if (caps.storagePolicy.persistRequestAvailable) {
        result.persistenceDecision = await action(page, 'persist');
        check(['granted', 'not_granted', 'blocked_or_failed', 'pending_browser_decision'].includes(result.persistenceDecision.status), 'actual browser persistence decision or pending observation reported');
        if (result.persistenceDecision.status === 'pending_browser_decision') {
          equal(result.persistenceDecision.observationWindowMs, 5_000, 'permission observation is bounded');
          equal(result.persistenceDecision.reusedPendingRequest, false, 'first explicit permission request');
          const second = await action(page, 'persist');
          equal(second.status, 'pending_browser_decision', 'no invented outcome on second owner observation');
          equal(second.reusedPendingRequest, true, 'no duplicate permission request while pending');
          result.secondPersistenceObservation = second;
        }
      } else equal(await page.locator('[data-diag-action="persist"]').isDisabled(), true, 'unavailable persistence has no fake action');
      await page.locator('[data-diag-action="return"]').click();
      await wait(() => page.locator('#install-panel').isVisible(), 'return from current-document diagnostic');
      equal(await page.evaluate(() => window.__ownedMainDocument), mainDocument, 'return preserves top-level document');
      equal(await Promise.all(frames.map(frame => frame.locator('#document').innerText())), documents, 'return preserves both pane documents');
      result.liveDocuments = { before: documents, after: await Promise.all(frames.map(frame => frame.locator('#document').innerText())), sameMainDocument: true };
      await wait(() => page.locator('#pwa-status').innerText().then(text => text.includes('ready offline')), 'all exact shell assets cached', 30_000);
      await page.reload(); await page.locator('[data-nav="settings"]').click(); await page.locator('#diagnostics-link').click();
      result.afterReload = await action(page, 'read'); equal(result.afterReload.indexedDB.status, 'present', 'checkpoint survives actual document reload');
      equal((await probeState(page)).checkpoint.marker, validProbe.marker, 'reload reads original marker without reseeding');
      await context.close(); context = null;
      await launch(); await page.goto(origin + '/diagnostics/?lang=en');
      result.afterBrowserRestart = await action(page, 'read');
      equal(result.afterBrowserRestart.indexedDB.status, 'present', 'checkpoint survives actual browser-process relaunch with same owned profile');
      equal((await probeState(page)).checkpoint.marker, validProbe.marker, 'process restart reads original marker');
      if (written.opfsWrite.status === 'written') equal(result.afterBrowserRestart.markersMatch, true, 'OPFS remains matched after process restart');
      result.restartScope = 'Closed the entire disposable persistent context/browser and launched it again; no storageState import, no install/OS-reboot/lifecycle guarantee';
      await probeState(page, { kind: 'invalid', value: sentinel });
      result.invalidCheckpoint = await action(page, 'write'); equal(result.invalidCheckpoint.status, 'blocked_or_failed', 'malformed owned checkpoint rejected');
      equal((await probeState(page)).checkpoint, { unexpected: sentinel }, 'malformed checkpoint retained exactly');
      await probeState(page, { kind: 'restore', value: validProbe });
      if (written.opfsWrite.status === 'written') {
        const corruptFile = JSON.stringify({ futureDiagnosticFormat: 2, exact: sentinel });
        const opfsFile = async value => page.evaluate(async value => {
          const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('wut-pwa-diagnostics');
          const file = await dir.getFileHandle('checkpoint.json');
          if (value !== null) { const writer = await file.createWritable(); await writer.write(value); await writer.close(); }
          return (await file.getFile()).text();
        }, value);
        await opfsFile(corruptFile);
        result.invalidOpfsWrite = await action(page, 'write');
        equal(result.invalidOpfsWrite.opfsWrite.status, 'blocked_or_failed', 'unrecognized OPFS checkpoint blocks overwrite');
        equal(await opfsFile(null), corruptFile, 'unrecognized OPFS bytes preserved exactly');
        const beforeBlockedRemoval = (await probeState(page)).checkpoint;
        result.invalidOpfsRemoval = await action(page, 'remove');
        equal(result.invalidOpfsRemoval.status, 'blocked_or_failed', 'unrecognized OPFS checkpoint blocks cleanup');
        equal(await opfsFile(null), corruptFile, 'blocked cleanup leaves unknown bytes intact');
        equal((await probeState(page)).checkpoint, beforeBlockedRemoval, 'blocked cleanup leaves IDB checkpoint intact');
        await opfsFile(JSON.stringify(beforeBlockedRemoval));
      }
      result.removal = await action(page, 'remove');
      equal(result.removal.readback.indexedDB.status, 'absent', 'only checkpoint removed');
      check(['absent', 'unavailable'].includes(result.removal.readback.opfs.status), 'OPFS checkpoint absent honestly');
      equal((await probeState(page)).unrelated, { exact: sentinel }, 'unrelated IDB key retained');
      if (result.opfsSentinel.supported) equal((await opfsSentinel(page)).value, sentinel, 'unrelated OPFS file retained');
      equal(await page.evaluate(() => localStorage.getItem('wut-compat-unrelated')), sentinel, 'unrelated localStorage retained');
      equal(await page.evaluate(async () => (await (await caches.open('wut-compat-unrelated-cache')).match('/owned-unrelated-response')).text()), sentinel, 'unrelated CacheStorage retained');
      equal(await dbRows(page), beforeRows, 'all diagnostic actions preserve exact launcher records');
      const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller); equal(controlled, true, 'direct diagnostic page controlled by actual app worker');
      result.offlineCache = await page.evaluate(async () => ({ worker: navigator.serviceWorker.controller.scriptURL,
        ownedCaches: await Promise.all((await caches.keys()).filter(name => name.startsWith('wut-web-shell:/')).map(async name => ({ name, paths: (await (await caches.open(name)).keys()).map(request => new URL(request.url).pathname) }))) }));
      await context.unrouteAll({ behavior: 'wait' }); await context.setOffline(true); await server.stop();
      try {
        await page.goto(origin + '/diagnostics/?lang=th', { waitUntil: 'domcontentloaded' });
        result.protocolOffline = { status: 'passed' };
      } catch (error) {
        result.protocolOffline = { status: 'navigation_failed', error: String(error.message).replaceAll(origin, '[owned-origin]'), attribution: 'Not determined; recorded separately from the stopped-server control' };
        await context.setOffline(false);
        await page.goto(origin + '/diagnostics/?lang=th', { waitUntil: 'domcontentloaded' });
      }
      await page.locator('[data-diag-action="read"]').waitFor();
      equal(await page.locator('.diagnostics').getAttribute('lang'), 'th', 'diagnostic route and bundles load offline');
      result.offlineRead = await action(page, 'read'); equal(result.offlineRead.indexedDB.status, 'absent', 'offline read never recreates checkpoint');
      const uncached = await page.evaluate(async () => { try { await fetch('/owned-uncached-' + crypto.randomUUID()); return 'unexpected_response'; } catch { return 'network_failed'; } });
      equal(uncached, 'network_failed', 'uncached route fails with stopped listener and no route interception');
      result.offline = { stoppedListener: true, socketsDestroyed: true, interceptionRemoved: true, browserOfflineToggle: result.protocolOffline.status === 'passed', diagnosticRoutePassed: true, uncachedFailed: true };
      await capture('offline-diagnostics-th');
      equal(result.pageErrors, [], 'no uncaught product errors'); equal(result.offOriginRequests, [], 'no off-origin traffic');
      result.status = 'passed';
    } catch (error) {
      result.status = 'failed'; result.error = String(error.stack || error); await capture('failure').catch(() => {});
      process.exitCode = 1;
    } finally {
      await context?.close().catch(() => {}); await server.stop(); await rm(profile, { recursive: true, force: true });
      result.assertions = assertions - firstAssertion; result.finishedAt = new Date().toISOString();
      await writeFile(join(output, 'pwa-compat-report.json'), JSON.stringify(report, null, 2) + '\n');
    }
  }
  report.status = report.engines.every(engine => engine.status === 'passed') ? 'passed' : 'failed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack || error); process.exitCode = 1; }
finally {
  report.assertions = assertions; report.finishedAt = new Date().toISOString();
  await writeFile(join(output, 'pwa-compat-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, assertions, engines: report.engines.map(({ name, version, status, error, assertions }) => ({ name, version, status, assertions, error })), report: join(output, 'pwa-compat-report.json') }, null, 2));
}
