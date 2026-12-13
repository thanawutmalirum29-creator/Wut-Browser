import { chromium, firefox, webkit } from 'playwright';
import { screenshotPixel } from './helpers/png-pixel.mjs';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, stat, cp } from 'node:fs/promises';
import { build } from 'vite';
import { resolve, dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),dist=join(root,'dist');
const output=resolve(process.env.WUT_RUNTIME_EVIDENCE||join(root,'test-results/runtime'));
await mkdir(output,{recursive:true});
const report={schema:1,started:new Date().toISOString(),scope:'Wut-owned sample, real Workers/WASM and product UI in headless desktop engines; no physical iOS/Safari, public games, APK execution or total-RAM claim.',engines:[],status:'running'};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const inputPaths=['src/local-performance.ts','src/runtime/adaptive.ts','src/runtime/local-saves.ts','src/storage/index.ts','src/storage/codec.ts','src/storage/types.ts','src/storage/opfs-worker.ts','src/runtime/main.ts','src/runtime/session.ts','src/runtime/renderer.ts','src/runtime/style.css','runtime/index.html','runtime-source/orbit-core.wat','runtime-source/LICENSE','public/runtime/orbit-worker.js','public/runtime/orbit-core.wasm','public/runtime/orbit-core.json','scripts/build-owned-wasm.mjs','scripts/build-shell.mjs','public/sw-source.js','public/_headers','vite.config.ts','tests/runtime.mjs','tests/helpers/png-pixel.mjs','dist/shell-manifest.json'];
const inputHashes=async()=>Object.fromEntries(await Promise.all(inputPaths.map(async path=>[path,hash(await readFile(join(root,path)))])));
report.inputs=await inputHashes();
const raceOnly=process.env.WUT_RUNTIME_DIALOG_ONLY==='1';
const runtimeEngines={chromium,firefox,webkit};
const selectedEngines=(process.env.WUT_RUNTIME_ENGINES||'chromium,firefox,webkit').split(',');
assert.ok(selectedEngines.length&&new Set(selectedEngines).size===selectedEngines.length&&selectedEngines.every(name=>runtimeEngines[name]),'valid nonempty runtime engine selection');
report.dialogRegressionOnly=raceOnly;
const dialogBase='/__owned_dialog_delivery__/',dialogSource=join(output,'dialog-fixture/source'),dialogDist=join(output,'dialog-fixture/dist');
await mkdir(dialogSource,{recursive:true});
await Promise.all(['src','public'].map(path=>cp(join(root,path),join(dialogSource,path),{recursive:true})));
await writeFile(join(dialogSource,'index.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="runtime-app"></div><script type="module" src="/delivery-fixture.js"></script></html>');
// Only delivery is held. Each original method first finishes its real storage,
// digest/schema validation and value production. No backend or save is fabricated.
await writeFile(join(dialogSource,'delivery-fixture.js'),`
import { OwnedLocalSaves } from './src/runtime/local-saves.ts';
const releases=new Map();
const gate=window.ownedDialogDelivery={armed:null,held:{},trace:[],
 arm(method,label){if(this.armed||this.held[label])throw new Error('delivery-gate-already-armed');this.armed={method,label};},
 release(label){const release=releases.get(label);if(!release)throw new Error('delivery-not-held');releases.delete(label);this.held[label].released=true;release();}
};
for(const method of ['list','read']){
 const original=OwnedLocalSaves.prototype[method];
 OwnedLocalSaves.prototype[method]=async function(...args){
  const armed=gate.armed?.method===method?gate.armed:null;if(armed)gate.armed=null;
  let value,error;try{value=await original.apply(this,args);}catch(caught){error=caught;}
  if(armed){
   const record={label:armed.label,method,originalCompleted:true,outcome:error?'rejected':'resolved',value:error?null:value};
   gate.held[armed.label]={...record,released:false};gate.trace.push(record);
   await new Promise(resolve=>releases.set(armed.label,resolve));
  }
  if(error)throw error;return value;
 };
}
await import('./src/runtime/main.ts');
window.ownedDialogFixtureReady=true;
`);
await build({configFile:false,root:dialogSource,base:dialogBase,logLevel:'error',build:{outDir:dialogDist,emptyOutDir:true,target:['chrome109','firefox115','safari16.4'],assetsInlineLimit:0}});
report.dialogFixture={base:dialogBase,sourceMainSha256:hash(await readFile(join(dialogSource,'src/runtime/main.ts'))),sourceBridgeSha256:hash(await readFile(join(dialogSource,'src/runtime/local-saves.ts'))),deliveryOnly:true,realStorage:true};
const rules=[];let current,corruptWasm=false;
for(const line of (await readFile(join(dist,'_headers'),'utf8')).split('\n')){
 if(line.startsWith('/')){current={path:line.trim(),headers:{}};rules.push(current);}
 else if(current&&/^\s+\S/.test(line)){const [name,...value]=line.trim().split(':');current.headers[name]=value.join(':').trim();}
}
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.wasm':'application/wasm','.png':'image/png','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 for(const rule of rules)if(rule.path.endsWith('*')?url.pathname.startsWith(rule.path.slice(0,-1)):url.pathname===rule.path)for(const[k,v]of Object.entries(rule.headers))res.setHeader(k,v);
 if(url.pathname.endsWith('/index.html')){res.writeHead(301,{Location:url.pathname.slice(0,-10)+url.search}).end();return;}
 if(url.pathname==='/owned-csp-probe.js'){res.setHeader('Content-Type','text/javascript');res.end('try { window.ownedEvalResult = { allowed: true, value: eval("2+2") }; } catch(error) { window.ownedEvalResult = { allowed: false, name: error.name }; }');return;}
 const servingRoot=url.pathname.startsWith(dialogBase)?dialogDist:dist;
 const requestPath=servingRoot===dialogDist?url.pathname.slice(dialogBase.length):url.pathname;
 let path=resolve(servingRoot,'.'+(requestPath.startsWith('/')?requestPath:'/'+requestPath));
 if(path!==servingRoot&&!path.startsWith(servingRoot+'/')){res.writeHead(403).end();return;}
 try{if((await stat(path)).isDirectory())path=join(path,'index.html');let bytes=await readFile(path);if(corruptWasm&&path.endsWith('/orbit-core.wasm')){bytes=Buffer.from(bytes);bytes[bytes.length-1]^=1;}res.setHeader('Content-Type',mime[extname(path)]||'application/octet-stream');res.end(bytes);}catch{res.writeHead(404).end();}
});
const sockets=new Set();server.on('connection',socket=>{sockets.add(socket);socket.once('close',()=>sockets.delete(socket));});
await new Promise(done=>server.listen(0,'127.0.0.1',done));const port=server.address().port,origin=`http://127.0.0.1:${port}`;report.origin=origin;
async function stopOrigin(){if(!server.listening)return;await new Promise((done,reject)=>{server.close(error=>error?reject(error):done());for(const socket of sockets)socket.destroy();});}
async function startOrigin(){if(!server.listening)await new Promise((done,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.off('error',reject);done();});});}
let assertions=0;
const equal=(actual,expected,label)=>{assert.deepEqual(actual,expected,label);assertions++;};
const check=(value,label)=>{assert.ok(value,label);assertions++;};
const wait=async(fn,label,timeout=15000)=>{const end=Date.now()+timeout;while(Date.now()<end){if(await fn())return;await new Promise(done=>setTimeout(done,50));}throw new Error('Timed out: '+label);};
const observations=new WeakMap();
async function observeNativeState(page,label){
 const result=observations.get(page);if(!result)return;
 const value=await page.evaluate(label=>window.ownedRuntimeSnapshot?.({type:label},'harness'),label);
 if(value){if(result.nativeObservation.length<1000)result.nativeObservation.push({...value,receivedAt:new Date().toISOString()});else result.nativeObservationDropped++;}
}
async function observeNativeLifecycle(page,result){
 result.nativeObservation=[];result.nativeObservationDropped=0;observations.set(page,result);
 await page.exposeBinding('ownedRuntimeObserve',({frame},value)=>{if(frame!==page.mainFrame())return;if(result.nativeObservation.length<1000)result.nativeObservation.push({...value,receivedAt:new Date().toISOString()});else result.nativeObservationDropped++;});
 await page.addInitScript(()=>{
  const documentId=crypto.randomUUID();
  const snapshot=window.ownedRuntimeSnapshot=(event,phase)=>({documentId,event:event.type,phase,at:performance.now(),timeOrigin:performance.timeOrigin,
   full:document.fullscreenElement?.tagName??null,rootFullscreen:document.fullscreenElement===document.documentElement,classes:document.body?.className??null,
   dialogOpen:document.querySelector('#fullscreen-dialog')?.open??null,target:event.target?.id??null,targetClass:typeof event.target?.className==='string'?event.target.className:null,
   targetMode:event.target?.dataset?.mode??null,trusted:event.isTrusted??null,visible:!document.hidden,focused:document.hasFocus(),viewport:{width:innerWidth,height:innerHeight},
   visualViewport:visualViewport?{width:visualViewport.width,height:visualViewport.height,scale:visualViewport.scale}:null});
  const send=(event,phase)=>{void window.ownedRuntimeObserve(snapshot(event,phase)).catch(()=>{});};
  for(const name of ['fullscreenchange','click','close','cancel','resize'])addEventListener(name,event=>{send(event,'capture');requestAnimationFrame(()=>send(event,'next-frame'));},true);
 });
 result.downloads=[];page.on('download',download=>result.downloads.push({at:new Date().toISOString(),name:download.suggestedFilename()}));
}
async function saveOf(page,index,tag){await observeNativeState(page,'before-download:'+tag);const downloadPromise=page.waitForEvent('download');await page.locator('.game').nth(index).locator('.save-game').click();const download=await downloadPromise;await observeNativeState(page,'download-event:'+tag);const path=join(output,tag+'.json');await download.saveAs(path);await observeNativeState(page,'after-download:'+tag);return JSON.parse(await readFile(path,'utf8'));}
async function waitFullscreenState(page,mode,viewport=null){
 await wait(()=>page.evaluate(({mode,viewport})=>{
  const plain=document.body.classList.contains('fullscreen-plain'),tabs=document.body.classList.contains('fullscreen-tabs');
  const nativeReady=mode?document.fullscreenElement===document.documentElement:document.fullscreenElement===null;
  const classesReady=mode==='plain'?plain&&!tabs:mode==='tabs'?tabs&&!plain:!plain&&!tabs;
  const viewportReady=!viewport||innerWidth===viewport.width&&innerHeight===viewport.height;
  const exit=document.querySelector('.exit-fullscreen'),exitVisible=!!exit&&getComputedStyle(exit).display!=='none'&&exit.getBoundingClientRect().height>0;
  return nativeReady&&classesReady&&viewportReady&&!document.querySelector('#fullscreen-dialog').open&&exitVisible===!!mode;
 },{mode,viewport}),'native fullscreen, application classes and actual viewport ready: '+(mode??'ordinary window'));
 await observeNativeState(page,'ready:'+(mode??'ordinary')+(viewport?':'+viewport.width+'x'+viewport.height:''));
}
async function fullscreenGeometry(page){return page.evaluate(()=>({viewport:{width:innerWidth,height:innerHeight},panes:[...document.querySelectorAll('.game:not([hidden])')].map(game=>{const rect=node=>{const r=node.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};return {id:game.dataset.instance,card:rect(game),board:rect(game.querySelector('.game-board')),canvas:rect(game.querySelector('canvas'))};})}));}
const geometryFits=value=>value.panes.length===4&&value.panes.every(({card,board,canvas})=>canvas.width>=40&&Math.abs(canvas.width-canvas.height)<1&&card.x>=0&&card.y>=0&&card.right<=value.viewport.width+1&&card.bottom<=value.viewport.height+1&&canvas.x>=board.x-.5&&canvas.y>=board.y-.5&&canvas.right<=board.right+.5&&canvas.bottom<=board.bottom+.5);
async function dialogRegressions(browser,name){
 const results=[];
 for(const scenario of ['read-close-reopen','list-cancel']){
  const row={scenario,status:'running',pageErrors:[],offOriginRequests:[]};results.push(row);
  const context=await browser.newContext({viewport:{width:1100,height:900},acceptDownloads:true});
  await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===origin)return route.continue();row.offOriginRequests.push(url.origin);return route.abort();});
  const page=await context.newPage();page.on('pageerror',error=>row.pageErrors.push(String(error)));
  try{
   await page.goto(origin+dialogBase);await page.waitForFunction(()=>window.ownedDialogFixtureReady===true);
   await page.locator('#add-game').click();await wait(async()=>(await page.locator('.game .status').innerText()).includes('65,536'),'regression owned Worker/WASM ready');await page.locator('.pause-game').click();
   const originalId=await page.locator('.game').getAttribute('data-instance'),saved=await saveOf(page,0,`${name}-${scenario}-source`);
   await page.locator('.save-local-game').click();await wait(async()=>(await page.locator('#global-status').innerText()).startsWith('Saved in Wut Local files'),'regression real local save committed');
   if(scenario==='read-close-reopen'){
    await page.locator('#open-local-saves').click();await page.locator('[data-saved-game]').waitFor();
    await page.evaluate(()=>window.ownedDialogDelivery.arm('read','old-read'));await page.locator('[data-saved-game]').click();
    await page.waitForFunction(()=>window.ownedDialogDelivery.held['old-read']?.originalCompleted===true);
    equal(await page.evaluate(()=>window.ownedDialogDelivery.held['old-read'].value),saved,'held read is the exact real validated save');
    await page.locator('#close-local-saves').click();await page.locator('#open-local-saves').click();await page.locator('[data-saved-game]').waitFor();
    await page.evaluate(()=>window.ownedDialogDelivery.arm('read','current-read'));await page.locator('[data-saved-game]').click();
    await page.waitForFunction(()=>window.ownedDialogDelivery.held['current-read']?.originalCompleted===true);
    await page.evaluate(async()=>{window.ownedDialogDelivery.release('old-read');await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
    row.afterOldDelivery=await page.evaluate(()=>({open:document.querySelector('#local-saves-dialog').open,ids:[...document.querySelectorAll('.game')].map(node=>node.dataset.instance),currentButtonsDisabled:[...document.querySelectorAll('[data-saved-game]')].every(node=>node.disabled)}));
    equal(row.afterOldDelivery,{open:true,ids:[originalId],currentButtonsDisabled:true},'old read cannot close/reopen a newer dialog, launch a game or enable its pending controls');
    await page.evaluate(()=>window.ownedDialogDelivery.release('current-read'));
    await wait(async()=>await page.locator('.game').count()===2&&(await page.locator('.game .status').last().innerText()).includes('65,536'),'only current explicit read opens a copy');
    equal(await page.locator('#local-saves-dialog').evaluate(dialog=>dialog.open),false,'current successful read closes its own dialog');
    equal(await saveOf(page,1,`${name}-${scenario}-copy`),saved,'current copy has the exact stored state');
    equal(await page.locator('.game').first().getAttribute('data-instance'),originalId,'original Worker instance remains');
   }else{
    await page.evaluate(()=>window.ownedDialogDelivery.arm('list','cancelled-list'));await page.locator('#open-local-saves').click();
    await page.waitForFunction(()=>window.ownedDialogDelivery.held['cancelled-list']?.originalCompleted===true);
    equal(await page.evaluate(()=>window.ownedDialogDelivery.held['cancelled-list'].value.length),1,'held list came from one real saved namespace');
    await page.keyboard.press('Escape');equal(await page.locator('#local-saves-dialog').evaluate(dialog=>dialog.open),false,'native Escape cancels the pending dialog');
    await page.evaluate(async()=>{window.ownedDialogDelivery.release('cancelled-list');await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
    row.afterCancelledDelivery=await page.evaluate(()=>({open:document.querySelector('#local-saves-dialog').open,entries:document.querySelectorAll('[data-saved-game]').length}));
    equal(row.afterCancelledDelivery,{open:false,entries:0},'cancelled list cannot repopulate the dismissed dialog');
    await page.locator('#open-local-saves').click();await page.locator('[data-saved-game]').waitFor();equal(await page.locator('[data-saved-game]').count(),1,'a fresh explicit open reads the saved namespace normally');
   }
   equal(row.pageErrors,[],'held-delivery regression has no page errors');equal(row.offOriginRequests,[],'held-delivery regression has no off-origin requests');row.status='passed';
  }catch(error){row.status='failed';row.error=String(error.stack||error);await page.screenshot({path:join(output,`${name}-${scenario}-failure.png`),fullPage:true}).catch(()=>{});}
  finally{row.trace=await page.evaluate(()=>window.ownedDialogDelivery?.trace??[]).catch(()=>[]);await context.close();}
 }
 return results;
}
try{
 for(const name of selectedEngines){
  const launcher=runtimeEngines[name];
  const result={engine:name,status:'running',blockedRequests:[],pageErrors:[],dialogs:[],screenshots:[]};report.engines.push(result);const initial=assertions;
  const options={headless:true};if(name==='chromium'&&process.env.WUT_TEST_CHROMIUM_EXECUTABLE)options.executablePath=process.env.WUT_TEST_CHROMIUM_EXECUTABLE;
  if(name==='firefox'&&process.env.WUT_TEST_FIREFOX_EXECUTABLE)options.executablePath=process.env.WUT_TEST_FIREFOX_EXECUTABLE;
  if(name==='webkit'&&process.env.WUT_TEST_WEBKIT_EXECUTABLE)options.executablePath=process.env.WUT_TEST_WEBKIT_EXECUTABLE;
  const browser=await launcher.launch(options);result.version=browser.version();
  if(!raceOnly){
  const context=await browser.newContext({viewport:{width:1360,height:1100},acceptDownloads:true});
  context.on('request',request=>{const url=new URL(request.url());if(url.protocol!=='blob:'&&url.origin!==origin)result.blockedRequests.push(url.origin);});
  await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===origin)return route.continue();return route.abort();});
  const page=await context.newPage();page.on('pageerror',e=>result.pageErrors.push(String(e)));
  await observeNativeLifecycle(page,result);
  const confirmAction = async (message) => {
    const dialog = page.locator('#confirm-dialog[open]');
    await dialog.waitFor();
    const text = await dialog.locator('p').innerText();
    check(text.includes(message), 'expected confirmation for ' + message);
    result.dialogs.push({type:'confirm',text});
    await dialog.locator('[value=accept]').click();
  };
  try{
   const response=await page.goto(origin+'/runtime/');equal(response.status(),200,'built runtime route responds');
   check(response.headers()['content-security-policy'].includes("'wasm-unsafe-eval'"),'WASM compile policy explicit');
   check(!response.headers()['content-security-policy'].includes("'unsafe-eval'"),'JavaScript eval remains forbidden');
   const initialDocument=await page.evaluateHandle(()=>document);
   const documentNonce=await page.evaluate(()=>window.ownedRuntimeSnapshot({type:'identity'},'harness').documentId);
   result.documentIdentity={initial:{nonce:documentNonce,timeOrigin:await page.evaluate(()=>performance.timeOrigin)}};
   await page.evaluate(()=>new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='/owned-csp-probe.js';script.onload=resolve;script.onerror=reject;document.head.append(script);}));
   equal(await page.evaluate(()=>window.ownedEvalResult),{allowed:false,name:'EvalError'},'real page CSP rejects JavaScript eval');
   await page.locator('#add-game').click();await wait(async()=> (await page.locator('.game .status').first().innerText()).includes('65,536'),'real WASM/worker initialized');
   await page.locator('.game .pause-game').first().click();
   const before=await saveOf(page,0,`${name}-before`);equal(before.score,0,'initial real game score');
   const box=await page.locator('.game canvas').first().boundingBox();check(box&&box.width>0,'rendered canvas hit bounds');
   await page.mouse.click(box.x+before.x*box.width,box.y+before.y*box.height);
   await wait(async()=> (await page.locator('.game .score').first().innerText()).startsWith('Caught 1'),'native pointer triggers WASM hit check');
   const first=await saveOf(page,0,`${name}-first`);equal(first.score,1,'actual caught orb saved');equal(first.misses,0,'pointer hit was not missed');
   const ids=[];ids.push(await page.locator('.game').first().getAttribute('data-instance'));
   for(let i=1;i<4;i++){await page.locator('#add-game').click();
    if (await page.locator('#confirm-dialog').isVisible()) await confirmAction('device hint recommends');
    await wait(async()=> (await page.locator('.game .status').nth(i).innerText()).includes('65,536'),`worker ${i+1} ready`);await page.locator('.game .pause-game').nth(i).click();ids.push(await page.locator('.game').nth(i).getAttribute('data-instance'));if(i===1){await page.locator('#layout').selectOption('2');equal(await page.locator('.game:visible').count(),2,'two live panes');}}
   equal(new Set(ids).size,4,'four live instances distinct');await page.locator('#layout').selectOption('4');equal(await page.locator('.game:visible').count(),4,'four real panes');
   for(let i=1;i<4;i++)equal((await saveOf(page,i,`${name}-independent-${i}`)).score,0,'unrelated instance score preserved');
   await page.locator('.strip button').nth(0).click();await page.locator('#layout').selectOption('1');await page.locator('.strip button').nth(2).click();await page.locator('.strip button').nth(0).click();
   equal((await saveOf(page,0,`${name}-after-switch`)).score,1,'switching retains game state');
   result.documentIdentity.afterSwitch={sameDocument:await page.evaluate(original=>original===document,initialDocument),nonce:await page.evaluate(()=>window.ownedRuntimeSnapshot({type:'identity'},'harness').documentId),timeOrigin:await page.evaluate(()=>performance.timeOrigin)};
   equal(result.documentIdentity.afterSwitch.sameDocument,true,'switching retains the actual original Document');equal(result.documentIdentity.afterSwitch.nonce,documentNonce,'switching preserves the per-document nonce');
   equal(await page.locator('.game').evaluateAll(nodes=>nodes.map(n=>n.dataset.instance)),ids,'switching preserves every live instance');
   const ordinaryViewport=await page.evaluate(()=>({width:innerWidth,height:innerHeight}));
   await page.locator('#fullscreen').click();await page.locator('#fullscreen-dialog').waitFor({state:'visible'});await page.locator('[data-mode="tabs"]').click();
   await wait(async()=>await page.evaluate(()=>!!document.fullscreenElement)||/not granted|does not expose/.test(await page.locator('#global-status').innerText()),'fullscreen result');
   result.fullscreenGranted=await page.evaluate(()=>!!document.fullscreenElement);
    if(result.fullscreenGranted){
     await waitFullscreenState(page,'tabs');
     await page.locator('#layout').selectOption('4');await wait(async()=>geometryFits(await fullscreenGeometry(page)),'four square panes fit fullscreen viewport');
     result.fullscreenFourPanes=await fullscreenGeometry(page);check(geometryFits(result.fullscreenFourPanes),'all four fullscreen panes are visible, square and within their actual boards');
     const tabsPath=join(output,`${name}-fullscreen-tabs.png`);await page.screenshot({path:tabsPath});result.screenshots.push(tabsPath);
     // Native window managers may reject resizing an already-fullscreen window.
     // Use the real Exit action, resize the ordinary window, then request fullscreen again.
     await page.locator('.exit-fullscreen').click();await waitFullscreenState(page,null,ordinaryViewport);
     const compactWindow={width:640,height:900};await page.setViewportSize(compactWindow);await waitFullscreenState(page,null,compactWindow);
     await page.locator('#fullscreen').click();await page.locator('#fullscreen-dialog').waitFor({state:'visible'});await page.locator('[data-mode="tabs"]').click();await waitFullscreenState(page,'tabs');
     await wait(async()=>geometryFits(await fullscreenGeometry(page)),'measured four-pane geometry after compact-window request');
     result.compactFullscreen=await fullscreenGeometry(page);result.compactFullscreen.requestedWindow={width:640,height:900};result.compactFullscreen.requestHonored=result.compactFullscreen.viewport.width===640&&result.compactFullscreen.viewport.height===900;
     check(geometryFits(result.compactFullscreen),'four panes fit the actual fullscreen viewport without distorting game coordinates');
     check(result.compactFullscreen.panes.some(({board,canvas})=>board.width-canvas.width>1||board.height-canvas.height>1),'compact sample uses actual letterboxing');
     const other=await saveOf(page,3,`${name}-compact-before-hit`),target=await page.locator('.game canvas').nth(3).boundingBox();
     await page.mouse.click(target.x+other.x*target.width,target.y+other.y*target.height);await wait(async()=>(await page.locator('.game .score').nth(3).innerText()).startsWith('Caught 1'),'letterboxed native pointer reaches the actual WASM orb');
     equal((await saveOf(page,3,`${name}-compact-after-hit`)).score,1,'letterboxed pointer mapping changes only the intended game');
     await page.locator('.strip button').nth(1).click();await page.locator('.strip button').nth(0).click();
     await waitFullscreenState(page,'tabs');await wait(async()=>geometryFits(await fullscreenGeometry(page)),'four measured panes remain native fullscreen before options');
     const optionsClicks=()=>result.nativeObservation.filter(event=>event.phase==='capture'&&event.event==='click'&&event.target==='fullscreen-options'&&event.trusted===true&&event.documentId===documentNonce).length;
     const clicksBefore=optionsClicks();await observeNativeState(page,'before-options-click');await page.locator('#fullscreen-options').click();
     await wait(async()=>await page.locator('#fullscreen-dialog').evaluate(dialog=>dialog.open)&&await page.locator('[data-mode="plain"]').isVisible(),'single real options click opens the actual fullscreen dialog');
     await wait(()=>optionsClicks()===clicksBefore+1,'trusted options click target recorded');equal(optionsClicks(),clicksBefore+1,'exactly one trusted click reached the options control');
     await observeNativeState(page,'options-dialog-open');await page.locator('[data-mode="plain"]').click();await waitFullscreenState(page,'plain');equal(await page.locator('body').evaluate(body=>body.classList.contains('fullscreen-plain')),true,'mode changes while already fullscreen');equal(await page.locator('.strip').isVisible(),false,'plain mode actually hides strip');
     await wait(async()=>geometryFits(await fullscreenGeometry(page)),'plain fullscreen geometry');const plainPath=join(output,`${name}-fullscreen-plain.png`);await page.screenshot({path:plainPath});result.screenshots.push(plainPath);
     await page.locator('.exit-fullscreen').click();await waitFullscreenState(page,null,compactWindow);await page.setViewportSize(ordinaryViewport);await waitFullscreenState(page,null,ordinaryViewport);equal(await page.locator('.game').evaluateAll(nodes=>nodes.map(n=>n.dataset.instance)),ids,'fullscreen switch retains live instances');
     result.documentIdentity.afterFullscreen={sameDocument:await page.evaluate(original=>original===document,initialDocument),nonce:await page.evaluate(()=>window.ownedRuntimeSnapshot({type:'identity'},'harness').documentId),timeOrigin:await page.evaluate(()=>performance.timeOrigin)};
     equal(result.documentIdentity.afterFullscreen.sameDocument,true,'fullscreen transitions retain the actual original Document');equal(result.documentIdentity.afterFullscreen.nonce,documentNonce,'fullscreen transitions preserve the per-document nonce');
    }
   await page.locator('#layout').selectOption('4');const capture=join(output,`${name}-four-games.png`);await page.screenshot({path:capture,fullPage:true});result.screenshots.push(capture);
   await page.locator('#save-file').setInputFiles({name:'owned.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(first))});
   await confirmAction('device hint recommends');
   await wait(async()=>await page.locator('.game').count()===5&&(await page.locator('.game .status').last().innerText()).includes('65,536'),'restore into independent new worker');
   equal(await saveOf(page,4,`${name}-restored`),first,'save restoration preserves exact state');equal(await page.locator('.game .pause-game').last().innerText(),'Resume','restored game waits for explicit resume');
   await page.locator('#save-file').setInputFiles({name:'future.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...first,schema:99}))});await wait(async()=> (await page.locator('#global-status').innerText()).includes('invalid-or-future-save'),'reject future save');equal(await page.locator('.game').count(),5,'invalid save preserves existing game list');
   await page.locator('.strip button').first().click();const renderer=page.locator('.game .renderer').first();await renderer.selectOption('webgl2');
   await wait(async()=>['webgl2','canvas2d'].includes(await renderer.inputValue()),'renderer result');result.webgl2=await renderer.inputValue()==='webgl2'?'rendered':'unavailable';
    if(result.webgl2==='rendered'){result.webgl2='context-created-pixels-pending';result.webgl2Context=await page.locator('.game canvas').first().evaluate(canvas=>canvas.getContext('webgl2').getContextAttributes());const path=join(output,`${name}-webgl2.png`),pixels=await page.locator('.game canvas').first().screenshot({path});result.webgl2Pixels=screenshotPixel(pixels,first.x,first.y);check(result.webgl2Pixels.rgba[1]>150&&result.webgl2Pixels.rgba[3]===255,'actual composited WebGL2 orb screenshot pixels');result.screenshots.push(path);result.webgl2='rendered';}
   if (result.webgl2 === 'rendered') {
     const beforeSize = await page.locator('.game canvas').first().boundingBox();
     for (const [mode, side] of [['ultra', 144], ['original', 512]]) {
       await page.selectOption('#performance', mode);
       await page.waitForFunction(side => {
         const gl = document.querySelector('.game canvas').getContext('webgl2');
         const viewport = gl.getParameter(gl.VIEWPORT);
         return gl.drawingBufferWidth === side && gl.drawingBufferHeight === side && viewport[2] === side && viewport[3] === side;
       }, side);
       equal(await page.locator('.game canvas').first().boundingBox(), beforeSize, 'WebGL buffer limits preserve board geometry');
     }
   }
   equal((await saveOf(page,0,`${name}-renderer-change`)).score,1,'renderer choice preserves worker state');
    const keyboardCanvas=page.locator('.game canvas').first(),cursor=page.locator('.game .pointer-cursor').first();await keyboardCanvas.focus();
    const cursorStart=await cursor.evaluate(node=>parseFloat(node.style.left));await keyboardCanvas.press('ArrowRight');
    result.keyboardCursor=await cursor.evaluate(node=>({x:parseFloat(node.style.left),y:parseFloat(node.style.top),opacity:getComputedStyle(node).opacity}));
    check(Math.abs(result.keyboardCursor.x-cursorStart-3)<.001,'real arrow key visibly moves the retained target by its declared amount');equal(result.keyboardCursor.opacity,'1','focused keyboard target is visible');
    await keyboardCanvas.press('ArrowLeft');await keyboardCanvas.press('Space');await wait(async()=>(await page.locator('.game .score').first().innerText()).startsWith('Caught 2'),'real Space key activates the visible target');
    equal((await saveOf(page,0,`${name}-keyboard-hit`)).score,2,'keyboard target reaches the real WASM hit logic');
    await keyboardCanvas.focus();const cursorPath=join(output,`${name}-keyboard-cursor.png`);await keyboardCanvas.screenshot({path:cursorPath});result.screenshots.push(cursorPath);
    await page.locator('.strip button').nth(1).click();await page.locator('.game .close-game').nth(1).click();await confirmAction('Close this live instance');
    await wait(async()=>await page.locator('.game').count()===4,'confirmed close completes');equal(await page.locator('.game').count(),4,'explicit close removes one instance');await page.locator('.strip button').first().click();equal((await saveOf(page,0,`${name}-after-other-close`)).score,2,'closing other game preserves score');
    const localSnapshot=await saveOf(page,0,`${name}-before-local-save`);
    await page.locator('.game .save-local-game').first().click();
    await wait(async()=> (await page.locator('#global-status').innerText()).startsWith('Saved in Wut Local files'),'explicit local save completes');
    await page.locator('#open-local-saves').click();await page.locator('[data-saved-game]').waitFor();
    equal(await page.locator('[data-saved-game]').count(),1,'one explicit local save is listed');
    const originalSaveId=await page.locator('[data-saved-game]').getAttribute('data-saved-game');
    await page.locator('[data-saved-game]').click();
    await confirmAction('device hint recommends');
    await wait(async()=>await page.locator('.game').count()===5&&(await page.locator('.game .status').last().innerText()).includes('65,536'),'local save opens a new worker copy');
    equal(await saveOf(page,4,`${name}-local-copy`),localSnapshot,'local save restores exact paused state');
    equal(await page.locator('.game .pause-game').last().innerText(),'Resume','local restored copy waits for explicit resume');
    equal((await saveOf(page,0,`${name}-source-after-copy`)),localSnapshot,'opening saved copy leaves original live state intact');
    await page.locator('.game .save-local-game').last().click();
    await wait(async()=>!(await page.locator('.game .save-local-game').last().isDisabled()),'save copied worker into a separate owned folder');
    await page.locator('#open-local-saves').click();await wait(async()=>await page.locator('[data-saved-game]').count()===2,'saved copy allocates its own folder');
    const savedFolderIds=await page.locator('[data-saved-game]').evaluateAll(nodes=>nodes.map(node=>node.dataset.savedGame));
    equal(new Set(savedFolderIds).size,2,'two owned saves have distinct game folder identities');
    await page.locator('#close-local-saves').click();await page.reload();
    let oldDocumentUsable=false,oldDocumentError=null;try{oldDocumentUsable=await page.evaluate(original=>original===document,initialDocument);}catch(error){oldDocumentError=String(error.message).slice(0,400);}
    result.documentIdentity.afterRealReload={sameDocument:oldDocumentUsable,oldHandleError:oldDocumentError,nonce:await page.evaluate(()=>window.ownedRuntimeSnapshot({type:'identity'},'harness').documentId),timeOrigin:await page.evaluate(()=>performance.timeOrigin)};
    equal(result.documentIdentity.afterRealReload.sameDocument,false,'actual explicit reload invalidates the old Document identity');check(result.documentIdentity.afterRealReload.nonce!==documentNonce,'actual explicit reload creates a different per-document nonce');await initialDocument.dispose();
    equal(await page.locator('.game').count(),0,'reload does not pretend live workers survived');
    await page.locator('#open-local-saves').click();await page.locator(`[data-saved-game="${originalSaveId}"]`).waitFor();
    await page.locator(`[data-saved-game="${originalSaveId}"]`).click();await wait(async()=>(await page.locator('.game .status').first().innerText()).includes('65,536'),'saved worker state reopens after new document');
    equal(await saveOf(page,0,`${name}-local-after-reload`),localSnapshot,'local bytes survive a fresh runtime document');
    result.localSave={folders:savedFolderIds,documentReloadReadback:true,processRestart:'covered by storage module separately; not performed in this UI case'};
    // Request interception bypasses Firefox's service worker navigation path.
    // Stop the real owned origin instead of emulating offline through Playwright.
    await context.unroute('**/*');
    await page.goto(origin+'/');result.offlineSetup=await page.evaluate(async()=>{const registration=await navigator.serviceWorker.ready;return new Promise((resolve,reject)=>{const channel=new MessageChannel();const timer=setTimeout(()=>reject(new Error('shell-readiness-timeout')),15000);channel.port1.onmessage=event=>{clearTimeout(timer);channel.port1.close();event.data.ready===true?resolve({ready:true,build:event.data.build,activeState:registration.active.state,activeScript:registration.active.scriptURL}):reject(new Error('shell-not-ready'));};registration.active.postMessage({type:'WUT_SHELL_STATUS'},[channel.port2]);});});
    await page.reload();await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
    result.offlineSetup.controller=await page.evaluate(()=>({state:navigator.serviceWorker.controller.state,script:navigator.serviceWorker.controller.scriptURL}));
    equal(result.offlineSetup.controller.script,result.offlineSetup.activeScript,'exact installed worker controls the offline test document');
    await stopOrigin();equal(server.listening,false,'owned origin listener really stopped');
    let originUnavailable=false;try{await fetch(origin+'/uncached-origin-control',{signal:AbortSignal.timeout(5000)});}catch{originUnavailable=true;}
    equal(originUnavailable,true,'independent uncached Node request cannot reach stopped origin');
    result.offlineUncached=await page.evaluate(async()=>{try{await fetch('/runtime/uncached-negative-'+crypto.randomUUID(),{cache:'no-store',signal:AbortSignal.timeout(5000)});return {failed:false};}catch(error){return {failed:true,name:error.name};}});
    equal(result.offlineUncached.failed,true,'uncached browser request fails with the listener stopped');
    await page.goto(origin+'/runtime/?lang=th');await page.locator('#add-game').click();await wait(async()=> (await page.locator('.game .status').innerText()).includes('65,536'),'owned WASM starts with the actual origin unavailable');equal(await page.locator('html').getAttribute('lang'),'th','offline localized runtime route');equal(await page.locator('.game').count(),1,'real offline worker/game started');result.offlineRuntimePassed=true;result.offlineMethod='stopped-loopback-listener-and-sockets';
    await page.locator('#open-local-saves').click();await page.locator(`[data-saved-game="${originalSaveId}"]`).waitFor();await page.locator(`[data-saved-game="${originalSaveId}"]`).click();await wait(async()=>await page.locator('.game').count()===2&&(await page.locator('.game .status').last().innerText()).includes('65,536'),'actual local saved game restores while origin is stopped');equal(await saveOf(page,1,`${name}-local-offline`),localSnapshot,'offline saved game readback is exact');result.localSave.offlineReadback=true;
    await startOrigin();
   equal(result.pageErrors,[],'no unexpected page error');equal(result.blockedRequests,[],'zero off-origin requests');result.status='passed';
  }catch(error){result.status='failed';result.error=String(error.stack||error);await page.screenshot({path:join(output,`${name}-failure.png`),fullPage:true}).catch(()=>{});}
   finally{await observeNativeState(page,'end-main-scenario').catch(()=>{});await context.close();await startOrigin();}
  const bad=await browser.newContext();const badPage=await bad.newPage();
  try{corruptWasm=true;await badPage.goto(origin+'/runtime/');await badPage.locator('#add-game').click();await wait(async()=> (await badPage.locator('.game .status').innerText()).includes('owned-module-integrity-failed'),'corrupted module rejected');result.corruptedModuleRejected=true;assertions++;}
  catch(error){result.status='failed';result.integrityError=String(error.stack||error);}
  finally{corruptWasm=false;await bad.close();}
  }else result.status='passed';
  result.dialogRaces=await dialogRegressions(browser,name);
  if(result.dialogRaces.some(row=>row.status!=='passed'))result.status='failed';
  await browser.close();
  result.assertions=assertions-initial;
 }
  report.inputsAfter=await inputHashes();equal(report.inputsAfter,report.inputs,'all runtime/build/test inputs unchanged during execution');
  report.status=report.engines.every(e=>e.status==='passed')?'passed':'failed';
 }finally{await stopOrigin();report.assertions=assertions;report.finished=new Date().toISOString();await writeFile(join(output,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({status:report.status,assertions,engines:report.engines.map(({engine,status,assertions,webgl2,fullscreenGranted,error,integrityError})=>({engine,status,assertions,webgl2,fullscreenGranted,error,integrityError})),report:join(output,'report.json')}));
if(report.status!=='passed')process.exitCode=1;
