import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { EventEmitter } from 'node:events'
import { createHash, randomUUID } from 'node:crypto'
import { chromium, firefox, webkit } from 'playwright-core'

const engine = process.env.WUT_RECEIVER_ENGINE || 'chromium'
const browserType = { chromium, firefox, webkit }[engine]
assert.ok(browserType, 'WUT_RECEIVER_ENGINE must name an installed browser engine')
const host = 'd'.repeat(64), token = 'a'.repeat(64), website = 'https://game.example/retained'
const assets = new Set(['unified.html','unified.css','unified.js','editor.js','direct-client.js',
  'direct-worker.js','smart-network.js','stream-budget.js','stream-controls.js','keyboard.js'])
const v2 = maximum => ({ snapshotV2:true, maxSnapshot:maximum, autoFit:true, touchScroll:true })

// A real loopback HTTP gateway advertises controlled capabilities and records
// the shipped receiver's actual requests. It is not a physical Host benchmark.
// The same suite can run with WUT_RECEIVER_ENGINE=firefox or webkit locally;
// the existing Cloud CI test glob runs Chromium with its sandbox enabled.
async function receiver(t, capabilities, {target = website, ...preferences} = {}, rtc = false, standalone = false, disableDatabase = false, frameDelay = 0) {
  const browser = await browserType.launch({
    ...(engine === 'chromium' ? { executablePath:process.env.WUT_CHROMIUM, chromiumSandbox:true } : {})
  })
  t.after(() => browser.close())
  t.diagnostic(`${engine} ${browser.version()}`)
  const context = await browser.newContext({ viewport:{width:900,height:700} })
  if (disableDatabase) await context.addInitScript(()=>Object.defineProperty(window,'indexedDB',{
    get() { throw new DOMException('Database disabled','SecurityError') }
  }))
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const errors = [], calls = [], serverErrors = [], frames = [], captures = new EventEmitter(), holds = new Set()
  page.on('pageerror',error => errors.push(error.message))
  const images = await page.evaluate(sizes => {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    return Object.fromEntries(sizes.map(([width,height]) => {
      canvas.width = width / 5; canvas.height = height / 5
      return [width+'x'+height,['#31a487','#ba7631'].map(color => {
        context.fillStyle = color; context.fillRect(0,0,canvas.width,canvas.height)
        return canvas.toDataURL('image/jpeg').split(',')[1]
      })]
    }))
  }, target === website ? [[900,700],[960,700]] : [[360,800],[360,640],[400,720],[800,360]])
  for (const [size,values] of Object.entries(images)) images[size] = values.map(data => ({
    data, hash:createHash('sha256').update(Buffer.from(data,'base64')).digest('base64url') }))
  const nextHold = new Map()
  const sessions = new Map()
  let offer = capabilities, revision = 0, currentUrl = target, view = {width:900,height:700}
  t.after(() => { for (const hold of holds) hold.release() })
  const server = createServer((request,response) => {
    const reply = (status,contentType,body) => {
      response.writeHead(status, { 'content-type':contentType, 'cache-control':'no-store' })
      response.end(body)
    }
    const json = value => reply(200,'application/json',JSON.stringify(value))
    void (async () => {
      const path = new URL(request.url,'http://127.0.0.1').pathname.slice(1)
      if (path === 'network.json') return json(standalone ? {gateway:'https://wut-cloud.invalid'} : {sameOrigin:true})
      if (path === 'v1/hosts') return json({recommended:host,
        hosts:[{id:host,name:'Owned capability fixture',status:'Online',unbounded:true,sessions:1,rtc}]})
      if (path === 'v1/session') {
        const chunks = []
        for await (const chunk of request) chunks.push(chunk)
        const body = JSON.parse(Buffer.concat(chunks).toString())
        calls.push(body)
        const tab = sessions.get(body.id) ?? {frame:0,seq:0}
        sessions.set(body.id,tab)
        if (body.view) view = body.view
        if (body.op === 'control' && !nextHold.get('control')?.beforeIntake) tab.seq = body.seq
        if (body.op === 'navigate') currentUrl = body.url
        const capture = body.op === 'frame' && !body.metadataOnly && !body.probe
        // The held image retains the geometry at request time. A retry after
        // a real viewport resize receives an image for the newly fitted view.
        const variants = images[view.width+'x'+view.height]
        assert.ok(variants, 'the fixture must generate the requested viewport geometry')
        const image = capture ? variants[tab.frame++ % variants.length] : body.probe ? {hash:variants[tab.frame % variants.length].hash} : {}
        const serialized = JSON.stringify({seq:tab.seq,url:currentUrl,title:'Retained owned page · '+revision,...offer,...image,
          ...(body.op==='control' ? {results:body.commands.map(()=>({ok:!nextHold.get('control')?.denied}))} : {})})
        const receipt = {request:body,view:{...view},bytes:Buffer.byteLength(serialized),requestedAt:Date.now()}
        const hold = (body.op!=='frame' || capture) && nextHold.get(body.op)
        if (hold) { nextHold.delete(body.op); hold.received.resolve(receipt) }
        captures.emit('request',body)
        if (capture) captures.emit('capture',body)
        if (body.op==='frame' && !body.metadataOnly) frames.push(receipt)
        if (hold) await hold.gate.promise
        if (capture && frameDelay) await new Promise(resolve=>setTimeout(resolve,frameDelay))
        receipt.sentAt = Date.now()
        return reply(hold?.status ?? 200,'application/json',serialized)
      }
      if (!assets.has(path)) return reply(404,'text/plain','Missing fixture resource')
      return reply(200,path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html',
        await readFile(new URL('../../app/src/main/assets/cloud/'+path,import.meta.url)))
    })().catch(error => { serverErrors.push(error.message); reply(500,'text/plain','Fixture failed') })
  })
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections() }))
  const loopback = 'http://127.0.0.1:'+server.address().port
  const origin = standalone ? 'https://wut-cloud.invalid' : loopback
  if (standalone) {
    // Exercise the shipped standalone WebView origin and its real Web Locks.
    // Every resource still comes from this owned HTTP fixture; this is not a
    // TLS or Android WebView qualification claim.
    await context.route(origin+'/**',async route => {
      const target = new URL(route.request().url())
      const response = await route.fetch({url:loopback+target.pathname+target.search})
      await route.fulfill({response})
    })
  }
  const id = randomUUID(), key = 'wut.network.tab.v1.'+id
  const saved = { token,host,requested:host,direct:false,opened:false,height:1080,hostHeight:1080,
    fps:1,snapshotRate:10,mode:'custom',jpeg:67,stream:{delivery:'manual'},...preferences }
  await page.addInitScript(({key,saved,standalone}) => {
    const storage = standalone ? localStorage : sessionStorage
    if (!storage.getItem(key)) storage.setItem(key,JSON.stringify(saved))
  },{key,saved,standalone})
  await page.goto(origin+'/unified.html#'+new URLSearchParams({id,host,url:target,lang:'en'}))
  await page.waitForFunction(() => window.wutTab?.info().status === 'Online')
  await page.locator('#signal').click()
  const document = await page.evaluateHandle(() => window.document)
  const bounds = await page.locator('main').boundingBox()
  const selected = selector => page.inputValue(selector)
  const offered = selector => page.locator(selector+' option').evaluateAll(options => options
    .filter(option => !option.disabled && !option.hidden).map(option => option.value))
  const stored = () => page.evaluate(({key,standalone}) =>
    JSON.parse((standalone ? localStorage : sessionStorage).getItem(key)),{key,standalone})
  const operation = async (predicate,action) => {
    let received, deadline
    const request = new Promise((resolve,reject) => {
      received = body => { if (predicate(body)) resolve(body) }
      captures.on('request',received)
      deadline = setTimeout(() => reject(Error('No matching HTTP request after the action')),5000)
    })
    try {
      const [receipt] = await Promise.all([request,action()])
      return receipt
    } finally {
      clearTimeout(deadline)
      captures.removeListener('request',received)
    }
  }
  const full = body => body.op==='frame' && !body.metadataOnly && !body.probe
  const capture = async () => {
    const before = Number(await page.locator('#snapshot').getAttribute('data-frame')) || 0
    // A previous adaptive frame can finish painting while the single trusted
    // click is dispatched. Await a real subsequent HTTP request as well.
    const receipt = await operation(full,()=>page.locator('#stream-refresh').click())
    await page.waitForFunction(count => Number(document.querySelector('#snapshot').dataset.frame) > count,before)
    return receipt
  }
  const holdNext = op => {
    assert.equal(nextHold.has(op),false,'only one next operation of each kind may be held')
    const gate = Promise.withResolvers(), received = Promise.withResolvers()
    const hold = {gate,received,release:()=>{ gate.resolve(); holds.delete(hold) }}
    holds.add(hold)
    nextHold.set(op,hold)
    return hold
  }
  const budget = () => page.evaluate(() => window.wutStreamGroup.budget.export())
  const charged = async bytes => {
    await page.waitForFunction(bytes => window.wutStreamGroup.budget.ledger.bytes >= bytes,bytes)
    assert.equal((await budget()).ledger.bytes,bytes,'every actual snapshot response byte is charged once')
  }
  const quiet = async milliseconds => {
    const before = calls.filter(full).length
    let unexpected, deadline
    try {
      await new Promise((resolve,reject) => {
        unexpected = () => reject(Error('Unexpected automatic image request after one-shot completion or cancellation'))
        captures.on('capture',unexpected)
        deadline = setTimeout(resolve,milliseconds)
      })
    } finally {
      clearTimeout(deadline)
      captures.removeListener('capture',unexpected)
    }
    assert.equal(calls.filter(full).length,before)
  }
  const advertise = async next => {
    offer = next
    revision++
    await capture()
    await page.waitForFunction(title => window.wutTab.info().title === title,'Retained owned page · '+revision)
  }
  const screen = async () => {
    const settings = page.locator('#smart-stream > details').filter({has:page.locator('#stream-delivery')})
    if (await settings.evaluate(node => !node.open)) await settings.locator(':scope > summary').click()
  }
  const identity = async () => {
    assert.equal(calls.filter(call => call.op === 'open').length,1,'one session open only')
    for (const call of calls) assert.deepEqual({id:call.id,host:call.host,token:call.token},{id,host,token})
    assert.deepEqual(errors,[])
    assert.deepEqual(serverErrors,[])
  }
  const retained = async () => {
    await identity()
    assert.deepEqual(calls.filter(call => ['navigate','reload','back','forward','control'].includes(call.op)),[],
      'snapshot preferences never navigate the Host or send input')
  }
  const unchanged = async () => {
    await retained()
    assert.equal(await document.evaluate(doc => doc === window.document),true,'the same live Document remains')
    assert.deepEqual(await page.locator('main').boundingBox(),bounds,'settings do not change the display viewport')
    assert.deepEqual(calls.filter(call => call.op === 'quality'),[],
      'snapshot preferences never resize the Host')
  }
  return {page,calls,frames,full,operation,holdNext,budget,charged,quiet,identity,
    selected,offered,stored,capture,advertise,screen,unchanged,retained}
}

test('a 720p Host exposes effective capture choices and retains a saved 1080p target',
  {timeout:20000},async t => {
    const r = await receiver(t,v2(720))
    assert.deepEqual(await r.offered('#height'),['144','240','360','480','720'])
    assert.equal(await r.selected('#height'),'720')
    assert.equal(await r.selected('#rate'),'s10')
    assert.ok((await r.offered('#rate')).includes('s10'))
    assert.ok(!(await r.offered('#rate')).includes('60'),'no WebRTC when the Host says rtc:false')
    assert.match(await r.page.textContent('#capability'),/1080p.*720p/)
    assert.equal((await r.stored()).height,1080,'capability negotiation does not overwrite the saved target')
    assert.deepEqual((await r.capture()).capture,{height:720,jpeg:67,fps:10})
    await r.page.selectOption('#rate','s5')
    assert.equal((await r.capture()).capture.fps,5)
    assert.equal((await r.stored()).height,1080,'changing cadence does not replace the capture preference')
    assert.equal((await r.stored()).snapshotRate,5)
    await r.unchanged()
  })

test('downgrade and upgrade restore requested capture settings until the user replaces them',
  {timeout:25000},async t => {
    const r = await receiver(t,v2(1080))
    assert.equal(await r.selected('#height'),'1080')
    assert.equal((await r.capture()).capture.height,1080)
    await r.advertise(v2(720))
    assert.equal(await r.selected('#height'),'720')
    assert.equal((await r.capture()).capture.height,720)
    assert.equal((await r.stored()).height,1080)
    await r.advertise(v2(1080))
    assert.equal(await r.selected('#height'),'1080')
    assert.equal((await r.capture()).capture.height,1080)
    await r.advertise(v2(720))
    await r.page.selectOption('#height','480')
    assert.equal((await r.capture()).capture.height,480)
    assert.equal((await r.stored()).height,480,'an explicit supported selection replaces the old target')
    await r.advertise(v2(1080))
    assert.equal(await r.selected('#height'),'480','upgrade does not undo the user selection')
    assert.equal((await r.capture()).capture.height,480)
    await r.unchanged()
  })

test('legacy Hosts retain discrete capture settings without advertising fast snapshots or a proven maximum',
  {timeout:25000},async t => {
    const r = await receiver(t,{}, {stream:{delivery:'manual',height:96,seconds:.1}})
    assert.deepEqual(await r.offered('#height'),['144','240','360','480','720','1080'])
    assert.equal(await r.selected('#rate'),'1')
    assert.deepEqual(await r.offered('#rate'),['1'])
    await r.screen()
    assert.ok(!(await r.offered('#stream-interval')).some(value => Number(value) < 1))
    assert.equal(await r.page.getAttribute('#stream-intervalValue','min'),'1')
    assert.equal(await r.selected('#stream-resolution'),'144')
    assert.equal(await r.selected('#stream-interval'),'1')
    assert.match(await r.page.textContent('#capability'),/not advertised/)
    assert.match(await r.page.textContent('#capability'),/10 FPS.*1 FPS/)
    const first = await r.capture()
    assert.equal(first.capture.height,144)
    assert.equal(first.capture.fps,1)
    const old = await r.stored()
    assert.equal(old.snapshotRate,10)
    assert.equal(old.stream.height,96)
    assert.equal(old.stream.seconds,.1)
    await r.advertise({...v2(1080),autoFit:false})
    assert.equal(await r.selected('#rate'),'s10')
    assert.equal(await r.selected('#stream-resolution'),'96')
    assert.equal(await r.selected('#stream-interval'),'0.1')
    const next = await r.capture()
    assert.equal(next.capture.height,96)
    assert.equal(next.capture.fps,10)
    await r.unchanged()
  })

test('advanced saved targets and change-only mode have explicit effective fallbacks',
  {timeout:25000},async t => {
    const r = await receiver(t,{...v2(720),autoFit:false},{stream:{delivery:'manual',height:1080,seconds:.1}})
    assert.equal(await r.selected('#stream-resolution'),'720')
    assert.equal((await r.stored()).stream.height,1080)
    assert.match(await r.page.textContent('#capability'),/1080p.*720p/)
    await r.advertise({...v2(1080),autoFit:false})
    assert.equal(await r.selected('#stream-resolution'),'1080')
    await r.screen()
    await r.page.selectOption('#stream-delivery','change')
    await r.advertise({})
    assert.equal(await r.selected('#stream-delivery'),'adaptive')
    assert.match(await r.page.textContent('#capability'),/When changed.*Follow network/)
    assert.equal((await r.stored()).stream.delivery,'change')
    await r.advertise({...v2(1080),autoFit:false})
    assert.equal(await r.selected('#stream-delivery'),'change')
    await r.unchanged()
  })

test('capability fields require exact protocol types and supported maxima',
  {timeout:30000},async t => {
    const r = await receiver(t,v2(1080))
    for (const invalid of [
      {snapshotV2:'true',maxSnapshot:1080},
      {snapshotV2:true,maxSnapshot:'1080'},
      {snapshotV2:true,maxSnapshot:2160},
      {snapshotV2:true,maxSnapshot:720.5}
    ]) {
      await r.advertise({autoFit:true,...invalid})
      assert.equal(await r.selected('#rate'),'1')
      assert.deepEqual(await r.offered('#rate'),['1'])
      assert.equal((await r.capture()).capture.fps,1)
      assert.equal((await r.stored()).snapshotRate,10)
    }
    await r.advertise(v2(720))
    assert.equal(await r.selected('#rate'),'s10')
    await r.unchanged()
  })

test('video availability requires an actual boolean even when the streaming policy allows video',
  {timeout:20000},async t => {
    for (const rtc of [true,'true']) await t.test(typeof rtc,async t => {
      const r = await receiver(t,v2(1080),{snapshotRate:1,stream:{delivery:'adaptive'}},rtc)
      assert.equal((await r.offered('#rate')).includes('60'),rtc===true)
      await r.unchanged()
    })
  })

test('fixed game geometry starts on open, follows only deliberate choices and survives receiver reload',
  {timeout:30000}, async t => {
    const r = await receiver(t,v2(720),{target:'https://www.wolvesville.com/?play'})
    // The host retains the view between quality changes. Frame requests
    // carry capture preferences only, so check the gateway's frame receipt.
    const capturedView = async () => {
      const request = await r.capture()
      return r.frames.find(frame=>frame.request===request).view
    }
    const fixed = (width,height)=>({width,height,fixed:true})
    const initial = fixed(360,800)
    assert.deepEqual(r.calls.find(call=>call.op==='open').view,initial)
    assert.equal(await r.page.evaluate(()=>window.wutTab.setGameSize(390,844)),false)
    for (const [width,height] of [[390,844],[844,390],[768,1024]]) {
      await r.page.setViewportSize({width,height})
      assert.deepEqual(await capturedView(),initial)
    }
    for (const [width,height] of [[360,640],[400,720],[800,360]]) {
      const change = await r.operation(body=>body.op==='quality' && body.view?.height===height,
        ()=>r.page.evaluate(([w,h])=>window.wutTab.setGameSize(w,h),[width,height]))
      assert.deepEqual(change.view,fixed(width,height))
      assert.deepEqual(await capturedView(),change.view)
    }
    await r.page.reload()
    await r.page.waitForFunction(()=>window.wutTab?.info().status==='Online')
    await r.page.locator('#signal').click()
    assert.deepEqual(await capturedView(),fixed(800,360))
    assert.deepEqual((await r.stored()).gameSize,fixed(800,360))
    await r.retained()
  })

test('saved targets survive a receiver reload without replacing the session or the website viewport',
  {timeout:20000},async t => {
    const r = await receiver(t,v2(720),{snapshotRate:5,stream:{delivery:'manual',height:1080,seconds:.1}})
    assert.equal((await r.capture()).capture.height,720)
    const original = await r.stored(), view = r.calls.find(call => call.op === 'open').view
    await r.page.reload()
    await r.page.waitForFunction(() => window.wutTab?.info().status === 'Online')
    await r.page.locator('#signal').click()
    assert.equal(await r.selected('#height'),'720')
    assert.equal(await r.selected('#stream-resolution'),'720')
    assert.equal(await r.selected('#rate'),'s5')
    assert.equal((await r.capture()).capture.height,720)
    const restored = await r.stored()
    for (const key of ['host','requested','token','height','snapshotRate','stream']) {
      assert.deepEqual(restored[key],original[key],key+' is preserved across the real reload')
    }
    // Existing Auto Fit may re-announce the same pane after the receiver reloads.
    // This does not resize the website in response to a capture preference.
    for (const call of r.calls.filter(call => call.op === 'quality')) {
      assert.deepEqual(call.view,view)
      assert.equal(call.height,720)
      assert.equal(call.fps,1)
    }
    await r.retained()
  })

test('a truthy autoFit value cannot expose viewport controls', {timeout:15000},async t => {
  const r = await receiver(t,{...v2(720),autoFit:'true'})
  assert.equal(await r.page.locator('#stream-view').count(),0)
  assert.equal((await r.capture()).capture.height,720)
  await r.unchanged()
})

test('a saved change-only preference follows the effective legacy network policy without losing intent',
  {timeout:20000},async t => {
    const r = await receiver(t,{}, {mode:'auto',snapshotRate:1,stream:{delivery:'change'}},true)
    assert.equal(await r.selected('#stream-delivery'),'adaptive')
    assert.ok((await r.offered('#rate')).includes('60'),'Follow network permits the advertised video capability')
    const all = r.page.locator('#smart-stream > details').filter({has:r.page.locator('#stream-budget')})
    await all.locator(':scope > summary').click()
    await r.page.selectOption('#stream-budget','64')
    assert.ok(!(await r.offered('#rate')).includes('60'),'snapshot budgeting still disables unmetered video')
    const frame = await r.capture()
    assert.deepEqual(frame.capture,{height:144,jpeg:42,fps:1},'the effective adaptive policy lowers capture under the selected budget')
    assert.equal((await r.stored()).stream.delivery,'change')
    assert.equal(await r.selected('#stream-delivery'),'adaptive')
    assert.match(await r.page.textContent('#capability'),/When changed.*Follow network/)
    await r.page.selectOption('#stream-budget','0')
    assert.ok((await r.offered('#rate')).includes('60'))
    assert.equal((await r.stored()).stream.delivery,'change')
    await r.unchanged()
  })

async function refitting(t,{sharp = false,limit = 0,holdFit = false} = {}) {
  const r = await receiver(t,v2(720),{height:240,snapshotRate:1,stream:{delivery:'manual'}})
  if (limit) {
    const all = r.page.locator('#smart-stream > details').filter({has:r.page.locator('#stream-budget')})
    await all.locator(':scope > summary').click()
    await r.page.selectOption('#stream-budget',String(limit))
    assert.equal((await r.budget()).serial,0)
  }
  const frame = r.holdNext('frame')
  const request = await r.operation(r.full,()=>r.page.locator(sharp ? '#stream-sharp' : '#stream-refresh').click())
  const held = await frame.received.promise
  assert.deepEqual(held.view,{width:900,height:700})
  assert.deepEqual(request.capture,{height:sharp ? 720 : 240,jpeg:sharp ? 88 : 67,fps:1})
  const fit = holdFit ? r.holdNext('quality') : undefined
  const quality = await r.operation(body => body.op==='quality' && body.view?.width===960,
    ()=>r.page.setViewportSize({width:960,height:700}))
  assert.deepEqual(quality.view,{width:960,height:700},'Auto Fit receives the real changed viewport')
  assert.equal(await r.page.locator('#snapshot').getAttribute('data-frame'),null,'the actual first response is still held')
  return {...r,frame,held,fit}
}

for (const sharp of [false,true]) test(`Auto Fit retains one ${sharp ? 'Sharp once' : 'manual Refresh'} and admits a fresh image under byte debt`,
  {timeout:20000},async t => {
    const r = await refitting(t,{sharp,limit:8})
    r.frame.release()
    await r.charged(r.held.bytes)
    const debt = await r.budget()
    assert.equal(debt.serial,1,'settling the discarded response does not admit a retry for free')
    assert.ok(debt.next > Date.now(),'the received image leaves real outstanding byte debt')
    assert.equal(debt.views[0][1].flight,undefined,'the old request settles its one-use ticket')
    // This is the original five-second paint bound. Do not wait for initial
    // fit or click Refresh again to conceal the lost one-shot request.
    await r.page.waitForFunction(() => Number(document.querySelector('#snapshot').dataset.frame)===1)
    assert.equal(r.frames.length,2,'one held image and exactly one newly admitted image')
    assert.deepEqual(r.frames[1].request.capture,r.held.request.capture,'Sharp once survives only this fit retry')
    assert.deepEqual(r.frames[1].view,{width:960,height:700})
    assert.ok(r.frames[1].requestedAt >= debt.next,'the retry waits for the actual shared byte debt')
    await r.charged(r.frames.reduce((total,frame)=>total+frame.bytes,0))
    const done = await r.budget()
    assert.equal(done.serial,2,'the retry requires a new budget admission')
    const untilNext = Math.max(250,done.next-Date.now()+250)
    assert.ok(untilNext<5000,'the owned small image permits observing beyond its debt within five seconds')
    await r.quiet(untilNext)
    assert.equal(r.frames.length,2,'manual delivery does not become an automatic forced polling loop')
    assert.equal((await r.stored()).height,240,'Sharp once never changes the saved target')
    await r.retained()
    t.diagnostic(JSON.stringify({case:sharp?'sharp-refit':'manual-refit',frames:r.frames.map(({view,bytes,requestedAt,sentAt})=>
      ({view,bytes,requestedAt,sentAt})),charged:done.ledger.bytes,admissions:done.serial}))
  })

for (const cancel of ['freeze','close','hidden','settings','input','navigation']) test(`a later ${cancel} cancels a held manual image across Auto Fit`,
  {timeout:20000},async t => {
    const r = await refitting(t,{holdFit:cancel==='settings'})
    if (cancel==='freeze') await r.page.locator('#stream-pause').click()
    if (cancel==='close') await r.operation(body=>body.op==='close',()=>r.page.evaluate(()=>window.wutTab.close()))
    if (cancel==='hidden') await r.page.evaluate(()=>window.wutTab.visible(false))
    if (cancel==='settings') await r.page.selectOption('#height','480')
    if (cancel==='navigation') await r.operation(body=>body.op==='navigate',
      ()=>r.page.evaluate(()=>window.wutTab.navigate('https://game.example/newer')))
    if (cancel==='input') {
      await r.page.locator('main').focus()
      await r.operation(body=>body.op==='control',()=>r.page.keyboard.press('a'))
    }
    r.frame.release()
    await r.charged(r.held.bytes)
    r.fit?.release()
    if (cancel==='hidden') await r.page.evaluate(()=>window.wutTab.visible(true))
    if (cancel==='settings') await r.page.waitForFunction(() => document.querySelector('#height').value==='480' &&
      !document.querySelector('#height').disabled)
    await r.quiet(350)
    assert.equal(r.frames.length,1,'no image, open, input or navigation is replayed by fit completion')
    assert.equal(await r.page.locator('#snapshot').getAttribute('data-frame'),null)
    const done = await r.budget()
    assert.equal(done.serial,1)
    if (cancel==='close') assert.deepEqual(done.views,[],'late settlement never restores a closed view')
    if (cancel==='freeze') assert.equal((await r.stored()).stream.delivery,'freeze')
    if (cancel==='settings') assert.equal((await r.stored()).height,480)
    if (cancel==='input') {
      await r.identity()
      assert.deepEqual(r.calls.filter(call=>call.op==='control').flatMap(call=>call.commands),[
        {op:'game',type:'key',key:'KeyA',down:true},{op:'game',type:'key',key:'KeyA',down:false}
      ],'the one trusted key press is acknowledged exactly once in each direction')
      assert.deepEqual(r.calls.filter(call=>['navigate','reload','back','forward'].includes(call.op)),[])
    } else if (cancel==='navigation') {
      await r.identity()
      assert.equal(r.calls.filter(call=>call.op==='navigate').length,1)
      assert.deepEqual(r.calls.filter(call=>['control','reload','back','forward'].includes(call.op)),[])
    } else await r.retained()
  })

test('hiding during byte debt cancels a requeued fit retry even after the pane becomes visible again',
  {timeout:20000},async t => {
    const r = await refitting(t,{sharp:true,limit:8})
    r.frame.release()
    await r.charged(r.held.bytes)
    const debt = await r.budget()
    assert.equal(debt.serial,1)
    assert.ok(debt.next>Date.now(),'cancellation occurs while the new image is still waiting for admission')
    await r.page.evaluate(()=>window.wutTab.visible(false))
    await r.page.evaluate(()=>window.wutTab.visible(true))
    const untilNext = Math.max(250,debt.next-Date.now()+250)
    assert.ok(untilNext<5000)
    await r.quiet(untilNext)
    assert.equal(r.frames.length,1)
    assert.equal((await r.budget()).serial,1)
    assert.equal(await r.page.locator('#snapshot').getAttribute('data-frame'),null)
    // A subsequent user request is new intent and still works at the saved
    // ordinary quality; it must not inherit the cancelled Sharp once flag.
    assert.deepEqual((await r.capture()).capture,{height:240,jpeg:67,fps:1})
    await r.charged(r.frames.reduce((total,frame)=>total+frame.bytes,0))
    await r.retained()
  })

test('an Auto Fit wake survives stale admission and a separately held native budget lock',
  {timeout:20000},async t => {
    const r = await receiver(t,v2(720),{height:240,snapshotRate:1,stream:{delivery:'manual'}},false,true)
    const name = 'wut.stream.v1.controller'
    assert.equal(await r.page.evaluate(()=>typeof navigator.locks?.request),'function')
    t.after(async()=>{
      await r.page.evaluate(()=>{ window.fixtureLockA?.(); window.fixtureLockB?.() }).catch(()=>{})
    })
    await r.page.evaluate(async name => {
      await new Promise(ready=>{
        void navigator.locks.request(name,()=>new Promise(release=>{ window.fixtureLockA=release; ready() }))
      })
    },name)
    await r.page.locator('#stream-refresh').click()
    await r.page.waitForFunction(async name=>(await navigator.locks.query()).pending.filter(lock=>lock.name===name).length===1,name)
    // B queues after the receiver's admission and before its stale settlement.
    await r.page.evaluate(name => {
      window.fixtureLockBAcquired=false
      void navigator.locks.request(name,()=>new Promise(release=>{
        window.fixtureLockB=release; window.fixtureLockBAcquired=true
      }))
    },name)
    const fitted = r.page.waitForResponse(response=>response.url().endsWith('/v1/session') &&
      response.request().postDataJSON()?.op==='quality' && response.request().postDataJSON()?.view?.width===960)
    await r.operation(body=>body.op==='quality' && body.view?.width===960,
      ()=>r.page.setViewportSize({width:960,height:700}))
    await (await fitted).finished()
    await r.page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
    await r.page.evaluate(()=>window.fixtureLockA())
    await r.page.waitForFunction(()=>window.fixtureLockBAcquired)
    await r.page.waitForFunction(async name=>(await navigator.locks.query()).pending.some(lock=>lock.name===name),name)
    assert.equal(r.frames.length,0,'the admitted request was invalidated before any image fetch')
    // Let zero-delay wakes run while settlement waits behind B. Releasing
    // the actual lock must be sufficient to resume, with no second gesture.
    await r.page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,50)))
    await r.page.evaluate(()=>window.fixtureLockB())
    await r.page.waitForFunction(()=>Number(document.querySelector('#snapshot').dataset.frame)===1)
    assert.equal(r.frames.length,1)
    assert.deepEqual(r.frames[0].view,{width:960,height:700})
    await r.charged(r.frames[0].bytes)
    assert.equal((await r.budget()).serial,2,'both stale and fresh admissions settle independently')
    await r.quiet(350)
    await r.retained()
  })

for (const sharp of [true,false]) test(`a fresh ${sharp ? 'Sharp once' : 'Refresh'} survives an older admission held by a native budget lock`,
  {timeout:15000},async t => {
    const r = await receiver(t,v2(720),{height:240,snapshotRate:1,stream:{delivery:'manual'}},false,true)
    const name = 'wut.stream.v1.controller'
    t.after(async()=>{ await r.page.evaluate(()=>window.fixtureLockA?.()).catch(()=>{}) })
    await r.page.evaluate(async name => {
      await new Promise(ready=>{
        void navigator.locks.request(name,()=>new Promise(release=>{ window.fixtureLockA=release; ready() }))
      })
    },name)
    await r.page.locator(sharp ? '#stream-refresh' : '#stream-sharp').click()
    await r.page.waitForFunction(async name=>(await navigator.locks.query()).pending.some(lock=>lock.name===name),name)
    await r.page.locator(sharp ? '#stream-sharp' : '#stream-refresh').click()
    await r.page.evaluate(()=>window.fixtureLockA())
    await r.page.waitForFunction(()=>Number(document.querySelector('#snapshot').dataset.frame)===1)
    assert.equal(r.frames.length,1,'the stale admission cannot steal the later user request')
    assert.deepEqual(r.frames[0].request.capture,{height:sharp ? 720 : 240,jpeg:sharp ? 88 : 67,fps:1},
      'only the latest requested quality is sent; an old Sharp flag cannot leak into a new Refresh')
    await r.charged(r.frames[0].bytes)
    assert.equal((await r.budget()).serial,2,'the stale admission settles before the new intent is admitted')
    assert.equal((await r.stored()).height,240,'the new Sharp once gesture still does not change saved quality')
    await r.quiet(350)
    await r.retained()
  })

test('an explicitly allowed hidden change probe may request its changed image without painting the hidden pane',
  {timeout:15000},async t => {
    const r = await receiver(t,v2(720),{height:240,snapshotRate:1,stream:{delivery:'change',background:.1}})
    const painted = Number(await r.page.locator('#snapshot').getAttribute('data-frame'))
    assert.equal(painted,1)
    const next = await r.operation(r.full,()=>r.page.evaluate(()=>window.wutTab.visible(false)))
    assert.ok(r.calls.some(body=>body.op==='frame' && body.probe),'the explicit hidden cadence checks for change first')
    assert.deepEqual(next.capture,{height:144,jpeg:67,fps:1},'the existing hidden quality bound still applies')
    assert.equal(r.frames.filter(frame=>r.full(frame.request)).length,2)
    await r.charged(r.frames.reduce((total,frame)=>total+frame.bytes,0))
    assert.equal(Number(await r.page.locator('#snapshot').getAttribute('data-frame')),painted,
      'permitted background reception does not paint an inactive pane')
    await r.retained()
  })

test('hide and show cancels an unconsumed manual request waiting for native admission',
  {timeout:15000},async t => {
    const r = await receiver(t,v2(720),{height:240,snapshotRate:1,stream:{delivery:'manual'}},false,true)
    const name = 'wut.stream.v1.controller'
    t.after(async()=>{ await r.page.evaluate(()=>window.fixtureLockA?.()).catch(()=>{}) })
    await r.page.evaluate(async name => {
      await new Promise(ready=>{
        void navigator.locks.request(name,()=>new Promise(release=>{ window.fixtureLockA=release; ready() }))
      })
    },name)
    await r.page.locator('#stream-refresh').click()
    await r.page.waitForFunction(async name=>(await navigator.locks.query()).pending.some(lock=>lock.name===name),name)
    await r.page.evaluate(()=>window.wutTab.visible(false))
    await r.page.evaluate(()=>window.wutTab.visible(true))
    const release = r.page.evaluate(()=>window.fixtureLockA())
    await r.quiet(350)
    await release
    assert.equal(r.frames.length,0)
    const done = await r.budget()
    assert.equal(done.serial,1,'the obsolete ticket settles without another admission')
    assert.equal(done.ledger.bytes,0,'no network image bytes were requested')
    assert.equal(done.views[0][1].flight,undefined,'cancellation releases the old budget lease')
    assert.equal(await r.page.locator('#snapshot').getAttribute('data-frame'),null)
    await r.retained()
  })

test('a new manual request made during a held input ACK survives completion of that older input',
  {timeout:15000},async t => {
    const r = await receiver(t,v2(720),{height:240,snapshotRate:1,stream:{delivery:'manual'}})
    const ack = r.holdNext('control')
    await r.page.locator('main').focus()
    await r.operation(body=>body.op==='control',()=>r.page.keyboard.press('a'))
    await r.page.locator('#stream-refresh').click()
    assert.equal(r.frames.length,0,'input has priority while its ACK is outstanding')
    ack.release()
    await r.page.waitForFunction(()=>Number(document.querySelector('#snapshot').dataset.frame)===1)
    assert.equal(r.frames.length,1)
    assert.deepEqual(r.frames[0].request.capture,{height:240,jpeg:67,fps:1})
    await r.charged(r.frames[0].bytes)
    assert.equal((await r.budget()).serial,1)
    await r.quiet(350)
    assert.deepEqual(r.calls.filter(call=>call.op==='control').flatMap(call=>call.commands),[
      {op:'game',type:'key',key:'KeyA',down:true},{op:'game',type:'key',key:'KeyA',down:false}
    ])
    assert.deepEqual(r.calls.filter(call=>['navigate','reload','back','forward'].includes(call.op)),[])
    await r.identity()
  })

test('a new Sharp once survives application of an older quality choice queued behind Auto Fit',
  {timeout:15000},async t => {
    const r = await refitting(t,{holdFit:true})
    await r.page.selectOption('#height','480')
    await r.page.locator('#stream-sharp').click()
    r.frame.release()
    await r.charged(r.held.bytes)
    r.fit.release()
    await r.page.waitForFunction(()=>Number(document.querySelector('#snapshot').dataset.frame)===1)
    assert.equal(r.frames.length,2)
    assert.deepEqual(r.frames[1].request.capture,{height:720,jpeg:88,fps:1})
    assert.equal((await r.stored()).height,480,'the earlier explicit quality choice still applies')
    await r.charged(r.frames.reduce((total,frame)=>total+frame.bytes,0))
    assert.equal((await r.budget()).serial,2)
    await r.quiet(350)
    await r.retained()
  })

test('a newer manual image waits for every older queued navigation before receiving the final page',
  {timeout:15000},async t => {
    const r = await receiver(t,v2(720),{height:240,snapshotRate:1,stream:{delivery:'manual'}})
    const first = r.holdNext('navigate')
    await r.operation(body=>body.op==='navigate',()=>r.page.evaluate(()=>{
      window.fixtureFirstDone=false
      void window.wutTab.navigate('https://game.example/first').then(()=>{window.fixtureFirstDone=true})
    }))
    const second = r.holdNext('navigate')
    await r.page.evaluate(()=>{
      window.fixtureSecondDone=false
      void window.wutTab.navigate('https://game.example/final').then(()=>{window.fixtureSecondDone=true})
    })
    await r.page.locator('#stream-refresh').click()
    await r.quiet(200)
    assert.equal((await r.budget()).serial,0,'navigation has priority before any new image admission')
    await r.operation(body=>body.op==='navigate' && body.url==='https://game.example/final',async()=>{
      first.release()
      await r.page.waitForFunction(()=>window.fixtureFirstDone)
    })
    await r.quiet(200)
    assert.equal((await r.budget()).serial,0,'finishing the first action cannot reopen image polling before the second')
    second.release()
    await r.page.waitForFunction(()=>window.fixtureSecondDone)
    await r.page.waitForFunction(()=>Number(document.querySelector('#snapshot').dataset.frame)===1)
    assert.equal(r.frames.length,1)
    assert.deepEqual(r.frames[0].request.capture,{height:240,jpeg:67,fps:1})
    assert.equal(await r.page.evaluate(()=>window.wutTab.info().url),'https://game.example/final')
    await r.charged(r.frames[0].bytes)
    assert.equal((await r.budget()).serial,1)
    await r.quiet(350)
    await r.identity()
    assert.deepEqual(r.calls.filter(call=>call.op==='navigate').map(call=>call.url),[
      'https://game.example/first','https://game.example/final'
    ],'each original navigation is sent exactly once')
    assert.deepEqual(r.calls.filter(call=>['control','reload','back','forward'].includes(call.op)),[])
  })

const gameCommands = r => r.calls.filter(call => call.op === 'control').flatMap(call => call.commands)
const gameKey = (key,down) => ({op:'game',type:'key',key,down})
const keyAck = (key,down) => body => body.op==='control' &&
  body.commands.some(command => command.type==='key' && command.key===key && command.down===down)

test('game key release follows the original press across modifier and local focus changes',
  {timeout:15000},async t => {
    const r = await receiver(t,v2(720))
    const stage = r.page.locator('main'), keyboard = r.page.keyboard
    await stage.focus()
    await r.operation(keyAck('ArrowRight',true),()=>keyboard.down('ArrowRight'))
    await keyboard.down('Control')
    await keyboard.up('ArrowRight')
    await keyboard.up('Control')
    // A local shortcut did not start a remote hold. Its up is local too.
    await keyboard.down('Control')
    await keyboard.down('ArrowLeft')
    await keyboard.up('Control')
    await keyboard.up('ArrowLeft')
    await r.operation(keyAck('ArrowDown',true),()=>keyboard.down('ArrowDown'))
    await r.page.locator('#signal').focus()
    assert.equal(await r.page.evaluate(() => document.activeElement.id),'signal')
    await keyboard.up('ArrowDown')
    await stage.focus()
    await r.operation(keyAck('ArrowUp',false),()=>keyboard.press('ArrowUp'))
    assert.deepEqual(gameCommands(r),['ArrowRight','ArrowDown','ArrowUp']
      .flatMap(key=>[gameKey(key,true),gameKey(key,false)]))
    await r.identity()
  })

test('a slow game key ACK cannot queue stale renewals ahead of its release',
  {timeout:18000},async t => {
    const r = await receiver(t,v2(720))
    const ack = r.holdNext('control')
    await r.page.locator('main').focus()
    await r.operation(keyAck('ArrowRight',true),()=>r.page.keyboard.down('ArrowRight'))
    await r.quiet(5500)
    await r.page.keyboard.up('ArrowRight')
    await r.operation(keyAck('ArrowRight',false),()=>ack.release())
    assert.deepEqual(gameCommands(r),[gameKey('ArrowRight',true),gameKey('ArrowRight',false)])
    await r.identity()
  })

test('renewing a legitimate game key hold preserves an in-flight one-shot image',
  {timeout:20000},async t => {
    const r = await receiver(t,v2(720))
    const frame = r.holdNext('frame')
    await r.page.locator('main').focus()
    await r.operation(keyAck('ArrowRight',true),()=>r.page.keyboard.down('ArrowRight'))
    await r.operation(r.full,()=>r.page.locator('#stream-refresh').click())
    await r.quiet(5500)
    const commands = gameCommands(r)
    assert.deepEqual(commands[0],gameKey('ArrowRight',true))
    assert.ok(commands.length>=2,'a stationary hold was renewed by the receiver')
    for (const command of commands.slice(1)) assert.deepEqual(command,{op:'game',type:'keep'})
    frame.release()
    await r.page.waitForFunction(()=>Number(document.querySelector('#snapshot').dataset.frame)===1)
    await r.quiet(250)
    assert.equal(r.frames.length,1,'no discard and no second capture')
    await r.operation(keyAck('ArrowRight',false),()=>r.page.keyboard.up('ArrowRight'))
    await r.identity()
  })

for (const modern of [true,false]) test('hiding a pane ends its game key hold once on a '+(modern?'current':'legacy')+' Host',
  {timeout:15000},async t => {
    const r = await receiver(t,modern ? v2(720) : {})
    const keyboard = r.page.keyboard
    await r.page.locator('main').focus()
    await r.operation(keyAck('ArrowRight',true),()=>keyboard.down('ArrowRight'))
    const release = modern ? {op:'game',type:'release'} : gameKey('ArrowRight',false)
    await r.operation(body=>body.op==='control' && body.commands.some(command=>command.type===release.type),
      ()=>r.page.evaluate(()=>window.wutTab.visible(false)))
    await r.page.evaluate(()=>window.wutTab.visible(true))
    // The OS may repeat the still-depressed key after the pane returns.
    await keyboard.down('ArrowRight')
    await keyboard.up('ArrowRight')
    await r.operation(keyAck('ArrowLeft',false),()=>keyboard.press('ArrowLeft'))
    assert.deepEqual(gameCommands(r),[gameKey('ArrowRight',true),release,
      gameKey('ArrowLeft',true),gameKey('ArrowLeft',false)])
    await r.identity()
  })

for (const modern of [true,false]) test('a reconnect discards queued game inputs before a late ACK on a '+(modern?'current':'legacy')+' Host',
  {timeout:15000},async t => {
    const r = await receiver(t,modern ? v2(720) : {})
    const {page} = r
    const ack = r.holdNext('control')
    await page.locator('main').focus()
    await r.operation(keyAck('ArrowRight',true),()=>page.keyboard.down('ArrowRight'))
    await page.keyboard.press('ArrowLeft')
    // Reconnect while the original control is still in flight and the
    // second gesture remains queued. The frame confirms the first sequence.
    await r.operation(r.full,()=>page.evaluate(()=>{
      window.dispatchEvent(new Event('offline'))
      window.dispatchEvent(new Event('online'))
      document.querySelector('#stream-refresh').click()
    }))
    await page.waitForFunction(()=>window.wutTab.info().status==='Online')
    assert.equal(gameCommands(r).length,1)
    await page.keyboard.up('ArrowRight')
    ack.release()
    await r.operation(keyAck('ArrowUp',false),()=>page.keyboard.press('ArrowUp'))
    assert.deepEqual(gameCommands(r),[gameKey('ArrowRight',true),
      modern ? {op:'game',type:'release'} : gameKey('ArrowRight',false),gameKey('ArrowUp',true),gameKey('ArrowUp',false)])
    await r.identity()
  })

test('a lost control response after reconnect never retries the original gesture',
  {timeout:15000},async t => {
    const r = await receiver(t,v2(720))
    const ack = r.holdNext('control')
    ack.status = 503
    await r.page.locator('main').focus()
    await r.operation(keyAck('ArrowRight',true),()=>r.page.keyboard.down('ArrowRight'))
    await r.operation(r.full,()=>r.page.evaluate(()=>{
      window.dispatchEvent(new Event('offline'))
      window.dispatchEvent(new Event('online'))
      document.querySelector('#stream-refresh').click()
    }))
    await r.page.waitForFunction(()=>window.wutTab.info().status==='Online')
    ack.release()
    await r.operation(keyAck('ArrowUp',false),()=>r.page.keyboard.press('ArrowUp'))
    assert.deepEqual(gameCommands(r),[gameKey('ArrowRight',true),{op:'game',type:'release'},
      gameKey('ArrowUp',true),gameKey('ArrowUp',false)])
    await r.identity()
  })

test('a frozen receiver reconciles input via metadata and clears a drag without replaying its motion',
  {timeout:15000},async t => {
    const r = await receiver(t,v2(720),{stream:{delivery:'freeze'}})
    await r.capture()
    await r.page.locator('#signal').click()
    await r.page.mouse.move(300,300)
    const ack = r.holdNext('control')
    await r.operation(body=>body.commands?.some(c=>c.type==='down'),()=>r.page.mouse.down())
    await r.page.mouse.move(400,300)
    await r.operation(body=>body.op==='frame' && body.metadataOnly,()=>r.page.evaluate(()=>{
      window.dispatchEvent(new Event('offline'))
      window.dispatchEvent(new Event('online'))
    }))
    await r.page.waitForFunction(()=>window.wutTab.info().status==='Online')
    await r.page.mouse.move(500,300)
    await r.page.mouse.up()
    ack.release()
    await r.operation(keyAck('ArrowUp',false),()=>r.page.keyboard.press('ArrowUp'))
    assert.deepEqual(gameCommands(r).map(c=>c.type),['down','release','key','key'])
    assert.equal(r.frames.length,1,'recovery and cleanup did not request an image')
    await r.identity()
  })

for (const denied of [true,false]) test('interrupted hold cleanup survives '+(denied?'a negative ACK':'a pre-intake rejection'),
  {timeout:15000},async t => {
    const r = await receiver(t,v2(720))
    await r.page.locator('main').focus()
    await r.operation(keyAck('ArrowRight',true),()=>r.page.keyboard.down('ArrowRight'))
    const lost = r.holdNext('control')
    if (denied) lost.denied = true
    else { lost.beforeIntake = true; lost.status = 409 }
    const release = body => body.commands?.[0]?.type === 'release'
    const cleanup = await r.operation(release,()=>r.page.evaluate(()=>{
      window.dispatchEvent(new Event('offline'))
      window.dispatchEvent(new Event('online'))
    }))
    assert.equal(cleanup.seq,2)
    const retry = await r.operation(release,()=>lost.release())
    assert.equal(retry.seq,denied ? 3 : 2,'use the sequence following the last host receipt')
    await r.page.keyboard.up('ArrowRight')
    await r.operation(keyAck('ArrowUp',false),()=>r.page.keyboard.press('ArrowUp'))
    assert.deepEqual(gameCommands(r),[gameKey('ArrowRight',true),{op:'game',type:'release'},
      {op:'game',type:'release'},gameKey('ArrowUp',true),gameKey('ArrowUp',false)])
    await r.identity()
  })

for (const modern of [true,false]) test('successful frames preserve an uninterrupted key hold on a '+(modern?'current':'legacy')+' Host',
  {timeout:15000},async t => {
    const r = await receiver(t,modern ? v2(720) : {})
    const {page} = r
    const gestures = () => gameCommands(r).filter(command => command.type !== 'keep')
    await page.locator('main').focus()
    await r.operation(keyAck('ArrowRight',true),()=>page.keyboard.down('ArrowRight'))
    await r.capture()
    await r.quiet(250)
    assert.deepEqual(gestures(),[gameKey('ArrowRight',true)],
      'an ordinary frame receipt must not manufacture an interruption or release')
    await r.capture()
    await r.quiet(250)
    assert.deepEqual(gestures(),[gameKey('ArrowRight',true)],
      'repeated Online receipts preserve the same legitimate hold')
    await r.operation(keyAck('ArrowRight',false),()=>page.keyboard.up('ArrowRight'))
    assert.deepEqual(gestures(),[gameKey('ArrowRight',true),gameKey('ArrowRight',false)])
    await r.identity()
  })

test('an interrupted legacy pointer pauses input while retaining the same visible session and snapshots',
  {timeout:15000},async t => {
    const r = await receiver(t,{})
    const {page} = r
    const document = await page.evaluateHandle(()=>window.document)
    await r.capture()
    await page.mouse.move(300,300)
    const ack = r.holdNext('control')
    await r.operation(body=>body.commands?.some(command=>command.type==='down'),()=>page.mouse.down())
    await r.operation(r.full,()=>page.evaluate(()=>{
      window.dispatchEvent(new Event('offline'))
      window.dispatchEvent(new Event('online'))
      document.querySelector('#stream-refresh').click()
    }))
    await page.waitForFunction(()=>window.wutTab.info().status==='Online')
    await page.mouse.up()
    ack.release()
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='Input paused')
    await page.locator('main').focus()
    await page.keyboard.press('ArrowLeft')
    await page.mouse.click(200,200)
    const before = r.frames.length
    await r.capture()
    await r.quiet(250)
    assert.equal(r.frames.length,before+1,'paused input does not prevent a real new snapshot')
    assert.deepEqual(gameCommands(r).map(command=>command.type),['down'],
      'new gestures and synthetic up/tap/click remain blocked')
    assert.equal(await page.locator('#snapshot').isVisible(),true)
    assert.match(await page.textContent('#reason'),/Stop this tab and reopen it to resume controls/)
    assert.equal(await document.evaluate(doc=>doc===window.document),true)
    await r.identity()
  })

test('Android Auto paints motion, stops requesting images when hidden and resumes the same tab',
  {timeout:25000},async t => {
    const r = await receiver(t,{...v2(720),adaptiveFps:10},
      {height:360,snapshotRate:1,mode:'auto',stream:{delivery:'adaptive'}})
    assert.equal(await r.selected('#rate'),'auto')
    const count = () => r.page.evaluate(()=>Number(document.querySelector('#snapshot').dataset.frame))
    const start = await count(), began = performance.now()
    await r.page.waitForFunction(start=>Number(document.querySelector('#snapshot').dataset.frame)>=start+10,start,
      {timeout:7000})
    const frames = await count()-start, elapsed = performance.now()-began
    t.diagnostic(JSON.stringify({androidAutoLoopback:true,frames,elapsed,paintedFps:frames*1000/elapsed}))
    assert.ok(r.calls.some(b=>b.capture?.fps >= 5))
    await r.operation(b=>b.metadataOnly && b.suspend,()=>r.page.evaluate(()=>window.wutTab.visible(false)))
    await r.quiet(600)
    await r.operation(r.full,()=>r.page.evaluate(()=>window.wutTab.visible(true)))
    await r.page.locator('#rate').selectOption('1')
    assert.equal(await r.selected('#rate'),'1')
    assert.equal(r.calls.filter(b=>b.op==='open').length,1)
    await r.retained()
  })

test('Android Auto keeps moving small images responsive across a 170 ms round trip',
  {timeout:20000},async t => {
    const r = await receiver(t,{...v2(720),adaptiveFps:10,snapshotLoad:1},
      {height:360,snapshotRate:1,mode:'auto',stream:{delivery:'adaptive'}},false,false,false,170)
    const count = () => r.page.evaluate(()=>Number(document.querySelector('#snapshot').dataset.frame))
    const start = await count(), began = performance.now()
    await new Promise(resolve=>setTimeout(resolve,5000))
    const frames = await count()-start, elapsed = performance.now()-began
    t.diagnostic(JSON.stringify({delay:170,frames,elapsed,paintedFps:frames*1000/elapsed}))
    const requests = r.frames.slice(1).map(f=>f.request.capture)
    assert.ok(requests.some(c=>c.height===240 && c.fps===5))
    assert.ok(requests.every(c=>c.height<=240 && c.fps<=5))
    assert.ok(frames>=10)
    await r.retained()
  })

test('a 510 ms moving Android reply does not leave a second idle slot between serial frames',
  {timeout:20000},async t => {
    const r = await receiver(t,{...v2(720),adaptiveFps:10,snapshotLoad:1},
      {height:360,snapshotRate:1,mode:'auto',stream:{delivery:'adaptive'}},false,false,false,510)
    const start = r.frames.length
    await new Promise(resolve=>setTimeout(resolve,6000))
    const frames = r.frames.slice(start)
    t.diagnostic(JSON.stringify({delay:510,frames:frames.length,targets:frames.map(f=>f.request.capture.fps)}))
    assert.ok(frames.length>=7)
    assert.ok(frames.some(f=>f.request.capture.fps===2))
    assert.ok(frames.every(f=>f.request.capture.fps<=2 && f.request.capture.height<=240))
    await r.retained()
  })

test('a tab shows measured sends, local paints and RTT separately and expires stale readings',
  {timeout:20000},async t => {
    const r = await receiver(t,{...v2(720),sentFps:6.25},{stream:{delivery:'manual'}})
    const panel = () => r.page.evaluate(()=>({...document.querySelector('output').dataset}))
    await r.capture()
    await r.page.waitForFunction(()=>document.querySelector('output').dataset.paintedFps !== '')
    const live = await panel()
    t.diagnostic(JSON.stringify({live,paints:await r.page.locator("#snapshot").getAttribute("data-frame"), captures:r.frames.length}))
    assert.equal(live.sentFps,'6.25')
    assert.ok(Number(live.paintedFps)>0 && Number(live.paintedFps)<2)
    assert.ok(live.rtt !== '' && Number(live.rtt)>=0)
    assert.match(await r.page.textContent('output'),/Host sent 6.25 FPS · painted/)
    await r.quiet(6100)
    const stale = await panel()
    assert.equal(stale.sentFps,'')
    assert.equal(stale.paintedFps,'0.00')
    assert.equal(stale.rtt,'')
    await r.advertise({...v2(720),sentFps:'55'})
    assert.equal((await panel()).sentFps,'')
    await r.advertise({...v2(720),sentFps:0})
    assert.equal((await panel()).sentFps,'0.00')
    await r.advertise(v2(720))
    assert.equal((await panel()).sentFps,'')
    await r.retained()
  })

test('Android automatic capture lowers resolution and cadence under load and keeps explicit quality',
  {timeout:20000},async t => {
    const caps = {...v2(720),adaptiveFps:10}
    const r = await receiver(t,{...caps,snapshotLoad:2},
      {height:720,hostHeight:720,snapshotRate:1,mode:'auto',stream:{delivery:'adaptive'}})
    const pressured = await r.operation(r.full,()=>{})
    assert.equal(pressured.capture.height,180)
    assert.equal(pressured.capture.fps,1)
    assert.equal(pressured.capture.jpeg,38)
    assert.equal((await r.stored()).height,720)
    await r.advertise({...caps,snapshotLoad:0})
    const normal = await r.operation(r.full,()=>{})
    assert.ok(normal.capture.height>=360)
    assert.ok(normal.capture.fps>=5)
    await r.page.locator('#mode').selectOption('custom')
    await r.advertise({...caps,snapshotLoad:2})
    const manual = await r.operation(r.full,()=>{})
    assert.equal(manual.capture.height,720)
    assert.equal(manual.capture.jpeg,67)
    await r.retained()
  })

test('two Android receivers share input focus, reduce secondary work and resume without reopening',
  {timeout:25000},async t => {
    const prefs = {height:720,hostHeight:720,snapshotRate:1,mode:'auto',stream:{delivery:'adaptive'}}
    const r = await receiver(t,{...v2(720),adaptiveFps:10},prefs,false,true)
    const first = r.calls.find(b=>b.op==='open').id, second = randomUUID()
    const other = await r.page.context().newPage()
    other.setDefaultTimeout(5000)
    const errors = []
    other.on('pageerror',e=>errors.push(e.message))
    const target = new URL(r.page.url())
    target.hash = new URLSearchParams({id:second,host,url:website,lang:'en'})
    const saved = {...await r.stored(),opened:false}
    await other.addInitScript(({id,saved})=>localStorage.setItem('wut.network.tab.v1.'+id,JSON.stringify(saved)),
      {id:second,saved})
    await other.goto(target.href)
    await other.waitForFunction(()=>Number(document.querySelector('#snapshot').dataset.frame)>0)
    const normal = id => b=>r.full(b) && b.id===id && b.capture.fps>=5 && b.capture.height>=360
    const reduced = id => b=>r.full(b) && b.id===id && b.capture.fps===2 && b.capture.height===240
    const preference = r.page.locator('#stream-preferActive')
    const prefer = async value => {
      await preference.evaluate(el=>el.click())
      await other.waitForFunction(v=>window.wutStreamGroup.budget.config.preferActive===v,value)
    }
    await prefer(false)
    await r.operation(normal(first),()=>other.mouse.click(200,200))
    await r.operation(normal(second),()=>{})
    await prefer(true)
    await r.operation(reduced(first),()=>other.mouse.click(200,200))
    await r.operation(normal(second),()=>{})
    await r.page.evaluate(()=>window.wutTab.connection())
    await r.operation(reduced(second),()=>r.page.mouse.click(200,200))
    await r.operation(normal(first),()=>{})
    await r.operation(b=>b.id===first && b.metadataOnly && b.suspend,()=>r.page.evaluate(()=>window.wutTab.visible(false)))
    const afterHide = r.calls.length
    await r.operation(normal(second),()=>{})
    assert.equal(r.calls.slice(afterHide).some(b=>b.id===first && r.full(b)),false)
    await r.operation(normal(first),()=>r.page.evaluate(()=>window.wutTab.visible(true)))
    assert.deepEqual(r.calls.filter(b=>b.op==='open').map(b=>b.id),[first,second])
    assert.equal((await r.stored()).height,720)
    assert.deepEqual(errors,[])
  })

test('a stale cross-WebView snapshot cannot restore a completed capture or lose its byte charge',
  {timeout:15000},async t => {
    const r = await receiver(t,v2(720),{stream:{delivery:'manual'}},false,true)
    const hold = r.holdNext('frame')
    await r.page.locator('#stream-refresh').click()
    const first = await hold.received.promise
    const stale = await r.budget()
    assert.ok(stale.views[0][1].flight)
    hold.release()
    await r.charged(first.bytes)
    // Simulate a renderer observing another page's delayed storage update
    // from before the first response was accounted for.
    await r.page.evaluate(previous=>localStorage.setItem('wut.stream.v1.leases',
      JSON.stringify({...previous,time:Date.now()})),stale)
    await r.capture()
    await r.charged(first.bytes+r.frames[1].bytes)
    assert.equal((await r.budget()).views[0][1].flight,undefined)
    await r.retained()
  })

test('a standalone receiver with IndexedDB disabled retains one charge per completed request',
  {timeout:15000},async t => {
    const r = await receiver(t,v2(720),{stream:{delivery:'manual'}},false,true,true)
    await r.capture()
    await r.capture()
    await r.charged(r.frames.reduce((sum,item)=>sum+item.bytes,0))
    assert.equal((await r.budget()).views[0][1].flight,undefined)
    await r.retained()
  })
