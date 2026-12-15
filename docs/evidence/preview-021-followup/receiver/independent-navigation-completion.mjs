import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { EventEmitter } from 'node:events'
import { createHash, randomUUID } from 'node:crypto'
import { chromium, firefox, webkit } from '/workspace/scratch/7b31a3e72acd/Wut-Browser-receiver-capabilities/cloud/node_modules/playwright-core/index.mjs'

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
async function receiver(t, capabilities, preferences = {}, rtc = false, standalone = false) {
  const browser = await browserType.launch({
    ...(engine === 'chromium' ? { executablePath:process.env.WUT_CHROMIUM, chromiumSandbox:true } : {})
  })
  t.after(() => browser.close())
  t.diagnostic(`${engine} ${browser.version()}`)
  const context = await browser.newContext({ viewport:{width:900,height:700} })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const errors = [], calls = [], serverErrors = [], frames = [], captures = new EventEmitter(), holds = new Set()
  page.on('pageerror',error => errors.push(error.message))
  const images = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    return Object.fromEntries([900,960].map(width => {
      canvas.width = width / 5; canvas.height = 140
      return [width,['#31a487','#ba7631'].map(color => {
        context.fillStyle = color; context.fillRect(0,0,canvas.width,canvas.height)
        return canvas.toDataURL('image/jpeg').split(',')[1]
      })]
    }))
  })
  for (const [width,values] of Object.entries(images)) images[width] = values.map(data => ({
    data, hash:createHash('sha256').update(Buffer.from(data,'base64')).digest('base64url') }))
  const nextHold = new Map()
  let offer = capabilities, frame = 0, revision = 0, sequence = 0, view = {width:900,height:700}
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
        if (body.view) view = body.view
        if (body.op === 'control') sequence = body.seq
        const capture = body.op === 'frame' && !body.metadataOnly && !body.probe
        // The held image retains the geometry at request time. A retry after
        // a real viewport resize receives an image for the newly fitted view.
        const variants = images[view.width]
        assert.ok(variants, 'the fixture must generate the requested viewport geometry')
        const image = capture ? variants[frame++ % variants.length] : body.probe ? {hash:variants[frame % variants.length].hash} : {}
        const serialized = JSON.stringify({seq:sequence,url:website,title:'Retained owned page · '+revision,...offer,...image,
          ...(body.op==='control' ? {results:body.commands.map(()=>({ok:true}))} : {})})
        const receipt = {request:body,view:{...view},bytes:Buffer.byteLength(serialized),requestedAt:Date.now()}
        const hold = (body.op!=='frame' || capture) && nextHold.get(body.op)
        if (hold) { nextHold.delete(body.op); hold.received.resolve(receipt) }
        captures.emit('request',body)
        if (capture) captures.emit('capture',body)
        if (body.op==='frame' && !body.metadataOnly) frames.push(receipt)
        if (hold) await hold.gate.promise
        receipt.sentAt = Date.now()
        return reply(200,'application/json',serialized)
      }
      if (!assets.has(path)) return reply(404,'text/plain','Missing fixture resource')
      return reply(200,path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html',
        await readFile(new URL('file:///workspace/scratch/7b31a3e72acd/Wut-Browser-receiver-capabilities/app/src/main/assets/cloud/'+path)))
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
  await page.goto(origin+'/unified.html#'+new URLSearchParams({id,host,url:website,lang:'en'}))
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

test('newer manual image survives completion of an older navigation while its body is held', {timeout:15000}, async t => {
  const r=await receiver(t,v2(720),{height:240,snapshotRate:1,stream:{delivery:'manual'}})
  const nav=r.holdNext('navigate')
  await r.operation(body=>body.op==='navigate',()=>r.page.evaluate(()=>{
    window.fixtureNavigateDone=false
    void window.wutTab.navigate('https://game.example/newer').then(()=>{window.fixtureNavigateDone=true})
  }))
  const frame=r.holdNext('frame')
  await r.operation(r.full,()=>r.page.locator('#stream-refresh').click())
  const held=await frame.received.promise
  assert.equal(r.frames.length,1)
  nav.release()
  await r.page.waitForFunction(()=>window.fixtureNavigateDone)
  frame.release()
  await r.charged(held.bytes)
  await r.page.waitForFunction(()=>Number(document.querySelector('#snapshot').dataset.frame)===1)
  assert.equal(r.frames.length,2,'the newer consumed intent obtains one fresh image after navigation completion')
  await r.charged(r.frames.reduce((n,f)=>n+f.bytes,0))
  await r.identity()
  assert.equal(r.calls.filter(c=>c.op==='navigate').length,1,'navigation is never replayed')
  assert.equal(r.calls.filter(c=>c.op==='control').length,0)
})
