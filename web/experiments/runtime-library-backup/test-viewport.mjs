import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';
import { root, servedSources, startBackupServer } from './server.mjs';
import { encodeBackup } from '../runtime-library/backup-format.mjs';

const out = resolve(process.env.WUT_LIBRARY_BACKUP_VIEWPORT_EVIDENCE || join(root, 'test-results-viewport'));
await mkdir(dirname(out), { recursive: true }); await mkdir(out, { recursive: false });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sources = [...servedSources, 'server.mjs', 'test-host.mjs', 'test-browser.mjs', 'test-viewport.mjs'];
const hashes = Object.fromEntries(await Promise.all(sources.map(async name => [name, hash(await readFile(join(root, name)))])));
const priorBytes = await readFile(join(root, 'evidence/browser-qualified-282-report.json'));
assert.equal(hash(priorBytes), '05aa9ba3f7f9bb241acd15d3cc3052067625c2d1243aff33afa340156224ab4f');
const prior = JSON.parse(priorBytes); assert.equal(prior.status, 'passed'); assert.equal(prior.assertions, 282);
const changed = Object.keys(prior.hashes).filter(name => hashes[name] !== prior.hashes[name]);
assert.deepEqual(changed, ['style.css'], 'only the reviewed touch-target CSS differs from the 24 functional-suite source inputs');
const fixture = await startBackupServer(), viewports = [{ width: 375, height: 812 }, { width: 812, height: 375 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }];
let assertions = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
const ready = page => page.waitForFunction(() => { const file = document.querySelector('#file'), button = document.querySelector('#export'); return !!file && !!button && !file.disabled && !button.disabled; }, null, { timeout: 15000 });
const report = { schema: 1, status: 'running', started: new Date().toISOString(), hashes, engines: [],
  scope: 'Layout-only qualification: TH/EN × four CSS viewport sizes × three actual desktop engines. Real native FileChooser, long owned filename, displayed 64-hex data checksum, 44×44 CSS-pixel control targets, horizontal bounds and retained native Document/File objects. Desktop viewport resizing is not physical Safari/iPhone/iPad or touch hardware testing. No backend functional suite, import transaction, live game, offline, PWA or benchmark is repeated.',
  earlierFunctionalQualification: { assertions: 282, rawSha256: hash(priorBytes), repeatedHere: false, sourceInputsCompared: 24, unchangedInputs: 23, changedInputs: [{ path: 'style.css', before: prior.hashes['style.css'], after: hashes['style.css'] }] },
};
try {
  for (const [engine, launcher] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    if (process.env.WUT_LIBRARY_BACKUP_VIEWPORT_ENGINES && !process.env.WUT_LIBRARY_BACKUP_VIEWPORT_ENGINES.split(',').includes(engine)) continue;
    const before = assertions, entry = { engine, status: 'running', cases: [], pageErrors: [], consoleErrors: [], consoleWarnings: [], offOriginRequests: [], nonGetRequests: [], actualWorkerEvents: 0 }; report.engines.push(entry);
    let browser, context, page, documentHandle, fileHandle;
    try {
      const executablePath = process.env['WUT_TEST_' + engine.toUpperCase() + '_EXECUTABLE'];
      browser = await launcher.launch({ headless: true, ...(executablePath ? { executablePath } : {}) }); entry.version = browser.version();
      context = await browser.newContext({ viewport: viewports[0], ignoreHTTPSErrors: false });
      context.on('request', request => { if (new URL(request.url()).origin !== fixture.origin) entry.offOriginRequests.push(request.url()); if (request.method() !== 'GET') entry.nonGetRequests.push(request.method()); });
      await context.route('**/*', route => new URL(route.request().url()).origin === fixture.origin ? route.continue() : route.abort());
      page = await context.newPage(); page.on('pageerror', error => entry.pageErrors.push(String(error))); page.on('worker', () => entry.actualWorkerEvents++);
      page.on('console', message => { if (message.type() === 'error') entry.consoleErrors.push(message.text()); else if (message.type() === 'warning') entry.consoleWarnings.push(message.text()); });
      await page.goto(fixture.url); await ready(page);
      const rows = await page.evaluate(async () => {
        const { RuntimeLibraryStore } = await import('/experiments/runtime-library/store.mjs'); const store = new RuntimeLibraryStore();
        try {
          await store.create('1.0.0', 'Owned long label ' + 'x'.repeat(90));
          await store.create('2.0.0', 'ชื่อที่บันทึกไว้สำหรับตรวจหน้าจอ'); return await store.list();
        } finally { await store.close(); }
      });
      await page.locator('#refresh').click(); await ready(page); eq(await page.locator('#saved [data-instance]').count(), 2, 'two actual owned saved labels displayed for layout');
      await page.locator('#export').click(); await ready(page); check(await page.locator('#download').isVisible(), 'prepared export link is visible and participates in target checks');
      const filename = 'wut-backup-' + 'long-name-'.repeat(12) + 'ข้อมูลทดสอบ.json', encoded = await encodeBackup(rows), inputPath = join(out, engine + '-' + filename);
      await writeFile(inputPath, encoded.bytes, { flag: 'wx' });
      const waiting = page.waitForEvent('filechooser'); await page.locator('#file').click(); const chooser = await waiting; await chooser.setFiles(inputPath); await ready(page);
      const actualName = engine + '-' + filename; check(!(await page.locator('#restore').isDisabled()), 'actual chosen valid file is reviewed but not automatically restored');
      const downloadUrl = await page.locator('#download').getAttribute('href'); check(downloadUrl.startsWith('blob:' + fixture.origin + '/'), 'actual prepared Blob URL retained across layout cases');
      documentHandle = await page.evaluateHandle(() => document); fileHandle = await page.evaluateHandle(() => document.querySelector('#file').files[0]);
      entry.setup = { records: rows.length, sourceFile: { name: actualName, bytes: encoded.bytes.length, canonicalDataSha256: encoded.sha256 }, noRestoreClick: true };
      for (const language of ['th', 'en']) for (const viewport of viewports) {
        await page.setViewportSize(viewport); await page.locator('#language').selectOption(language);
        await page.waitForFunction(({ language, viewport }) => document.documentElement.lang === language && innerWidth === viewport.width && innerHeight === viewport.height, { language, viewport }, { timeout: 15000 });
        // Real frame/layout readiness only; no sleep, style injection or API override.
        await page.evaluate(() => document.fonts.ready.then(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))));
        const observed = await page.evaluate(({ originalDocument, originalFile }) => {
          const selectors = { language: '#language', library: 'a[data-i18n=library]', export: '#export', download: '#download', file: '#file', restore: '#restore', refresh: '#refresh', limits: 'summary' };
          const controls = Object.entries(selectors).map(([name, selector]) => {
            const element = document.querySelector(selector), rect = element.getBoundingClientRect(), style = getComputedStyle(element);
            return { name, selector, left: rect.left, right: rect.right, width: rect.width, height: rect.height, display: style.display, visible: element.getClientRects().length > 0 && style.visibility !== 'hidden', disabled: !!element.disabled, text: element.tagName === 'INPUT' ? null : element.textContent };
          });
          return { language: document.documentElement.lang, viewport: { width: innerWidth, height: innerHeight }, title: document.querySelector('h1').textContent,
            root: { clientWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }, body: { clientWidth: document.body.clientWidth, scrollWidth: document.body.scrollWidth },
            sameDocument: document === originalDocument, sameFileObject: document.querySelector('#file').files[0] === originalFile,
            selectedFilename: document.querySelector('#file').files[0]?.name, review: document.querySelector('#review').textContent, exportDetail: document.querySelector('#export-detail').textContent,
            downloadUrl: document.querySelector('#download').href, controls, timeOriginDiagnosticOnly: performance.timeOrigin };
        }, { originalDocument: documentHandle, originalFile: fileHandle });
        entry.cases.push(observed); const label = engine + ' ' + language + ' ' + viewport.width + '×' + viewport.height;
        eq(observed.language, language, label + ': actual language'); eq(observed.viewport, viewport, label + ': actual viewport dimensions');
        eq(observed.title, language === 'th' ? 'สำรองคลัง Runtime ของ Wut' : 'Wut runtime library backup', label + ': real translated title');
        check(observed.root.scrollWidth <= observed.root.clientWidth, label + ': document has no horizontal overflow');
        check(observed.body.scrollWidth <= observed.body.clientWidth, label + ': body has no horizontal overflow');
        for (const control of observed.controls) {
          check(control.visible && control.display !== 'none' && !control.disabled, label + ': actual ready control is visible: ' + control.name);
          check(control.width >= 44 && control.height >= 44, label + ': 44×44 CSS-pixel target: ' + control.name);
          check(control.left >= 0 && control.right <= observed.root.clientWidth, label + ': control stays within horizontal viewport: ' + control.name);
        }
        check(observed.sameDocument, label + ': exact native Document survives resize/language change');
        check(observed.sameFileObject, label + ': exact selected File object survives resize/language change');
        eq(observed.selectedFilename, actualName, label + ': long selected filename retained');
        eq(observed.review.match(/[a-f0-9]{64}/g), [encoded.sha256], label + ': actual inspected canonical checksum remains intact');
        eq(observed.exportDetail.match(/[a-f0-9]{64}/g), [encoded.sha256], label + ': actual prepared checksum remains intact');
        eq(observed.downloadUrl, downloadUrl, label + ': same prepared download retained');
        if (engine === 'chromium' && (language === 'th' && viewport.width === 375 || language === 'en' && viewport.width === 1024)) await page.screenshot({ path: join(out, engine + '-' + language + '-' + viewport.width + 'x' + viewport.height + '.png'), fullPage: true });
      }
      eq(entry.cases.length, 8, 'four viewport sizes in both languages on ' + engine);
      eq(entry.actualWorkerEvents, 0, 'layout qualification launches no runtime Worker');
      eq(entry.pageErrors, [], 'no unhandled page errors'); eq(entry.consoleErrors, [], 'no unexpected console errors'); eq(entry.offOriginRequests, [], 'no off-origin request'); eq(entry.nonGetRequests, [], 'no upload/backend action');
      entry.status = 'passed'; entry.assertions = assertions - before; console.log(engine + ': PASS ' + entry.assertions + ', 8 viewport/language cases');
    } catch (error) { entry.status = 'failed'; entry.error = String(error.stack ?? error); entry.assertions = assertions - before; console.error(engine + ': FAIL ' + error.message); }
    finally { await documentHandle?.dispose().catch(() => {}); await fileHandle?.dispose().catch(() => {}); await context?.close(); await browser?.close(); }
  }
  for (const [name, expected] of Object.entries(hashes)) eq(hash(await readFile(join(root, name))), expected, 'layout source remained unchanged: ' + name);
  report.status = report.engines.length && report.engines.every(entry => entry.status === 'passed') ? 'passed' : 'failed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack ?? error); }
finally {
  report.requests = fixture.requests; await fixture.close(); report.finished = new Date().toISOString(); report.assertions = assertions;
  report.viewportLanguageCases = report.engines.reduce((sum, entry) => sum + entry.cases.length, 0);
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(report.status.toUpperCase() + ': ' + assertions + ' assertions; ' + report.viewportLanguageCases + ' viewport/language cases; ' + join(out, 'report.json')); if (report.status !== 'passed') process.exitCode = 1;
}
