import { chromium, firefox, webkit } from 'playwright';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { resolve, dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), dist = join(root, 'dist');
const output = resolve(process.env.WUT_RUNTIME_ADAPTIVE_UI_EVIDENCE || join(root, 'test-results/runtime-adaptive-ui'));
await mkdir(output, { recursive: true });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const paths = ['src/runtime/main.ts', 'src/runtime/adaptive.ts', 'src/local-performance.ts', 'src/runtime/style.css', 'tests/runtime-adaptive-ui.mjs', 'dist/shell-manifest.json'];
const hashes = async () => Object.fromEntries(await Promise.all(paths.map(async path => [path, digest(await readFile(join(root, path)))])));
const report = { schema: 1, status: 'running', started: new Date().toISOString(), inputs: await hashes(),
  shell: JSON.parse(await readFile(join(dist, 'shell-manifest.json'), 'utf8')),
  scope: 'Built owned runtime UI with real Workers, WASM and Canvas drawing. Test-only wrapper records actual full-canvas fillRect calls without substituting return values, device hints, clocks or rAF. No physical iOS, total RAM, GPU duration, external game FPS or automatic-pressure product benchmark claim.', engines: [] };
const engines = { chromium, firefox, webkit }, selected = (process.env.WUT_RUNTIME_ENGINES || 'chromium,firefox,webkit').split(',');
assert.ok(selected.length && new Set(selected).size === selected.length && selected.every(name => engines[name]));
let assertions = 0;
const equal = (actual, expected, label) => { assert.deepEqual(actual, expected, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
const rules = []; let rule;
for (const line of (await readFile(join(dist, '_headers'), 'utf8')).split('\n')) {
  if (line.startsWith('/')) { rule = { path: line.trim(), headers: {} }; rules.push(rule); }
  else if (rule && /^\s+\S/.test(line)) { const [name, ...value] = line.trim().split(':'); rule.headers[name] = value.join(':').trim(); }
}
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  for (const item of rules) if (item.path.endsWith('*') ? url.pathname.startsWith(item.path.slice(0, -1)) : url.pathname === item.path) for (const [name, value] of Object.entries(item.headers)) response.setHeader(name, value);
  const path = resolve(dist, '.' + decodeURIComponent(url.pathname));
  if (path !== dist && !path.startsWith(dist + '/')) { response.writeHead(403).end(); return; }
  try { const actual = (await stat(path)).isDirectory() ? join(path, 'index.html') : path; response.setHeader('Content-Type', mime[extname(actual)] || 'application/octet-stream'); response.end(await readFile(actual)); }
  catch { response.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`; report.origin = origin;
async function saved(page, label, index = 1) {
  const ready = page.waitForEvent('download'); await page.locator('.game').nth(index).locator('.save-game').click();
  const download = await ready, path = join(output, label + '.json'); await download.saveAs(path);
  equal(await download.failure(), null, 'actual paused-game download completes'); return JSON.parse(await readFile(path, 'utf8'));
}
async function measure(page) {
  return page.evaluate(() => new Promise(resolve => {
    const start = performance.now(), first = window.ownedDrawingCalls.length;
    function sample(now) {
      if (now - start < 2000) { requestAnimationFrame(sample); return; }
      const calls = window.ownedDrawingCalls.slice(first);
      resolve({ elapsedMs: now - start, calls, count: calls.length, visible: !document.hidden, budget: document.querySelector('#runtime-budget-status').textContent });
    }
    requestAnimationFrame(sample);
  }));
}
async function fullscreenState(page) {
  return page.evaluate(() => {
    const budget = document.querySelector('#runtime-budget-status'), rect = budget?.getBoundingClientRect();
    return { at: performance.now(), fullscreenElement: document.fullscreenElement?.tagName ?? null,
      bodyClass: document.body.className, visible: !document.hidden,
      budget: budget ? { display: getComputedStyle(budget).display, visibility: getComputedStyle(budget).visibility,
        width: rect.width, height: rect.height } : null,
      workerIds: [...document.querySelectorAll('.game')].map(node => node.dataset.instance),
      status: document.querySelector('#global-status')?.textContent ?? null,
      events: [...window.ownedFullscreenEvents] };
  });
}
async function fullscreenReady(page, entering) {
  // Native fullscreen state and the application's fullscreenchange-driven
  // classes can become observable at different times. Wait for both and the
  // actual computed layout within the same original 15 s readiness budget.
  await page.waitForFunction(entering => {
    const budget = document.querySelector('#runtime-budget-status'); if (!budget) return false;
    const tabs = document.body.classList.contains('fullscreen-tabs'), plain = document.body.classList.contains('fullscreen-plain');
    const style = getComputedStyle(budget), rect = budget.getBoundingClientRect();
    return entering ? document.fullscreenElement === document.documentElement && tabs && !plain && style.display === 'none' :
      !document.fullscreenElement && !tabs && !plain && style.display !== 'none' && style.visibility === 'visible' && rect.width > 0 && rect.height > 0;
  }, entering, { timeout: 15000 });
}
try {
  for (const name of selected) {
    const first = assertions, row = { engine: name, status: 'running', pageErrors: [], offOriginRequests: [] }; report.engines.push(row);
    let browser, page;
    try {
      const options = { headless: true }, executable = process.env[`WUT_TEST_${name.toUpperCase()}_EXECUTABLE`]; if (executable) options.executablePath = executable;
      browser = await engines[name].launch(options); row.version = browser.version();
      const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, acceptDownloads: true }); context.setDefaultTimeout(15000);
      context.on('request', request => { const url = new URL(request.url()); if (url.origin !== origin && !['blob:', 'data:', 'about:'].includes(url.protocol)) row.offOriginRequests.push(url.origin); });
      await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      page = await context.newPage(); page.on('pageerror', error => row.pageErrors.push(String(error)));
      await page.addInitScript(() => {
        window.ownedFullscreenEvents = [];
        document.addEventListener('fullscreenchange', () => {
          const observe = phase => {
            const budget = document.querySelector('#runtime-budget-status');
            window.ownedFullscreenEvents.push({ phase, at: performance.now(), fullscreenElement: document.fullscreenElement?.tagName ?? null,
              bodyClass: document.body.className, budgetDisplay: budget ? getComputedStyle(budget).display : null });
            if (window.ownedFullscreenEvents.length > 20) window.ownedFullscreenEvents.shift();
          };
          observe('event'); requestAnimationFrame(() => observe('next-native-frame'));
        });
        window.ownedDrawingCalls = [];
        const actual = CanvasRenderingContext2D.prototype.fillRect;
        CanvasRenderingContext2D.prototype.fillRect = function (...args) {
          const result = Reflect.apply(actual, this, args);
          if (this.canvas.closest('.game') && args[0] === 0 && args[1] === 0 && args[2] === this.canvas.width && args[3] === this.canvas.height) {
            window.ownedDrawingCalls.push({ at: performance.now(), game: this.canvas.closest('.game').dataset.instance, pixels: this.canvas.width * this.canvas.height });
            if (window.ownedDrawingCalls.length > 2048) window.ownedDrawingCalls.shift();
          }
          return result;
        };
      });
      equal((await page.goto(origin + '/runtime/')).status(), 200, 'real runtime route opens');
      const budget = page.locator('#runtime-budget-status');
      equal(await budget.getAttribute('data-mode'), 'auto', 'Auto is the real product default');
      equal(await budget.getAttribute('data-instances'), '0', 'empty runtime reports zero owned instances');
      check((await budget.innerText()).includes('not measured'), 'no drawing is honestly unmeasured before opening a game');
      for (let index = 0; index < 2; index++) { await page.locator('#add-game').click(); await page.waitForFunction(index => document.querySelectorAll('.game .status')[index]?.textContent.includes('65,536'), index); }
      await page.locator('.pause-game').nth(1).click(); await page.locator('#layout').selectOption('2');
      const identities = await page.locator('.game').evaluateAll(nodes => nodes.map(node => node.dataset.instance));
      const original = await saved(page, name + '-before-modes');
      equal(await budget.getAttribute('data-instances'), '2', 'real worker population is counted');
      const status = await page.locator('#global-status').innerText();
      for (const [mode, target] of [['battery', 15], ['balanced', 30], ['performance', 60]]) {
        await page.locator('#performance').selectOption(mode);
        equal(await budget.getAttribute('data-target'), String(target), 'explicit mode reaches the actual product policy');
        equal(await budget.getAttribute('data-mode'), mode, 'actual manual selection is visible');
        row[mode] = await measure(page);
        check(row[mode].visible && row[mode].count > 0, 'real visible Canvas drawing continues');
        check(row[mode].count <= Math.ceil(row[mode].elapsedMs / 1000 * target) + 2, 'actual own drawing obeys selected cadence ceiling');
        equal(await page.locator('#global-status').innerText(), status, 'periodic timing readout preserves the saved/export status');
        equal(await page.locator('.game').evaluateAll(nodes => nodes.map(node => node.dataset.instance)), identities, 'mode changes retain exact worker identities');
      }
      check(row.performance.count > row.battery.count, 'manual lower cadence actually reduces synchronous drawing calls in comparable windows');
      check(/rAF gap p90: [0-9.]+ ms/.test(row.performance.budget), 'actual native callback timing is published separately');
      check(/Drawing calls p90: [0-9.]+ ms/.test(row.performance.budget), 'actual synchronous drawing timing is published separately');
      equal(await saved(page, name + '-after-modes'), original, 'paused worker data survives every manual choice exactly');
      const boards = page.locator('.game canvas');
      const sizes = () => boards.evaluateAll(nodes => nodes.map(canvas => [canvas.clientWidth, canvas.clientHeight]));
      const before = await sizes();
      await page.locator('#performance').selectOption('ultra');
      await page.waitForFunction(() => [...document.querySelectorAll('.game canvas')].every(canvas => canvas.width === 144 && canvas.height === 144));
      equal(await sizes(), before, 'reducing the backing buffer retains the board dimensions');
      row.ultra = await measure(page);
      check(row.ultra.count > 0 && row.ultra.count <= Math.ceil(row.ultra.elapsedMs / 200) + 2, 'Ultra Low caps actual drawing at 5 per second');
      check(row.ultra.calls.every(call => call.pixels === 144 * 144), 'draws really use the lowered backing buffer');
      await page.locator('[role="tab"]').first().click();
      await page.locator('#about-game').click();
      await page.locator('#local-scope').selectOption('tab');
      await page.locator('#local-resolution').selectOption('240');
      await page.locator('#local-fps').selectOption('1');
      await page.locator('#about-dialog form button').click();
      await page.waitForFunction(() => document.querySelector('.game canvas').width === 240);
      equal(await boards.evaluateAll(nodes => nodes.map(canvas => canvas.width)), [240,144], 'an override is scoped to its tab');
      const prior = await saved(page, name + '-before-one-fps', 0);
      row.oneFps = await measure(page);
      const after = await saved(page, name + '-after-one-fps', 0);
      check(row.oneFps.count > 0 && row.oneFps.count <= Math.ceil(row.oneFps.elapsedMs / 1000) + 1, 'one-per-second draw ceiling');
      check(after.elapsedSeconds - prior.elapsedSeconds > 1, 'worker clock advances independently of a one-per-second render limit');
      await boards.first().press('ArrowRight');
      equal(await page.locator('.pointer-cursor').first().evaluate(cursor => cursor.style.left), '53%', 'input stays live at low cadence');
      await page.locator('#about-game').click();
      await page.locator('#local-inherit').click();
      await page.locator('#local-original').click();
      await page.locator('#about-dialog form button').click();
      await page.waitForFunction(() => [...document.querySelectorAll('.game canvas')].every(canvas => canvas.width === 512));
      equal(await page.locator('.game').evaluateAll(nodes => nodes.map(node => node.dataset.instance)), identities, 'Original restores native buffers without restarting games');
      await page.locator('#performance').selectOption('auto');
      equal(await budget.getAttribute('data-mode'), 'auto', 'Auto can be selected again');
      check(['15', '30'].includes(await budget.getAttribute('data-target')), 'Auto publishes a truthful supported owned cadence');
      row.fullscreen = { beforeEnter: await fullscreenState(page) };
      await page.locator('#fullscreen').click(); await page.locator('[data-mode="tabs"]').click(); await fullscreenReady(page, true);
      row.fullscreen.entered = await fullscreenState(page);
      equal(await budget.isVisible(), false, 'budget readout leaves fullscreen geometry available to games');
      equal(await page.locator('.game').evaluateAll(nodes => nodes.map(node => node.dataset.instance)), identities, 'fullscreen preserves every worker');
      await page.locator('.exit-fullscreen').click(); await fullscreenReady(page, false);
      row.fullscreen.exited = await fullscreenState(page);
      equal(await budget.isVisible(), true, 'measured budget is available after returning');
      const screenshot = join(output, name + '-adaptive-ui.png'); await page.screenshot({ path: screenshot, fullPage: true }); row.screenshot = { path: screenshot, sha256: digest(await readFile(screenshot)) };
      row.workerIds = identities; row.savedStateSha256 = digest(JSON.stringify(original));
      equal(row.pageErrors, [], 'no page errors'); equal(row.offOriginRequests, [], 'no game server or off-origin requests'); row.status = 'passed';
    } catch (error) {
      row.status = 'failed'; row.error = String(error.stack || error);
      if (page && !page.isClosed()) {
        try { row.failureState = await fullscreenState(page); } catch (capture) { row.failureStateError = String(capture); }
        try { const path = join(output, name + '-adaptive-ui-failure.png'); await page.screenshot({ path, fullPage: true }); row.failureScreenshot = { path, sha256: digest(await readFile(path)) }; }
        catch (capture) { row.failureScreenshotError = String(capture); }
      }
    }
    finally { await browser?.close(); row.assertions = assertions - first; await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
  }
  equal(await hashes(), report.inputs, 'actual source and build unchanged across test');
  report.status = report.engines.every(row => row.status === 'passed') ? 'passed' : 'failed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack || error); }
finally { await new Promise(done => server.close(done)); report.assertions = assertions; report.finished = new Date().toISOString(); await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify({ status: report.status, assertions, engines: report.engines.map(({ engine, version, status, error }) => ({ engine, version, status, error })), report: join(output, 'report.json') }, null, 2));
if (report.status !== 'passed') process.exitCode = 1;
