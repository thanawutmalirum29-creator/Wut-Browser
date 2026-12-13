/** Repeatable, local-only A/B run against one frozen build and one live Worker. */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { engines, frozenBuild, hash, staticOrigin } from './local-runtime-support.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(process.env.WUT_LOCAL_RESULTS || join(root, 'test-results/local-performance'));
await mkdir(output, { recursive: true });
const build = await frozenBuild(join(root, 'dist'), await mkdtemp(join(output, 'dist-')));
const app = await staticOrigin(build);
const report = {
  status: 'running', started: new Date().toISOString(), build: build.manifest.build,
  benchmarkSha256: hash(await readFile(fileURLToPath(import.meta.url))),
  browser: null, platform: process.platform, viewport: { width: 1280, height: 960 },
  scope: 'Wut Orbit Catch, one active Canvas2D board. No external game or physical device.',
  unsupported: { gpuTime: null, energy: null, thermal: null },
  observations: [], summary: {},
};

// CPU covers only the same set of Chromium processes at both boundaries.
// RSS is a process sum (shared memory may be counted twice), never per-game RAM.
async function sample(cdp) {
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
  const cpu = new Map(processInfo.map(p => [p.id, p.cpuTime]));
  const memory = await Promise.all([...cpu.keys()].map(async id => {
    if (process.platform !== 'linux') return NaN;
    try { return Number((await readFile('/proc/' + id + '/status', 'utf8')).match(/VmRSS:\s+(\d+)/)?.[1]); }
    catch { return NaN; }
  }));
  return { cpu, rssKiB: memory.every(Number.isFinite) ? memory.reduce((a, b) => a + b, 0) : null, now: performance.now() };
}
function delta(before, after) {
  if (before.size !== after.size) return null;
  const deltas = [...after].map(([id, time]) => time - before.get(id));
  return deltas.every(n => Number.isFinite(n) && n >= 0) ? 1000 * deltas.reduce((a, b) => a + b) : null;
}
const mean = values => values.every(Number.isFinite) ? values.reduce((a, b) => a + b) / values.length : null;
let browser;
try {
  browser = await engines.chromium.launch({ headless: true });
  report.browser = browser.version();
  const cdp = await browser.newBrowserCDPSession();
  const page = await browser.newPage({ viewport: report.viewport, locale: 'en-US' });
  const client = await page.context().newCDPSession(page);
  await client.send('Network.enable');
  let transferred = 0;
  client.on('Network.loadingFinished', event => { transferred += event.encodedDataLength; });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === app.origin ? route.continue() : route.abort());
  await page.addInitScript(() => {
    const draw = CanvasRenderingContext2D.prototype.fillRect;
    window.draws = [];
    window.inputs = [];
    CanvasRenderingContext2D.prototype.fillRect = function (...args) {
      const result = Reflect.apply(draw, this, args);
      if (this.canvas.closest('.game') && args[0] === 0 && args[1] === 0 &&
          args[2] === this.canvas.width && args[3] === this.canvas.height) {
        window.draws.push({ time: performance.now(), area: this.canvas.width * this.canvas.height });
      }
      return result;
    };
    // The page handles a trusted arrow on the canvas before it bubbles to the document.
    document.addEventListener('keydown', event => {
      if (event.isTrusted && event.target instanceof HTMLCanvasElement && event.key.startsWith('Arrow')) {
        window.inputs.push({ latency: performance.now() - event.timeStamp,
          position: parseFloat(document.querySelector('.pointer-cursor').style.left) });
      }
    });
  });
  await page.goto(app.origin + '/runtime/');
  await page.locator('#add-game').click();
  await page.waitForFunction(() => document.querySelector('.game .status')?.textContent.includes('65,536'));
  const canvas = page.locator('.game canvas');
  const identity = await page.locator('.game').getAttribute('data-instance');
  const box = await canvas.boundingBox();
  assert.ok(identity && box);
  // Alternate paired order to expose warm-up effects rather than picking the best sample.
  for (const first of ['original', 'ultra', 'original', 'ultra']) {
    for (const mode of [first, first === 'ultra' ? 'original' : 'ultra']) {
      const side = mode === 'ultra' ? 144 : 512;
      await page.selectOption('#performance', mode);
      await page.waitForFunction(side => document.querySelector('.game canvas').width === side, side);
      await canvas.focus();
      await page.waitForTimeout(1000);
      assert.deepEqual(await canvas.boundingBox(), box);
      assert.equal(await page.locator('.game').getAttribute('data-instance'), identity);
      await page.evaluate(() => { window.draws.length = window.inputs.length = 0; });
      const before = await sample(cdp), bytes = transferred, requests = app.requests.length;
      for (let i = 0; i < 20; i++) {
        await page.keyboard.press(i % 2 ? 'ArrowLeft' : 'ArrowRight');
        await page.waitForTimeout(Math.max(0, before.now + 200 * (i + 1) - performance.now()));
      }
      const after = await sample(cdp);
      const { draws, inputs } = await page.evaluate(() => ({ draws: window.draws, inputs: window.inputs }));
      assert.ok(draws.length > 1 && draws.every(d => d.area === side * side));
      assert.ok(inputs.length === 20 && inputs.every((entry, i) => Math.abs(entry.position - (i % 2 ? 50 : 53)) < 0.001));
      const elapsedMs = after.now - before.now;
      if (mode === 'ultra') assert.ok(draws.length <= Math.ceil(elapsedMs / 200) + 1);
      report.observations.push({
        mode, elapsedMs, cpuMs: delta(before.cpu, after.cpu), rssKiB: after.rssKiB,
        drawCalls: draws.length, pixels: draws.reduce((total, d) => total + d.area, 0),
        drawIntervalMs: (draws.at(-1).time - draws[0].time) / (draws.length - 1),
        inputs: inputs.length, inputLatencyMs: mean(inputs.map(entry => entry.latency)),
        encodedBytes: transferred - bytes, requests: app.requests.length - requests,
      });
    }
  }
  assert.deepEqual(pageErrors, []);
  for (const mode of ['original', 'ultra']) {
    const rows = report.observations.filter(row => row.mode === mode);
    report.summary[mode] = Object.fromEntries(Object.keys(rows[0]).filter(k => k !== 'mode')
      .map(key => [key, mean(rows.map(row => row[key]))]));
  }
  assert.ok(report.summary.ultra.drawCalls < report.summary.original.drawCalls);
  report.status = 'passed';
} finally {
  await browser?.close();
  await app.stop();
  await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, summary: report.summary, output }, null, 2));
}
