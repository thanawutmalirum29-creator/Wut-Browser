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
async function receiver(t, capabilities, preferences = {}, rtc = false) {
  const browser = await browserType.launch({
    ...(engine === 'chromium' ? { executablePath:process.env.WUT_CHROMIUM, chromiumSandbox:true } : {})
  })
  t.after(() => browser.close())
  t.diagnostic(`${engine} ${browser.version()}`)
  const context = await browser.newContext({ viewport:{width:900,height:700} })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const errors = [], calls = [], serverErrors = [], captures = new EventEmitter()
  page.on('pageerror',error => errors.push(error.message))
  const images = (await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 180; canvas.height = 140
    const context = canvas.getContext('2d')
    return ['#31a487','#ba7631'].map(color => {
      context.fillStyle = color; context.fillRect(0,0,canvas.width,canvas.height)
      return canvas.toDataURL('image/jpeg').split(',')[1]
    })
  })).map(data => ({ data, hash:createHash('sha256').update(Buffer.from(data,'base64')).digest('base64url') }))
  let offer = capabilities, frame = 0, revision = 0
  const server = createServer((request,response) => {
    const reply = (status,contentType,body) => {
      response.writeHead(status, { 'content-type':contentType, 'cache-control':'no-store' })
      response.end(body)
    }
    const json = value => reply(200,'application/json',JSON.stringify(value))
    void (async () => {
      const path = new URL(request.url,'http://127.0.0.1').pathname.slice(1)
      if (path === 'network.json') return json({sameOrigin:true})
      if (path === 'v1/hosts') return json({recommended:host,
        hosts:[{id:host,name:'Owned capability fixture',status:'Online',unbounded:true,sessions:1,rtc}]})
      if (path === 'v1/session') {
        const chunks = []
        for await (const chunk of request) chunks.push(chunk)
        const body = JSON.parse(Buffer.concat(chunks).toString())
        calls.push(body)
        const capture = body.op === 'frame' && !body.metadataOnly && !body.probe
        const image = capture ? images[frame++ % images.length] : body.probe ? {hash:images[frame % images.length].hash} : {}
        if (capture) captures.emit('capture',body)
        return json({seq:0,url:website,title:'Retained owned page · '+revision,...offer,...image})
      }
      if (!assets.has(path)) return reply(404,'text/plain','Missing fixture resource')
      return reply(200,path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html',
        await readFile(new URL('../../app/src/main/assets/cloud/'+path,import.meta.url)))
    })().catch(error => { serverErrors.push(error.message); reply(500,'text/plain','Fixture failed') })
  })
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections() }))
  const origin = 'http://127.0.0.1:'+server.address().port
  const id = randomUUID(), key = 'wut.network.tab.v1.'+id
  const saved = { token,host,requested:host,direct:false,opened:false,height:1080,hostHeight:1080,
    fps:1,snapshotRate:10,mode:'custom',jpeg:67,stream:{delivery:'manual'},...preferences }
  await page.addInitScript(({key,saved}) => {
    if (!sessionStorage.getItem(key)) sessionStorage.setItem(key,JSON.stringify(saved))
  },{key,saved})
  await page.goto(origin+'/unified.html#'+new URLSearchParams({id,host,url:website,lang:'en'}))
  await page.waitForFunction(() => window.wutTab?.info().status === 'Online')
  await page.locator('#signal').click()
  const document = await page.evaluateHandle(() => window.document)
  const bounds = await page.locator('main').boundingBox()
  const selected = selector => page.inputValue(selector)
  const offered = selector => page.locator(selector+' option').evaluateAll(options => options
    .filter(option => !option.disabled && !option.hidden).map(option => option.value))
  const stored = () => page.evaluate(key => JSON.parse(sessionStorage.getItem(key)),key)
  const capture = async () => {
    const before = Number(await page.locator('#snapshot').getAttribute('data-frame')) || 0
    let received, deadline
    const request = new Promise((resolve,reject) => {
      received = resolve
      captures.once('capture',received)
      deadline = setTimeout(() => reject(Error('No HTTP capture request after Refresh')),5000)
    })
    try {
      // A previous adaptive frame can finish painting while the single trusted
      // click is dispatched. Await a real subsequent HTTP request as well.
      const [receipt] = await Promise.all([request,page.locator('#stream-refresh').click()])
      await page.waitForFunction(count => Number(document.querySelector('#snapshot').dataset.frame) > count,before)
      return receipt
    } finally {
      clearTimeout(deadline)
      captures.removeListener('capture',received)
    }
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
  const retained = async () => {
    assert.equal(calls.filter(call => call.op === 'open').length,1,'one session open only')
    assert.deepEqual(calls.filter(call => ['navigate','reload','back','forward','control'].includes(call.op)),[],
      'snapshot preferences never navigate the Host or send input')
    for (const call of calls) assert.deepEqual({id:call.id,host:call.host,token:call.token},{id,host,token})
    assert.deepEqual(errors,[])
    assert.deepEqual(serverErrors,[])
  }
  const unchanged = async () => {
    await retained()
    assert.equal(await document.evaluate(doc => doc === window.document),true,'the same live Document remains')
    assert.deepEqual(await page.locator('main').boundingBox(),bounds,'settings do not change the display viewport')
    assert.deepEqual(calls.filter(call => call.op === 'quality'),[],
      'snapshot preferences never resize the Host')
  }
  return {page,calls,selected,offered,stored,capture,advertise,screen,unchanged,retained}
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
