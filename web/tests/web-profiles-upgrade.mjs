import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { appReady, engines, frozenBuild, hash, inventory, shellReady, shellStatus, staticOrigin, wait } from './local-runtime-support.mjs';

const [engine, baselinePath] = process.argv.slice(2);
assert.ok(Object.hasOwn(engines, engine) && baselinePath, 'pass engine and built 0.2.1 distribution');
const output = resolve('test-results/cloud-' + engine);
await mkdir(output, { recursive: true });
const baseline = await frozenBuild(resolve(baselinePath), await mkdtemp(resolve(output, 'before-')));
const candidate = await frozenBuild(resolve('dist'), await mkdtemp(resolve(output, 'after-')));
// This is the exact prior profile-aware build, not a generated update ID.
assert.equal(baseline.manifest.build, '7f46fe7e1e852701d05fd17a');
assert.equal(hash(JSON.stringify(baseline.files)), '1e46bd8c62ba0991e7afaa15e0672b4ec589ceca42e214abb04a5a5f23268177');
assert.notEqual(candidate.manifest.build, baseline.manifest.build);
const report = { started: new Date().toISOString(), engine, status: 'failed',
  from: baseline.manifest.build, to: candidate.manifest.build, baseline: baseline.files, candidate: candidate.files };
const app = await staticOrigin(baseline);
let browser;
try {
  browser = await engines[engine].launch();
  report.version = browser.version();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const submit = page.locator('#dialog-form button[type=submit]');
  const selected = page.locator('.profile-tab[aria-selected=true]');
  const openSettings = () => page.locator('[data-nav=settings]').click();
  await page.goto(app.origin);
  await appReady(page, '0.2.1');
  await shellReady(page, report.from);
  // Wut deliberately does not claim an uncontrolled first visit. Reopen
  // the old launcher under its worker before offering the next build.
  await page.reload();
  await appReady(page, '0.2.1');
  assert.equal((await shellStatus(page, 'controller')).build, report.from);
  await page.waitForSelector('.card');
  await page.locator('#new-profile').click();
  await page.fill('#profile-name', 'Upgrade');
  await submit.click();
  await page.waitForSelector('.profile-tab:nth-child(2)[aria-selected=true]');
  const id = await selected.getAttribute('data-profile');
  assert.ok(id && id !== 'main');
  await page.locator('#add-site').click();
  await page.fill('#site-name', 'Upgrade bookmark');
  await page.fill('#site-url', app.origin + '/lab/');
  await submit.click();
  const bookmark = page.locator('.card').filter({ hasText: 'Upgrade bookmark' });
  await bookmark.waitFor();
  await openSettings();
  await page.selectOption('#language', 'th');
  await page.waitForFunction(() => document.documentElement.lang === 'th');
  const oldDocument = await page.evaluateHandle(() => document);
  app.setBuild(candidate);
  await page.locator('#check-update').click();
  await wait(async () => (await shellStatus(page, 'waiting'))?.build === report.to, 'profile update waiting');
  const update = page.locator('#update-banner [data-update]');
  await update.click();
  await page.locator('[data-cancel]').click();
  assert.equal(await page.evaluate(doc => document === doc, oldDocument), true);
  assert.equal((await shellStatus(page, 'waiting')).build, report.to);
  assert.equal(await selected.getAttribute('data-profile'), id);
  await update.click();
  await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), submit.click()]);
  await appReady(page, '0.4.9');
  await shellReady(page, report.to);
  const verifyProfiles = async () => {
    await page.locator('[data-nav=home]').click();
    await bookmark.waitFor();
    assert.equal(await selected.getAttribute('data-profile'), id);
    assert.equal(await selected.getAttribute('title'), 'Upgrade');
    assert.equal(await page.locator('html').getAttribute('lang'), 'th');
    assert.equal(await page.inputValue('#cloud-host'), '');
    assert.equal(await page.locator('#cloud-launch').getAttribute('href'), null);
    await page.locator('.profile-tab').first().click();
    await page.waitForSelector('.card');
    assert.equal(await selected.getAttribute('data-profile'), 'main');
    assert.equal(await bookmark.count(), 0);
    await page.locator('.profile-tab').nth(1).click();
    await bookmark.waitFor();
  };
  await verifyProfiles();
  await app.stop();
  assert.equal(app.listening, false);
  const offline = await page.reload();
  assert.equal(offline.status(), 200);
  await appReady(page, '0.4.9');
  assert.equal((await shellStatus(page, 'controller')).build, report.to);
  await verifyProfiles();
  assert.deepEqual(errors, []);
  for (const build of [baseline, candidate]) assert.deepEqual(await inventory(build.snapshot), build.files);
  report.status = 'passed';
  console.log(engine, 'manual profile upgrade, cancel, isolation and offline reload passed');
} finally {
  report.finished = new Date().toISOString();
  await writeFile(resolve(output, 'profiles-upgrade.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  await app.stop();
}
