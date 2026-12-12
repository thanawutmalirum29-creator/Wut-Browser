import { chromium, firefox } from 'playwright';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const output = resolve(process.env.WUT_WEB_HOSTING_EVIDENCE || join(root, 'test-results/hosting'));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const integrity = bytes => 'sha256-' + createHash('sha256').update(bytes).digest('base64');
const inputs = ['scripts/build-shell.mjs', 'public/sw-source.js', 'tests/hosting.mjs', 'dist/sw.js', 'dist/shell-manifest.json'];
const hashes = async () => Object.fromEntries(await Promise.all(inputs.map(async path => [path, digest(await readFile(join(root, path)))])));
const report = { schema: 1, started: new Date().toISOString(), status: 'running',
  scope: 'Actual generated app shell on owned loopback HTTP with Pages-style 301 HTML redirects; disposable desktop contexts, no Cloudflare deployment or public game requests.',
  engines: [] };
let assertions = 0;
const equal = (actual, expected, label) => { assert.deepEqual(actual, expected, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png' };

await mkdir(output, { recursive: true });
try {
  report.sourceHashes = await hashes();
  const worker = await readFile(join(dist, 'sw.js'), 'utf8');
  const match = worker.match(/const SHELL = (.+);\nconst PREFIX/);
  check(match, 'actual generated worker contains its shell manifest');
  const shell = JSON.parse(match[1]);
  equal(shell.base, '/', 'deployment contract serves the static site at the origin root');
  const byPath = new Map(shell.assets.map(asset => [asset.path, asset]));
  equal(byPath.size, shell.assets.length, 'shell request paths are unique');
  equal(byPath.get('/')?.integrity, integrity(await readFile(join(dist, 'index.html'))), 'canonical root retains exact HTML SRI');
  equal(byPath.get('/lab/')?.integrity, integrity(await readFile(join(dist, 'lab/index.html'))), 'canonical lab retains exact HTML SRI');
  check(!byPath.has('/index.html') && !byPath.has('/lab/index.html'), 'install manifest excludes redirecting HTML aliases');
  report.build = shell.build;
  report.shellAssets = shell.assets;
  const rules = []; let current;
  for (const line of (await readFile(join(dist, '_headers'), 'utf8')).split('\n')) {
    if (line.startsWith('/')) { current = { path: line.trim(), headers: {} }; rules.push(current); }
    else if (current && /^\s+\S/.test(line)) {
      const [name, ...value] = line.trim().split(':'); current.headers[name] = value.join(':').trim();
    }
  }
  for (const [name, launcher] of [['chromium', chromium], ['firefox', firefox]]) {
    const firstAssertion = assertions;
    const result = { name, status: 'running', requests: [], redirects: [], pageErrors: [], blockedRequests: [] };
    report.engines.push(result);
    let phase = 'routing-probe', browser;
    const sockets = new Set();
    const server = createServer(async (request, response) => {
      try {
        const url = new URL(request.url, 'http://localhost');
        const observed = { phase, path: url.pathname, status: 200 }; result.requests.push(observed);
        const canonical = { '/index.html': '/', '/lab/index.html': '/lab/', '/lab': '/lab/' }[url.pathname];
        if (canonical) { observed.status = 301; response.writeHead(301, { Location: canonical + url.search }).end(); return; }
        for (const rule of rules) {
          if (rule.path.endsWith('*') ? url.pathname.startsWith(rule.path.slice(0, -1)) : url.pathname === rule.path) {
            for (const [key, value] of Object.entries(rule.headers)) response.setHeader(key, value);
          }
        }
        let path = resolve(dist, '.' + decodeURIComponent(url.pathname));
        if (path !== dist && !path.startsWith(dist + '/')) { observed.status = 403; response.writeHead(403).end(); return; }
        if ((await stat(path)).isDirectory()) path = join(path, 'index.html');
        response.setHeader('Content-Type', mime[extname(path)] || 'application/octet-stream');
        response.end(await readFile(path));
      } catch { response.writeHead(404).end('Owned route not found'); }
    });
    server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
    const stopServer = async () => {
      if (!server.listening) return;
      const stopped = new Promise(done => server.close(done));
      for (const socket of sockets) socket.destroy();
      await stopped;
    };
    try {
      await new Promise((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done); });
      const origin = `http://127.0.0.1:${server.address().port}`;
      result.origin = origin;
      for (const [alias, canonical] of [['/index.html', '/'], ['/lab/index.html', '/lab/']]) {
        const response = await fetch(origin + alias, { redirect: 'manual' });
        equal(response.status, 301, alias + ' really redirects');
        equal(response.headers.get('location'), canonical, alias + ' redirects to its canonical route');
        await response.arrayBuffer();
        result.redirects.push({ alias, status: response.status, location: canonical });
      }
      phase = 'worker-install';
      const options = { headless: true };
      if (name === 'chromium' && process.env.WUT_TEST_CHROMIUM_EXECUTABLE) options.executablePath = process.env.WUT_TEST_CHROMIUM_EXECUTABLE;
      if (name === 'firefox' && process.env.WUT_TEST_FIREFOX_EXECUTABLE) options.executablePath = process.env.WUT_TEST_FIREFOX_EXECUTABLE;
      browser = await launcher.launch(options);
      result.version = browser.version(); result.launchOptions = options;
      const context = await browser.newContext();
      const guard = route => {
        const url = new URL(route.request().url());
        if (url.origin === origin || ['about:', 'data:', 'blob:'].includes(url.protocol)) return route.continue();
        result.blockedRequests.push(url.href); return route.abort();
      };
      await context.route('**/*', guard);
      context.on('page', page => page.on('pageerror', error => result.pageErrors.push(String(error))));
      const page = await context.newPage();
      equal((await page.goto(origin + '/')).status(), 200, 'actual app loads on the canonical root');
      await page.waitForFunction(() => document.querySelector('#pwa-status')?.textContent.includes('App shell ready offline'), null, { timeout: 45_000 });
      const cached = await page.evaluate(async ({ cacheName }) => {
        const cache = await caches.open(cacheName);
        return Promise.all((await cache.keys()).map(async request => {
          const response = await cache.match(request);
          const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await response.arrayBuffer()));
          return { url: request.url, status: response.status, integrity: 'sha256-' + btoa(String.fromCharCode(...bytes)) };
        }));
      }, { cacheName: `wut-web-shell:${shell.base}:${shell.build}` });
      equal(cached.map(item => new URL(item.url).pathname).sort(), shell.assets.map(item => item.path).sort(), 'complete cache contains exactly the generated canonical allowlist');
      for (const item of cached) {
        equal(new URL(item.url).origin, origin, 'cached asset belongs to the owned origin');
        equal(item.status, 200, 'cached asset has a successful response');
        equal(item.integrity, byPath.get(new URL(item.url).pathname).integrity, 'actual cached bytes retain exact build integrity');
      }
      equal(result.requests.filter(item => item.phase === 'worker-install' && item.status === 301), [], 'worker installs without requesting a redirecting alias');
      result.cachedAssets = cached;
      // Stop the real server and every open socket. Unique navigation queries cannot
      // reuse an earlier HTTP document cache entry; no offline emulation or mock response.
      await context.unroute('**/*', guard);
      await stopServer(); phase = 'server-stopped';
      equal(server.listening, false, 'owned server is stopped before offline navigation');
      const suffix = '?owned-hosting-offline=' + randomUUID();
      const rootResponse = await page.goto(origin + '/' + suffix);
      await page.locator('[data-launch="wolvesville"]').waitFor();
      equal(rootResponse.status(), 200, 'canonical root loads with the real origin unavailable');
      equal(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL), origin + '/sw.js', 'offline root is controlled by the built worker');
      const lab = await context.newPage();
      const labResponse = await lab.goto(origin + '/lab/' + suffix);
      await lab.waitForFunction(() => !!document.querySelector('#document')?.textContent);
      equal(labResponse.status(), 200, 'canonical lab loads with the real origin unavailable');
      equal(await lab.evaluate(() => navigator.serviceWorker.controller?.scriptURL), origin + '/sw.js', 'offline lab is controlled by the built worker');
      check(await page.evaluate(async () => { try { await fetch('/uncached-hosting-probe?' + crypto.randomUUID(), { cache: 'no-store' }); return false; } catch { return true; } }), 'uncached route actually fails while both shell routes load');
      result.offline = { method: 'real listener stopped and every socket destroyed; unique uncached navigation queries',
        root: { status: rootResponse.status(), url: page.url() }, lab: { status: labResponse.status(), url: lab.url(), documentId: await lab.locator('#document').innerText() }, uncachedRequestFailed: true };
      equal(result.pageErrors, [], 'both actual shell documents execute without errors');
      equal(result.blockedRequests, [], 'no public website requests attempted');
      result.status = 'passed';
    } catch (error) { result.status = 'failed'; result.error = String(error.stack || error); }
    finally { await browser?.close(); await stopServer(); result.assertions = assertions - firstAssertion; }
  }
  report.sourceHashesAfter = await hashes();
  equal(report.sourceHashesAfter, report.sourceHashes, 'worker, build script, hosting test and generated manifest remain unchanged');
  report.status = report.engines.every(engine => engine.status === 'passed') ? 'passed' : 'failed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack || error); }
finally {
  report.assertions = assertions; report.finished = new Date().toISOString();
  await writeFile(join(output, 'hosting-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, assertions, engines: report.engines.map(({ name, version, status, error }) => ({ name, version, status, error })), report: join(output, 'hosting-report.json') }, null, 2));
  if (report.status !== 'passed') process.exitCode = 1;
}
