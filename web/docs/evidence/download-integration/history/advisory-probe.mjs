import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { engines, frozenBuild, staticOrigin, observe, wait, shellReady, framePath, showLab } from '/workspace/scratch/42faeb953c7a/Wut-Browser-web-download-integration/web/tests/local-runtime-support.mjs';
const out='/workspace/scratch/42faeb953c7a/web-test-tools/download-advisory-probe-first';await mkdir(out,{recursive:false});
const build=await frozenBuild('/workspace/scratch/42faeb953c7a/web-test-tools/download-integration-first/candidate',join(out,'immutable-candidate'));
assert.equal(build.manifest.build,'318b747f48a9cc44916473e2');
const host=await staticOrigin(build),report={schema:1,scope:'Diagnostic-only passive console attribution from three actual owned iframe creations. No warning filter, policy/product mutation, Hello execution or full-suite rerun.',started:new Date().toISOString(),harnessSha256:createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).digest('hex'),build:build.manifest.build,files:build.files,engines:[]};
try{for(const name of ['chromium','firefox']){
 const profile=await mkdtemp(join(tmpdir(),'wut-advisory-'+name+'-')),row={engine:name,phase:'bootstrap',pageErrors:[],console:[],offOriginRequests:[],events:[],snapshots:[]};report.engines.push(row);let context;const pending=[];
 try{
  const executablePath=process.env['WUT_TEST_'+name.toUpperCase()+'_EXECUTABLE'];context=await engines[name].launchPersistentContext(profile,{headless:true,viewport:{width:1320,height:1000},ignoreHTTPSErrors:false,...(executablePath?{executablePath}:{})});row.version=context.browser().version();
  context.on('page',page=>page.on('console',message=>{
   if(!['warning','error'].includes(message.type()))return;
   const item={type:message.type(),text:message.text(),location:message.location(),pageUrl:page.url(),phase:row.phase};row.events.push(item);
   pending.push(page.evaluate(()=>[...document.querySelectorAll('iframe')].map(f=>({id:f.id,src:f.src,sandbox:f.getAttribute('sandbox'),allow:f.allow,documentUrl:f.contentDocument?.URL??null}))).then(value=>{item.actualFrameReadback=value;},error=>{item.readbackError=String(error);}));
  }));
  await observe(context,host.origin,row,false);const page=await context.newPage();await page.goto(host.origin);await shellReady(page,build.manifest.build);await page.reload();
  row.phase='create-owned-orbit-frame';await page.locator('#open-owned-runtime').click();await wait(()=>page.frames().some(f=>framePath(f)==='/runtime/'),'actual Orbit frame');const orbit=page.frames().find(f=>framePath(f)==='/runtime/');await orbit.locator('#add-game').waitFor();
  row.snapshots.push({phase:row.phase,frames:await page.evaluate(()=>[...document.querySelectorAll('iframe')].map(f=>({id:f.id,src:f.src,sandbox:f.getAttribute('sandbox'),allow:f.allow,documentUrl:f.contentDocument?.URL??null})))});
  row.phase='create-owned-library-frame';await showLab(page);row.snapshots.push({phase:row.phase,frames:await page.evaluate(()=>[...document.querySelectorAll('iframe')].map(f=>({id:f.id,src:f.src,sandbox:f.getAttribute('sandbox'),allow:f.allow,documentUrl:f.contentDocument?.URL??null})))});
  row.phase='create-owned-download-frame';await page.locator('#open-local-downloads').click();await wait(()=>page.frames().some(f=>/\/download-manager\/$/.test(framePath(f))),'actual Download frame');const downloads=page.frames().find(f=>/\/download-manager\/$/.test(framePath(f)));await wait(async()=>!await downloads.locator('#create').isDisabled(),'actual Download UI initialized');
  row.snapshots.push({phase:row.phase,frames:await page.evaluate(()=>[...document.querySelectorAll('iframe')].map(f=>({id:f.id,src:f.src,sandbox:f.getAttribute('sandbox'),allow:f.allow,documentUrl:f.contentDocument?.URL??null})))});
  await Promise.all(pending);assert.equal(row.pageErrors.length,0);assert.equal(row.offOriginRequests.length,0);row.workers=await Promise.all(page.frames().map(async f=>({url:f.url(),count:await f.evaluate(()=>__ownedWorkerObservations.length)})));assert(row.workers.every(r=>r.count===0));row.status='observed';
 }catch(error){row.status='failed-probe';row.error=String(error.stack||error);process.exitCode=1;}
 finally{await context?.close();await Promise.all(pending);await rm(profile,{recursive:true,force:true});row.profileRemoved=true;await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
 }}finally{await host.stop();report.finished=new Date().toISOString();report.status=report.engines.every(r=>r.status==='observed')?'observed':'failed-probe';await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:report.status,engines:report.engines.map(r=>({engine:r.engine,status:r.status,warnings:r.events.length,error:r.error})),report:join(out,'report.json')},null,2));}
