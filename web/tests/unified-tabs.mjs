import { webTools } from './helpers/web-tools.mjs';
// Real Web launcher and receiver with a deliberately unavailable gateway.
// Actual remote browser and transport checks run in the public host integration tests.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { frozenBuild, staticOrigin, shellReady } from './local-runtime-support.mjs';

const output = resolve('test-results/cloud-chromium');
await mkdir(output, { recursive: true });
const build = await frozenBuild(resolve('dist'), await mkdtemp(resolve(output, 'unified-')));
const app = await staticOrigin(build);
const browser = await chromium.launch({ executablePath: process.env.WUT_TEST_CHROMIUM_EXECUTABLE });
const report = { status: 'failed', browser: browser.version(), shell: build.manifest.build,
  scope: 'Web tab routing, bounded local embeds and offline Cloud receiver. No online host claim.' };
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 768 } });
  const page = await context.newPage();
  const errors = [];
  context.on('weberror', error => errors.push(error.error().message));
  page.setDefaultTimeout(15000);
  const fixture = 'https://wut-owned.example.test/';
  await context.addCookies([{ name: 'outside', value: 'keep-private', url: fixture }]);
  const cookies = [];
  await context.route('https://wut-owned.example.test/**', async route => {
    cookies.push(await route.request().headerValue('cookie'));
    await route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Local fixture</p>' });
  });
  await page.goto(app.origin);
  await shellReady(page, build.manifest.build);
  await page.reload();
  await webTools(page, true);
  await page.waitForSelector('[data-launch]');
  await page.waitForFunction(() => document.getElementById('cloud-mode').textContent === 'Add a Cloud Host with a connection code');
  assert.equal(await page.locator('#compute-source option[data-device]').count(), 0);
  await page.click('#cloud-play > summary');
  assert.equal(await page.locator('#cloud-host').isVisible(), false);
  await page.click('#use-auto');
  assert.equal(await page.inputValue('#compute-source'), 'auto');
  await page.click('#address');
  assert.equal(await page.getAttribute('#address', 'inputmode'), 'none');
  const deck = page.locator('wut-keyboard');
  await deck.getByRole('button', { name: 'w', exact: true }).click();
  assert.equal(await page.inputValue('#address'), 'w');
  await deck.getByRole('button', { name: 'Hide', exact: true }).click();
  const open = async target => {
    await page.selectOption('#compute-source', target);
    await page.fill('#address', fixture);
    await page.click('#address-form button[type=submit]');
    await page.waitForSelector('[data-view=workspace]');
  };
  await open('local');
  const frame = page.frameLocator('.pane[data-kind=embed] iframe');
  await frame.locator('p').waitFor();
  const original = await frame.locator('p').evaluateHandle(el => el.ownerDocument);
  assert.equal(await frame.locator('p').evaluate(() => {
    try { localStorage.setItem('shared', 'unexpected'); return false; }
    catch (error) { return error.name === 'SecurityError'; }
  }), true, 'opaque web-only embed denies origin storage');
  assert.deepEqual(cookies, [null], 'ambient browser credentials were excluded from local embed');
  const ball = page.locator('#tab-ball');
  await page.click('#floating-screen');
  await ball.click();
  assert.equal(await ball.textContent(), '1');
  assert.ok(await frame.locator('p').evaluate((el, doc) => doc === el.ownerDocument, original));
  await page.evaluate(() => document.exitFullscreen());
  await page.click('#new-tab');
  await open('auto');
  const receiver = page.frameLocator('.pane[data-kind=cloud] iframe');
  await receiver.locator('#status').waitFor();
  await receiver.locator('#reason', { hasText: 'Add a Cloud Host with a connection code' }).waitFor();
  assert.equal(await receiver.locator('#status').textContent(), 'Offline');
  assert.ok(!app.requests.some(request => request.path.startsWith('/v1/')), 'an unconfigured shell never probes unrelated routes');
  const ids = await page.locator('.pane').evaluateAll(panes => panes.map(pane => pane.dataset.tabId));
  assert.equal(new Set(ids).size, 2);
  assert.equal(await page.locator('.pane:visible').count(), 2);
  assert.equal(context.pages().length, 1);
  await page.click('#floating-screen');
  await ball.waitFor();
  const start = await ball.boundingBox();
  await page.mouse.move(start.x + 20, start.y + 20);
  await page.mouse.down();
  await page.mouse.move(650, 500, { steps: 10 });
  await page.mouse.up();
  assert.equal(await ball.textContent(), '1', 'drag does not select a pane');
  assert.ok((await ball.boundingBox()).x > 550);
  await ball.click();
  assert.equal(await ball.textContent(), '2');
  assert.equal(await page.locator('.pane:visible').getAttribute('data-kind'), 'cloud');
  const sizes = await context.newCDPSession(page);
  await sizes.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: false, deviceScaleFactor: 1 });
  await page.waitForFunction(() => innerWidth === 390 && document.getElementById('tab-ball').getBoundingClientRect().right <= innerWidth);
  await ball.click();
  assert.equal(await ball.textContent(), '1');
  assert.ok(await frame.locator('p').evaluate((el, doc) => doc === el.ownerDocument, original));
  assert.deepEqual(cookies, [null], 'switching back neither reloads nor navigates');
  await page.evaluate(() => document.exitFullscreen());
  await sizes.send('Emulation.clearDeviceMetricsOverride');
  await sizes.detach();
  await page.waitForSelector('body:not(.floating-tabs)');
  await page.setViewportSize({ width: 1280, height: 768 });
  await page.locator('#pane-tabs button').nth(1).click();
  assert.equal(await page.locator('.pane:visible').count(), 1);
  await page.locator('#pane-tabs button').nth(2).click();
  assert.equal(await page.inputValue('#address'), fixture);
  await page.locator('#pane-tabs button').first().click();
  assert.ok(await frame.locator('p').evaluate((el, doc) => doc === el.ownerDocument, original));
  await page.click('#new-tab');
  await open('auto');
  await page.locator('#pane-tabs button').first().click();
  const cloudIds = await page.locator('.pane[data-kind=cloud]').evaluateAll(panes => panes.map(pane => pane.dataset.tabId));
  assert.equal(new Set(cloudIds).size, 2);
  for (const [width, height] of [[320, 568], [390, 844], [812, 375], [889, 1098], [1280, 768]]) {
    await page.setViewportSize({ width, height });
    await page.locator('#pane-tabs button').nth(2).click();
    const surface = await page.locator('.pane[data-kind=cloud] iframe:visible').boundingBox();
    const pane = await page.locator('.pane[data-kind=cloud]:visible').boundingBox();
    assert.ok(surface.height >= pane.height - 3, 'a focused game uses the full pane');
    assert.ok(surface.width > 200 && surface.height > 80, 'visible game viewport ' + JSON.stringify(surface));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: resolve(output, 'unified-' + width + '.png') });
    const visible = page.frameLocator('.pane[data-kind=cloud]:visible iframe');
    const tools = page.locator('.pane[data-kind=cloud]:visible .pane-head');
    assert.equal(await visible.locator('nav').isVisible(), false);
    const signal = tools.locator('[data-connection]');
    for (const selector of ['[data-connection]', '[data-keys]', '[data-close-pane]']) {
      const b = await tools.locator(selector).boundingBox();
      assert.ok((b.y >= surface.y + surface.height - 1 || b.y + b.height <= surface.y + 1) && b.x >= 0 && b.x + b.width <= width, 'controls outside the game');
    }
    await signal.click();
    const panel = page.locator('#picture-quality[open]');
    assert.ok(await panel.isVisible(), 'the full shell owns the quality dialog');
    assert.equal(await panel.locator('[data-height]').count(), 0, 'no claims for an offline host');
    await panel.locator('button').filter({hasText:/Connection details|รายละเอียดการเชื่อมต่อ/}).click();
    assert.ok(await visible.locator('#details').isVisible());
    assert.deepEqual(await page.locator('.pane[data-kind=cloud] iframe:visible').boundingBox(), surface);
    await visible.locator('#close-details').click();
    assert.equal(await signal.getAttribute('aria-expanded'), 'false');
    await tools.locator('[data-keys]').click();
    const keyboard = visible.locator('wut-keyboard');
    await keyboard.getByRole('button', { name: 'Language' }).click();
    const bounds = await keyboard.boundingBox();
    assert.ok(bounds.y >= surface.y - 1 && bounds.y + bounds.height <= surface.y + surface.height + 1,
      'Thai and English receivers fit the focused pane');
    await keyboard.getByRole('button', { name: 'Hide', exact: true }).click();
  }
  await page.click('#open-menu');
  await page.click('[data-menu=gaming]');
  const full = await page.locator('.pane[data-kind=cloud] iframe:visible').boundingBox();
  const exit = await page.locator('#exit-game').boundingBox();
  assert.ok(full.height >= 730 && exit.y >= full.y + full.height - 1, 'exit control stays below the picture');
  await page.click('#exit-game');
  await page.locator('.pane[data-kind=cloud]:visible [data-close-pane]').click();
  await page.click('#dialog-form button[type=submit]');
  assert.equal(await page.locator('.pane[data-kind=cloud]').count(), 1);
  assert.equal(await page.locator('.pane[data-kind=cloud]').getAttribute('data-tab-id'), cloudIds[1]);
  await page.reload();
  await page.click('[data-nav=workspace]');
  await page.waitForSelector('.pane[data-kind=cloud] iframe');
  assert.equal(await page.locator('.pane[data-kind=cloud]').getAttribute('data-tab-id'), cloudIds[1]);
  assert.equal(await page.locator('.pane').count(), 1);
  const numbers = () => page.locator('.pane').evaluateAll(rows => rows.map(row => row.dataset.sessionNumber));
  assert.deepEqual(await numbers(), ['3'], 'surviving tab keeps its number after reload');
  await page.click('#new-tab');
  await open('auto');
  assert.deepEqual(await numbers(), ['3', '1']);
  const reopened = await page.locator('.pane').last().getAttribute('data-tab-id');
  assert.ok(![...ids, ...cloudIds].includes(reopened), 'only the number is recycled');
  assert.equal(await page.locator('.pane').first().getAttribute('data-tab-id'), cloudIds[1]);
  assert.deepEqual(errors, []);
  report.status = 'passed';
  console.log('Web local sandbox, mixed tabs, isolated close and Cloud receiver restoration passed');
} finally {
  await writeFile(resolve(output, 'unified.json'), JSON.stringify(report, null, 2));
  await browser.close();
  await app.stop();
}
