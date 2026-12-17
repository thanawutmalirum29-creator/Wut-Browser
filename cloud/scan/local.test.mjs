// Focused offline check. Build web first. Provide miniflare from Wrangler
// through NODE_PATH if installed separately. Never contact a real relay.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { chromium } from 'playwright-core'
import { authority } from '../../desktop/host/peer.mjs'
const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)('miniflare')
const qr = createRequire(new URL('../public/package.json',import.meta.url))('qrcode-generator')
const origin = JSON.parse(await readFile(new URL('../../web/dist/network/network.json',import.meta.url),'utf8')).relay
assert.match(origin,/^https:\/\/wut-scan-qr\.[a-z0-9-]+\.workers\.dev$/)
const hash = v=>createHash('sha256').update(v).digest('hex')
const root = new URL('../../web/dist/',import.meta.url)
const script = await readFile(new URL('./worker.mjs',import.meta.url),'utf8')
const header = (await readFile(new URL('_headers',root),'utf8')).split('Content-Security-Policy: ').slice(1).map(s=>s.split('\n')[0])

async function local(t) {
  const mf = new Miniflare(convertV4MiniflareOptions({modules:true, script, compatibilityDate:'2026-05-01',
    durableObjects:{ ROOMS:{ className:'Room', useSQLite:true } }}))
  t.after(()=>mf.dispose())
  const pool = {}
  const peer = authority({pool,metrics:()=>({capacity:1,sessions:0,name:'Phone fixture'})})
  const path = origin+'/host/'+peer.id
  const post = (body,site=origin)=>mf.dispatchFetch(origin+'/route/'+peer.id,{
    method:'POST',headers:{'Content-Type':'application/octet-stream',Origin:site},body})
  const connect = (key,fields={})=>mf.dispatchFetch(path,{headers:{upgrade:'websocket',authorization:'Bearer '+key,...fields}})
  return {pool,peer,post,connect,mf}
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

test('one camera scan pairs through the isolated Worker and selects the host without typing',
  {timeout:32000}, async t=>{
    const {pool,peer,post,connect} = await local(t)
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
      if (url.origin !== origin) return route.abort()
      if (url.pathname === '/network/network.json' && relay !== undefined) return route.fulfill({json:{relay}})
      if (url.pathname === '/route/'+peer.id) {
        const result = await post(request.postDataBuffer(), request.headers().origin)
        const body = Buffer.from(await result.arrayBuffer())
        requests.push(result.status)
        return route.fulfill({status:result.status,body,headers:{'X-Wut-Length':result.headers.get('x-wut-length')||'0'}})
      }
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
      const headers = {'content-security-policy':header[file === 'network/direct-worker.js'?1:0]}
      return route.fulfill({path:new URL(file,root).pathname,headers}).catch(()=>route.abort())
    })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    const matrix = qr(0,'M')
    matrix.addData(code)
    matrix.make()
    const size = matrix.getModuleCount()
    await page.addInitScript(({size,pixels})=>{
      navigator.mediaDevices.getUserMedia = async ()=>{
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = (size+8)*6
        const g = canvas.getContext('2d')
        g.fillStyle = 'white'
        g.fillRect(0,0,canvas.width,canvas.height)
        g.fillStyle = 'black'
        pixels.forEach((p,i)=>{if(p)g.fillRect((i%size+4)*6,(Math.floor(i/size)+4)*6,6,6)})
        return canvas.captureStream(5)
      }
    },{size,pixels:Array.from({length:size*size},(_,i)=>matrix.isDark(Math.floor(i/size),i%size))})
    await page.goto(origin)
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
    await page.tap('#scan-now')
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
