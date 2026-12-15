'use strict'
// Actual Windows process and OS input. This is not a physical keyboard/IME test.
const assert = require('node:assert/strict')
const {createServer} = require('node:http')
const {once} = require('node:events')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const {execFile,spawn} = require('node:child_process')
const {createWriteStream} = require('node:fs')
const {promisify} = require('node:util')
const {createHash, randomUUID} = require('node:crypto')
const {launch} = require('./desktop-smoke.cjs')
const {cleanupSmoke} = require('./close-app.cjs')
const {exerciseLocal} = require('./windows-keyboard.cjs')
const execFileAsync = promisify(execFile)
const root = path.resolve(__dirname, '../..')
const output = path.resolve(process.env.WUT_FULLSCREEN_EVIDENCE ||
  path.join(root, 'evidence/desktop/fullscreen-native-' + randomUUID()))
const deadlineMs = 10000
const expectedCycles = 20
const fixture = index => `<!doctype html><meta charset="utf-8"><title>Owned P0 ${index}</title>
<style>html,body{margin:0;min-height:100%;background:${index ? '#573062' : '#164b63'};color:white;font:24px sans-serif}main{padding:32px}h1{font-size:32px}button{font:inherit;padding:24px}</style>
<main><h1>Owned native tab ${index}</h1><p id="marker">P0</p><button id="target">Native target ${index}</button><p><textarea id="text-target" style="font:24px sans-serif;width:80%;height:90px"></textarea></p></main>
<script>
window.documentId=crypto.randomUUID();window.clicks=0;window.keys=[];window.ticks=0;
target.onclick=e=>{if(e.isTrusted)window.clicks++;marker.textContent='Trusted clicks '+window.clicks};
addEventListener('keydown',e=>{keys.push({key:e.key,trusted:e.isTrusted});if(['Escape','F11'].includes(e.key))e.preventDefault()});
function tick(){ticks++;requestAnimationFrame(tick)}requestAnimationFrame(tick);
window.seed=async value=>{
 document.cookie='account='+value+'; Max-Age=600; Path=/';localStorage.account=sessionStorage.account=value;
 await(await caches.open('account')).put('/account',new Response(value));
 await new Promise((resolve,reject)=>{const r=indexedDB.open('account',1);r.onupgradeneeded=()=>r.result.createObjectStore('records');r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,t=db.transaction('records','readwrite');t.objectStore('records').put(value,'owner');t.oncomplete=()=>{db.close();resolve()};t.onerror=()=>reject(t.error)}});
 await navigator.serviceWorker.register('/worker.js');await navigator.serviceWorker.ready;
};
window.snapshot=async()=>({documentId,cookie:document.cookie,local:localStorage.account,session:sessionStorage.account,cache:await(await caches.match('/account'))?.text(),indexed:await new Promise((resolve,reject)=>{const r=indexedDB.open('account');r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,t=db.transaction('records'),q=t.objectStore('records').get('owner');q.onsuccess=()=>resolve(q.result);t.oncomplete=()=>db.close();q.onerror=()=>reject(q.error)}}),workers:(await navigator.serviceWorker.getRegistrations()).length,bridge:typeof wutDesktop,node:typeof require});
</script>`

async function until(check, message) {
  const end = Date.now() + deadlineMs
  let last
  do { last = await check(); if (last) return last; await new Promise(r => setTimeout(r, 40)) } while (Date.now() < end)
  throw Error(message)
}

async function startVideo(proof) {
  let version
  try {version=(await execFileAsync('ffmpeg.exe',['-version'],{windowsHide:true,timeout:10000})).stdout.split(/\r?\n/)[0]}
  catch(error) {
    if(error.code!=='ENOENT')throw error
    proof.video={status:'unavailable',reason:'FFmpeg is not installed; no continuous-video acceptance claimed'}
    proof.pendingAcceptance.push('Continuous native video unavailable on this runner')
    return async()=>{}
  }
  // Only the disposable CI desktop is recorded. Never capture a user's other
  // applications as an automatic fallback from a missing owned-window source.
  if(process.env.GITHUB_ACTIONS!=='true') {
    proof.video={status:'pending',reason:'Whole-desktop recording is restricted to the disposable GitHub Actions test runner',version}
    proof.pendingAcceptance.push('Continuous native video requires an owned recording environment')
    return async()=>{}
  }
  const file=path.join(output,'native-screen.mkv'),log=createWriteStream(path.join(output,'native-screen-ffmpeg.log'),{flags:'wx'})
  const child=spawn('ffmpeg.exe',['-hide_banner','-loglevel','warning','-stats_period','0.5','-progress','pipe:1',
    '-f','gdigrab','-framerate','10','-draw_mouse','1','-i','desktop','-an','-c:v','mjpeg','-q:v','5',
    '-t','600','-fs','134217728','-f','matroska',file],{windowsHide:true,stdio:['pipe','pipe','pipe']})
  child.stderr.pipe(log)
  let frames=0,partial='',spawnError
  child.on('error',error=>{spawnError=error})
  child.stdin.on('error',()=>{})
  child.stdout.on('data',bytes=>{
    partial+=bytes.toString()
    const lines=partial.split(/\r?\n/);partial=lines.pop()
    for(const line of lines)if(/^frame=\d+$/.test(line))frames=Number(line.slice(6))
  })
  const exited=new Promise(resolve=>child.once('close',(code,signal)=>resolve({code,signal})))
  const startedAt=Date.now()
  proof.video={status:'recording',source:'Win32 gdigrab of disposable CI desktop',file:path.basename(file),version,startedAt,bounds:{seconds:600,bytes:134217728},frames:0}
  const stop=async()=>{
    if(child.exitCode===null&&!child.killed)child.stdin.end('q\n')
    let timer
    const outcome=await Promise.race([exited,new Promise((_,reject)=>{timer=setTimeout(()=>{child.kill();reject(Error('Native recorder did not stop'))},10000)})]).finally(()=>clearTimeout(timer))
    await new Promise(resolve=>{if(log.closed)resolve();else log.once('close',resolve)})
    if(spawnError)throw spawnError
    assert.equal(outcome.code,0,'Native recording failed')
    const media=JSON.parse((await execFileAsync('ffprobe.exe',['-v','error','-select_streams','v:0',
      '-show_entries','stream=codec_name,width,height:format=duration','-of','json',file],{windowsHide:true,timeout:10000})).stdout)
    assert.ok(frames>0&&media.streams.length===1&&Number(media.format.duration)>0,'Native video has no decodable frames')
    const last=proof.keyboard?.finishedAt||proof.cycles.at(-1)?.finishedAt
    if(last)assert.ok(Number(media.format.duration)*1000>=last-startedAt-1000,'Native video ended before the completed cycles')
    const bytes=await fs.readFile(file)
    Object.assign(proof.video,{status:'captured',frames,finishedAt:Date.now(),media,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')})
  }
  try {await until(()=>{if(spawnError)throw spawnError;if(child.exitCode!==null)throw Error('Native recorder exited before first frame');return frames>0},'Native video did not produce a first frame')}
  catch(error){await stop().catch(()=>{});throw error}
  return stop
}

async function run() {
  await fs.mkdir(path.dirname(output), {recursive:true})
  await fs.mkdir(output) // An existing proof directory must never be overwritten.
  const proof = {schema:1, status:'running', platform:process.platform, expectedCycles, completedCycles:0,
    input:'Windows SendInput to the foreground owned Electron window', cycles:[], captures:[],
    pendingAcceptance:['Physical keyboard Thai/English and installed Windows IME', 'Real phone and real Internet disconnect/reconnect'],
    source:{}, errors:[]}
  const save = () => fs.writeFile(path.join(output,'report.json'), JSON.stringify(proof,null,2)+'\n')
  let running, server, directory, failure, stopVideo, observeState, captureState
  try {
    assert.equal(process.platform, 'win32', 'This native acceptance must execute on Windows; no platform substitution')
    const source = (await execFileAsync('git',['rev-parse','HEAD'],{cwd:root})).stdout.trim()
    proof.source = {commit:source, tree:(await execFileAsync('git',['rev-parse','HEAD^{tree}'],{cwd:root})).stdout.trim(),
      run:process.env.GITHUB_RUN_ID || null, attempt:process.env.GITHUB_RUN_ATTEMPT || null, inputs:{}}
    const tracked = (await execFileAsync('git',['ls-files','desktop','web/src','web/package.json','web/package-lock.json','app/src/main/assets/cloud'],{cwd:root})).stdout.trim().split(/\r?\n/)
    for (const name of new Set([...tracked,'desktop/test/fullscreen-native.cjs','desktop/test/windows-native-input.ps1','desktop/test/windows-keyboard.cjs'])) {
      if (name && !name.includes('/test-output/')) proof.source.inputs[name] = createHash('sha256').update(await fs.readFile(path.join(root,name))).digest('hex')
    }
    proof.source.builtShellSha256 = createHash('sha256').update(await fs.readFile(path.join(root,'desktop/app-ui/index.html'))).digest('hex')
    server = createServer((req,res) => {
      res.setHeader('Content-Type',req.url === '/worker.js' ? 'text/javascript' : 'text/html; charset=utf-8')
      res.end(req.url === '/worker.js' ? 'self.addEventListener("install",()=>self.skipWaiting())' : fixture(req.url === '/tab-1' ? 1 : 0))
    }).listen(0,'127.0.0.1')
    await once(server,'listening')
    const origin = 'http://127.0.0.1:' + server.address().port
    directory = await fs.mkdtemp(path.join(os.tmpdir(),'wut-fullscreen-p0-'))
    running = await launch(process.env.WUT_DESKTOP_EXE,directory)
    const {app,page} = running
    page.on('pageerror', error => proof.errors.push({kind:'pageerror',message:error.message}))
    const owned = await app.evaluate(({BrowserWindow}, origin) => {
      const win = BrowserWindow.getAllWindows().find(w=>w.webContents.getURL()==='wut://app/')
      if (!win) throw Error('No actual Wut shell')
      const trace=[]; let html=false
      for (const event of ['enter-full-screen','leave-full-screen','enter-html-full-screen','leave-html-full-screen']) {
        win.on(event,()=>{if(event==='enter-html-full-screen')html=true;if(event==='leave-html-full-screen')html=false;trace.push({event,at:Date.now()})})
      }
      function views() {
        const result=[]
        const walk=(parent,x,y,visible,rootIndex)=>{for(const [index,view] of parent.children.entries()){
          const b=view.getBounds(), entry={view,wc:view.webContents,x:x+b.x,y:y+b.y,width:b.width,height:b.height,visible:visible&&view.getVisible(),rootIndex:rootIndex??index}
          if(entry.wc)result.push(entry);walk(view,entry.x,entry.y,entry.visible,entry.rootIndex)
        }}
        walk(win.contentView,0,0,true,null);return result
      }
      const game=index=>{const row=views().find(v=>v.wc.getURL()===origin+'/tab-'+index);if(!row)throw Error('Owned native game view missing '+index);return row}
      // Electron does not return additionalArguments in getLastWebPreferences().
      // Identify the actual isolated exit button among the window's direct siblings.
      async function overlays() {
        const found=[]
        for (const row of views()) {
          if (!row.visible || !win.contentView.children.includes(row.view) || row.wc.getURL()!=='about:blank') continue
          if (await row.wc.executeJavaScript('!!document.querySelector(\'button[data-action="exit-fullscreen"]\')')) found.push(row)
        }
        return found
      }
      globalThis.__wutFullscreenQA={win,trace,views,game,overlays,html:()=>html}
      return {window:win.id,process:process.pid,handle:win.getNativeWindowHandle().readBigUInt64LE().toString(),
        versions:{electron:process.versions.electron,chrome:process.versions.chrome}}
    },origin)
    proof.native = owned
    const native = async (action,args=[]) => {
      const {stdout,stderr}=await execFileAsync('pwsh.exe',['-NoProfile','-NonInteractive','-File',path.join(__dirname,'windows-native-input.ps1'),
        '-WindowHandle',owned.handle,'-OwnedProcessId',String(owned.process),'-Action',action,...args],{windowsHide:true,timeout:30000,maxBuffer:1024*1024})
      assert.equal(stderr.trim(),'','Native input helper emitted stderr')
      return JSON.parse(stdout.trim())
    }
    const state = () => app.evaluate(async () => {
      const q=globalThis.__wutFullscreenQA,w=q.win
      return {window:w.isFullScreen(),website:q.html(),bounds:w.getBounds(),content:w.getContentBounds(),focused:w.isFocused(),
        maximized:w.isMaximized(),menuVisible:w.isMenuBarVisible(),menuAutoHide:w.isMenuBarAutoHide(),
        shell:await w.webContents.executeJavaScript(`(()=>{const shown=e=>!!e?.getClientRects().length;return{document:!!document.fullscreenElement,floating:document.body.classList.contains('floating-tabs'),keyboard:!!document.querySelector('wut-keyboard:not([hidden])'),layout:{paneClasses:document.querySelector('#panes')?.className,visiblePanes:[...document.querySelectorAll('.pane')].filter(shown).map(e=>e.dataset.tabId),topbar:shown(document.querySelector('.topbar')),toolbar:shown(document.querySelector('.tab-tools')),tabs:shown(document.querySelector('#pane-tabs'))}}})()`)}
    })
    const read = (index,code) => app.evaluate((_,[index,code])=>globalThis.__wutFullscreenQA.game(index).wc.executeJavaScript(code),[index,code])
    const focus = index => app.evaluate((_,index)=>{const q=globalThis.__wutFullscreenQA,g=q.game(index);if(!g.visible)return null;q.win.focus();g.wc.focus();return{window:q.win.isFocused(),view:g.wc.isFocused(),id:g.wc.id}},index)
    const capture = async (name,index) => {
      const file=path.join(output,name+'.png'), result=await native('capture',['-OutputFile',file])
      assert.ok(result.fixtureColorSamples[index]>64,'Composite capture must contain the actual native game surface')
      const bytes=await fs.readFile(file)
      proof.captures.push({...result,sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length})
    }
    observeState=state;captureState=capture
    for (const index of [0,1]) {
      if(index)await page.click('#new-tab')
      await page.selectOption('#compute-source','local');await page.fill('#address',origin+'/tab-'+index);await page.press('#address','Enter')
      await page.waitForFunction(n=>document.querySelectorAll('.pane[data-status=online]').length===n,index+1)
      await read(index,`seed(${JSON.stringify('account-'+index)})`)
    }
    const rows=await page.evaluate(()=>wutDesktop.load()), identities=list=>list.map(r=>[r.id,r.profileId,r.sessionId,r.launcherId,r.url])
    assert.equal(rows.length,2);assert.notEqual(rows[0].profileId,rows[1].profileId)
    const before=await Promise.all([0,1].map(i=>read(i,'snapshot()')))
    for(const [i,s] of before.entries()) {
      assert.deepEqual([s.cookie,s.local,s.session,s.cache,s.indexed,s.workers,s.bridge,s.node],
        ['account=account-'+i,'account-'+i,'account-'+i,'account-'+i,'account-'+i,1,'undefined','undefined'])
    }
    proof.identitiesBefore=identities(rows);proof.accountsBefore=before
    await app.evaluate(()=>{for(const i of [0,1]){const q=globalThis.__wutFullscreenQA,wc=q.game(i).wc;wc.on('before-input-event',(_event,input)=>q.trace.push({event:'native-key',wc:wc.id,key:input.key,type:input.type,at:Date.now()}))}})
    stopVideo=await startVideo(proof)
    for(let cycle=1;cycle<=expectedCycles;cycle++) {
      const splitStart=cycle===expectedCycles,index=splitStart?0:(cycle-1)%2, floating=cycle%2===0, exit=splitStart?'overlay':['Escape','F11','F11','Escape','Escape','overlay'][(cycle-1)%6]
      await page.locator('#pane-tabs button').nth(splitStart?0:index+1).click()
      await page.waitForFunction(([id,split])=>split?document.querySelectorAll('.pane:not([hidden])').length===2:document.querySelector('.pane:not([hidden])')?.dataset.tabId===id,[rows[index].id,splitStart])
      await until(async()=>{const s=await state();return !s.window&&!s.website&&!s.shell.document&&!s.shell.floating},'Previous fullscreen state did not clear')
      const normal=await state(), entry={cycle,tab:index,mode:floating?'floating':'normal',splitStart,exit,normal,startedAt:Date.now()}
      proof.cycles.push(entry);await save()
      // The workspace only shows the floating control. Use the visible
      // launcher action for normal fullscreen on both the baseline and fix.
      if (floating) await page.click('#floating-screen')
      else {
        await page.click('[data-nav=home]')
        await page.click('#fullscreen')
        await until(async()=>{const s=await state();return s.window||s.website},'Launcher fullscreen did not enter')
        await page.click('[data-nav=workspace]')
      }
      entry.entered=await until(async()=>{const s=await state();return (s.window||s.website)&&(!floating||s.shell.floating)?s:null},'Native fullscreen did not enter')
      await until(async()=>{const f=await focus(index);return f?.window&&f.view?f:null},'Active native game never gained focus')
      await capture(String(cycle).padStart(2,'0')+'-entered',index)
      const clicks=await read(index,'clicks'), keyCount=await read(index,'keys.length')
      if(exit==='overlay') {
        entry.overlay=await app.evaluate(async (_,index)=>{
          const q=globalThis.__wutFullscreenQA,g=q.game(index),content=q.win.getContentBounds()
          const possible=await q.overlays()
          if(possible.length!==1)throw Error('Expected exactly one visible native fullscreen exit overlay')
          const o=possible[0], prefs=o.wc.getLastWebPreferences()
          if(!prefs.sandbox||!prefs.contextIsolation||prefs.nodeIntegration)throw Error('Exit overlay is not isolated')
          // The overlay survives all cycles. Register one observer and clear
          // the samples per click so two real deliveries are still rejected.
          const hit=await o.wc.executeJavaScript(`(()=>{const b=document.querySelector('button[data-action="exit-fullscreen"]');if(!b)return null;const r=b.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;if(document.elementFromPoint(x,y)!==b)return null;if(!window.__qaExitClicks){window.__qaExitClicks=[];b.addEventListener('click',e=>window.__qaExitClicks.push({trusted:e.isTrusted,button:e.button}))}window.__qaExitClicks.length=0;return{x,y,bridge:typeof wutDesktop,node:typeof require}})()`)
          if(!hit||hit.bridge!=='undefined'||hit.node!=='undefined')throw Error('Native exit button is missing or exposes a game bridge')
          const x=o.x+hit.x,y=o.y+hit.y
          if(o.rootIndex<=g.rootIndex||x<g.x||y<g.y||x>=g.x+g.width||y>=g.y+g.height)throw Error('Exit must be above and overlap the actual native game view')
          return {wc:o.wc.id,x:x/content.width,y:y/content.height,rootIndex:o.rootIndex,gameRootIndex:g.rootIndex}
        },index)
        entry.input=await native('click',['-X',String(entry.overlay.x),'-Y',String(entry.overlay.y)])
      } else {
        entry.focus=await focus(index);assert.equal(entry.focus.view,true)
        entry.input=await native('key',['-Key',exit])
      }
      entry.exited=await until(async()=>{const s=await state();return !s.window&&!s.website&&!s.shell.document&&!s.shell.floating?s:null},'Native fullscreen did not exit through '+exit)
      assert.deepEqual(entry.exited.bounds,normal.bounds,'Normal window bounds changed across fullscreen')
      for(const key of ['maximized','menuVisible','menuAutoHide'])assert.equal(entry.exited[key],normal[key],key+' did not restore')
      entry.restoredLayout=await until(async()=>{const s=await state();return JSON.stringify(s.shell.layout)===JSON.stringify(normal.shell.layout)?s.shell.layout:null},'Toolbar/tab/split layout did not restore')
      if(entry.overlay) {
        const click=await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript('window.__qaExitClicks'),entry.overlay.wc)
        assert.deepEqual(click,[{trusted:true,button:0}],'Exit must receive an actual OS-routed trusted pointer click')
        assert.equal(await read(index,'clicks'),clicks,'Exit click leaked into the game')
      } else {
        const delivered=await app.evaluate((_,[id,key,at])=>globalThis.__wutFullscreenQA.trace.some(e=>e.event==='native-key'&&e.wc===id&&e.key===key&&e.type==='keyDown'&&e.at>=at),[entry.focus.id,exit,entry.startedAt])
        assert.equal(delivered,true,'OS key did not reach the focused native child')
        assert.equal(await read(index,'keys.length'),keyCount,'Fullscreen control key leaked into the game')
      }
      const overlayVisible=await app.evaluate(async()=>(await globalThis.__wutFullscreenQA.overlays()).length)
      assert.equal(overlayVisible,0,'Fullscreen overlay remains visible after exit')
      entry.restoredFocus=await until(()=>app.evaluate((_,index)=>{const q=globalThis.__wutFullscreenQA,g=q.game(index);return q.win.isFocused()&&g.wc.isFocused()&&g.visible?{window:true,view:true,id:g.wc.id}:null},index),'Native focus did not restore without test intervention')
      await capture(String(cycle).padStart(2,'0')+'-exited',index)
      const point=await app.evaluate(async (_,index)=>{const q=globalThis.__wutFullscreenQA,g=q.game(index),c=q.win.getContentBounds();const p=await g.wc.executeJavaScript('(()=>{const r=target.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return document.elementFromPoint(x,y)===target?{x,y}:null})()');if(!p)throw Error('Game target not hit-testable');return{x:(g.x+p.x)/c.width,y:(g.y+p.y)/c.height}},index)
      await native('click',['-X',String(point.x),'-Y',String(point.y)])
      await until(async()=>await read(index,'clicks')===clicks+1,'Actual game pointer stopped after fullscreen')
      assert.deepEqual(await page.evaluate(()=>wutDesktop.load()).then(identities),proof.identitiesBefore)
      assert.deepEqual(await Promise.all([0,1].map(i=>read(i,'snapshot()'))),before,'Fullscreen replaced a document or changed profile account storage')
      entry.finishedAt=Date.now();entry.status='passed';proof.completedCycles=cycle;await save()
    }
    proof.keyboard=await exerciseLocal({app,page,read,identities:()=>page.evaluate(()=>wutDesktop.load()).then(identities),
      output:path.join(output,'local-keyboard'),
      focus:index=>until(()=>app.evaluate((_,index)=>{const q=globalThis.__wutFullscreenQA,g=q.game(index);if(!g.visible)return false;q.win.focus();g.wc.focus();return q.win.isFocused()&&g.wc.isFocused()},index),'Selected native field view did not gain focus'),
      point:(index,selector)=>app.evaluate(async(_, [index,selector])=>{const q=globalThis.__wutFullscreenQA,g=q.game(index),c=q.win.getContentBounds();const p=await g.wc.executeJavaScript('(()=>{const e=document.querySelector('+JSON.stringify(selector)+'),r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return document.elementFromPoint(x,y)===e?{x,y}:null})()');if(!p)throw Error('Owned native text field is not hit-testable');return{x:(g.x+p.x)/c.width,y:(g.y+p.y)/c.height}},[index,selector])})
    assert.deepEqual(proof.errors,[])
    proof.trace=await app.evaluate(()=>globalThis.__wutFullscreenQA.trace)
    proof.status='passed';proof.scope='Twenty Windows native fullscreen cycles, real OS Escape/F11/overlay routing, composite window captures and owned document/profile retention'
  } catch(error) {
    failure=error;proof.status='failed';proof.failure={message:error.message,stack:error.stack}
    if(running) {
      try {proof.trace=await running.app.evaluate(()=>globalThis.__wutFullscreenQA?.trace||[])} catch(e){proof.errors.push({kind:'trace',message:e.message})}
      try {proof.failureState=await observeState?.()} catch(e){proof.errors.push({kind:'failure-state',message:e.message})}
      if(proof.cycles.length)try {await captureState?.('failure',proof.cycles.at(-1).tab)} catch(e){proof.errors.push({kind:'failure-capture',message:e.message})}
    }
  } finally {
    try {
      await cleanupSmoke(failure,()=>stopVideo?.(),()=>running?.close(),async()=>{
        if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
        if(directory)await fs.rm(directory,{recursive:true,force:true,maxRetries:10})
      })
    } catch(error) {
      if(error!==failure)proof.cleanupFailure={message:error.message,stack:error.stack}
      failure=error;proof.status='failed';proof.failure??={message:error.message,stack:error.stack}
    }
    await save()
  }
  if(failure)throw failure
  console.log(JSON.stringify({status:proof.status,completedCycles:proof.completedCycles,expectedCycles,report:path.join(output,'report.json')}))
}
run().catch(error=>{console.error(error);process.exitCode=1})
