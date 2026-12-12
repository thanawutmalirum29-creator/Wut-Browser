import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hash, engines, inventory, frozenBuild, staticOrigin, observe, appReady, labReady, framePath, showLab, libraryRows, card, runHello, wait } from '../../../../tests/local-runtime-support.mjs';

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '../../../..');
const input = process.env.WUT_LAB_VIEWPORT_DIST, output = process.env.WUT_LAB_VIEWPORT_EVIDENCE;
assert.ok([input, output].every(value => value && isAbsolute(value)), 'explicit immutable build and isolated evidence paths');
await mkdir(output, { recursive: true }); assert.equal((await readdir(output)).length, 0, 'preserve all earlier attempts');
const build = await frozenBuild(input, join(output, 'snapshot')); assert.equal(build.manifest.build, process.env.WUT_LAB_VIEWPORT_BUILD || '2f852f0a6806a958158f4b65');
const sources = { 'probe.mjs': hash(await readFile(fileURLToPath(import.meta.url))), 'tests/local-runtime-support.mjs': hash(await readFile(join(root, 'tests/local-runtime-support.mjs'))) };
const report = { schema: 1, status: 'running', started: new Date().toISOString(), build, sources, engines: [], assertions: 0,
  scope: 'Layout-only on a frozen built distribution; actual Chromium/Firefox/WPE engines at four automated viewport sizes in Thai and English, two real saved Hello cards/results and one paused live Orbit Worker. No physical phone/tablet/Safari, OS orientation, hardware keyboard, performance or memory claim. No product CSS/API override.' };
const host = await staticOrigin(build), origin = host.origin;
const sizes = [{ width: 375, height: 812 }, { width: 812, height: 375 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }];
function same(actual, expected, label) { assert.deepEqual(actual, expected, label); report.assertions++; }
async function layout(frame) {
  return frame.evaluate(() => {
    const root = document.documentElement, width = root.clientWidth;
    const visible = node => !!node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden';
    const identify = node => ({ tag: node.tagName, id: node.id, action: node.getAttribute('data-action'), nav: node.getAttribute('data-nav'), label: (node.textContent || node.getAttribute('aria-label') || '').trim().slice(0, 110) });
    const controls = [...document.querySelectorAll('button,input:not([type=checkbox]):not([type=radio]):not([type=hidden]),select,textarea,summary')].filter(visible).map(node => { const rect = node.getBoundingClientRect(); return { ...identify(node), disabled: !!node.disabled, left: rect.left, right: rect.right, width: rect.width, height: rect.height, computedMinHeight: getComputedStyle(node).minHeight }; });
    const violations = [];
    if (root.scrollWidth > width) violations.push({ type: 'document-horizontal-overflow', actual: root.scrollWidth, maximum: width });
    for (const control of controls) {
      if (control.height < 44) violations.push({ type: 'control-height-under-44', control });
      if (control.left < 0 || control.right > width) violations.push({ type: 'control-horizontal-offscreen', control, maximum: width });
    }
    const overflowNodes = [...document.querySelectorAll('body *')].filter(visible).map(node => ({ node, rect: node.getBoundingClientRect() })).filter(({ rect }) => rect.left < 0 || rect.right > width).slice(0, 20).map(({ node, rect }) => ({ ...identify(node), left: rect.left, right: rect.right, width: rect.width }));
    return { url: location.pathname, language: root.lang, innerWidth, innerHeight, clientWidth: width, scrollWidth: root.scrollWidth, controls, overflowNodes, violations };
  });
}
try {
  for (const [name, launcher] of Object.entries(engines)) {
    const before = report.assertions, row = { engine: name, status: 'running', layouts: [], pageErrors: [], console: [], offOriginRequests: [] }; report.engines.push(row); let browser;
    try {
      const executablePath = process.env['WUT_TEST_' + name.toUpperCase() + '_EXECUTABLE']; browser = await launcher.launch({ headless: true, ...(executablePath ? { executablePath } : {}) }); row.version = browser.version();
      const context = await browser.newContext({ viewport: { width: 1200, height: 1000 }, ignoreHTTPSErrors: false }); await observe(context, origin, row); const page = await context.newPage(); await page.goto(origin); await appReady(page, '0.2.1');
      await page.locator('[data-nav="home"]').click(); await page.locator('#open-owned-runtime').click(); await wait(() => page.frames().some(frame => framePath(frame) === '/runtime/'), 'actual Orbit document'); const orbit = page.frames().find(frame => framePath(frame) === '/runtime/'); await orbit.locator('#add-game').click(); await wait(async () => (await orbit.locator('.game .status').innerText()).includes('65,536'), 'actual Orbit Worker'); await orbit.locator('.pause-game').click();
      const lab = await showLab(page); await lab.locator('#install-v1').click(); await labReady(lab);
      const receipts = [];
      for (const label of ['Owned viewport Alpha / อัลฟา', 'Owned viewport Beta / เบตา']) {
        await lab.locator('#new-label').fill(label); await lab.locator('#create').click(); await labReady(lab); const saved = (await libraryRows(lab)).find(value => value.label === label); const result = await runHello(lab, saved.instanceId); same(result.job.result.stdout, 'Wut owned WASI program\n', 'real installed program completed'); receipts.push(result);
        await card(lab, saved.instanceId).locator('summary').click();
      }
      same(await lab.locator('.instance').count(), 2, 'two actual saved cards'); same(await lab.locator('.instance details[open]').count(), 2, 'both real receipt panels expanded');
      const firstId = (await libraryRows(lab))[0].instanceId; await card(lab, firstId).locator('.label-input').fill('Unsaved viewport label'); await card(lab, firstId).locator('.note-input').fill('Unsaved viewport note / ไม่รีเซ็ต');
      const parentDocument = await page.evaluateHandle(() => document), labDocument = await lab.evaluateHandle(() => document), orbitDocument = await orbit.evaluateHandle(() => document);
      const identity = { orbitId: await orbit.locator('.game').getAttribute('data-instance'), orbitWorkers: await orbit.evaluate(() => __ownedWorkerObservations.map(({ url, terminateCalls }) => ({ url, terminateCalls }))), labWorkers: await lab.evaluate(() => __ownedWorkerObservations.map(({ url, terminateCalls }) => ({ url, terminateCalls }))) }; row.initialIdentity = identity; row.receipts = receipts;
      for (const language of ['th', 'en']) {
        await page.locator('[data-nav="settings"]').click(); await page.locator('#language').selectOption(language); await showLab(page); await lab.locator('#language').selectOption(language);
        for (const viewport of sizes) {
          await page.setViewportSize(viewport); await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
          const result = { language, viewport, parent: await layout(page), lab: await layout(lab), retained: {} };
          same(result.parent.language, language, 'actual parent language'); same(result.lab.language, language, 'actual Lab language');
          same(await page.evaluate(original => original === document, parentDocument), true, 'native parent Document retained after resize'); same(await lab.evaluate(original => original === document, labDocument), true, 'native Lab Document retained after resize'); same(await orbit.evaluate(original => original === document, orbitDocument), true, 'native Orbit Document retained after resize');
          same(await card(lab, firstId).locator('.label-input').inputValue(), 'Unsaved viewport label', 'unsubmitted label retained'); same(await card(lab, firstId).locator('.note-input').inputValue(), 'Unsaved viewport note / ไม่รีเซ็ต', 'unsubmitted note retained');
          const after = { orbitId: await orbit.locator('.game').getAttribute('data-instance'), orbitWorkers: await orbit.evaluate(() => __ownedWorkerObservations.map(({ url, terminateCalls }) => ({ url, terminateCalls }))), labWorkers: await lab.evaluate(() => __ownedWorkerObservations.map(({ url, terminateCalls }) => ({ url, terminateCalls }))) }; same(after, identity, 'native Worker creation/termination and instance identity retained');
          result.retained = { nativeDocuments: true, inputDrafts: true, workerIdentity: after }; result.status = result.parent.violations.length || result.lab.violations.length ? 'failed' : 'passed'; report.assertions += 4; row.layouts.push(result);
          if (name === 'chromium' && viewport.width === 375) { await lab.evaluate(() => scrollTo(0, 0)); await page.evaluate(() => scrollTo(0, 0)); const path = join(output, name + '-' + language + '-375.png'); await page.screenshot({ path, fullPage: true }); result.screenshot = { name: path.split('/').at(-1), sha256: hash(await readFile(path)) }; }
        }
      }
      same(row.pageErrors, [], 'no product page exceptions'); same(row.offOriginRequests, [], 'no external games or origins requested'); row.status = row.layouts.every(value => value.status === 'passed') ? 'passed' : 'failed';
    } catch (error) { row.status = 'failed'; row.error = String(error.stack || error); }
    finally { await browser?.close(); row.assertions = report.assertions - before; await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
  }
  same(await inventory(build.snapshot), build.files, 'immutable distribution unchanged'); same(hash(await readFile(fileURLToPath(import.meta.url))), sources['probe.mjs'], 'probe unchanged during run'); same(hash(await readFile(join(root, 'tests/local-runtime-support.mjs'))), sources['tests/local-runtime-support.mjs'], 'helper unchanged during run');
  report.status = report.engines.length === 3 && report.engines.every(value => value.status === 'passed') ? 'passed' : 'failed';
} finally { await host.stop(); report.finished = new Date().toISOString(); await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify({ status: report.status, assertions: report.assertions, engines: report.engines.map(({ engine, status, error, layouts }) => ({ engine, status, error, cases: layouts.length, failedCases: layouts.filter(value => value.status === 'failed').map(value => ({ language: value.language, viewport: value.viewport, parent: value.parent.violations, lab: value.lab.violations })) })), report: join(output, 'report.json') }, null, 2));
if (report.status !== 'passed') process.exitCode = 1;
