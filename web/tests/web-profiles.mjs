import { appLayout } from './helpers/app-layout.mjs';
import { webTools } from './helpers/web-tools.mjs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { engines, frozenBuild, staticOrigin } from './local-runtime-support.mjs';

const name = process.argv[2];
assert.ok(Object.keys(engines).includes(name));
const output = resolve('test-results/cloud-' + name);
await mkdir(output, { recursive: true });
const build = await frozenBuild(resolve('dist'), await mkdtemp(resolve(output, 'profiles-')));
const app = await staticOrigin(build);
const browser = await engines[name].launch({ executablePath: process.env['WUT_TEST_' + name.toUpperCase() + '_EXECUTABLE'] });
const report = { started: new Date().toISOString(), shell: build.manifest.build, engine: name,
  version: browser.version(), layouts: [], status: 'failed' };
try {
  await appLayout(browser, name, app.origin, output);
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true,
    isMobile: name !== 'firefox', serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(app.origin);
  await webTools(page);
  const nav = view => page.locator('[data-nav="' + view + '"]').tap();
  const first = page.locator('.profile-tab').first();
  const second = page.locator('.profile-tab').nth(1);
  const submit = page.locator('#dialog-form button[type=submit]');
  await page.waitForSelector('.card');
  for (const language of ['en', 'th']) {
    await nav('settings');
    await page.selectOption('#language', language);
    await page.waitForFunction(lang => document.documentElement.lang === lang, language);
    await nav('home');
    for (const [width, height] of [[320, 568], [375, 667], [812, 375], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height]);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      });
      const fits = await page.evaluate(() => {
        const main = document.getElementById('main');
        const controls = ['#new-profile', '#compute-source', '#home-play', '#home-screens', '#home-layouts',
          '#room-ball', '#address', '#address-form button[type=submit]', '#open-owned-runtime', '#cloud-play > summary', '[data-launch]'];
        return document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight
          && main.scrollHeight <= main.clientHeight + 1 && controls.every(selector => {
            const el = document.querySelector(selector), r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight &&
              el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
          });
      });
      if (!fits) {
        await page.screenshot({ path: resolve(output, 'layout-failure.png') });
        console.log(await page.evaluate(() => ['html', '#main', '#new-profile', '#address', '#open-owned-runtime', '#cloud-play > summary', '[data-launch]'].map(sel => {
          const el = document.querySelector(sel), r = el.getBoundingClientRect();
          return [sel, r.x, r.y, r.width, r.height, el.scrollHeight - el.clientHeight,
            document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.tagName];
        })));
      }
      assert.ok(fits, 'one-screen home ' + language + ' ' + width);
      report.layouts.push([language, width, height]);
    }
  }
  await page.locator('#cloud-play > summary').tap();
  await page.locator('#show-legacy').tap();
  await page.fill('#cloud-host', 'https://one.example.org');
  await page.locator('#cloud-play > summary').tap();
  await page.locator('#new-profile').tap();
  await page.fill('#profile-name', 'Second');
  await submit.tap();
  await page.waitForSelector('.profile-tab:nth-child(2)[aria-selected=true]');
  await page.waitForSelector('#add-site:enabled');
  assert.equal(await page.inputValue('#cloud-host'), '');
  await page.locator('#edit-profile').tap();
  await page.fill('#profile-name', 'Blue');
  await submit.tap();
  assert.equal(await second.getAttribute('title'), 'Blue');
  await page.locator('#add-site').tap();
  await page.fill('#site-name', 'Profile marker');
  await page.fill('#site-url', app.origin + '/lab/');
  await submit.tap();
  await page.waitForSelector('.card:nth-child(2)');
  await page.screenshot({ path: resolve(output, 'profiles.png') });
  await first.tap();
  assert.equal(await page.locator('.card').count(), 1);
  assert.equal(await page.inputValue('#cloud-host'), 'https://one.example.org');
  await nav('workspace');
  await page.locator('#open-playground').tap();
  const frames = page.locator('#panes iframe');
  const original = await (await frames.first().elementHandle()).contentFrame();
  await original.waitForSelector('#document');
  const token = await original.evaluateHandle(() => document);
  for (let n = 1; n < 4; n++) await page.locator('#open-playground').tap();
  assert.equal(await frames.count(), 4);
  assert.equal(await frames.first().isVisible(), false);
  const switchFromGame = async profile => {
    await page.locator('#open-menu').tap();
    await page.locator('[data-menu=profiles]').tap();
    await profile.tap();
    await nav('workspace');
  };
  await switchFromGame(second);
  assert.equal(await page.locator('#panes iframe:visible').count(), 0);
  await page.locator('#open-playground').tap();
  assert.equal(await frames.count(), 5);
  await switchFromGame(first);
  await page.locator('#pane-tabs button').nth(1).tap();
  assert.equal(await page.locator('#panes iframe:visible').count(), 1);
  await original.waitForSelector('#document');
  assert.equal(await original.evaluate(doc => doc === document, token), true);
  await page.locator('#pane-tabs button').first().tap();
  assert.equal(await page.locator('#panes iframe:visible').count(), 4);
  await switchFromGame(second);
  await nav('home');
  await page.reload();
  await page.waitForSelector('.card:nth-child(2)');
  assert.equal(await second.getAttribute('aria-selected'), 'true');
  assert.equal(await second.getAttribute('title'), 'Blue');
  assert.equal(await page.inputValue('#cloud-host'), '');
  await first.tap();
  await page.waitForSelector('.card');
  assert.equal(await page.locator('.card').count(), 1);
  assert.deepEqual(errors, []);
  report.status = 'passed';
  console.log(name, 'profiles, 5 retained tabs and', report.layouts.length, 'one-screen home layouts passed');
} finally {
  report.finished = new Date().toISOString();
  await writeFile(resolve(output, 'profiles.json'), JSON.stringify(report, null, 2));
  await browser.close();
  await app.stop();
}
