import { webTools } from './helpers/web-tools.mjs';
import { pagesHeaders } from './helpers/pages-headers.mjs';
import { chromium, firefox, webkit } from 'playwright';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { resolve, dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), dist = join(root, 'dist');
const output = resolve(process.env.WUT_RUNTIME_LAUNCHER_EVIDENCE || join(root, 'test-results/runtime-launcher'));
await mkdir(output, { recursive: true });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const inputPaths = ['src/main.ts', 'src/i18n.ts', 'src/runtime-launcher.css', 'src/runtime/main.ts',
  'src/runtime/local-saves.ts', 'src/runtime/session.ts', 'src/library/index.ts', 'src/storage/index.ts',
  'tests/runtime-launcher.mjs', 'dist/shell-manifest.json'];
const inputs = async () => Object.fromEntries(await Promise.all(inputPaths.map(async path => [path, digest(await readFile(join(root, path)))])));
const engines = { chromium, firefox, webkit };
const selected = (process.env.WUT_RUNTIME_ENGINES || 'chromium,firefox,webkit').split(',');
assert.ok(selected.length && new Set(selected).size === selected.length && selected.every(name => engines[name]), 'valid nonempty engine selection');
const report = { schema: 1, started: new Date().toISOString(), status: 'running',
  scope: 'Actual built launcher, retained owned iframe, real Worker/WASM and local file UI. Desktop engines only; no external game, physical iOS or installed-app claim.',
  inputs: await inputs(), shell: JSON.parse(await readFile(join(dist, 'shell-manifest.json'), 'utf8')), engines: [] };
let assertions = 0;
const equal = (actual, expected, label) => { assert.deepEqual(actual, expected, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
const wait = async (fn, label, timeout = 15000) => { const until = Date.now() + timeout; while (Date.now() < until) { if (await fn()) return; await new Promise(resolve => setTimeout(resolve, 40)); } throw new Error('Timed out: ' + label); };
const rules = pagesHeaders(await readFile(join(dist, '_headers'), 'utf8'));
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  for (const item of rules) if (item.path.endsWith('*') ? url.pathname.startsWith(item.path.slice(0, -1)) : url.pathname === item.path) for (const [key, value] of Object.entries(item.headers)) response.setHeader(key, value);
  if (url.pathname.endsWith('/index.html')) { response.writeHead(301, { Location: url.pathname.slice(0, -10) + url.search }).end(); return; }
  const path = resolve(dist, '.' + decodeURIComponent(url.pathname));
  if (path !== dist && !path.startsWith(dist + '/')) { response.writeHead(403).end(); return; }
  try { const actual = (await stat(path)).isDirectory() ? join(path, 'index.html') : path; response.setHeader('Content-Type', mime[extname(actual)] || 'application/octet-stream'); response.end(await readFile(actual)); }
  catch { response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`; report.origin = origin;
async function exported(page, frame, index, name) {
  const ready = page.waitForEvent('download'); await frame.locator('.game').nth(index).locator('.save-game').click();
  const download = await ready, path = join(output, name + '.json'); await download.saveAs(path);
  equal(await download.failure(), null, 'actual runtime download completes');
  // The download event and the parent frame's export acknowledgement travel
  // independently. Finish both before a local save writes to the same toast.
  await frame.locator('.game').nth(index).locator('.save-game:enabled').waitFor();
  return JSON.parse(await readFile(path, 'utf8'));
}
try {
  for (const name of selected) {
    const first = assertions, row = { engine: name, status: 'running', pageErrors: [], consoleObservations: [], offOriginRequests: [], screenshots: [] }; report.engines.push(row);
    const options = { headless: true };
    const executable = process.env[`WUT_TEST_${name.toUpperCase()}_EXECUTABLE`]; if (executable) options.executablePath = executable;
    let browser;
    try {
      browser = await engines[name].launch(options); row.version = browser.version();
      const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, locale: 'en-US', acceptDownloads: true });
      context.setDefaultTimeout(15000);
      context.on('request', request => { const url = new URL(request.url()); if (url.origin !== origin && !['blob:', 'data:', 'about:'].includes(url.protocol)) row.offOriginRequests.push(url.origin); });
      await context.route('**/*', route => { const url = new URL(route.request().url()); return url.origin === origin || ['blob:', 'data:', 'about:'].includes(url.protocol) ? route.continue() : route.abort(); });
      const page = await context.newPage(); page.on('pageerror', error => row.pageErrors.push(String(error)));
      page.on('console', message => { if (['warning', 'error'].includes(message.type())) row.consoleObservations.push({ type: message.type(), text: message.text() }); });
      equal((await page.goto(origin + '/')).status(), 200, 'real launcher opens');
      await webTools(page);
      await page.locator('[data-nav="settings"]').click(); await page.locator('#language').selectOption('en');
      await page.waitForFunction(() => document.documentElement.lang === 'en');
      await page.locator('[data-nav="workspace"]').click(); await page.locator('#open-playground').click(); await page.locator('#open-playground').click();
      await wait(() => page.frames().filter(frame => frame.url().startsWith(origin + '/lab/')).length === 2, 'two original owned lab panes');
      const labs = page.frames().filter(frame => frame.url().startsWith(origin + '/lab/'));
      for (const frame of labs) await frame.locator('#document').waitFor();
      const labIds = await Promise.all(labs.map(frame => frame.locator('#document').innerText()));
      await page.locator('[data-nav="home"]').click(); await page.locator('#open-owned-runtime').click();
      await wait(() => page.frames().some(frame => frame.url().startsWith(origin + '/runtime/')), 'one actual embedded runtime document');
      const runtime = page.frames().find(frame => frame.url().startsWith(origin + '/runtime/'));
      await runtime.locator('#add-game').waitFor();
      const parentTime = await page.evaluate(() => performance.timeOrigin), runtimeTime = await runtime.evaluate(() => performance.timeOrigin);
      // A clock reading is diagnostic, not Document identity (WebKit CI exposed a 1 ms getter difference).
      const parentDocument = await page.evaluateHandle(() => document), runtimeDocument = await runtime.evaluateHandle(() => document);
      row.documentObservations = [{ stage: 'initial', parentTime, runtimeTime }];
      check(runtime.url().includes('embedded=1') && runtime.url().includes('lang=en'), 'owned route uses initial language and embedded return protocol');
      equal(await runtime.locator('html').getAttribute('lang'), 'en', 'actual runtime initial English UI');
      for (let index = 0; index < 2; index++) {
        await runtime.locator('#add-game').click();
        await wait(async () => (await runtime.locator('.game .status').nth(index).innerText()).includes('65,536'), 'real embedded Worker and WASM ready');
        await runtime.locator('.pause-game').nth(index).click();
      }
      await runtime.locator('#layout').selectOption('2');
      const identities = await runtime.locator('.game').evaluateAll(nodes => nodes.map(node => node.dataset.instance));
      const saved = await exported(page, runtime, 0, name + '-source');
      await runtime.locator('.save-local-game').first().click();
      await runtime.locator('.game').first().locator('.save-local-game:enabled').waitFor();
      assert.match(await runtime.locator('#global-status').innerText(), /^Saved in Wut Local files/,
        'embedded Worker snapshot committed in actual local library');
      await page.locator('[data-nav="localFiles"]').click();
      await wait(async () => await page.locator('[data-local-library]').getAttribute('data-state') === 'ready', 'launcher library initialized');
      await page.locator('[data-lf-game-id]').waitFor(); equal(await page.locator('[data-lf-game-id]').count(), 1, 'runtime save is visible in the real launcher library');
      await page.locator('[data-lf-game-id]').click();
      await page.getByRole('heading', { name: 'saves/orbit-v1.json', exact: true }).waitFor();
      const downloadReady = page.waitForEvent('download'); await page.locator('[data-lf-file-action="download"]').click();
      const downloaded = await downloadReady, localPath = join(output, name + '-library-save.json'); await downloaded.saveAs(localPath);
      equal(JSON.parse(await readFile(localPath, 'utf8')), saved, 'real file manager downloads exact owned Worker save');
      await page.locator('[data-nav="settings"]').click(); await page.locator('#language').selectOption('th');
      await page.waitForFunction(() => document.documentElement.lang === 'th');
      equal(await page.locator('html').getAttribute('lang'), 'th', 'launcher language really changes');
      await page.locator('[data-nav="home"]').click(); await page.locator('#open-owned-runtime').click();
      row.documentObservations.push({ stage: 'after-library-navigation', runtimeTime: await runtime.evaluate(() => performance.timeOrigin) });
      equal(await runtime.evaluate(original => original === document, runtimeDocument), true, 'language and library navigation retain the exact native Document');
      equal(await runtime.locator('.game').evaluateAll(nodes => nodes.map(node => node.dataset.instance)), identities, 'same two Workers retained');
      equal(await exported(page, runtime, 0, name + '-retained'), saved, 'paused state retained after real library navigation');
      equal(await Promise.all(labs.map(frame => frame.locator('#document').innerText())), labIds, 'both earlier Playground documents retained');
      await page.evaluate(() => { window.ownedWrongReturnObserved = 0; window.addEventListener('message', event => { if (event.data?.type === 'wut-owned-runtime-return' && event.source !== document.querySelector('#owned-runtime').contentWindow) window.ownedWrongReturnObserved++; }); });
      await labs[0].evaluate(() => parent.postMessage({ schema: 1, type: 'wut-owned-runtime-return' }, location.origin));
      await page.waitForFunction(() => window.ownedWrongReturnObserved === 1);
      equal(await page.locator('[data-views="runtime"]').isVisible(), true, 'same-origin message from wrong owned frame cannot navigate the launcher');
      let rejectedRequestDownloads = 0;
      const rejectedDownload = () => { rejectedRequestDownloads++; };
      page.on('download', rejectedDownload);
      await page.evaluate(() => { window.ownedWrongExportObserved = 0; window.addEventListener('message', event => { if (event.data?.type === 'wut-owned-runtime-export' && event.source !== document.querySelector('#owned-runtime').contentWindow) window.ownedWrongExportObserved++; }); });
      await labs[0].evaluate(save => parent.postMessage({ schema: 1, type: 'wut-owned-runtime-export', requestId: crypto.randomUUID(), save }, location.origin), saved);
      await page.waitForFunction(() => window.ownedWrongExportObserved === 1);
      equal(rejectedRequestDownloads, 0, 'valid save from the wrong frame cannot request an export');
      await runtime.evaluate(save => {
        window.ownedInvalidExportReply = null; const requestId = crypto.randomUUID();
        const receive = event => { if (event.source === parent && event.origin === location.origin && event.data?.requestId === requestId && event.data.type === 'wut-owned-runtime-export-result') { window.ownedInvalidExportReply = event.data; removeEventListener('message', receive); } };
        addEventListener('message', receive);
        parent.postMessage({ schema: 1, type: 'wut-owned-runtime-export', requestId, save: { ...save, schema: 2 } }, location.origin);
      }, saved);
      await runtime.waitForFunction(() => window.ownedInvalidExportReply !== null);
      equal(await runtime.evaluate(() => window.ownedInvalidExportReply.prepared), false, 'actual parent rejects a future save schema from the correct frame');
      equal(rejectedRequestDownloads, 0, 'rejected future data produces no download');
      page.off('download', rejectedDownload);
      await runtime.locator('.top a.action').click();
      await wait(async () => await page.locator('#open-owned-runtime').isVisible(), 'bounded return message changes only launcher view');
      row.documentObservations.push({ stage: 'after-return', parentTime: await page.evaluate(() => performance.timeOrigin) });
      equal(await page.evaluate(original => original === document, parentDocument), true, 'return control retains the exact launcher Document');
      await page.locator('#open-owned-runtime').click();
      row.documentObservations.push({ stage: 'after-return-reopen', runtimeTime: await runtime.evaluate(() => performance.timeOrigin) });
      equal(await runtime.evaluate(original => original === document, runtimeDocument), true, 'return control retains the exact embedded Document');
      equal(await runtime.locator('.game').evaluateAll(nodes => nodes.map(node => node.dataset.instance)), identities, 'return control preserves exact Worker identities');
      await runtime.locator('#fullscreen').click(); await runtime.locator('[data-mode="tabs"]').click();
      await wait(() => runtime.evaluate(() => !!document.fullscreenElement), 'actual delegated iframe fullscreen granted');
      equal(await runtime.locator('.game').evaluateAll(nodes => nodes.map(node => node.dataset.instance)), identities, 'fullscreen retains both Workers');
      const capture = join(output, name + '-embedded-fullscreen.png'); await page.screenshot({ path: capture, fullPage: true }); row.screenshots.push(capture);
      await runtime.locator('.exit-fullscreen').click(); await wait(() => runtime.evaluate(() => !document.fullscreenElement), 'actual iframe fullscreen exits');
      equal(await exported(page, runtime, 0, name + '-after-fullscreen'), saved, 'fullscreen leaves exact paused save intact');
      equal(row.pageErrors, [], 'no page errors in integrated owned UI'); equal(row.offOriginRequests, [], 'no external requests');
      row.parentTimeOrigin = parentTime; row.runtimeTimeOrigin = runtimeTime; row.workerIds = identities; row.originalLabIds = labIds;
      row.savedStateSha256 = digest(JSON.stringify(saved)); row.status = 'passed';
    } catch (error) { row.status = 'failed'; row.error = String(error.stack || error); }
    finally { await browser?.close(); row.assertions = assertions - first; }
  }
  report.inputsAfter = await inputs(); equal(report.inputsAfter, report.inputs, 'exact integration source and shell unchanged during execution');
  report.status = report.engines.length === selected.length && report.engines.every(row => row.status === 'passed') ? 'passed' : 'failed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack || error); }
finally { await new Promise(resolve => server.close(resolve)); report.assertions = assertions; report.finished = new Date().toISOString(); await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify({ status: report.status, assertions, engines: report.engines.map(({ engine, version, status, assertions, error }) => ({ engine, version, status, assertions, error })), report: join(output, 'report.json') }, null, 2));
if (report.status !== 'passed') process.exitCode = 1;
