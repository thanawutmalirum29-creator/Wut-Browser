import { webTools } from './helpers/web-tools.mjs';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { engines, frozenBuild, staticOrigin } from './local-runtime-support.mjs';
import { config, createHost } from '../../cloud/server.mjs';
import { launchGame } from '../../cloud/host.mjs';

const name = process.argv[2];
assert.ok(Object.keys(engines).includes(name), 'specify chromium, webkit or firefox');
const stream = process.argv.includes('--stream');
const output = resolve('test-results/cloud-' + name);
await mkdir(output, { recursive: true });
const candidate = await frozenBuild(resolve('dist'), await mkdtemp(resolve(output, 'dist-')));
const report = { started: new Date().toISOString(), engine: name, shell: candidate.manifest.build,
  scope: 'Desktop engines with touch and responsive layouts. HTTPS fixture routed to the real local Wut host. No physical iOS or WAN claim.',
  viewports: [], stream, status: 'failed' };
const key = randomBytes(32).toString('hex');
const origin = 'https://play.example.test:8443';
const { WUT_CHROMIUM, WUT_TURN, WUT_TURN_SECRET, WUT_RELAY_ONLY } = process.env;
const options = config({ WUT_CHROMIUM, WUT_TURN, WUT_TURN_SECRET, WUT_RELAY_ONLY, WUT_ORIGIN: origin, WUT_KEYS: key });
options.sandbox = process.env.WUT_TEST_NO_SANDBOX !== '1';
const attempts = [];
const host = createHost(options, async args => {
  attempts.push({ id: args.game.id, audio: args.audio, offeredAudio: /^m=audio /m.test(args.offer.sdp) });
  return launchGame(args);
});
const app = await staticOrigin(candidate);
let browser;
try {
  host.server.listen(0, '127.0.0.1');
  await once(host.server, 'listening');
  browser = await engines[name].launch();
  report.version = browser.version();
  const context = await browser.newContext({
    hasTouch: true, isMobile: name !== 'firefox', locale: 'th-TH',
    viewport: { width: 390, height: 844 }, serviceWorkers: 'block'
  });
  const page = await context.newPage();
  const errors = [], unexpected = [], navigations = [];
  context.on('weberror', event => errors.push(event.error().message));
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === app.origin) return route.continue();
    if (url.origin !== origin) {
      unexpected.push(url.origin);
      return route.abort();
    }
    if (request.isNavigationRequest()) navigations.push([url.href, request.headers().referer ?? null]);
    const response = await route.fetch({
      url: 'http://127.0.0.1:' + host.server.address().port + url.pathname + url.search,
      headers: { ...request.headers(), host: url.host }, maxRedirects: 0
    });
    await route.fulfill({ response });
  });
  await page.goto(app.origin);
  await webTools(page, true);
  await page.waitForSelector('#language:enabled', { state: 'attached' });
  const input = page.locator('#cloud-host'), link = page.locator('#cloud-launch');
  await page.locator('#cloud-play > summary').tap();
  assert.equal(await input.isVisible(), false, 'manual credentials flow stays out of automatic discovery');
  await page.locator('#show-legacy').tap();
  for (const bad of ['http://host.test/', 'javascript:alert(1)', 'https://name:pass@host.test',
    'https://host.test/play/..', 'https://host.test/?key=private', 'https://host.test/#x',
    'https://@host.test', 'https://host.test\\path', 'https://host.test:65536', 'https://wut-cloud.invalid']) {
    await input.fill(bad);
    assert.equal(await link.getAttribute('href'), null);
    assert.equal(await page.locator('#cloud-error').isVisible(), true);
  }
  await input.fill('  HTTPS://PLAY.example.test:8443/  ');
  assert.equal(await link.getAttribute('href'), origin + '/');
  assert.equal(await page.locator('#cloud-target').innerText(), origin);
  assert.equal(await page.locator('#cloud-error').isVisible(), false);
  for (const lang of ['en', 'th']) {
    await page.locator('#close-cloud').click();
    await page.locator('[data-nav=settings]').click();
    await page.selectOption('#language', lang);
    await page.waitForFunction(lang => document.documentElement.lang === lang, lang);
    await page.locator('[data-nav=home]').click();
    await page.locator('#cloud-play > summary').tap();
    assert.equal(await page.locator('#cloud-play strong').innerText(), lang === 'th' ? 'เล่นบนคลาวด์' : 'Cloud Play');
    for (const [width, height] of [[320, 568], [375, 667], [812, 375], [844, 390], [768, 1024], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await link.scrollIntoViewIfNeeded();
      const fits = await page.evaluate(() => {
        const rect = document.getElementById('cloud-launch').getBoundingClientRect();
        return document.documentElement.scrollWidth <= innerWidth && rect.height >= 44 &&
          rect.left >= 0 && rect.right <= innerWidth && rect.width >= 44;
      });
      assert.ok(fits, lang + ' ' + width + ' x ' + height);
      report.viewports.push([lang, width, height]);
    }
    await input.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: resolve(output, lang + '.png') });
  }
  assert.deepEqual(navigations, []);
  const savedHost = () => page.evaluate(() => localStorage.getItem('wut.launcher.cloud.v1.main'));
  assert.equal(await savedHost(), null, 'typing a URL does not save it');
  await link.evaluate(el => { el.href += '?unwanted'; });
  await link.tap();
  assert.equal(await savedHost(), null, 'a modified launch URL is rejected');
  assert.equal(await link.getAttribute('href'), origin + '/');
  assert.deepEqual(navigations, []);
  console.log(name, 'launcher ready', report.viewports.length);
  const opened = context.waitForEvent('page');
  await link.tap();
  const player = await opened;
  await player.waitForSelector('#key');
  assert.deepEqual(navigations, [[origin + '/', null]]);
  assert.equal(await player.evaluate(() => !window.opener && !document.referrer), true);
  assert.equal(await player.isVisible('#host'), false);
  assert.equal(await player.inputValue('#key'), '');
  await player.fill('#key', key);
  await player.locator('#login .primary').tap();
  await player.waitForFunction(() => !document.getElementById('catalog').hidden ||
    (!document.getElementById('key').disabled && document.getElementById('status').textContent));
  assert.equal(await player.locator('#status').innerText(), '');
  assert.equal(await player.inputValue('#key'), '');
  assert.deepEqual(await player.locator('#games button').allTextContents(), ['Orbit Catch']);
  assert.equal(await player.isChecked('#withAudio'), false);
  console.log(name, 'authenticated, owner catalog, video-only default');
  if (stream) {
    await player.locator('#games button').tap();
    await player.waitForFunction(() => !document.getElementById('play').hidden ||
      (!document.querySelector('#games button').disabled && document.getElementById('status').textContent),
    null, { timeout: 66000 });
    assert.equal(await player.locator('#status').textContent(), '');
    assert.deepEqual(attempts, [{ id: 'orbit-catch', audio: false, offeredAudio: false }]);
    const video = player.locator('video');
    const decoded = await video.evaluate(v => [v.videoWidth, v.videoHeight, v.playsInline, v.muted,
      v.srcObject.getAudioTracks().length, v.srcObject.getVideoTracks().length]);
    assert.deepEqual(decoded, [1280, 720, true, true, 0, 1]);
    await video.tap();
    await player.waitForFunction(() => /ACK \d+ ms/.test(document.getElementById('stats').textContent));
    report.media = { decoded, stats: await player.locator('#stats').innerText() };
    await player.screenshot({ path: resolve(output, 'stream.png') });
    await player.locator('#stop').tap();
    assert.equal(await video.count(), 0);
  }
  if (stream || process.argv.includes('--snapshot')) {
    await player.selectOption('#transport', 'snapshot');
    await player.locator('#games button').tap();
    await player.waitForFunction(() => document.querySelector('.tile canvas')?.width === 640,
      null, { timeout: 45000 });
    const canvas = player.locator('.tile canvas');
    const geometry = () => canvas.evaluate(el => [el.width, el.height, el.clientWidth, el.clientHeight]);
    const before = await geometry();
    assert.deepEqual(before.slice(0, 2), [640, 360]);
    await player.locator('#keyboard').tap();
    const deck = player.locator('wut-keyboard');
    await deck.getByRole('button', { name: 'ArrowLeft', exact: true }).tap();
    await player.waitForFunction(() => /ACK \d+ ms/.test(document.getElementById('stats').textContent));
    assert.deepEqual(await geometry(), before, 'keyboard leaves the game canvas at the same size');
    await deck.getByRole('button', { name: 'Hide', exact: true }).tap();
    report.snapshot = { decoded: before.slice(0, 2), keyboardAck: true, canvasStable: true };
    await player.locator('#stop').tap();
    assert.equal(await canvas.count(), 0);
    console.log(name, 'snapshot and keyboard', report.snapshot);
  }
  assert.equal(await player.evaluate(() => localStorage.length), 0);
  assert.equal(await page.evaluate(() => location.pathname + location.search + location.hash), '/');
  assert.equal(await savedHost(), origin);
  await page.bringToFront();
  await page.reload();
  await page.waitForSelector('.card');
  assert.equal(await input.inputValue(), origin);
  assert.equal(await link.getAttribute('href'), origin + '/');
  await page.locator('#new-profile').tap();
  await page.fill('#profile-name', 'Other');
  await page.locator('#dialog-form button[type=submit]').tap();
  await page.waitForSelector('.profile-tab:nth-child(2)[aria-selected=true]');
  assert.equal(await input.inputValue(), '', 'no address leak to other profiles');
  assert.equal(await link.getAttribute('href'), null);
  assert.equal(await page.locator('#cloud-reuse').textContent(), '');
  await page.locator('.profile-tab').first().tap();
  if (!await page.locator('#show-legacy').isVisible()) await page.locator('#cloud-play > summary').tap();
  if (!await input.isVisible()) await page.locator('#show-legacy').tap();
  assert.equal(await input.inputValue(), origin);
  await input.fill(origin + '/?credential');
  assert.equal(await link.getAttribute('href'), null);
  assert.equal(await savedHost(), origin);
  await page.locator('#cloud-reuse').tap();
  assert.equal(await input.inputValue(), origin);
  await page.locator('#cloud-forget').tap();
  assert.equal(await savedHost(), null);
  assert.equal(await link.getAttribute('href'), null);
  await page.reload();
  await page.waitForSelector('.card');
  assert.equal(await input.inputValue(), '', 'forget survives reload');
  assert.deepEqual(navigations, [[origin + '/', null]], 'switch, restore and forget never connect');
  report.profileOrigin = 'canonical launch, reload, profile switch, restore and forget passed';
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  report.status = 'passed';
  console.log(name, report.status, report.media ?? 'launcher and catalog');
} finally {
  report.finished = new Date().toISOString();
  await writeFile(resolve(output, 'result.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  host.shutdown();
  await app.stop();
}
