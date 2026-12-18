import { webTools } from './helpers/web-tools.mjs';
// Run from web/ with one or more immutable dist directories. All rendering
// and input target an owned page. The harness has no public game dependency.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { engines, frozenBuild, shellReady, staticOrigin } from './local-runtime-support.mjs';

const out = resolve('test-results/overlay');
await mkdir(out, {recursive:true});
const builds = process.argv.slice(2);
for (const source of builds.length ? builds : ['dist']) {
  const build = await frozenBuild(resolve(source), await mkdtemp(resolve(out, 'shell-')));
  const app = await staticOrigin(build);
  const browser = await engines.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale:'en-US' });
    const main = await browser.newBrowserCDPSession();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    let bytes = 0;
    cdp.on('Network.loadingFinished', item => { bytes += item.encodedDataLength; });
    await page.goto(app.origin);
    await shellReady(page, build.manifest.build);
    await webTools(page);
    const floating = await page.locator('#floating-screen').count() > 0;
    await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 960; canvas.height = 540;
      Object.assign(canvas.style, { position:'fixed', top:'36px', left:'90px', zIndex:'20' });
      const input = document.createElement('input');
      input.id = 'bottom-test';
      Object.assign(input.style, { position:'fixed', bottom:'0', left:'60px', zIndex:'21' });
      document.body.append(canvas, input);
      const ctx = canvas.getContext('2d');
      const sample = window.sample = { frames:0, keys:[], size:() => [innerWidth,innerHeight,visualViewport.height,
        canvas.width,canvas.height,canvas.clientWidth,canvas.clientHeight,canvas.offsetTop,input.offsetTop] };
      let down;
      document.addEventListener('pointerdown', e => { down = e.timeStamp; }, true);
      input.oninput = () => sample.keys.push(performance.now() - down);
      function draw() {
        ctx.fillStyle = '#302a5c';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#78e2cd';
        for (let i = 0; i < 160; i++) ctx.fillRect((i * 59 + sample.frames) % 944, (i * 17) % 524, 16, 16);
        sample.frames++;
        requestAnimationFrame(draw);
      }
      draw();
    });
    async function resources() {
      const {processInfo} = await main.send('SystemInfo.getProcessInfo');
      const rss = await Promise.all(processInfo.map(async p => {
        try { return Number((await readFile('/proc/' + p.id + '/status','utf8')).match(/VmRSS:\s+(\d+)/)[1]); }
        catch { return null; }
      }));
      return { at: performance.now(), cpu: processInfo.reduce((sum,p) => sum + p.cpuTime, 0),
        rssKiB: rss.every(Number.isFinite) ? rss.reduce((a,b) => a+b,0) : null };
    }
    const report = { build:build.manifest.build, browser:browser.version(), gpuUtilization:null,
      notes:'Three 3-second samples per state. Browser tree CPU time, summed Linux process RSS including shared pages, page network bytes. Synthetic local canvas. No physical GPU or energy telemetry.',
      viewport:await page.evaluate(() => sample.size()), keyboardEdge:'', samples:[] };
    const keyboard = page.locator('wut-keyboard');
    const key = label => keyboard.getByRole('button', { name:label, exact:true });
    await page.waitForTimeout(1000);
    async function measure(mode) {
      const typing = mode === 'typing';
      if (mode === 'keyboard' || typing) {
        await page.click('#bottom-test');
        await key('w').waitFor();
        report.keyboardEdge = await keyboard.evaluate(el => Math.abs(innerHeight - el.getBoundingClientRect().bottom) < 1 ? 'bottom' : 'other');
      }
      await page.waitForTimeout(350);
      await page.evaluate(() => { sample.frames = 0; sample.keys = []; });
      const start = await resources();
      bytes = 0;
      if (typing) {
        const rect = await key('w').boundingBox();
        for (let i=0; i<15; i++) {
          await page.mouse.click(rect.x + rect.width/2, rect.y + rect.height/2);
          await page.waitForTimeout(100);
        }
      }
      await page.waitForTimeout(Math.max(0, 3000 - (performance.now() - start.at)));
      const end = await resources();
      const {frames,keys,size} = await page.evaluate(() => ({ frames:sample.frames, keys:sample.keys, size:sample.size() }));
      assert.deepEqual(size, report.viewport);
      assert.equal(keys.length, typing ? 15 : 0);
      const elapsedMs = end.at - start.at;
      report.samples.push({mode, elapsedMs, cpuMs:(end.cpu-start.cpu)*1000, rssKiB:end.rssKiB, bytes,
        frames, fps:frames*1000/elapsedMs, events:keys.length, pointerToInputMs:typing ? keys.reduce((a,b)=>a+b,0)/keys.length : null });
      if (mode === 'keyboard' || typing) await key('Hide').click();
    }
    for (let i=0; i<3; i++) for (const state of ['hidden','keyboard','typing']) await measure(state);
    if (floating) {
      assert.equal(report.keyboardEdge, 'bottom');
      await page.evaluate(() => { document.querySelector('body > canvas').style.pointerEvents = 'none'; });
      await page.click('[data-nav=workspace]');
      await page.click('#open-playground');
      await page.click('#floating-screen');
      await page.locator('#tab-ball').waitFor();
      for (let i=0; i<3; i++) {
        for (const visible of [false, true]) {
          await page.locator('#tab-ball').evaluate((ball, shown) => { ball.style.visibility = shown ? 'visible' : 'hidden'; }, visible);
          await measure(visible ? 'ball-visible' : 'ball-hidden');
        }
      }
    }
    await writeFile(resolve(out, build.manifest.build + '.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
  } finally {
    await browser.close();
    await app.stop();
  }
}
