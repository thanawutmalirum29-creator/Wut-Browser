import { webTools } from './helpers/web-tools.mjs';
// Browser-only test. Never send the owned test invitation to a real service.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { engines, selectEngines } from './local-runtime-support.mjs';

const main = 'https://wut-browser-web.pages.dev';
const scanner = 'https://wut-scan-qr.thanawutmalirum29.workers.dev';
for (const name of selectEngines(process.argv[2])) {
  const browser = await engines[name].launch({
    executablePath:process.env['WUT_TEST_'+name.toUpperCase()+'_EXECUTABLE'],
    ...(name === 'chromium' ? {chromiumSandbox:true} : {})
  });
  try {
    const context = await browser.newContext({serviceWorkers:'block', hasTouch:true,
      viewport:{width:1180,height:820}});
    const traffic = [];
    await context.route('**/*',async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== main || request.method() !== 'GET') {
        traffic.push([request.method(), request.url(), request.headers().referer]);
        if (request.method() === 'POST' && url.origin === main) return route.fulfill({status:403});
        if (request.url() !== scanner+'/') return route.abort();
        return route.fulfill({contentType:'text/html',body:'<h1>Owned scanner page</h1>'});
      }
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      return route.fulfill({path:resolve('dist',file)}).catch(()=>route.abort());
    });
    const page = await context.newPage();
    await page.goto(main);
    await webTools(page);
    await page.click('[data-nav=settings]');
    await page.selectOption('#language','th');
    await page.click('[data-nav=home]');
    await page.click('#cloud-play summary');
    assert.equal(await page.locator('button#scan-now').count(),1);
    await page.click('#manual-pair summary');
    await page.fill('#direct-code','WUT2.' + Buffer.from(JSON.stringify({protocol:'wut-peer-v2',
      scope:'tabs',relay:true,seededGrant:true,id:'a'.repeat(64),token:'b'.repeat(64),
      expires:Date.now()+300000})).toString('base64url'));
    await page.click('#direct-connect');
    await page.waitForFunction(()=>!document.querySelector('#direct-connect').disabled);
    assert.equal(await page.inputValue('#direct-code'),'');
    assert.equal(await page.locator('#scanner-help a').getAttribute('href'),scanner+'/');
    assert.ok(traffic.length > 0);
    for (const [method,url,referrer] of traffic) {
      assert.equal(method,'POST');
      assert.equal(url,main+'/route/'+'a'.repeat(64));
      assert.ok(!referrer || referrer===main+'/');
    }
    traffic.length=0;
    const opened = context.waitForEvent('page');
    await page.tap('#scanner-help a');
    const popup = await opened;
    await popup.waitForSelector('h1');
    assert.deepEqual(traffic.filter(([method])=>method==='GET'),[['GET',scanner+'/',undefined]]);
    assert.equal(await popup.evaluate(()=>opener === null && !document.referrer),true);
    console.log(name,'Pages opened the trusted scanner with no code, referrer or opener');
  } finally { await browser.close(); }
}
