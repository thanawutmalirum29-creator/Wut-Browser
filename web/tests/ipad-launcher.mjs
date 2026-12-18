import assert from 'node:assert/strict';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { resolve } from 'node:path';
import { engines, frozenBuild, staticOrigin } from './local-runtime-support.mjs';

const output = resolve('test-results/ipad-launcher');
await mkdir(output,{recursive:true});
const build = await frozenBuild(resolve('dist'), await mkdtemp(resolve(output,'snapshot-')));
const app = await staticOrigin(build);
const sizes = [[1280,889],[1180,820],[820,1180],[1024,768],[390,844],[844,390]];
const settle = page => page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
try {
  for (const name of ['webkit','chromium']) {
    const browser = await engines[name].launch({executablePath:process.env['WUT_TEST_'+name.toUpperCase()+'_EXECUTABLE']});
    try {
      const page = await browser.newPage({hasTouch:true,isMobile:true});
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on('pageerror',e=>errors.push(e.message));
      await page.addInitScript(()=>{
        window.open = (...args) => { window.lastOpen = args; return null; };
        Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{throw Error('denied');}}});
      });
      await page.route(/^https:\/\//,route=>route.abort());
      // Keep the service worker out of this fixture without injecting a script into sandboxed game frames.
      await page.route('**/sw.js*',route=>route.abort());
      await page.route('https://www.wolvesville.com/**',route=>route.fulfill({contentType:'text/html',body:'<title>Local game fixture</title>'}));
      await page.goto(app.origin);
      for (const [width,height] of sizes) {
        await page.setViewportSize({width,height});
        const shot = async what => {
          if (width===1280 || width===390 || width===844)
            await page.screenshot({path:resolve(output,[name,width,what].join('-')+'.png'),animations:'disabled'});
        };
        await page.waitForSelector('#start-wolves:enabled');
        await settle(page);
        await shot('start');
        await page.tap('#new-tab');
        await page.tap('#new-url');
        const keyboard = page.locator('wut-keyboard:not([hidden])');
        await keyboard.waitFor();
        await settle(page);
        await shot('keys');
        const keys = await keyboard.boundingBox(), form = await page.locator('#dialog-form').boundingBox();
        const url = await page.locator('#new-url').boundingBox();
        console.log(name, width, height, {keys,form,url});
        assert.ok(Math.abs(keys.x)<1 && Math.abs(keys.width-width)<1 && Math.abs(keys.y+keys.height-height)<1);
        assert.ok(form.y>=0 && form.y+form.height<=keys.y+1 && url.y>=form.y && url.y+url.height<=keys.y);
        assert.ok(await keyboard.locator('.row button:visible').evaluateAll(buttons=>buttons.length>20 && buttons.every(b=>{
          const rect=b.getBoundingClientRect();
          return rect.left>=0 && rect.right<=innerWidth && rect.bottom<=innerHeight+1;
        })));
        if (Math.min(width,height)>=600) assert.ok(form.width>650);
        await page.evaluate(()=>window.WutKeyboard.hide());
        await page.tap('#new-scan');
        await page.waitForSelector('#qr-hint:not(:empty)');
        await shot('scan');
        const screen = await page.locator('#qr-screen').boundingBox();
        assert.ok(screen.x===0 && screen.y===0 && Math.abs(screen.width-width)<1 && Math.abs(screen.height-height)<1);
        assert.match(await page.locator('#qr-screen').evaluate(el=>getComputedStyle(el).backgroundColor),/^rgb\(/);
        assert.ok(await page.isVisible('#qr-image') && await page.isVisible('#qr-start'));
        assert.equal(await page.isVisible('#cloud-play'),false);
        await page.tap('#qr-back');
      }
      await page.setViewportSize({width:1180,height:820});
      await page.tap('#start-scan');
      await page.tap('#qr-manual');
      await page.waitForSelector('#manual-pair[open] #direct-code');
      await page.tap('#close-cloud');
      await page.tap('#new-tab');
      await page.check('#new-tab-fields [value=external]');
      await page.tap('#new-wolves');
      const expected = ['https://www.wolvesville.com/?play','_blank','noopener,noreferrer'];
      assert.deepEqual(await page.evaluate(()=>window.lastOpen),expected);
      await page.evaluate(()=>{ window.lastOpen = null; });
      const destination = await page.inputValue('#compute-source');
      await page.tap('#start-wolves');
      if (destination==='external') assert.deepEqual(await page.evaluate(()=>window.lastOpen),expected);
      else {
        await page.waitForSelector('.pane[data-wolvesville="1"][data-size="360x800"][data-game="1"][data-target="local"]');
        await page.waitForFunction(url=>document.querySelector('.pane iframe')?.src===url,expected[0]);
      }
      assert.deepEqual(errors,[]);
      console.log(name, 'launcher, keyboard, QR fallback and Wolvesville passed');
    } finally { await browser.close(); }
  }
} finally { await app.stop(); }
