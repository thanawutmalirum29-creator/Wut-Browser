import { webTools } from './helpers/web-tools.mjs';
// Keep eight real frames alive while changing the layout, opening Android-style
// sheets and switching modes. This checks the shell, not public streaming capacity.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { engines, frozenBuild, staticOrigin, selectEngines } from './local-runtime-support.mjs';

const dir = resolve('test-results/direct-ui');
await mkdir(dir, { recursive: true });
const build = await frozenBuild(resolve('dist'), await mkdtemp(resolve(dir, 'shell-')));
const server = await staticOrigin(build);
try {
  for (const name of selectEngines(process.argv[2])) {
    const browser = await engines[name].launch({
      executablePath: process.env['WUT_TEST_' + name.toUpperCase() + '_EXECUTABLE'],
      chromiumSandbox: name === 'chromium'
    });
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true,
        isMobile: name !== 'firefox', serviceWorkers: 'block' });
      const faults = [];
      page.on('pageerror', error => faults.push(error.message));
      page.setDefaultTimeout(10000);
      const tap = selector => page.locator(selector).tap();
      await page.goto(server.origin);
      await webTools(page);
      await page.waitForSelector('.card');
      await tap('[data-nav=settings]');
      await page.selectOption('#language', 'th');
      await page.waitForFunction(() => document.documentElement.lang === 'th');
      await tap('[data-nav=home]');
      assert.equal(await page.locator('#scan-now').isVisible(), true);
      await tap('#cloud-play > summary');
      assert.equal(await page.locator('#direct-code').isVisible(), false);
      await tap('#manual-pair > summary');
      await page.fill('#direct-code', 'WUT1.invalid-test-only');
      await tap('#direct-connect');
      await page.waitForSelector('#direct-report li[data-state=FAIL]');
      assert.equal(await page.inputValue('#direct-code'), '');
      assert.doesNotMatch(await page.innerText('#report-body'), /WUT1\.|invalid-test-only|Bearer |Authorization|[a-f0-9]{64}/i);
      await tap('#direct-retry');
      await page.waitForSelector('#direct-report li[data-state=FAIL]');
      await tap('#close-cloud');
      await tap('[data-nav=workspace]');
      for (let i = 0; i < 8; i++) await tap('#open-playground');
      await page.waitForFunction(() => [...document.querySelectorAll("#panes iframe")].filter(f => f.contentDocument?.getElementById("document")?.textContent).length === 8);
      const frames = page.frames().filter(f => f.url().includes('/lab/'));
      assert.equal(frames.length, 8);
      const ids = () => Promise.all(frames.map(frame => frame.innerText('#document')));
      const before = await ids();
      assert.equal(new Set(before).size, 8);
      const rect = () => page.locator('.pane:visible iframe').first().boundingBox();
      const choose = async n => {
        await tap('#pick-layout');
        await tap('[data-count="' + n + '"]');
        assert.equal(await page.locator('.pane:visible').count(), n || 8);
      };
      await choose(1);
      const full = await rect();
      await tap('#open-menu');
      assert.deepEqual(await rect(), full);
      await tap('[data-menu=cloud]');
      assert.deepEqual(await rect(), full);
      await tap('#close-cloud');
      assert.deepEqual(await rect(), full);
      await tap('#open-menu');
      await tap('[data-menu=gaming]');
      assert.ok((await rect()).height > full.height);
      await tap('#exit-game');
      for (const [width, height] of [[390,844], [844,390], [1024,768], [1366,900]]) {
        await page.setViewportSize({ width, height });
        for (const n of [2,4,6,8]) {
          await choose(n);
          const box = await rect();
          assert.ok(box.width > 60 && box.height > 50);
          assert.ok(await page.evaluate(() => {
            const main = document.querySelector('#main');
            return main.scrollHeight <= main.clientHeight + 1 && document.documentElement.scrollWidth <= innerWidth;
          }));
        }
      }
      await choose(2);
      const left = await rect();
      await tap('#pick-layout');
      await tap('#swap');
      assert.ok((await rect()).x > left.x);
      await tap('#pick-layout');
      await page.locator('#pane-size').evaluate(el => {
        el.value = '35';
        el.dispatchEvent(new Event('input'));
      });
      await tap('#split-sheet form button');
      assert.ok((await rect()).width > left.width);
      await choose(0);
      assert.deepEqual(await ids(), before);
      assert.deepEqual(faults, []);
      console.log(name, 'Direct UI, 8 retained documents, 4 viewports, resize, swap, focus and gaming passed');
    } finally { await browser.close(); }
  }
} finally { await server.stop(); }
