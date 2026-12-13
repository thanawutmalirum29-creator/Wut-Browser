import { chromium, firefox } from 'playwright';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, stat, cp } from 'node:fs/promises';
import { resolve, dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const dist=join(root,'dist');
const output=resolve(process.env.WUT_WEB_EVIDENCE||join(root,'test-results'));
await mkdir(output,{recursive:true});
const started=new Date().toISOString();
const report={schema:1,started,scope:'Owned loopback product tests; no public game requests; headless desktop engines with responsive viewports, not physical mobile/Safari/Edge.',engines:[],status:'running'};
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png'};
const headerRules=[];let current;
for(const line of (await readFile(join(dist,'_headers'),'utf8')).split('\n')) {
  if(line.startsWith('/')){current={path:line.trim(),headers:{}};headerRules.push(current);}
  else if(current&&/^\s+\S/.test(line)){const [name,...rest]=line.trim().split(':');current.headers[name]=rest.join(':').trim();}
}
let serving=dist;const requests=[];
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');requests.push({method:req.method,path:url.pathname});
  for(const rule of headerRules) if(rule.path.endsWith('*')?url.pathname.startsWith(rule.path.slice(0,-1)):url.pathname===rule.path)for(const [k,v]of Object.entries(rule.headers))res.setHeader(k,v);
  // Cloudflare Pages serves canonical clean HTML URLs. Test the host behavior
  // that originally rejected index.html during strict offline-shell prefetch.
  if(['/index.html','/lab/index.html'].includes(url.pathname)) {res.writeHead(301,{Location:url.pathname.replace(/index\.html$/,'')+url.search}).end();return;}
  if(url.pathname==='/external-fixture') {res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><title>Owned external fixture</title><h1>Owned external page</h1><p id="external-state">This is a real separate tab.</p>');return;}
  let path=resolve(serving,'.'+decodeURIComponent(url.pathname));
  if(!path.startsWith(serving+'/')&&path!==serving){res.writeHead(403).end();return;}
  try {if((await stat(path)).isDirectory())path=join(path,'index.html');const bytes=await readFile(path);res.setHeader('Content-Type',mime[extname(path)]||'application/octet-stream');res.end(bytes);}
  catch{res.writeHead(404).end('Not found');}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin=`http://127.0.0.1:${server.address().port}`;
let assertions=0;
const check=(value,message)=>{assert.ok(value,message);assertions++;};
const equal=(actual,expected,message)=>{assert.deepEqual(actual,expected,message);assertions++;};
const wait=async(fn,description,timeout=15000)=>{const end=Date.now()+timeout;while(Date.now()<end){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('Timed out: '+description);};
const text=async(page,selector)=>page.locator(selector).innerText();
const visible=async(page,selector)=>page.locator(selector).isVisible();
const dumpDb=async(page)=>page.evaluate(async()=>{const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('wut-web-launcher',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});try{return await new Promise((resolve,reject)=>{const r=db.transaction('records').objectStore('records').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}finally{db.close();}});
const settings=page=>page.locator('[data-nav="settings"]').click();
async function addSite(page,name,url){await page.locator('#add-site').click();await page.locator('#site-name').fill(name);await page.locator('#site-url').fill(url);await page.locator('#dialog-form button[type="submit"]').click();await wait(async()=>await page.locator('.card').filter({has:page.getByRole('heading',{name,exact:true})}).count()===1,'saved card '+name);}
async function capture(page,engine,name){const path=join(output,`${engine}-${name}.png`);await page.screenshot({path,fullPage:true});return path;}
async function nextShell(engine,revision='owned-update') {
  const next=join(output,`${revision}-${engine}`);await cp(dist,next,{recursive:true});
  const original=await readFile(join(next,'sw.js'),'utf8');
  const match=original.match(/const SHELL = (.+);\nconst PREFIX/);assert.ok(match,'generated worker configuration');
  const config=JSON.parse(match[1]);config.build+='-'+revision;
  const manifest=JSON.parse(await readFile(join(next,'shell-manifest.json'),'utf8'));manifest.build=config.build;
  const bytes=JSON.stringify(manifest,null,2)+'\n';await writeFile(join(next,'shell-manifest.json'),bytes);
  config.assets.find(asset=>asset.path==='/shell-manifest.json').integrity='sha256-'+createHash('sha256').update(bytes).digest('base64');
  await writeFile(join(next,'sw.js'),original.replace(match[1],JSON.stringify(config)));
  return next;
}

try {
  for(const [engineName,launcher]of [['chromium',chromium],['firefox',firefox]]) {
    serving=dist;
    const firstCount=assertions;
    const result={engine:engineName,status:'running',checks:[],screenshots:[],pageErrors:[],blockedRequests:[],started:new Date().toISOString()};
    report.engines.push(result);
    const options={headless:true};
    if(engineName==='chromium'&&process.env.WUT_TEST_CHROMIUM_EXECUTABLE)options.executablePath=process.env.WUT_TEST_CHROMIUM_EXECUTABLE;
    if(engineName==='firefox'&&process.env.WUT_TEST_FIREFOX_EXECUTABLE)options.executablePath=process.env.WUT_TEST_FIREFOX_EXECUTABLE;
    const browser=await launcher.launch(options);
    result.version=browser.version();result.launchOptions={...options,chromiumSandbox:engineName==='chromium'?false:undefined};
    const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'en-US',colorScheme:'dark',acceptDownloads:true});
    const trafficGuard=route=>{const url=new URL(route.request().url());if(url.origin===origin||['about:','data:','blob:'].includes(url.protocol))return route.continue();result.blockedRequests.push(url.origin);return route.abort();};
    await context.route('**/*',trafficGuard);
    const page=await context.newPage();page.on('pageerror',e=>result.pageErrors.push(String(e)));
    try {
      const response=await page.goto(origin+'/');equal(response.status(),200,'product responds 200');
      await wait(async()=>await page.locator('.card').count()===1 && await page.locator('.card h3').innerText()==='Wolvesville','initial saved card rendered');
      equal(await page.locator('.card h3').innerText(),'Wolvesville','only requested official game is seeded');
      equal(await page.locator('[data-launch="wolvesville"]').getAttribute('href'),'https://www.wolvesville.com/?play','actual official URL');
      check((await page.locator('[data-launch="wolvesville"]').getAttribute('rel')).includes('noopener'),'external opener isolation');
      result.screenshots.push(await capture(page,engineName,'desktop-en-dark'));
      await page.locator('#address').fill('javascript:alert(1)');await page.locator('#address-form button[type="submit"]').click();check((await text(page,'#address-error')).length>0,'reject JavaScript URL');equal(context.pages().length,1,'unsafe URL opens no tab');
      await page.locator('#address').fill('https://name:secret@example.invalid');await page.locator('#address-form button[type="submit"]').click();check((await text(page,'#address-error')).length>0,'reject credentials');
      await addSite(page,'Owned Alpha',origin+'/external-fixture');
      await addSite(page,'Owned Beta',origin+'/external-fixture?beta');
      const alpha=page.locator('.card').filter({has:page.getByRole('heading',{name:'Owned Alpha',exact:true})});
      const beta=page.locator('.card').filter({has:page.getByRole('heading',{name:'Owned Beta',exact:true})});
      await alpha.locator('[data-card-action="pin"]').click();await wait(async()=>await page.locator('.card h3').first().innerText()==='Owned Alpha','pin persists and sorts');
      await beta.locator('[data-card-action="favorite"]').click();await wait(async()=>await beta.locator('[data-card-action="favorite"]').getAttribute('aria-pressed')==='true','favorite committed');
      await page.locator('[data-filter="favorites"]').click();await wait(async()=>await page.locator('.card h3').innerText()==='Owned Beta','favorite result rendered');equal(await page.locator('.card').count(),1,'favorites filter');equal(await page.locator('.card h3').innerText(),'Owned Beta','actual favored card');await page.locator('[data-filter="all"]').click();
      await beta.locator('[data-card-action="up"]').click();await wait(async()=>{const n=await page.locator('.card h3').allTextContents();return n[1]==='Owned Beta';},'reordering within unpinned group');
      await page.selectOption('#compute-source', 'external');
      const popupPromise=context.waitForEvent('page');await alpha.locator('[data-launch]').click();const external=await popupPromise;await external.waitForLoadState();equal(await external.title(),'Owned external fixture','actual external page opened');equal(await external.evaluate(()=>window.opener),null,'external opener absent');
      await page.locator('[data-nav="history"]').click();await wait(async()=>await page.locator('#history-list li').count()===1,'history records request');check((await text(page,'#history-list')).includes('Owned Alpha'),'known request history');
      const rows=await dumpDb(page);const histories=rows.filter(r=>r.kind==='history');equal(histories.length,1,'one durable history record');equal(histories[0].value.navigationObserved,false,'never falsely claims observed navigation');equal(histories[0].value.kind,'launch-attempt','precise history scope');
      await settings(page);await page.locator('#language').selectOption('th');await wait(async()=>await page.getAttribute('html','lang')==='th','Thai language persists');await page.locator('#theme').selectOption('light');await wait(async()=>await page.getAttribute('html','data-theme')==='light','light theme applied');await page.reload();await wait(async()=>await page.getAttribute('html','lang')==='th'&&await page.getAttribute('html','data-theme')==='light','preferences survive reload');
      result.screenshots.push(await capture(page,engineName,'desktop-th-light'));
      await settings(page);await page.locator('#language').selectOption('en');await wait(async()=>await page.getAttribute('html','lang')==='en','English restored');
      await page.locator('#performance').selectOption('battery');await wait(async()=>await page.getAttribute('html','data-reduced')==='true','battery saver affects actual UI');equal(await page.locator('#metric-effects').innerText(),'Reduced motion','UI reports actual reduced effects');
      const sibling=await context.newPage();await sibling.goto(origin+'/');await wait(async()=>await sibling.locator('.card').count()===3,'second launcher reads same committed data');await settings(sibling);await sibling.locator('#theme').selectOption('dark');await wait(async()=>await page.getAttribute('html','data-theme')==='dark','cross-tab committed preference sync');
      await page.locator('[data-nav="workspace"]').click();await page.locator('#open-playground').click();await page.locator('#open-playground').click();equal(await page.locator('#panes iframe').count(),2,'two real split panes');
      await wait(async()=>page.frames().filter(f=>f.url().includes('/lab/')).length===2,'both owned frame navigations');const frames=page.frames().filter(f=>f.url().includes('/lab/'));equal(frames.length,2,'two actual frame documents');await Promise.all(frames.map(f=>f.waitForSelector('#document')));const ids=await Promise.all(frames.map(f=>f.locator('#document').innerText()));check(ids[0]!==ids[1],'distinct documents');
      await frames[0].locator('#marker').fill('owned-alpha');await frames[0].locator('#save').click();await wait(async()=>{try{return JSON.parse(await frames[0].locator('#result').innerText()).indexedDB==='owned-alpha';}catch{return false;}},'owned storage write completed');await frames[1].locator('#read').click();await wait(async()=>{try{return JSON.parse(await frames[1].locator('#result').innerText()).indexedDB==='owned-alpha';}catch{return false;}},'other pane reads shared origin data');
      const shared=JSON.parse(await frames[1].locator('#result').innerText());for(const key of ['cookie','localStorage','indexedDB','cacheStorage'])equal(shared[key],'owned-alpha','ordinary same-origin panes share '+key);equal(shared.sessionStorage,'owned-alpha','same-origin frames within one top-level tab share sessionStorage');
      await settings(page);await page.locator('#theme').selectOption('light');await page.locator('#performance').selectOption('performance');await page.locator('[data-nav="workspace"]').click();equal(await Promise.all(frames.map(f=>f.locator('#document').innerText())),ids,'settings and navigation preserve iframe documents');
      await page.locator('#open-playground').click();
      equal(await page.locator('#panes iframe').count(),3,'a third pane opens without replacing the first two');
      equal(await page.locator('#panes iframe:visible').count(),1,'new tab can be focused individually');
      await page.locator('#pane-tabs button').first().click();
      equal(await page.locator('#panes iframe:visible').count(),3,'all three panes can be shown simultaneously');
      await page.locator('[data-close-pane]').last().click();
      await page.locator('#dialog-form button[type="submit"]').click();
      await wait(async()=>await page.locator('#panes iframe').count()===2,'explicitly closing only the new pane');
      equal(await Promise.all(frames.map(f=>f.locator('#document').innerText())),ids,'original documents remain after third pane closes');
      result.screenshots.push(await capture(page,engineName,'split-view'));
      await page.locator('[data-close-pane]').first().click();await page.locator('[data-cancel]').click();equal(await page.locator('#panes iframe').count(),2,'cancel preserves both panes');equal(await frames[0].locator('#document').innerText(),ids[0],'cancel keeps same document');
      await page.locator('[data-close-pane]').first().click();await page.locator('#dialog-form button[type="submit"]').click();await wait(async()=>await page.locator('#panes iframe').count()===1,'explicit pane close');equal(await page.frames().filter(f=>f.url().includes('/lab/'))[0].locator('#document').innerText(),ids[1],'unrelated pane preserved');
      await page.locator('[data-nav="library"]').click();await alpha.locator('[data-card-action="remove"]').click();await page.locator('#dialog-form button[type="submit"]').click();await wait(async()=>await page.locator('.card').count()===2,'saved entry removed');check(!external.isClosed(),'removing launcher entry does not close external tab');equal(await external.title(),'Owned external fixture','external document remains');
      await settings(page);const downloadPromise=page.waitForEvent('download');await page.locator('#export-data').click();const download=await downloadPromise;const exportPath=join(output,`${engineName}-launcher-export.json`);await download.saveAs(exportPath);const exported=JSON.parse(await readFile(exportPath,'utf8'));equal(exported.schema,1,'export schema');equal(exported.cards.length,2,'export exact saved entries');check(!('cookies'in exported),'export contains no game cookies');
      await page.locator('#import-file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...exported,schema:999}))});await page.locator('#dialog-form button[type="submit"]').click();await wait(async()=>!(await visible(page,'#dialog')),'invalid import dialog closes');equal((await dumpDb(page)).filter(r=>r.kind==='card').length,2,'future import leaves data untouched');
      await page.locator('#import-file').setInputFiles(exportPath);await page.locator('[data-cancel]').click();equal((await dumpDb(page)).filter(r=>r.kind==='card').length,2,'cancelled import preserves records');
      await page.setViewportSize({width:390,height:844});await page.locator('#language').selectOption('th');await page.locator('[data-nav="home"]').click();result.screenshots.push(await capture(page,engineName,'mobile-390-th'));
      check(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'mobile viewport has no horizontal overflow');
      await page.setViewportSize({width:844,height:390});result.screenshots.push(await capture(page,engineName,'landscape-844-th'));check(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'landscape viewport has no horizontal overflow');
      await page.setViewportSize({width:1024,height:1366});result.screenshots.push(await capture(page,engineName,'tablet-1024-th'));check(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'tablet viewport has no horizontal overflow');
      await settings(page);await wait(async()=>(await text(page,'#pwa-status')).includes('พร้อมเปิดออฟไลน์'),'worker confirms all owned assets cached',20000);
      const cacheKeys=await page.evaluate(async()=>{const result=[];for(const name of await caches.keys()){if(name.startsWith('wut-web-shell:'))for(const r of await (await caches.open(name)).keys())result.push(r.url);}return result;});check(cacheKeys.length>=12,'actual app-shell cache populated');check(cacheKeys.every(url=>new URL(url).origin===locationOrigin(origin)),'all shell cache entries owned');check(!cacheKeys.some(url=>url.includes('wolvesville.com')),'no game resource cached');
      // Playwright Firefox request interception bypasses its service-worker offline
      // navigation path. Keep the actual offline state, but remove interception for
      // this navigation. The separate lifecycle suite also stops the real HTTP
      // listener and destroys every socket to verify cache without emulation.
      await context.unroute('**/*',trafficGuard);await context.setOffline(true);
      await page.reload();await wait(async()=>await page.locator('.card').count()===2,'offline shell reload');
      check((await page.title()).includes('Wut Browser'),'offline actual app shell');equal(await page.getAttribute('html','lang'),'th','offline settings retained');
      result.offlineObservation=await page.evaluate(async()=>{let uncachedRequestFailed=false;try{await fetch('/owned-offline-network-probe?nonce='+crypto.randomUUID(),{cache:'no-store'});}catch{uncachedRequestFailed=true;}return{navigatorOnLine:navigator.onLine,uncachedRequestFailed,noticeHidden:document.querySelector('#offline-notice').hidden};});
      equal(result.offlineObservation.uncachedRequestFailed,true,'uncached actual network request fails while shell loads');
      equal(result.offlineObservation.noticeHidden,result.offlineObservation.navigatorOnLine,'UI accurately reflects browser-reported connectivity');
      result.offlineMethod='Browser offline emulation with interception removed; independent lifecycle suite also tests stopped real server';
      await context.route('**/*',trafficGuard);await context.setOffline(false);
      // A real waiting worker from a second owned static deployment must never auto-reload a client.
      await page.locator('[data-nav="workspace"]').click();await page.locator('#open-playground').click();
      await wait(async()=>page.frames().filter(f=>f.url().includes('/lab/')).length===1,'update-test pane ready');
      const updateFrame=page.frames().find(f=>f.url().includes('/lab/'));await updateFrame.waitForSelector('#document');
      const livePaneId=await updateFrame.locator('#document').innerText();
      const pageToken=await page.evaluate(()=>window.__wutOwnedDocument=crypto.randomUUID());
      const siblingToken=await sibling.evaluate(()=>window.__wutOwnedDocument=crypto.randomUUID());
      serving=await nextShell(engineName);await settings(page);await page.locator('#check-update').click();
      await wait(async()=>visible(page,'#update-banner'),'actual waiting service worker',20000);
      equal(await page.evaluate(()=>window.__wutOwnedDocument),pageToken,'waiting update does not reload requester');
      equal(await sibling.evaluate(()=>window.__wutOwnedDocument),siblingToken,'waiting update does not reload other launcher');
      equal(await updateFrame.locator('#document').innerText(),livePaneId,'waiting update preserves pane document');
      await page.locator('#update-banner [data-update]').click();await page.locator('[data-cancel]').click();
      equal(await page.evaluate(()=>window.__wutOwnedDocument),pageToken,'cancelled update preserves requester');
      await page.locator('#update-banner [data-update]').click();const updateNavigation=page.waitForNavigation({waitUntil:'domcontentloaded'});await page.locator('#dialog-form button[type="submit"]').click();await updateNavigation;
      await wait(async()=>await page.locator('.card').count()===2,'updated launcher restores local cards');
      equal(await page.evaluate(()=>window.__wutOwnedDocument),undefined,'explicit accepted update reloads requester only');
      equal(await sibling.evaluate(()=>window.__wutOwnedDocument),siblingToken,'activated update does not reload other launcher');
      equal(await external.title(),'Owned external fixture','manual launcher update preserves external tab');
      equal(await page.getAttribute('html','lang'),'th','manual update preserves language');
      equal(await page.locator('#panes iframe').count(),0,'manual update closes panes as disclosed');
      result.checks.push('waiting-worker/no-auto-reload/cancel/explicit-requester-update/other-client-preservation');
      await sibling.close();await external.close();
      // Corrupt only this disposable launcher record; verify read-only preservation, no reset.
      const corruptMarker='preserve-'+randomUUID();await page.evaluate(async marker=>{const db=await new Promise((res,rej)=>{const r=indexedDB.open('wut-web-launcher',1);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});await new Promise((res,rej)=>{const tx=db.transaction('records','readwrite');tx.objectStore('records').put({key:'future-owned-marker',schema:99,kind:'card',value:marker});tx.oncomplete=res;tx.onabort=()=>rej(tx.error);});db.close();},corruptMarker);await page.reload();await wait(async()=>visible(page,'#storage-warning'),'future data blocked');check(await page.locator('#add-site').isDisabled(),'writes blocked on unsupported existing record');check((await dumpDb(page)).some(r=>r.value===corruptMarker),'unsupported original remains byte-for-byte string');
      const blockedRows=await dumpDb(page),blockedDocument=await page.evaluate(()=>window.__wutOwnedDocument=crypto.randomUUID());
      serving=await nextShell(engineName,'blocked-store-update');await settings(page);await page.locator('#check-update').click();
      await wait(async()=>visible(page,'#update-banner'),'blocked store still receives code update',20000);
      await page.locator('#update-banner [data-update]').click();const blockedUpdateNavigation=page.waitForNavigation({waitUntil:'domcontentloaded'});await page.locator('#dialog-form button[type="submit"]').click();await blockedUpdateNavigation;
      await wait(async()=>visible(page,'#storage-warning'),'new code preserves still-unsupported data');
      check(await page.evaluate(token=>window.__wutOwnedDocument!==token,blockedDocument),'blocked storage does not prevent explicit code update');
      equal(await dumpDb(page),blockedRows,'manual update never rewrites incompatible launcher records');
      check(await page.locator('#add-site').isDisabled(),'unknown schema stays safely blocked after update');
      equal(result.pageErrors,[],'no product page errors');equal(result.blockedRequests,[],'tests made no off-origin requests');
      result.status='passed';result.assertions=assertions-firstCount;result.finished=new Date().toISOString();
    } catch(error) {result.status='failed';result.error=String(error.stack||error);result.assertions=assertions-firstCount;result.screenshots.push(await capture(page,engineName,'failure').catch(()=>''));throw error;}
    finally {await context.close();await browser.close();await writeFile(join(output,'browser-report.json'),JSON.stringify(report,null,2));}
  }
  report.status='passed';
} catch(error) {report.status='failed';report.error=String(error.stack||error);process.exitCode=1;}
finally {report.assertions=assertions;report.finished=new Date().toISOString();report.requestCount=requests.length;report.serverOrigin=origin;report.sourceShellSha256=createHash('sha256').update(await readFile(join(dist,'sw.js'))).digest('hex');await writeFile(join(output,'browser-report.json'),JSON.stringify(report,null,2)+'\n');await new Promise(resolve=>server.close(resolve));console.log(JSON.stringify({status:report.status,assertions,engines:report.engines.map(e=>({engine:e.engine,version:e.version,status:e.status,error:e.error})),report:join(output,'browser-report.json')},null,2));}

function locationOrigin(value){return new URL(value).origin;}
