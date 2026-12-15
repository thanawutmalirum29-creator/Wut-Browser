// Real released ZIP (digest pinned by production-web.json), separate
// channel caches, actual keyboard-capable shell and one service worker scope.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, writeFile, readFile } from 'node:fs/promises';
import { resolve, relative, sep } from 'node:path';
import { engines, frozenBuild, staticOrigin, selectEngines, hash, inventory } from './local-runtime-support.mjs';
const root = resolve(process.env.WUT_UPDATE_CENTER_EVIDENCE || 'test-results/channel');
await mkdir(root,{recursive:true});
const inputs = [
  'web/tests/update-center.mjs', 'web/tests/local-runtime-support.mjs', 'web/tests/helpers/pages-headers.mjs',
  'web/public/update-center.js', 'web/public/sw-source.js', 'web/scripts/build-shell.mjs',
  'web/scripts/pack-stable.py', 'web/production-web.json', 'web/package.json', 'web/package-lock.json',
];
const sourceHashes = async () => Object.fromEntries(await Promise.all(inputs.map(async path => [path, hash(await readFile(resolve('..',path)))])));
const sources = await sourceHashes();
const build = await frozenBuild(resolve('dist'),await mkdtemp(resolve(root,'stage-')));
const files = await readdir(resolve(build.snapshot,'channels'));
assert.equal(files.length,1,'one exact Stable package in the frozen build');
const [file] = files;
assert.match(file,/^[a-f0-9]{64}\.json$/,'Stable bundle has a content-addressed name');
const path = resolve(build.snapshot,'channels',file);
const bytes = await readFile(path);
assert.equal(hash(bytes),file.slice(0,-5),'Stable bundle bytes match the build filename');
const pin = JSON.parse(await readFile('production-web.json'));
const stableVersion = /^wut-web-(\d+\.\d+\.\d+)-static\.zip$/.exec(pin.archive)?.[1];
assert.ok(stableVersion,'the Stable version comes from the pinned release');
const previewVersion = JSON.parse(await readFile('package.json')).version;
const report = {
  schema:1, status:'running', started:new Date().toISOString(),
  scope:'Real built Web channels and digest-pinned release, one service worker scope, stopped-origin offline switching and preserved owned fixture data. Desktop browser engines, not physical iPad or Android.',
  shell:build.manifest, snapshot:relative(root,build.snapshot).split(sep).join('/'), distribution:build.files,
  stable:{version:stableVersion,bundleSha256:hash(bytes)}, sources, engines:[],
};
const server = await staticOrigin(build);
try {
  for (const name of selectEngines(process.argv[2])) {
    const row = {engine:name,status:'running',started:new Date().toISOString(),steps:[],pageErrors:[]};
    report.engines.push(row);
    let browser;
    const step = async (name,task) => {
      const entry = {name,status:'running'}; row.steps.push(entry);
      try { await task(); entry.status = 'passed'; }
      catch (error) { entry.status = 'failed'; throw error; }
    };
    try {
      const executablePath = process.env[`WUT_TEST_${name.toUpperCase()}_EXECUTABLE`];
      browser = await engines[name].launch({ ...(name === 'chromium' ? {chromiumSandbox:true} : {}), ...(executablePath ? {executablePath} : {}) });
      row.version = browser.version();
      const context = await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
      const page = await context.newPage();
      const errors = row.pageErrors;
      page.on('pageerror',e=>errors.push(e.message));
      page.setDefaultTimeout(12000);
      const settings = async () => {
        await page.click('[data-nav=settings]');
        await page.waitForSelector('#channel-switch');
      };
      const apply = async () => {
        await page.click('#channel-switch');
        await page.waitForSelector('#channel-confirm[open]');
        if ((await page.textContent('#channel-versions')).includes('Preview '+previewVersion+' (current)')) {
          assert.match(await page.textContent('#channel-warning'),/Return to Preview/);
        }
        await page.click('#channel-apply');
      };
      const reject = async reason => {
        await apply();
        await page.waitForFunction(s=>document.querySelector('#channel-status').textContent.includes(s),reason);
        assert.ok((await page.textContent('#channel-versions')).includes('Preview '+previewVersion+' (current)'));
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
        if (version===previewVersion) {
          const hosts=await page.evaluate(()=>window.WutDirect('saved',null,'/network/direct-worker.js'));
          assert.equal(hosts.find(h=>h.id==='c'.repeat(64))?.name,'Owned test Host');
          assert.ok(!JSON.stringify(hosts).includes('d'.repeat(64)));
        }
        await page.click('[data-nav=history]');
        assert.match(await page.innerText('#history-list'),/Saved test/);
        await settings();
      };
      let other;
      await step('seed-owned-launcher-and-encrypted-host',async()=>{
        await page.goto(server.origin);
        await page.waitForSelector('.card');
        await page.click('#add-site');
        await page.fill('#site-name','Saved test');
        await page.fill('#site-url',server.origin+'/lab/');
        await page.click('#dialog-form button[type=submit]');
        await page.selectOption('#compute-source','external');
        const popup = context.waitForEvent('page');
        await page.locator('.card').filter({hasText:'Saved test'}).locator('[data-launch]').click();
        other = await popup;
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
        await page.click('#channel-review');
        await page.waitForFunction(()=>!document.querySelector('#channel-review').disabled);
        const report = await page.innerText('#channel-compatibility');
        assert.match(report,/Saved data compatible/);
        assert.match(report,/WUT2 1/);
        assert.match(report,/Download and verification required/);
        assert.ok(!report.includes('Owned test Host') && !report.includes('fixture.example.test'));
        assert.equal(await page.locator('#channel-confirm').isVisible(),false);
      });
      await step('reject-sibling-window',async()=>{
        await reject('close other');
        await other.close();
      });
      await step('reject-corrupt-stable-bundle',async()=>{
        await writeFile(path,'{}');
        await reject('verification failed');
        await writeFile(path,bytes);
      });
      await step('switch-to-released-stable',async()=>{
        await switchTo(stableVersion);
        await page.click('#channel-review');
        await page.waitForFunction(()=>!document.querySelector('#channel-review').disabled);
        const report = await page.innerText('#channel-compatibility');
        assert.match(report,/Files verified for offline switching/);
        assert.match(report,/Android and Desktop/);
      });
      await step('offline-stable-preview-roundtrip',async()=>{
        await server.stop();
        assert.equal(server.listening,false,'the owned HTTP listener is stopped');
        let unreachable = false;
        try { await fetch(server.origin+'/uncached-channel-proof',{signal:AbortSignal.timeout(5000)}); }
        catch { unreachable = true; }
        assert.equal(unreachable,true,'an independent uncached request cannot reach the stopped origin');
        await switchTo(previewVersion);
        await switchTo(stableVersion);
        await switchTo(previewVersion);
        await server.start();
      });
      await step('reject-newer-storage-schema',async()=>{
        await page.click('#channel-switch');
        await page.waitForSelector('#channel-confirm[open]');
        await page.evaluate(()=>new Promise((done,fail)=>{
          const request=indexedDB.open('wut-web-launcher:profile:future',2);
          request.onsuccess=()=>{request.result.close();done();};
          request.onerror=()=>fail(request.error);
        }));
        // A migration can happen after the read-only review and before
        // confirmation. The worker must check again before committing.
        await page.click('#channel-apply');
        await page.waitForFunction(()=>document.querySelector('#channel-status').textContent.includes('compatibility'));
        assert.ok((await page.textContent('#channel-versions')).includes('Preview '+previewVersion+' (current)'));
        await page.click('#channel-switch');
        await page.waitForFunction(()=>!document.querySelector('#channel-switch').disabled);
        assert.equal(await page.locator('#channel-confirm').isVisible(),false);
        assert.match(await page.innerText('#channel-status'),/compatibility/);
      });
      await step('reject-active-game',async()=>{
        await page.click('[data-nav=workspace]');
        await page.click('#open-playground');
        await page.waitForSelector('#panes iframe');
        await settings();
        await page.click('#channel-switch');
        assert.equal(await page.locator('#channel-confirm').isVisible(),false);
        assert.match(await page.innerText('#channel-status'),/Save your game/);
      });
      await step('no-page-errors',async()=>{assert.deepEqual(errors,[]);});
      row.status = 'passed';
      console.log(name, 'Update Center passed: previous Stable, Preview, one scope, sibling window, hash failure, offline rollback, preserved history, preferences and schema rejection');
    } catch (error) {
      row.status = 'failed'; row.error = String(error.stack || error);
      console.error(name,row.error);
    } finally {
      if (!server.listening) await server.start();
      await writeFile(path,bytes);
      await browser?.close();
      row.finished = new Date().toISOString();
      await writeFile(resolve(root,'report.json'),JSON.stringify(report,null,2)+'\n');
    }
  }
  report.sourcesAfter = await sourceHashes();
  assert.deepEqual(report.sourcesAfter,report.sources,'source inputs unchanged throughout channel tests');
  assert.deepEqual(await inventory(build.snapshot),build.files,'frozen distribution restored after corruption controls');
  report.status = report.engines.length && report.engines.every(row=>row.status==='passed') ? 'passed' : 'failed';
} catch (error) {
  report.status = 'failed'; report.error = String(error.stack || error);
} finally {
  await server.stop();
  report.finished = new Date().toISOString();
  if (report.status!=='passed') report.status = 'failed';
  await writeFile(resolve(root,'report.json'),JSON.stringify(report,null,2)+'\n');
}
if (report.status!=='passed') process.exitCode = 1;
