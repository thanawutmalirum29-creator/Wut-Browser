import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'

test('a receiver charges a frame body arriving after the pane closes without restoring its lease',
  { timeout: 15000 }, async t => {
    const browser = await chromium.launch({ executablePath: process.env.WUT_CHROMIUM,
      chromiumSandbox: true })
    t.after(() => browser.close())
    const context = await browser.newContext()
    const host = 'f'.repeat(64), origin = 'https://receiver.wut.invalid'
    const requested = Promise.withResolvers(), release = Promise.withResolvers()
    t.after(() => release.resolve())
    const body = JSON.stringify({ seq:0, title:'Owned fixture', url:'https://game.example/',
      data:'x'.repeat(20000), hash:'test-frame' })
    const assets = new Set(['unified.html','unified.css','unified.js','editor.js','direct-client.js',
      'direct-worker.js','smart-network.js','stream-budget.js','stream-controls.js','keyboard.js'])
    const operations = []
    await context.route(origin+'/**', async route => {
      const path = new URL(route.request().url()).pathname.slice(1)
      if (path==='network.json') return route.fulfill({ json:{sameOrigin:true} })
      if (path==='v1/hosts') return route.fulfill({ json:{recommended:host,
        hosts:[{id:host,name:'Owned fixture',status:'Online',unbounded:true,sessions:0,rtc:false}]} })
      if (path==='v1/session') {
        const request = route.request().postDataJSON()
        operations.push(request.op)
        if (request.op==='frame' && !request.metadataOnly) {
          requested.resolve()
          await release.promise
          return route.fulfill({contentType:'application/json',body})
        }
        return route.fulfill({json:{seq:0,url:'https://game.example/',title:'Owned fixture',
          autoFit:false,snapshotV2:true,maxSnapshot:720}})
      }
      if (!assets.has(path)) return route.fulfill({status:404})
      return route.fulfill({contentType:path.endsWith('.js')?'text/javascript':
        path.endsWith('.css')?'text/css':'text/html',
        body:await readFile(new URL('../../app/src/main/assets/cloud/'+path,import.meta.url))})
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(5000)
    await page.addInitScript(() => localStorage.setItem('wut.stream.v1.config',JSON.stringify({limit:4})))
    await page.goto(origin+'/unified.html#'+new URLSearchParams({id:randomUUID(),host,url:'https://game.example/'}))
    await requested.promise
    await page.evaluate(() => window.wutTab.close())
    assert.equal(await page.evaluate(() => window.wutStreamGroup.budget.views.size),0)
    release.resolve()
    await page.waitForFunction(bytes => window.wutStreamGroup.budget.ledger.bytes===bytes,Buffer.byteLength(body))
    assert.equal(await page.evaluate(() => window.wutStreamGroup.budget.views.size),0)
    assert.equal(await page.evaluate(() => window.wutStreamGroup.budget.ledger.bytes),Buffer.byteLength(body))
    assert.deepEqual(operations,['open','frame','close'])
    assert.deepEqual(errors,[])
  })

test('a Cloud player retires a missed edit, clears queued gestures and fences a lost cancellation', async () => {
  const vm = await import('node:vm')
  const source = await readFile(new URL('../../app/src/main/assets/cloud/remote.js',import.meta.url),'utf8')
  const calls = [], pending = Promise.withResolvers(), state = {sessionId:'game',focus:0}
  const context = vm.createContext({window:{}, location:{origin:'https://player.invalid'},performance,
    active:state, held:new Map(), WutKeyboard:{}, t:v=>v, $:()=>({}), refresh() {},
    setTimeout:fn=>queueMicrotask(fn),
    post:async (_origin,_path,_key,body)=>{
      calls.push(structuredClone(body))
      if (body.sync) return {sessionId:'game',seq:body.sync}
      if (body.seq===1) return pending.promise
      if (body.seq===2) throw Error('lost cancel response')
      return {sessionId:'game',seq:body.seq,results:[{ok:true}]}
    }})
  vm.runInContext(source,context)
  state.controlSync = true
  const lane = context.controlLane(state)
  const a = lane.send({op:'insert',text:'missed'})
  const b = lane.send({op:'game',type:'tap',x:.4,y:.5})
  pending.reject(Error('no acknowledgement'))
  assert.deepEqual(await Promise.all([a,b]),[false,false])
  assert.equal(await lane.send({op:'insert',text:'new'}),true)
  assert.deepEqual(calls,[
    {sessionId:'game',seq:1,commands:[{op:'insert',text:'missed'}]},
    {sessionId:'game',sync:1},
    {sessionId:'game',seq:2,commands:[{op:'game',type:'release'}]},
    {sessionId:'game',sync:2},
    {sessionId:'game',seq:3,commands:[{op:'game',type:'release'}]},
    {sessionId:'game',seq:4,commands:[{op:'insert',text:'new'}]}
  ])
})

for (const multi of [false,true]) test(`negotiated PNG ${multi?'tiles':'regions'} require a matching canvas and recover with a full frame`,
  {timeout:20000}, async t => {
    const browser = await chromium.launch({ executablePath:process.env.WUT_CHROMIUM,chromiumSandbox:true })
    t.after(()=>browser.close())
    const page = await browser.newPage()
    const errors = [], frames = []
    page.on('pageerror',e=>errors.push(e.message))
    page.setDefaultTimeout(5000)
    const host = 'a'.repeat(64), origin = 'https://patch.wut.invalid'
    const images = await page.evaluate(()=>{
      const image = (width,height,color,type) => {
        const canvas = document.createElement('canvas')
        canvas.width=width; canvas.height=height
        const ctx=canvas.getContext('2d')
        ctx.fillStyle=color; ctx.fillRect(0,0,width,height)
        return canvas.toDataURL(type).split(',')[1]
      }
      return [image(200,100,'#ff0000','image/jpeg'),image(3,4,'#0000ff','image/png'),
        image(200,100,'#00ff00','image/jpeg')]
    })
    const recovery = Promise.withResolvers(), rejected = Promise.withResolvers()
    t.after(()=>recovery.resolve())
    await page.route(origin+'/**',async route=>{
      const path = new URL(route.request().url()).pathname.slice(1)
      if (path==='network.json') return route.fulfill({json:{sameOrigin:true}})
      if (path==='v1/hosts') return route.fulfill({json:{recommended:host,
        hosts:[{id:host,name:'Fixture',status:'Online',unbounded:true,sessions:1,rtc:false}]}})
      if (path==='v1/session') {
        const req = route.request().postDataJSON()
        const result = {seq:0,snapshotV2:true,maxSnapshot:720,maxSnapshotFps:10,region:true,tiles:multi}
        if (req.op==='frame' && !req.metadataOnly) {
          frames.push(req)
          if (frames.length===1) Object.assign(result,{hash:'one',data:images[0]})
          if ([2,3].includes(frames.length)) Object.assign(result,{hash:frames.length===2?'two':'three',data:images[1],
            patch:{base:'one',x:8,y:12,width:3,height:4,fullWidth:200,fullHeight:100}})
          if (multi && [2,3].includes(frames.length)) {
            const base = frames.length===2 ? 'one' : 'two'
            const part = x=>({data:images[1],patch:{...result.patch,base,x}})
            result.tiles = [part(8),part(180)]
            if (frames.length===3) {
              result.tiles[0].patch.x = 14
              result.tiles[1].patch.width = 4 // second tile decodes at 3px
            }
            delete result.patch
            result.data = null
          }
          if (frames.length===4) { rejected.resolve(); await recovery.promise }
          if (frames.length>=4) Object.assign(result,{hash:'four',data:images[2]})
        }
        return route.fulfill({json:result})
      }
      if (!/^[a-z-]+\.(html|js|css)$/.test(path)) return route.abort()
      return route.fulfill({contentType:path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html',
        body:await readFile(new URL('../../app/src/main/assets/cloud/'+path,import.meta.url))})
    })
    await page.addInitScript(()=>localStorage.setItem('wut.stream.v1.defaults',JSON.stringify({delivery:'interval',seconds:1/7})))
    await page.goto(origin+'/unified.html#'+new URLSearchParams({id:randomUUID(),host,url:'https://game.example/',lang:'en'}))
    await page.waitForFunction(()=>document.querySelector('#snapshot').dataset.frame==='2')
    await rejected.promise
    const pixels = await page.locator('#snapshot').evaluate(el=>{
      const at=(x,y)=>[...el.getContext('2d').getImageData(x,y,1,1).data]
      return [el.width,el.height,at(7,12),at(8,12),at(10,15),at(11,15),at(181,14)]
    })
    assert.deepEqual(pixels.slice(0,2),[200,100])
    assert.ok(pixels[2][0]>250 && pixels[5][0]>250)
    assert.deepEqual(pixels[3],[0,0,255,255])
    assert.deepEqual(pixels[4],[0,0,255,255])
    if (multi) {
      assert.deepEqual(pixels[6],[0,0,255,255])
      assert.ok(await page.locator('#snapshot').evaluate(el=>el.getContext('2d').getImageData(14,12,1,1).data[0]>250))
    }
    recovery.resolve()
    await page.waitForFunction(()=>Number(document.querySelector('#snapshot').dataset.frame)>=3)
    assert.equal(frames[0].region,true)
    assert.equal(frames[0].capture.fps,7)
    assert.equal(frames[1].region,true)
    assert.equal(frames[1].known,'one')
    assert.equal(frames[2].known,'two')
    assert.equal(frames[2].tiles,multi||undefined)
    assert.equal(frames[3].known,undefined,'a stale patch was never applied')
    assert.ok(await page.locator('#snapshot').evaluate(el=>el.getContext('2d').getImageData(8,12,1,1).data[1]>250))
    await page.click('#signal')
    await page.locator('#smart-stream details').filter({has:page.locator('#stream-region')}).locator('summary').click()
    await page.uncheck('#stream-region')
    await page.selectOption('#stream-interval','60')
    await page.selectOption('#stream-delivery','hybrid')
    await page.fill('#stream-fps','3')
    await page.locator('#stream-fps').blur()
    assert.equal(await page.inputValue('#stream-delivery'),'hybrid')
    assert.equal(Number(await page.inputValue('#stream-intervalValue')),1/3)
    await page.click('#stream-refresh')
    assert.equal(frames.at(-1).region,undefined)
    assert.deepEqual(errors,[])
  })

test('the live Cloud Play receiver adjusts snapshot cadence, capture and freeze without restarting the game',
  {timeout:45000},async t=>{
    const { fixture } = await import('./fixture.mjs')
    const host = await fixture()
    t.after(()=>host.close())
    const page = await host.receive()
    const frames = [], issues = []
    page.on('request',r=>{ if (r.url().endsWith('/api/frame')) frames.push(r.postDataJSON()) })
    page.on('pageerror',e=>issues.push(e.message))
    await page.selectOption('#transport','snapshot')
    await host.start(page)
    const canvas = page.locator('.tile canvas')
    assert.equal(await canvas.evaluate(el=>el.height),360)
    await page.click('#options')
    await page.fill('#cadence','60')
    await page.locator('#cadence').blur()
    assert.equal(await page.inputValue('#delivery'),'interval')
    await page.fill('#captureHeight','178')
    await page.locator('#captureHeight').blur()
    await page.waitForFunction(()=>document.querySelector('.tile canvas').height===178)
    await page.fill('#captureFps','7')
    await page.locator('#captureFps').blur()
    await page.waitForRequest(r=>r.url().endsWith('/api/frame') && r.postDataJSON().capture?.fps===7)
    await page.check('#holdImage')
    const before = frames.length
    await page.waitForTimeout(500)
    assert.equal(frames.length,before)
    await page.click('#latestFrame')
    await page.waitForFunction(()=>active.frames && active.mediaBytes>0)
    await page.waitForTimeout(450)
    assert.equal(frames.length,before+1,'exactly one manual frame while frozen')
    assert.equal(frames.at(-1).known,undefined)
    await page.uncheck('#holdImage')
    await page.fill('#mediaBudget','64')
    await page.locator('#mediaBudget').blur()
    await page.fill('#gameBudget','16')
    await page.locator('#gameBudget').blur()
    assert.equal(await page.evaluate(()=>mediaLimit(active)),16)
    assert.equal(new Set(frames.map(frame=>frame.sessionId)).size,1)
    assert.deepEqual(issues,[])
  })

test('the WebRTC encoder target accounts for custom FPS, visibility, locks, and per-screen budgets',async()=>{
  const vm = await import('node:vm')
  const source = await readFile(new URL('../../app/src/main/assets/cloud/layout.js',import.meta.url),'utf8')
  const {mediaShare,targetQuality} = vm.runInNewContext(source+';({mediaShare,targetQuality})')
  const active = {tile:{hidden:false},preferences:{mode:'auto',height:397,fps:17,limit:25},
    videoV2:true, maxHeight:720,maxFps:30,pressure:0,bandwidth:1}
  const peer = {tile:{hidden:false},preferences:{}}
  const streams = [active,peer]
  assert.equal(mediaShare(active,streams,peer,60),16)
  assert.equal(mediaShare(active,streams,active,60),25)
  assert.equal(mediaShare(peer,streams,active,60),16)
  const limits = targetQuality(active,true,false,16)
  assert.deepEqual([limits.height,limits.fps,limits.bitrate,limits.paused],[397,17,16000,false])
  assert.equal(targetQuality(active,true,true,16).paused,true)
  active.preferences.freeze = true
  assert.equal(targetQuality(active,true,false,16).paused,true)
  assert.equal(mediaShare(peer,streams,active,60),48)
})
