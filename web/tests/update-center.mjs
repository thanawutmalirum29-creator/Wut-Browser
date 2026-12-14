// Real released ZIP (digest pinned by production-web.json), separate
// channel caches, actual keyboard-capable shell and one service worker scope.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { engines, frozenBuild, staticOrigin, selectEngines } from './local-runtime-support.mjs';
const root = resolve('test-results/channel');
await mkdir(root,{recursive:true});
const build = await frozenBuild(resolve('dist'),await mkdtemp(resolve(root,'stage-')));
const [file] = await readdir(resolve(build.snapshot,'channels'));
const path = resolve(build.snapshot,'channels',file);
const bytes = await readFile(path);
const server = await staticOrigin(build);
try {
  for (const name of selectEngines(process.argv[2])) {
    const browser = await engines[name].launch(name === 'chromium' ? {chromiumSandbox:true} : {});
    const context = await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(12000);
    const settings = async () => {
      await page.click('[data-nav=settings]');
      await page.waitForSelector('#channel-switch');
    };
    const apply = async () => {
      await page.click('#channel-switch');
      await page.click('#channel-apply');
    };
    const reject = async reason => {
      await apply();
      await page.waitForFunction(s=>document.querySelector('#channel-status').textContent.includes(s),reason);
      assert.match(await page.textContent('#channel-versions'),/Preview 0\.3\.6 \(current\)/);
    };
    const switchTo = async version => {
      await Promise.all([page.waitForEvent('domcontentloaded'),apply()]);
      await settings();
      assert.ok((await page.textContent('#channel-versions')).includes(version+' (current)'));
      assert.ok((await page.textContent('#install-panel .install-version')).includes(version));
      assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller.scriptURL),server.origin+'/sw.js');
      assert.equal(await page.evaluate(async()=>(await navigator.serviceWorker.getRegistrations()).length),1);
      assert.equal(await page.inputValue('#theme'),'light');
      assert.equal(await page.evaluate(()=>localStorage.getItem('wut.direct.choice.main')),'a'.repeat(64));
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('wut.launcher.profile.v1.0f3bf438-b73d-46c4-a4d4-14ecbf280186')).name),'My second profile');
      if (version==='0.3.6') {
        const hosts=await page.evaluate(()=>window.WutDirect('saved',null,'/network/direct-worker.js'));
        assert.equal(hosts.find(h=>h.id==='c'.repeat(64))?.name,'Owned test Host');
        assert.ok(!JSON.stringify(hosts).includes('d'.repeat(64)));
      }
      await page.click('[data-nav=history]');
      assert.match(await page.innerText('#history-list'),/Saved test/);
      await settings();
    };
    try {
      await page.goto(server.origin);
      await page.waitForSelector('.card');
      await page.click('#add-site');
      await page.fill('#site-name','Saved test');
      await page.fill('#site-url',server.origin+'/lab/');
      await page.click('#dialog-form button[type=submit]');
      await page.selectOption('#compute-source','external');
      const popup = context.waitForEvent('page');
      await page.locator('.card').filter({hasText:'Saved test'}).locator('[data-launch]').click();
      const other = await popup;
      await other.waitForLoadState();
      await settings();
      await page.selectOption('#language','en');
      await page.selectOption('#theme','light');
      await page.waitForFunction(()=>document.documentElement.lang==='en');
      await page.evaluate(()=>{
        localStorage.setItem('wut.direct.choice.main','a'.repeat(64));
        localStorage.setItem('wut.launcher.profile.v1.0f3bf438-b73d-46c4-a4d4-14ecbf280186',JSON.stringify({name:'My second profile',created:Date.now()}));
      });
      await context.route('https://fixture.example.test/**', route=>route.abort());
      await page.evaluate(async()=>{
        const open = indexedDB.open('wut.direct.v1',1);
        open.onupgradeneeded=()=>open.result.createObjectStore('hosts',{keyPath:'id'});
        const db=await new Promise((done,fail)=>{ open.onsuccess=()=>done(open.result); open.onerror=()=>fail(open.error); });
        const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
        const id='c'.repeat(64), origin='https://fixture.example.test', iv=crypto.getRandomValues(new Uint8Array(12));
        const enc=new TextEncoder();
        const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode('WUT2|'+id+origin)},key,enc.encode('d'.repeat(64)));
        const tx=db.transaction('hosts','readwrite');
        tx.objectStore('hosts').put({id,key,origin,iv,bytes,peer:true,alias:'Owned test Host'});
        await new Promise((done,fail)=>{ tx.oncomplete=done; tx.onabort=fail; });
        db.close();
      });
      await page.click('#channel-check');
      await page.waitForFunction(()=>!document.querySelector('#channel-check').disabled);
      await reject('close other');
      await other.close();
      await writeFile(path,'{}');
      await reject('verification failed');
      await writeFile(path,bytes);
      await switchTo('0.3.5');
      await server.stop();
      await switchTo('0.3.6');
      await switchTo('0.3.5');
      await switchTo('0.3.6');
      await server.start();
      await page.evaluate(()=>new Promise((done,fail)=>{
        const request=indexedDB.open('wut-web-launcher:profile:future',2);
        request.onsuccess=()=>{request.result.close();done();};
        request.onerror=()=>fail(request.error);
      }));
      await reject('compatibility');
      await page.click('[data-nav=workspace]');
      await page.click('#open-playground');
      await page.waitForSelector('#panes iframe');
      await settings();
      await page.click('#channel-switch');
      assert.equal(await page.locator('#channel-confirm').isVisible(),false);
      assert.match(await page.innerText('#channel-status'),/Save your game/);
      assert.deepEqual(errors,[]);
      console.log(name, 'Update Center passed: previous Stable, Preview, one scope, sibling window, hash failure, offline rollback, preserved history, preferences and schema rejection');
    } finally {
      if (!server.listening) await server.start();
      await writeFile(path,bytes);
      await browser.close();
    }
  }
} finally { await server.stop(); }
