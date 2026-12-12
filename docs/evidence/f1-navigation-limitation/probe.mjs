import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { frozenBuild, engines, appReady, shellReady, hash } from '/workspace/scratch/42faeb953c7a/Wut-Browser-web-runtime-tools/web/tests/local-runtime-support.mjs';
import { toolsOrigin } from '/workspace/scratch/42faeb953c7a/Wut-Browser-web-runtime-tools/web/tests/local-runtime-tools-fixture.mjs';
const output='/workspace/scratch/42faeb953c7a/web-test-tools/f1-landscape-navigation-first';
const source='/workspace/shared/wut-lab-main-ci-f99739f/web/raw/16641241867/dist';
const candidate=await frozenBuild(source,join(output,'dist'));assert.equal(candidate.manifest.build,'f1a18ac265fb3e88b4ef7626');assert.equal(candidate.files.length,54);assert.equal(hash(JSON.stringify(candidate.files)),'0d99b144a98d332aa0f7e1b17db11f3ef0d43906318c918488be5ce6d05c0d99');
const profile=await mkdtemp(join(tmpdir(),'wut-tools-nav-probe-')),host=await toolsOrigin(candidate);
const report={schema:1,status:'running',started:new Date().toISOString(),scope:'Focused actual Chromium native sidebar geometry and user input on actual immutable f1 54-file Production artifact; no rebuild, Orbit/game load, product acceptance or device test.',source:candidate,readings:[],console:[],pageErrors:[],offOrigin:[]};let context;
try{
 context=await engines.chromium.launchPersistentContext(profile,{headless:true,viewport:{width:1320,height:1000},ignoreHTTPSErrors:false,executablePath:process.env.WUT_TEST_CHROMIUM_EXECUTABLE});
 report.browser=context.browser().version();const page=await context.newPage();
 page.on('console',m=>{if(['error','warning'].includes(m.type()))report.console.push({type:m.type(),text:m.text()});});page.on('pageerror',e=>report.pageErrors.push(String(e)));context.on('request',r=>{if(new URL(r.url()).origin!==host.origin)report.offOrigin.push(r.url());});
 await page.goto(host.origin);await appReady(page,'0.2.1');await shellReady(page,candidate.manifest.build);await page.reload();
 const read=async phase=>{const value=await page.evaluate(()=>{const rect=n=>{const r=n.getBoundingClientRect(),s=getComputedStyle(n);return{rect:{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom},clientHeight:n.clientHeight,scrollHeight:n.scrollHeight,scrollTop:n.scrollTop,position:s.position,overflowY:s.overflowY,flexShrink:s.flexShrink};};return{width:innerWidth,height:innerHeight,scrollY,scrollHeight:document.documentElement.scrollHeight,rail:rect(document.querySelector('.rail')),nav:rect(document.querySelector('.rail nav')),settings:rect(document.querySelector('[data-nav=settings]')),buttons:[...document.querySelectorAll('.rail nav button')].map(n=>({id:n.dataset.nav,...rect(n)}))};});report.readings.push({phase,...value});};
 await read('desktop-before-resize');await page.setViewportSize({width:812,height:375});await read('landscape-before-native-input');
 try{await page.locator('[data-nav=settings]').click({timeout:1500});report.click={completed:true};}catch(e){report.click={completed:false,error:String(e)};}
 await read('after-native-click-attempt');await page.mouse.move(90,180);await page.mouse.wheel(0,600);
 // One following native animation frame observes the delivered input/layout;
 // it does not alter scroll state or synthesize successful reachability.
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));await read('after-native-wheel-over-rail');
 await page.screenshot({path:join(output,'chromium-landscape.png'),caret:'initial'});
 report.noOwnedRuntimeOrLabFrames = await page.locator('#owned-runtime,#local-runtime-lab,#local-downloads,#local-backups').count() === 0; assert(report.noOwnedRuntimeOrLabFrames); report.status='diagnostic-complete';
} catch(e){report.status='diagnostic-failed';report.error=String(e.stack??e);process.exitCode=1;}
finally{await context?.close();await host.stop();await rm(profile,{recursive:true,force:true});report.requests=host.requests;report.finished=new Date().toISOString();report.probeSha256=hash(await readFile(new URL(import.meta.url)));report.sourcePins={};for(const name of ['local-runtime-support.mjs','local-runtime-tools-fixture.mjs'])report.sourcePins[name]=hash(await readFile('/workspace/scratch/42faeb953c7a/Wut-Browser-web-runtime-tools/web/tests/'+name));await writeFile(join(output,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({status:report.status,click:report.click,readings:report.readings.map(x=>({phase:x.phase,viewport:[x.width,x.height],scrollY:x.scrollY,rail:x.rail,settings:x.settings})),report:join(output,'report.json')}));}
