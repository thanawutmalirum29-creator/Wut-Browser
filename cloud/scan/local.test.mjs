import { webTools } from '../../web/tests/helpers/web-tools.mjs';
// Focused offline check. Build web first. Provide miniflare from Wrangler
// through NODE_PATH if installed separately. Never contact a real relay.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { cameraQR, fileQR, localPages, localRelay, origin, root } from './local-fixture.mjs'
import { chromium } from 'playwright-core'
import { authority } from '../../desktop/host/peer.mjs'
const hash = v=>createHash('sha256').update(v).digest('hex')
const header = (await readFile(new URL('_headers',root),'utf8')).split('Content-Security-Policy: ').slice(1).map(s=>s.split('\n')[0])

function local(t) {
  const pool = {}
  const peer = authority({pool,metrics:()=>({capacity:1,sessions:0,name:'Phone fixture'})})
  return {pool,peer,...localRelay(t,peer.id)}
}

test('only production Pages can preflight the binary route and read its length',async t=>{
  const {peer,post,connect,mf}=await local(t)
  const pages='https://wut-browser-web.pages.dev'
  const check=(site=pages,method='POST',headers='content-type',route='route')=>
    mf.dispatchFetch(origin+'/'+route+'/'+peer.id,{method:'OPTIONS',headers:{Origin:site,
      'Access-Control-Request-Method':method,'Access-Control-Request-Headers':headers}})
  const preflight=await check()
  assert.equal(preflight.status,204)
  assert.equal(preflight.headers.get('access-control-allow-origin'),pages)
  assert.equal(preflight.headers.get('access-control-allow-credentials'),null)
  for (const site of ['null','https://branch.wut-browser-web.pages.dev',pages+'.example.org']) {
    assert.equal((await check(site)).status,403)
    assert.equal((await post(Buffer.alloc(60),site)).status,403)
  }
  assert.equal((await check(pages,'GET')).status,403)
  assert.equal((await check(pages,'POST','authorization')).status,403)
  assert.equal((await check(pages,'POST','content-type','host')).status,403)
  assert.equal((await connect(peer.routeKey,{origin:pages})).status,403)
  const result=await post(Buffer.alloc(60),pages)
  assert.equal(result.status,503)
  assert.equal(result.headers.get('access-control-allow-origin'),pages)
  assert.equal(result.headers.get('access-control-expose-headers'),'X-Wut-Length')
  const route = origin + '/route/' + peer.id
  const raw = headers => mf.dispatchFetch(route, {method:'POST', headers, body:Buffer.alloc(60)})
  assert.equal((await raw({})).status,503) // Installed Desktop sent no Content-Type.
  assert.equal((await raw({'Content-Type':'text/plain'})).status,415)
  assert.equal((await raw({Origin:pages})).status,415)
  assert.equal((await raw({Origin:origin})).status,415)
})

test('desktop registration uses its own route proof and the same active invitation filter',
  {timeout:20000}, async t=>{
    const {peer,connect} = await local(t)
    const protocol = 'wut2.'+peer.routeKey
    const response = await connect('',{'Sec-WebSocket-Protocol':protocol})
    assert.equal(response.status,101)
    assert.ok(response.headers.get('sec-websocket-protocol') === protocol)
    const ws = response.webSocket
    ws.accept()
    try {
      assert.equal(peer.relayHandles(),'')
      const first = peer.issue([],true,hash(origin)).code
      const ticket = JSON.parse(Buffer.from(first.slice(5),'base64url'))
      assert.ok(peer.relayHandles() === hash(hash(ticket.token)))
      peer.issue([],true,hash(origin))
      assert.ok(peer.relayHandles() !== hash(hash(ticket.token)))
    } finally { ws.close() }
  })

test('relay rejects a wrong host proof, web registration, foreign origins, oversized requests and inactive handles',
  {timeout:20000}, async t=>{
    const {peer,post,connect} = await local(t)
    assert.equal((await connect('0'.repeat(64))).status,403)
    assert.equal((await connect(peer.routeKey,{origin})).status,403)
    assert.equal((await post(Buffer.alloc(60),'https://other.example.org')).status,403)
    assert.equal((await post(Buffer.alloc(131073))).status,413)
    assert.equal((await post(Buffer.alloc(60))).status,503)
    const ws = (await connect(peer.routeKey)).webSocket
    ws.accept()
    try {
      ws.send('')
      assert.equal((await connect(peer.routeKey)).status,409)
      assert.equal((await post(Buffer.alloc(60))).status,403)
    } finally { ws.close() }
  })

const main = 'https://wut-browser-web.pages.dev'
test('scanner follows a Pages update without forwarding secrets or switching origin',async t=>{
  let version = 'first'
  const outbound = []
  const {mf} = localRelay(t,'a'.repeat(64),async req=>{
    outbound.push(req.url)
    for (const header of ['origin','cookie','authorization','referer','x-private']) assert.equal(req.headers.get(header),null)
    if (req.url===main+'/assets/redirect.js') return Response.redirect('https://example.org/',302)
    return new Response(req.method==='HEAD' ? null : version,{
      headers:{'Set-Cookie':'test=blocked','Content-Type':'application/javascript',
        'Content-Security-Policy':"default-src 'self'",'Cache-Control':'max-age=3600'}
    })
  })
  const get = (path,method='GET')=>mf.dispatchFetch(origin+path,{method, redirect:'manual',
    headers:{Origin:origin,Cookie:'a=b',Authorization:'Bearer test',Referer:origin+'/','X-Private':'fixture'}})
  const prior = await get('/sw.js?ignore=private')
  assert.equal(await prior.text(),'first')
  assert.equal(prior.headers.get('cache-control'),'no-cache')
  assert.equal(prior.headers.get('set-cookie'),null)
  assert.equal(prior.headers.get('content-security-policy'),"default-src 'self'")
  version = 'next'
  assert.equal(await (await get('/sw.js')).text(),'next')
  assert.equal((await get('/network/unified.html')).status,200)
  assert.equal((await get('/index.html','HEAD')).status,200)
  assert.deepEqual(outbound,[main+'/sw.js',main+'/sw.js',main+'/network/unified',main+'/'])
  assert.equal((await get('/assets/redirect.js')).status,502)
  for(const path of ['/host/no','/route/no','/other/api','/assets//example.org','/network/%2f%2fsite']) {
    assert.equal((await get(path)).status,404)
  }
  assert.equal((await get('/shell-manifest.json','POST')).status,404)
  assert.equal(outbound.length,5)
  const manifest = JSON.parse(await readFile(new URL('shell-manifest.json',root),'utf8'))
  for(const {path} of manifest.assets) {
    assert.equal((await get(path)).status,200,path)
    assert.equal(outbound.at(-1),main+path,path)
  }
})

test('the Pages function only accepts sealed same-origin requests to a single relay', async t=>{
  const {mf,peer} = local(t)
  const bridge = localPages(t,mf,peer.id)
  const path = '/route/' + peer.id
  const post = (headers={},suffix='',len=60,site=main)=>bridge.dispatchFetch(site+path+suffix,{
    method:'POST', headers:{Origin:main, 'Content-Type':'application/octet-stream', ...headers},
    body:Buffer.alloc(len)
  })
  assert.equal((await bridge.dispatchFetch(main + path)).status,403)
  assert.equal((await post({Origin:'null'})).status,403)
  assert.equal((await post({Origin:origin})).status,403)
  assert.equal((await post({},'',60,'https://preview.wut-browser-web.pages.dev')).status,404)
  assert.equal((await post({},'?next=elsewhere')).status,404)
  assert.equal((await post({},'0')).status,404)
  assert.equal((await post({'Content-Type':'text/plain'})).status,415)
  assert.equal((await post({},'',59)).status,413)
  assert.equal((await post({},'',131073)).status,413)
  const response = await post({Cookie:'test=value', Authorization:'Bearer fixture', Referer:main+'/'})
  assert.equal(response.status,503)
  assert.equal(response.headers.get('access-control-allow-origin'),null)
  assert.match(response.headers.get('cache-control'),/no-store/)
})

for (const [site, camera] of [[origin,true],[main,true],[main,false]]) {
  test('one '+(camera?'camera':'file')+' scan selects the host without typing on '+site,
  {timeout:32000}, async t=>{
    const {pool,peer,post,connect,mf} = await local(t)
    const bridge = site === origin ? null : localPages(t,mf,peer.id)
    const ws = (await connect(peer.routeKey)).webSocket
    const code = peer.issue([],true,hash(origin)).code
    let forwarded = 0
    ws.addEventListener('message',async ({data})=>{
      if (typeof data === 'string') { ws.send(peer.relayHandles()); return }
      forwarded++
      const packet = Buffer.from(data)
      const out = await peer.processPacket(packet.subarray(16))
      ws.send(peer.relayHandles())
      ws.send(Buffer.concat([packet.subarray(0,16),out]))
    })
    ws.accept()
    const browser = await chromium.launch({executablePath:process.env.WUT_CHROMIUM,chromiumSandbox:true})
    t.after(()=>{ ws.close(); return browser.close() })
    const context = await browser.newContext({hasTouch:true,viewport:{width:1024,height:768},serviceWorkers:'block'})
    let relay
    const requests = []
    await context.route('**/*',async route=>{
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== site) return route.abort()
      if (url.pathname === '/network/network.json' && relay !== undefined) return route.fulfill({json:{relay}})
      if (url.pathname === '/route/'+peer.id) {
        if (bridge && !requests.length) {
          requests.push(503)
          return route.fulfill({status:503}) // Host socket is still opening.
        }
        const result = bridge
          ? await bridge.dispatchFetch(url.href,{method:request.method(),headers:await request.allHeaders(),body:request.postDataBuffer()})
          : await post(request.postDataBuffer(), request.headers().origin)
        const body = Buffer.from(await result.arrayBuffer())
        requests.push(result.status)
        if (bridge && result.status===200 && forwarded===1) return route.abort() // Lost pair acknowledgement.
        return route.fulfill({status:result.status,body,headers:{'X-Wut-Length':result.headers.get('x-wut-length')||'0'}})
      }
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
      const headers = {'content-security-policy':header[file === 'network/direct-worker.js'?1:0]}
      return route.fulfill({path:new URL(file,root).pathname,headers}).catch(()=>route.abort())
    })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    if (camera) await cameraQR(page,code)
    await page.goto(site)
    if (site===origin) {
      await page.waitForSelector('#qr-screen[open] #qr-start')
      assert.equal(await page.isVisible('#camera-view'),false)
    }
    await webTools(page, true);
    await page.waitForSelector('#scan-now')
    await page.tap('[data-nav=settings]')
    await page.selectOption('#input-method','system')
    await page.reload()
    await page.tap('[data-nav=settings]')
    assert.equal(await page.inputValue('#input-method'),'system')
    await page.selectOption('#input-method','wut')
    await page.tap('[data-nav=home]')
    const check = value=>page.evaluate(async code=>{
      const trace = {}
      try { await window.WutDirect('pair',code,'/network/direct-worker.js',s=>{trace[s.stage]=s.state}) }
      catch(e) { return [e.reason,trace.code,trace.endpoint,trace.clock] }
    },value)
    const ticket = JSON.parse(Buffer.from(code.slice(5),'base64url'))
    const alter = overrides=>'WUT2.'+Buffer.from(JSON.stringify({...ticket,...overrides})).toString('base64url')
    assert.equal((await check('WUT2.bad'))[0],'invalid')
    assert.equal((await check(alter({expires:Date.now()-1})))[3],'FAIL')
    assert.deepEqual((await check(alter({relay:false,relayHash:undefined}))).slice(0,3),['native','PASS','FAIL'])
    relay = ''
    assert.deepEqual((await check(alter({origin,relayUrl:origin}))).slice(0,3),['relay','PASS','FAIL'])
    relay = 'https://other.example.org'
    assert.deepEqual((await check(code)).slice(0,3),['mismatch','PASS','FAIL'])
    assert.equal(forwarded,0)
    relay = undefined
    if (!camera) {
      await page.tap('#cloud-play summary')
      await fileQR(page,code)
    } else await page.tap('#scan-now')
    try {
      await page.waitForFunction(()=>document.querySelector('#direct-status')?.textContent==='Phone fixture')
    } catch {
      assert.fail('Scan failed, relay statuses '+requests.join(',')+' status '+(await page.innerText('#direct-status')).slice(0,120))
    }
    assert.equal(await page.inputValue('#compute-source'),peer.id)
    assert.equal(await page.inputValue('#peer-relay'),'')
    assert.equal(await page.isVisible('#direct-code'),false)
    assert.equal(await page.isVisible('#camera-view'),false)
    assert.equal(peer.active,false)
    assert.ok(forwarded>=2)
    assert.doesNotMatch(await page.innerText('#direct-report'),/WUT2\.|[0-9a-f]{64}|Bearer /)
    await page.reload()
    await page.waitForFunction(id=>document.querySelector('#compute-source')?.value===id,peer.id)
    assert.equal(await page.isVisible('#qr-screen'),false,'saved devices do not reopen the scanner')
    assert.equal((await page.evaluate(async id=>(await window.WutDirect('select',id)).name,peer.id)),'Phone fixture')
    // A local canvas is the only frame source. The test has no game or live site.
    const jpeg = await page.evaluate(()=>{
      const canvas = document.createElement('canvas')
      canvas.width=320
      canvas.height=180
      canvas.getContext('2d').fillRect(40,40,60,60)
      return canvas.toDataURL('image/jpeg').split(',')[1]
    })
    const operations = []
    pool.execute = async cmd=>{
      operations.push(cmd.op)
      if (cmd.op === 'frame') return {data:jpeg}
      if (cmd.op === 'control') return {seq:cmd.seq,results:[{ok:true}]}
      return {snapshotV2:true,maxSnapshot:720}
    }
    const outcome = await page.evaluate(async host=>{
      const id=crypto.randomUUID(), token=crypto.randomUUID().replaceAll('-','').repeat(2)
      const call=(op,extra={})=>window.WutDirect('session',{op,id,token,host,...extra})
      const opened=await call('open',{url:'https://example.org/',height:360,fps:1})
      const frame=await call('frame',{capture:{height:180,jpeg:60,fps:1}})
      const img=new Image()
      img.src='data:image/jpeg;base64,'+frame.data
      await img.decode()
      const ack=await call('control',{seq:1,commands:[{op:'key',key:'Tab'}]})
      await call('close')
      return [opened.snapshotV2,img.naturalWidth,img.naturalHeight,ack.results[0].ok]
    },peer.id)
    assert.deepEqual(outcome,[true,320,180,true])
    assert.deepEqual(operations,['open','frame','control','close'])
  })
}

test('reusable QR recovers a pending device after reload and preserves the other receiver on revocation',
  {timeout:30000}, async t=>{
    let state
    const peer = authority({pool:{},metrics:()=>({name:'Fixture',sessions:0,unbounded:true}),checkpoint:s=>{state=s}})
    const invite = async ()=>(await peer.issueReusable(crypto.randomUUID(),[],true,hash(origin))).code
    const code = await invite()
    const browser = await chromium.launch({executablePath:process.env.WUT_CHROMIUM,chromiumSandbox:true})
    t.after(()=>browser.close())
    let truncate = true, offline = false
    async function receiver() {
      const context = await browser.newContext({serviceWorkers:'block'})
      await context.route('**/*',async route=>{
        const url = new URL(route.request().url())
        if (url.origin!==main) return route.abort()
        if (url.pathname==='/') return route.fulfill({contentType:'text/html',body:'<script src="/network/direct-client.js"></script>'})
        if (url.pathname==='/route/'+peer.id) {
          if (offline) return route.fulfill({status:503})
          const packet = route.request().postDataBuffer()
          if (!peer.relayHandles().split(',').includes(hash(packet.subarray(0,32).toString('hex'))))
            return route.fulfill({status:403})
          const answer = await peer.processPacket(packet)
          const body = truncate ? answer.subarray(0,1) : answer
          return route.fulfill({body,headers:{'content-length':String(body.length)}})
        }
        if (!['/network/direct-client.js','/network/direct-worker.js','/network/network.json'].includes(url.pathname))
          return route.abort()
        return route.fulfill({path:new URL(url.pathname.slice(1),root).pathname})
      })
      const page = await context.newPage()
      await page.goto(main)
      return {
        page,
        scan:qr=>page.evaluate(value=>window.WutDirect('pair',value,'/network/direct-worker.js').then(h=>h.device,()=>null),qr),
        inspect:()=>page.evaluate(id=>window.WutDirect('inspect',id,'/network/direct-worker.js').then(h=>h.device,()=>null),peer.id)
      }
    }
    const a = await receiver()
    assert.equal(await a.scan(code),null)
    assert.equal(state.devices.length,1)
    truncate = false
    await a.page.reload()
    offline = true
    assert.equal(await a.scan(code),null)
    offline = false
    const first = await a.scan(code)
    assert.ok(first)
    assert.equal(state.devices.length,1,'recover the accepted device instead of spending another invitation')
    assert.equal(await a.scan(code),first)
    const b = await receiver()
    const [second,again] = await Promise.all([b.scan(code),b.scan(code)])
    assert.equal(second,again)
    assert.ok(second && first!==second)
    assert.equal(state.devices.length,2)
    assert.equal(await peer.revoke(hash(hash(state.devices[0].token))),true)
    const rotated = await invite()
    assert.equal(await a.inspect(),null)
    assert.equal(await a.scan(code),null)
    assert.equal(await b.inspect(),second)
    assert.equal(state.devices.length,1)
    const replacement = await a.scan(rotated)
    assert.ok(replacement && replacement!==first)
    assert.equal(await b.scan(rotated),second)
    assert.equal(state.devices.length,2)
  })
