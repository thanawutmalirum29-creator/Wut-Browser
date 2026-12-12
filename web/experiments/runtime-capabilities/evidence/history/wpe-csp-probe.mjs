import { webkit } from '/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
import { startServer } from '../../Wut-Browser-web-capabilities/web/experiments/runtime-capabilities/serve.mjs';
import { writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const out=new URL('./',import.meta.url), report={schema:1,started:new Date().toISOString(),scope:'Targeted actual WPE screenshot/CSP diagnostic only; unchanged capability source, no game/probe/Worker execution, no API override, no policy relaxation.',console:[],steps:[]};
const server=await startServer(); let browser,context,page;
try {
  browser=await webkit.launch({headless:true,executablePath:process.env.WUT_TEST_WEBKIT_EXECUTABLE}); report.version=browser.version();
  context=await browser.newContext({ignoreHTTPSErrors:false,viewport:{width:1100,height:950}});
  await context.addInitScript(()=>{
    window.__cspObservation={phase:'load',events:[],styles:[],workers:0};
    document.addEventListener('securitypolicyviolation',event=>window.__cspObservation.events.push({phase:window.__cspObservation.phase,isTrusted:event.isTrusted,effectiveDirective:event.effectiveDirective,violatedDirective:event.violatedDirective,blockedURI:event.blockedURI,disposition:event.disposition,sourceFile:event.sourceFile,lineNumber:event.lineNumber,sample:event.sample,originalPolicy:event.originalPolicy}));
    new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1&&node.tagName==='STYLE')window.__cspObservation.styles.push({phase:window.__cspObservation.phase,text:node.textContent,nonce:node.getAttribute('nonce')});}).observe(document,{subtree:true,childList:true});
  });
  page=await context.newPage();page.on('console',message=>{if(message.type()==='error')report.console.push({text:message.text(),location:message.location()});});page.on('worker',()=>{throw new Error('unexpected-probe-worker');});
  const response=await page.goto(server.url);report.cspHeader=response.headers()['content-security-policy'];
  await page.waitForFunction(()=>document.querySelector('h1').textContent.length>0);
  const observed=()=>page.evaluate(()=>({native:structuredClone(window.__cspObservation),bodyBackground:getComputedStyle(document.body).backgroundColor,rootBackground:getComputedStyle(document.documentElement).backgroundColor,probeBorderRadius:getComputedStyle(document.querySelector('.probe')).borderRadius,externalStyles:[...document.styleSheets].filter(sheet=>sheet.href).map(sheet=>({href:sheet.href,ruleCount:sheet.cssRules.length})),inlineStyles:document.querySelectorAll('style').length}));
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const baseline=await observed();assert.deepEqual(baseline.native.events,[]);assert.deepEqual(baseline.native.styles,[]);assert.equal(report.console.length,0);report.steps.push({name:'actual-page-load-before-any-screenshot',observation:baseline,consoleCount:report.console.length});
  for(const [name,options]of[['default-screenshot',{}],['caret-initial-animations-allow',{caret:'initial',animations:'allow'}]]){
    const prior=(await observed()).native.events.length;await page.evaluate(name=>{window.__cspObservation.phase=name;},name);
    await page.screenshot({path:new URL(name+'.png',out).pathname,fullPage:true,...options});
    await page.waitForFunction(prior=>window.__cspObservation.events.length>prior,prior,{timeout:3000});
    const after=await observed();assert.equal(after.native.events.length-prior,2);assert(after.native.events.slice(prior).every(event=>event.isTrusted&&event.blockedURI==='inline'&&event.effectiveDirective==='style-src-elem'));
    assert.equal(after.native.styles.at(-1).text,'body {}');assert.equal(after.native.styles.at(-1).nonce,null);
    assert.deepEqual(after.externalStyles,baseline.externalStyles);assert.equal(after.probeBorderRadius,baseline.probeBorderRadius);assert.equal(after.rootBackground,baseline.rootBackground);assert.equal(after.inlineStyles,0);
    report.steps.push({name,options,observation:after,consoleCount:report.console.length});
  }
  const core='/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright-core/lib/coreBundle.js',source=await readFile(core);
  report.playwrightSource={path:core,sha256:createHash('sha256').update(source).digest('hex'),observedImplementation:'inPagePrepareForScreenshots adds inline style text body {} when syncAnimations; wkPage.shouldToggleStyleSheetToSyncAnimations returns true independently of public caret/animations options.'};
  report.status='attributed-native-csp-errors-to-playwright-screenshot-style';
}catch(error){report.status='failed';report.error=String(error.stack||error);process.exitCode=1;}
finally{await context?.close();await browser?.close();server.server.closeAllConnections();await new Promise(done=>server.server.close(done));report.finished=new Date().toISOString();await writeFile(new URL('report.json',out),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({status:report.status,started:report.started,finished:report.finished,consoleCount:report.console.length,report:new URL('report.json',out).pathname}));
