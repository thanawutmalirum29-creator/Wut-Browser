import {webkit,chromium} from 'playwright'
import {randomUUID, createHash} from 'node:crypto'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve,extname} from 'node:path'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'

// Use the real built shell, iframe documents, gestures and JPEG decoder.
// Only the Android capture endpoint is simulated. Never contact a game.
const engine=process.env.WUT_RECEIVER_ENGINE || 'webkit'
const browser=await ({webkit,chromium})[engine].launch({executablePath:process.env['WUT_TEST_'+engine.toUpperCase()+'_EXECUTABLE']});
const root=fileURLToPath(new URL('../dist',import.meta.url)), host='d'.repeat(64), url='https://www.wolvesville.com/?play';
const n=8, vw=1180, vh=786
const ctx=await browser.newContext({viewport:{width:vw,height:vh},deviceScaleFactor:2,hasTouch:true,locale:'th-TH',serviceWorkers:'block'})
const p=await ctx.newPage()
const images=await p.evaluate(()=>{
 const result={}
 for(let h of [64,96,120,144,180,240,360,480,720,800]){
  const c=document.createElement('canvas')
  c.width=Math.round(h*.45);c.height=h; const g=c.getContext('2d');
  g.fillStyle='#202a36';g.fillRect(0,0,c.width,h);g.fillStyle='#8fe9d2';g.font='bold '+Math.round(h*.058)+'px sans-serif';g.textAlign='center';g.fillText(h+'p',c.width/2,h*.46)
  g.fillStyle='#b3c1d4';g.font=Math.round(h*.031)+'px sans-serif';g.fillText('ภาพจำลอง',c.width/2,h*.53)
  result[h]=c.toDataURL('image/jpeg',.86).split(',')[1]
 }return result
})
const tabs=Array.from({length:n},()=>({id:randomUUID(),launcherId:'main',target:host,url}))
const calls=[], errors=[];
let failSecond=true, load=2; const sequence=new Map()
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname
 const send=(type,data)=>{res.setHeader('content-type',type);res.end(data)}
 const json=obj=>send('application/json',JSON.stringify(obj))
 if(path==='/network/network.json')return json({sameOrigin:true})
 if(path==='/v1/hosts')return json({recommended:host,hosts:[{id:host,name:'Android · 77a7b0',status:'Online',unbounded:true,sessions:n,rtc:false}]})
 if(path==='/v1/session'){
  const bufs=[];for await (const b of req)bufs.push(b)
  const body=JSON.parse(Buffer.concat(bufs).toString())
  const {id,op,view,capture,height,fps}=body; calls.push({tab:1+tabs.findIndex(t=>t.id===id),op,view,capture,height,fps,commands:body.commands})
  const img=images[capture?.height]||images[360]
  if (op==='control') sequence.set(id,body.seq)
  let result={seq:sequence.get(id)||0,url,title:'Wolvesville',snapshotV2:true,maxSnapshot:720,autoFit:true,touchScroll:true,adaptiveFps:10,snapshotLoad:load}
  if(op==='frame'&&failSecond&&id===tabs[1].id) result.serverError=500
  if(op==='frame'&&!body.metadataOnly)Object.assign(result,{data:img,hash:createHash('sha256').update(Buffer.from(img,'base64')).digest('base64url')})
  if(op==='control')result.results=body.commands.map(()=>({ok:true}))
  return json(result)
 }
 const file=resolve(root,'.'+(path==='/'?'/index.html':path))
 if(file.startsWith(root+'/'))try {
  const content=await readFile(file);
  return send(({'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'})[extname(file)]||'application/octet-stream',content)
 }catch{}
 res.writeHead(404);res.end()
});
await new Promise(o=>server.listen(0,'127.0.0.1',o))
const origin='http://127.0.0.1:'+server.address().port
await ctx.route(/^https?:/,r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort())
const dialog=p.locator('#picture-quality[open]')
const pane=i=>p.locator('.pane[data-session-number="'+i+'"]')
const head=i=>pane(i).locator('[data-connection]')
const choose=async h=>dialog.locator('[data-height="'+h+'"]').tap()
const scope=mode=>dialog.locator('[data-scope="'+mode+'"]').tap()
const dismiss=()=>dialog.locator('[data-dismiss]').tap()
const quick=async text=>{
  await p.tap('#room-ball')
  await p.locator('#room-panel button').filter({hasText:text}).tap()
}
const split=async count=>{
  await quick('แบ่งหน้าจอ')
  await p.tap('#split-sheet [data-count="'+count+'"]')
  await p.waitForFunction(n=>document.querySelectorAll('.pane:not([hidden])').length===n,count)
}
const all=h=>Array(n).fill(h)
const requests=()=>tabs.map((_,i)=>calls.findLast(c=>c.tab===i+1 && c.capture)?.capture)
const state=()=>p.evaluate(()=>[...document.querySelectorAll('.pane iframe')].map(f=>f.contentWindow.wutTab.streamState()))
async function verify(heights){
  await p.waitForFunction(values=>values.every((height,i)=>{
    const f=document.querySelector('.pane[data-session-number="'+(i+1)+'"] iframe')
    const canvas=f.contentDocument.querySelector('#snapshot')
    return !height || canvas.height===height && canvas.width===Math.round(height*.45) && !canvas.hidden
  }),heights)
  heights.forEach((h,i)=>{ if (h) assert.equal(requests()[i].height,h,'frame request '+(i+1)) })
}
const held=async (num,text)=>{
  const tab=p.locator('#pane-tabs button[data-tab-id="'+tabs[num-1].id+'"]')
  // Wait for the actual long-press menu while the pointer is still
  // down. The eight active decoders can delay the main thread's timer.
  await tab.hover()
  const menu = p.locator('#tab-actions[open]')
  await p.mouse.down()
  try { await menu.waitFor({state:'visible'}) }
  finally { await p.mouse.up() }
  await menu.getByRole('button',{name:text,exact:true}).click()
}
const touch=async i=>{
  await p.waitForFunction(i=>document.querySelector('.pane[data-session-number="'+i+'"] iframe').contentWindow.wutTab.roomReady(),i)
  const box=await pane(i).locator('iframe').boundingBox()
  const start=calls.length
  await p.touchscreen.tap(box.x+box.width/2,box.y+box.height/2)
  for(let k=0;k<40 && !calls.slice(start).some(c=>c.op==='control');k++) await p.waitForTimeout(50)
  const hit=calls.slice(start).find(c=>c.op==='control')
  assert.equal(hit?.tab,i,'gesture reaches the intended session')
  const {x,y}=hit.commands[0]
  assert.ok(Math.abs(x-.5)<.02 && Math.abs(y-.5)<.02,'letterboxed touch still centered')
}
async function checkLayout(){
  assert.ok(await p.evaluate(()=>{
    const d=document.querySelector('#picture-quality')
    const bounds=d.getBoundingClientRect()
    return d.scrollWidth<=d.clientWidth+1 && bounds.x>=0 && bounds.right<=innerWidth+1 &&
      [...d.querySelectorAll('button,select')].filter(el=>el.getClientRects().length)
        .every(el=>el.offsetWidth>=44 && el.offsetHeight>=44)
  }),'picture controls fit the viewport with 44 px targets')
  assert.equal(await dialog.locator('[data-height="1080"]').count(),0)
}
p.setDefaultTimeout(8000)
p.on('pageerror',e=>errors.push(e.message))
try {
  await p.addInitScript(tabs=>{
    if (window===window.top && !sessionStorage.getItem('wut.cloud.tabs.v1'))
      sessionStorage.setItem('wut.cloud.tabs.v1',JSON.stringify(tabs))
  },tabs)
  await p.goto(origin)
  await p.waitForFunction(()=>document.querySelector('.pane:not([hidden]) iframe')?.contentWindow.wutTab?.streamState()?.online)
  await p.tap('#live-quality')
  await checkLayout()
  await dismiss()
  await split(8)
  await verify(all(720))
  await head(2).tap()
  await p.waitForFunction(()=>document.querySelector('#picture-quality .picture-status')?.textContent.includes('HTTP 500'))
  const initial=await state()
  assert.equal(initial.filter(s=>s.serverError===500).length,1)
  assert.equal(initial[1].serverError,500)
  failSecond=false
  await p.waitForFunction(()=>!document.querySelector('#picture-quality .picture-status')?.textContent.includes('HTTP 500'))
  await dismiss()
  // The floating quick control follows the actual touched pane; changing
  // FPS must not edit the other seven capture sessions or expose bulk scope.
  await touch(3)
  await p.tap('#focused-quality')
  assert.match(await dialog.locator('h3').innerText(),/จอ 3/)
  assert.equal(await dialog.locator('[data-scope]').count(),0)
  const beforeRates=(await state()).map(s=>s.rate)
  await dialog.locator('[data-boost]').tap()
  await p.waitForFunction(()=>document.querySelector('.pane[data-session-number="3"] iframe').contentWindow.wutTab.streamState()?.rate==='s10')
  assert.deepEqual((await state()).map(s=>s.rate),beforeRates.map((v,i)=>i===2?'s10':v))
  await dialog.locator('[data-fps]').selectOption(beforeRates[2])
  await p.waitForFunction(rate=>document.querySelector('.pane[data-session-number="3"] iframe').contentWindow.wutTab.streamState()?.rate===rate,beforeRates[2])
  await dismiss()
  const frames=p.locator('.pane iframe')
  const original=await frames.evaluateAll(list=>list.map(f=>f.contentWindow.performance.timeOrigin))
  assert.ok(await p.evaluate(()=>[...document.querySelectorAll('.pane-head')].every(el=>{
    const a=el.getBoundingClientRect(), b=document.querySelector('#room-ball').getBoundingClientRect()
    return a.right<=b.left || a.left>=b.right || a.bottom<=b.top || a.top>=b.bottom
  })),'the quick control avoids pane toolbars')
  console.log(engine,browser.version(),'8 × 324 × 720 under simulated high load')
  // A final screenshot alone would miss selecting each tab and restoring the grid.
  // Inspect real receivers, including two sleeping tabs, with no matching game button.
  for (const [count,label] of [[8,'เริ่มเกม'],[6,'เล่นกับเพื่อนอีกครั้ง']]) {
    if (count!==8) await split(count)
    await p.waitForFunction(()=>[...document.querySelectorAll('.pane:not([hidden]) iframe')].every(f=>f.contentWindow.wutTab.roomReady()))
    await p.evaluate(()=>{
      const panes=[...document.querySelectorAll('#panes .pane')]
      const before=panes.map(el=>el.hidden)
      const changes=[]
      const observer=new MutationObserver(records=>{
        for(const r of records) if (r.target.hidden!==before[panes.indexOf(r.target)]) changes.push(r.target.dataset.sessionNumber)
      })
      observer.observe(document.querySelector('#panes'),{subtree:true,attributes:true,attributeFilter:['hidden']})
      window.endRoomCheck=()=>{observer.disconnect();return changes}
    })
    const start=calls.length
    await quick(label)
    const result=p.locator('dialog.room-dialog[open] p')
    await result.first().waitFor({timeout:18000})
    assert.deepEqual(await p.evaluate(()=>window.endRoomCheck()),[],'no pane hidden or selected during '+label)
    assert.equal(await result.count(),n)
    assert.ok((await result.allTextContents()).every(line=>line.includes('ไม่พบปุ่มที่ยืนยันได้')),await result.allTextContents())
    assert.equal(calls.slice(start).filter(c=>c.op==='control').length,0)
    assert.equal(await p.locator('.room-sampling').count(),0)
    await p.tap('dialog.room-dialog[open] header button')
  }
  await split(8)
  console.log('game commands checked all receivers without changing the visible grid')
  for(const [width,height] of [[786,1180],[1180,786]]){
    await p.setViewportSize({width,height})
    for(const count of [1,2,4,6,8]){
      await split(count)
      if (count===1) await p.tap('#live-quality')
      else await head(1).tap()
      await checkLayout()
      await dismiss()
      if (count>1) assert.ok(await head(1).evaluate(b=>b.offsetWidth>=44 && b.offsetHeight>=44))
    }
  }
  await split(1)
  await p.setViewportSize({width:375,height:667})
  await p.tap('#live-quality')
  await checkLayout()
  await dismiss()
  await p.setViewportSize({width:1024,height:732})
  await split(8)
  await head(3).tap()
  await dialog.locator('summary').tap()
  await dialog.locator('[data-setting=jpeg]').selectOption('82')
  await dialog.locator('[data-setting=rate]').selectOption('s2')
  await choose(480)
  await verify([720,720,480,720,720,720,720,720])
  assert.deepEqual(requests()[2],{height:480,jpeg:82,fps:2})
  await head(3).tap()
  await scope('some')
  await dialog.locator('[data-pick="6"]').tap()
  await checkLayout()
  await choose(240)
  await verify([720,720,240,720,720,240,720,720])
  await split(4)
  await head(1).tap()
  await scope('all')
  await choose(360)
  await verify([360,360,360,360])
  await split(8)
  await verify([360,360,360,360,720,240,720,720])
  await head(1).tap()
  await scope('all')
  await choose(720)
  await verify(all(720))
  assert.deepEqual(requests()[2],{height:720,jpeg:82,fps:2})
  assert.deepEqual((await state()).map(s=>s.jpeg),[0,0,82,0,0,0,0,0])
  assert.equal(await p.evaluate(()=>localStorage.getItem('wut.quality.height.v1.main')),null)
  await head(2).tap()
  await scope('all')
  await choose(0)
  await head(3).tap()
  await choose(360)
  await head(2).tap()
  await dialog.locator('[data-priority]').tap()
  await dismiss()
  await verify([480,720,360,480,480,480,480,480])
  await touch(5)
  await verify([480,480,360,480,720,480,480,480])
  await quick('คุณภาพภาพ')
  assert.match(await dialog.locator('h3').innerText(),/จอ 5/)
  await dialog.locator('[data-priority]').tap()
  await dismiss()
  load=0
  await verify([720,720,360,720,720,720,720,720])
  console.log('per-screen, subset, hidden panes, all visible, smart focus and manual overrides passed')
  await held(3,'คุณภาพภาพ')
  await dialog.locator('[data-remember]').tap()
  assert.equal(await p.evaluate(()=>localStorage.getItem('wut.quality.height.v1.main')),'360')
  await dismiss()
  await held(3,'เปลี่ยนชื่อแท็บ')
  await p.fill('#tab-alias','จอหลัก')
  await p.click('#dialog-form [type=submit]')
  await held(3,'ย้ายไปทางซ้าย')
  assert.equal(await pane(3).evaluate(el=>el.style.order),'1')
  await held(3,'ปักหมุด')
  assert.match(await p.locator('#pane-tabs [data-tab-id]').first().getAttribute('aria-label'),/3 · จอหลัก/)
  assert.match(await pane(3).locator('.tab-name').innerText(),/3 · จอหลัก/)
  await held(3,'เลิกปักหมุด')
  await held(3,'ย้ายไปทางขวา')
  await pane(3).locator('[data-keys]').tap()
  const keyboard=pane(3).frameLocator('iframe').locator('wut-keyboard')
  await keyboard.waitFor()
  await pane(3).locator('iframe').evaluate(f=>f.contentWindow.WutKeyboard.hide())
  await keyboard.waitFor({state:'hidden'})
  await quick('โหมดเกม')
  await p.getByRole('button',{name:'เต็มจอปกติ',exact:true}).tap()
  await quick('คุณภาพภาพ')
  await dismiss()
  await quick('ออกจากเต็มจอ')
  await quick(/^เมนู$/)
  await p.tap('[data-menu=monitor]')
  await p.tap('#monitor-stream button')
  await checkLayout()
  await dismiss()
  await p.locator('#sub-panel > form button:last-child').tap()
  await p.setViewportSize({width:786,height:1180})
  await touch(3)
  await verify([720,720,360,720,720,720,720,720])
  assert.deepEqual(await frames.evaluateAll(list=>list.map(f=>f.contentWindow.performance.timeOrigin)),original)
  assert.equal(calls.filter(c=>c.op==='open').length,8)
  assert.equal(calls.filter(c=>['quality','close','navigate','reload'].includes(c.op)).length,0)
  assert.equal(await p.locator('#qr-screen[open]').count(),0)
  // Recreate the two conflicting v0.5.5 settings and an old custom-only
  // choice. Explicit values must win over the new profile default.
  await p.evaluate(tabs=>{
    for (const [i,old] of [[0,480],[1,0]]) {
      const key='wut.network.tab.v1.'+tabs[i].id
      const row=JSON.parse(sessionStorage.getItem(key))
      delete row.captureV2
      row.mode='custom';row.height=240;row.stream.height=old
      sessionStorage.setItem(key,JSON.stringify(row))
    }
  },tabs)
  await p.reload()
  await split(8)
  await verify([480,240,360,720,720,720,720,720])
  const first=pane(1).frameLocator('iframe')
  await head(1).tap()
  await dialog.locator('summary').tap()
  await dialog.locator('section button').tap()
  await first.locator('#height').selectOption('720')
  assert.equal(await first.locator('#stream-resolution').inputValue(),'720')
  await first.locator('#close-details').tap()
  await head(2).tap()
  await choose(720)
  await verify([720,720,360,720,720,720,720,720])
  assert.match(await pane(3).locator('.tab-name').innerText(),/3 · จอหลัก/)
  assert.equal(calls.filter(c=>c.op==='open').length,8)
  assert.deepEqual(errors,[])
  console.log('retained 8 sessions through tab actions, keyboard, rotation, full screen, monitor and manual reload')
} catch(error) {
  console.error(errors.slice(0,3),requests())
  if (process.env.WUT_TEST_SHOT) await p.screenshot({path:process.env.WUT_TEST_SHOT})
  throw error
} finally { await browser.close();server.closeAllConnections();server.close() }
