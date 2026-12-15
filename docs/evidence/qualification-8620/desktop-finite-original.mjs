import { chromium } from '/workspace/scratch/7b31a3e72acd/Wut-Browser-followup/desktop/node_modules/playwright-core/index.mjs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { sessions } from '/workspace/scratch/7b31a3e72acd/Wut-Browser-followup/desktop/host/sessions.mjs'
import { hostState } from '/workspace/scratch/7b31a3e72acd/Wut-Browser-followup/desktop/host/state.mjs'
const directory=await mkdtemp(join(tmpdir(),'wut-history-qa-'))
const events=[],pages=[],started=performance.now()
const kind=e=>/Execution context was destroyed|context.*destroyed|Cannot find context/i.test(e?.message)?'context-replaced':/Target.*closed|page.*closed|context.*closed/i.test(e?.message)?'closed':e?.message==='unresponsive'?'unresponsive':/timeout|timed out/i.test(e?.message)?'timeout':e?.code||e?.name||'unknown'
const record=(phase,details={})=>events.push({ms:Math.round(performance.now()-started),phase,...details})
let contextOrdinal=0
const launch=chromium.launchPersistentContext.bind(chromium)
chromium.launchPersistentContext=async(...args)=>{
 const context=await launch(...args),ordinal=contextOrdinal++
 const attach=context.newCDPSession.bind(context)
 context.newCDPSession=async(...targets)=>{
  const session=await attach(...targets),send=session.send.bind(session)
  session.send=async(method,...rest)=>{
   const at=performance.now(),observe=['Page.getLayoutMetrics','Page.captureScreenshot','Emulation.setDeviceMetricsOverride','Emulation.clearDeviceMetricsOverride'].includes(method)
   if(observe)record('cdp-start',{ordinal,method})
   try{const result=await send(method,...rest);if(observe)record('cdp-finished',{ordinal,method,elapsed:Math.round(performance.now()-at)});return result}
   catch(e){if(observe)record('cdp-rejected',{ordinal,method,elapsed:Math.round(performance.now()-at),kind:kind(e)});throw e}
  }
  return session
 }
 return context
}
const store=await hostState(directory),save=store.save.bind(store)
store.save=async rows=>{try{return await save(rows)}catch(e){record('save-rejected',{kind:kind(e)});throw e}}
let pool,reading=false,stopReads=false,completed=0,readFailures=0,operationFailures=0
const ids=[randomBytes(32).toString('hex'),randomBytes(32).toString('hex')]
const origin='https://qa-history.example.test'
try {
 pool=await sessions({directory,store,executablePath:process.env.WUT_CHROMIUM,onPage:async page=>{
  const ordinal=pages.length;pages.push(page)
  for(const type of ['close','crash'])page.on(type,()=>record('page-'+type,{ordinal}))
  page.context().on('close',()=>record('context-close',{ordinal}))
  for(const method of ['waitForFunction','title','goto','goBack','goForward','reload']){
   const original=page[method].bind(page)
   page[method]=async(...args)=>{const at=performance.now();try{const result=await original(...args);if(method!=='title')record(method+'-ok',{ordinal,elapsed:Math.round(performance.now()-at)});return result}catch(e){record(method+'-rejected',{ordinal,elapsed:Math.round(performance.now()-at),kind:kind(e)});throw e}}
  }
  await page.route(origin+'/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Owned history fixture</title><input autofocus><script>window.fixture=true</script>'}))
 }})
 for(const session of ids)await pool.execute({session,op:'open',url:origin+'/',height:360,fps:1})
 const first=pages[0]
 const reader=(async()=>{
  while(!stopReads){
   for(let i=0;i<2;i++){
    if(stopReads)break
    try{await pool.execute({session:ids[i],op:'frame',...(completed%2?{metadataOnly:true}:{capture:{height:360,jpeg:67,fps:1}})})}
    catch(e){readFailures++;if(e.message!=='busy')record('frame-rejected',{ordinal:i,kind:kind(e)})}
    await delay(5)
   }
  }
 })()
 const deadline=performance.now()+23000
 while(completed<1&&performance.now()<deadline&&!first.isClosed()){
  for(const task of [{op:'navigate',url:origin+'/next'},{op:'back'},{op:'forward'},{op:'reload'}]){
   const at=performance.now();try{await pool.execute({session:ids[0],...task})}catch(e){operationFailures++;record('operation-rejected',{op:task.op,elapsed:Math.round(performance.now()-at),kind:kind(e)})}
   if(first.isClosed())break
   await delay(10)
  }
  completed++
 }
 stopReads=true;await reader
 record('result',{completed,readFailures,operationFailures,originalPageClosed:first.isClosed(),pageLaunches:pages.length,sessionCount:pool.count})
} catch(e){record('fixture-failure',{kind:kind(e)})}
finally{stopReads=true;await pool?.stop();chromium.launchPersistentContext=launch;await rm(directory,{recursive:true,force:true,maxRetries:4})}
await writeFile('/workspace/scratch/7b31a3e72acd/evidence/ci-49366700829/windows-history-finite-diagnostic.json',JSON.stringify({scope:'Read-only real Chromium history/concurrent Host reads on exact8620. Linux local diagnostic, not Windows qualification.',events},null,2)+'\n')
console.log(JSON.stringify({result:events.find(e=>e.phase==='result'),failures:events.filter(e=>/rejected|failure/.test(e.phase)),probeResults:events.filter(e=>e.phase.startsWith('waitForFunction')),captureCalls:events.filter(e=>e.phase.startsWith('cdp-')),cleanupClosed:events.filter(e=>e.phase==='page-close').length},null,2))
