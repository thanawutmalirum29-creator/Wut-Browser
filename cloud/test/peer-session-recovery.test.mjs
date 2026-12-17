import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'

const origin = 'https://receiver.wut.invalid'
const host = 'e'.repeat(64)
const initialUrl = 'https://game.example/start'
const savedUrl = 'https://game.example/saved-progress'
const recovery = { status:503, reason:'peer', error:'recovering' }
const assets = new Set(['unified.html','unified.css','unified.js','editor.js','direct-client.js',
  'direct-worker.js','smart-network.js','stream-budget.js','stream-controls.js','keyboard.js'])

// This fixture starts at the authenticated worker-result boundary. The real
// encrypted peer and native bridge tests separately establish that authority;
// this suite exercises the shipped receiver, scheduling, visibility and input.
function installPeerFixture({ host, savedUrl, direct, video, initialLimit }) {
  const failures = [], held = new Map()
  const fixture = window.receiverFixture = { calls:[], settled:0, allocations:0, profile:null, held:0 }
  fixture.fail = (op, error, hold = false) => failures.push({ op, error, hold })
  if (initialLimit) fixture.fail('open',{status:429,reason:'peer',error:initialLimit})
  fixture.release = () => {
    for (const resolve of held.values()) resolve()
    held.clear()
    fixture.held = 0
  }
  const machine = { id:host, name:'Owned recovery fixture', status:'Online', unbounded:true, sessions:1, rtc:false }
  if (video) {
    machine.peer = true
    fixture.samples = []
    window.WutLocation = {postMessage:data=>fixture.samples.push(JSON.parse(data).sample)}
  }
  const session = async body => {
    fixture.calls.push(structuredClone(body))
    if (body.op === 'frame' && !body.metadataOnly && fixture.pendingDraws > 0) {
      fixture.pendingDraws--
      return {framePending:true,seq:fixture.profile.seq,snapshotV2:true,maxSnapshot:720}
    }
    const index = failures.findIndex(failure => failure.op === body.op)
    if (index >= 0) {
      const failure = failures.splice(index,1)[0]
      if (failure.hold) await new Promise(resolve => {
        held.set(fixture.calls.length,resolve)
        fixture.held = held.size
      })
      fixture.settled++
      throw Object.assign(Error('Owned fixture rejection'),failure.error)
    }
    if (body.op === 'open' && !fixture.profile) {
      fixture.allocations++
      fixture.profile = { host:body.host, id:body.id, token:body.token,
        url:savedUrl, saved:{ score:137 }, seq:7 }
    }
    if (body.op === 'control') fixture.profile.seq = body.seq
    if (body.op === 'navigate') fixture.profile.url = body.url
    fixture.settled++
    const extra = {}
    if (video) {
      extra.videoRates = [15,30]
      extra.adaptiveFps = 10
      extra.autoFit = true
      if (body.op==='quality' || body.suspend || body.op==='close') {
        fixture.stop?.()
        if (body.prepareVideo) {
          fixture.rate = body.prepareVideo
          extra.videoId = fixture.ticket = crypto.randomUUID().replaceAll('-','').repeat(2)
        }
      }
      if (body.op==='frame' && !body.metadataOnly) {
        const canvas = document.createElement('canvas')
        extra.data = canvas.toDataURL('image/jpeg').split(',')[1]
        extra.hash = 'picture'
      }
      if (body.op==='frame' && body.videoId) extra.videoActive = body.videoId===fixture.ticket
      if (body.op==='rtc') {
        if (body.videoId!==fixture.ticket || fixture.reject) throw Error('owned rejection')
        if (fixture.inspectAnswer) {
          // Render the metrics panel while the old 300x150 JPEG is still
          // visible behind a pending 16:9 stream. This must not start a refit.
          fixture.inspectAnswer = false
          await window.wutTab.connection()
          await window.wutTab.connection()
        }
        // Browser-to-browser RTP exercises the receiver. Mirror the Android
        // answerer's passive ICE policy, without claiming MediaCodec coverage.
        const pc = new RTCPeerConnection({iceServers:[]})
        const canvas = document.createElement('canvas')
        canvas.width = 640
        canvas.height = 360
        const pen = canvas.getContext('2d')
        let frame = 0
        const draw = () => {
          pen.fillStyle = 'hsl('+(++frame*29%360)+' 80% 50%)'
          pen.fillRect(0,0,640,360)
        }
        draw()
        const stream = canvas.captureStream(fixture.rate)
        const timer = setInterval(draw,1000/fixture.rate)
        fixture.stop = () => {
          clearInterval(timer)
          stream.getTracks().forEach(track=>track.stop())
          pc.close()
          fixture.ticket = null
        }
        pc.addTrack(stream.getVideoTracks()[0],stream)
        const sdp = body.offer.sdp.split('\r\n').filter(v=>!v.startsWith('a=candidate:') &&
          v!=='a=end-of-candidates').join('\r\n')
        await pc.setRemoteDescription({type:'offer',sdp})
        await pc.setLocalDescription()
        if (pc.iceGatheringState!=='complete') await new Promise(resolve=>{
          pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete') resolve()}
          setTimeout(resolve,2000)
        })
        extra.answer = pc.localDescription.toJSON()
      }
    }
    return { seq:fixture.profile?.seq ?? 0, title:'Retained owned game',
      url:fixture.profile?.url ?? savedUrl, autoFit:false, snapshotV2:true, maxSnapshot:720, ...extra,
      ...(body.op === 'control' ? {results:body.commands.map(() => ({ok:true}))} : {}) }
  }
  fixture.session = session
  window.WutDirect = async (op, body) => {
    if (op === 'select') return direct ? machine : null
    if (op === 'metrics') return machine
    if (op === 'session') return session(body)
    throw Error('Unexpected fixture boundary operation: '+op)
  }
}

async function receiver(t, { direct = true, limit = 4, video = false, initialLimit } = {}) {
  const browser = await chromium.launch({ executablePath:process.env.WUT_CHROMIUM, chromiumSandbox:true })
  t.after(() => browser.close())
  const context = await browser.newContext()
  const page = await context.newPage()
  const errors = []
  page.on('pageerror',error => errors.push(error.message))
  page.setDefaultTimeout(5000)
  await context.route(origin+'/**',async route => {
    const path = new URL(route.request().url()).pathname.slice(1)
    if (path === 'network.json') return route.fulfill({json:{sameOrigin:true}})
    if (path === 'v1/hosts') return route.fulfill({json:{recommended:host,
      hosts:[{id:host,name:'Owned recovery fixture',status:'Online',unbounded:true,sessions:1,rtc:false}]}})
    if (path === 'v1/session') {
      const reply = await page.evaluate(async body => {
        try { return {status:200,value:await window.receiverFixture.session(body)} }
        catch (error) { return {status:error.status || 503,value:{error:error.error}} }
      },route.request().postDataJSON())
      return route.fulfill({status:reply.status,json:reply.value})
    }
    if (!assets.has(path)) return route.fulfill({status:404})
    let body = await readFile(new URL('../../app/src/main/assets/cloud/'+path,import.meta.url),'utf8')
    if (path === 'direct-client.js') body += '\n;('+installPeerFixture.toString()+')('+JSON.stringify({host,savedUrl,direct,video,initialLimit})+');\n'
    return route.fulfill({contentType:path.endsWith('.js')?'text/javascript':
      path.endsWith('.css')?'text/css':'text/html',body})
  })
  const id = randomUUID()
  await page.addInitScript(limit => localStorage.setItem('wut.stream.v1.config',JSON.stringify({limit})),limit)
  await page.goto(origin+'/unified.html#'+new URLSearchParams({id,host,url:initialUrl,lang:'en'}))
  const calls = () => page.evaluate(() => structuredClone(window.receiverFixture.calls))
  if (initialLimit) return {page,calls,errors}
  await page.waitForFunction(() => window.wutTab?.info().status === 'Online')
  const initial = await page.evaluate(() => structuredClone(window.receiverFixture.profile))
  assert.equal(initial.url,savedUrl)
  assert.equal(initial.id,id)
  const fail = (op,error,hold = false) => page.evaluate(({op,error,hold}) => {
    window.receiverFixture.fail(op,error,hold)
    if (op === 'frame') window.dispatchEvent(new Event('online'))
  },{op,error,hold})
  const onlineAfterFrame = count => page.waitForFunction(count =>
    window.receiverFixture.calls.filter(call => call.op === 'frame').length >= count &&
    window.wutTab.info().status === 'Online',count)
  const unchanged = async (expectedSequence = initial.seq) => {
    assert.deepEqual(await page.evaluate(() => window.receiverFixture.profile),{...initial,seq:expectedSequence})
    assert.equal(await page.evaluate(() => window.receiverFixture.allocations),1)
    assert.deepEqual(errors,[])
  }
  return { page, id, initial, calls, fail, onlineAfterFrame, unchanged }
}

test('an authenticated dormant-frame response reopens the same capability and preserves the current game',
  {timeout:20000},async t => {
    const r = await receiver(t)
    const before = await r.calls()
    const frameCount = before.filter(call => call.op === 'frame').length
    await r.fail('frame',recovery)
    await r.onlineAfterFrame(frameCount+2)
    const calls = await r.calls()
    const opens = calls.filter(call => call.op === 'open')
    assert.equal(opens.length,2,'one initial open and exactly one idempotent recovery open')
    assert.deepEqual(opens.map(({host,id,token}) => ({host,id,token})),[r.initial,r.initial]
      .map(({host,id,token}) => ({host,id,token})))
    assert.equal(opens[1].url,savedUrl,'recovery carries the last reported URL, not the stale launch URL')
    assert.equal(opens[1].fps,1)
    assert.equal(opens[1].height,360)
    assert.ok(opens[1].view.width >= 64 && opens[1].view.height >= 64)
    assert.equal(calls.filter(call => ['control','navigate','reload','back','forward'].includes(call.op)).length,0)
    const saved = await r.page.evaluate(id => JSON.parse(sessionStorage.getItem('wut.network.tab.v1.'+id)),r.id)
    assert.equal(saved.token,r.initial.token)
    assert.equal(saved.host,r.initial.host)
    assert.equal(saved.opened,true)
    assert.equal(await r.page.evaluate(() => window.wutTab.info().url),savedUrl)
    await r.unchanged()
  })

test('generic direct and public gateway failures cannot authorize an extra open',
  {timeout:30000},async t => {
    for (const direct of [true,false]) await t.test(direct?'direct transport 503':'gateway 503 with recovering text',async t => {
      const r = await receiver(t,{direct})
      const frameCount = (await r.calls()).filter(call => call.op === 'frame').length
      await r.fail('frame',direct?{status:503,reason:'peer'}:recovery)
      await r.onlineAfterFrame(frameCount+2)
      assert.equal((await r.calls()).filter(call => call.op === 'open').length,1)
      await r.unchanged()
    })
  })

test('a legacy single-tab host does not loop on a new tab after visibility or network changes', {timeout:15000},async t => {
  const r = await receiver(t,{initialLimit:'single'})
  await r.page.getByText(/one tab per start/).waitFor()
  const before = await r.calls()
  assert.equal(before.filter(call => call.op==='open').length,1)
  await r.page.evaluate(()=>{
    window.wutTab.visible(false)
    window.wutTab.visible(true)
    window.dispatchEvent(new Event('online'))
  })
  await r.page.waitForTimeout(1250)
  assert.deepEqual(await r.calls(),before)
  assert.equal(await r.page.evaluate(()=>window.receiverFixture.allocations),0)
  await r.page.locator('#retry').click()
  await r.page.waitForFunction(()=>window.wutTab.info().status==='Online')
  const opens = (await r.calls()).filter(call=>call.op==='open')
  assert.equal(opens.length,2)
  assert.equal(opens[1].token,opens[0].token)
  assert.deepEqual(r.errors,[])
})

test('an ended session stays ended without opening a replacement', {timeout:15000},async t => {
  const r = await receiver(t)
  await r.fail('frame',{status:410,reason:'peer'})
  await r.page.waitForFunction(() => window.wutTab.info().status === 'Unreachable')
  const ended = await r.calls()
  assert.equal(ended.filter(call => call.op === 'open').length,1)
  assert.match(await r.page.textContent('#reason'),/Session ended/)
  await r.page.evaluate(()=>{
    window.wutTab.visible(false)
    window.wutTab.visible(true)
    window.dispatchEvent(new Event('online'))
  })
  await r.page.waitForTimeout(300)
  assert.equal((await r.calls()).length,ended.length)
  await r.page.locator('#retry').click()
  await r.page.waitForFunction(()=>window.wutTab.info().status==='Online')
  assert.equal((await r.calls()).filter(call => call.op === 'open').length,1)
  await r.unchanged()
})

test('connection explanations distinguish authenticated restoration from refusal and unconfirmed reachability',
  {timeout:30000},async t => {
    const r = await receiver(t)
    const cases = [
      [{status:403,reason:'peer'}, 'Connection refused. Check access on the Host. Keeping this tab…'],
      [{status:429,reason:'peer'}, 'Host busy. Retrying this tab with the saved pairing…'],
      [{status:429,reason:'peer',error:'occupied'}, 'This text host already has a tab. Close that tab before retrying.'],
      [{status:503,reason:'peer'}, 'Connection unavailable. Retrying the same tab; the Host has not confirmed its state yet…'],
      [{reason:'network'}, 'Connection unavailable. Retrying the same tab; the Host has not confirmed its state yet…'],
      [recovery, 'Host is restoring this tab. Retrying the same session…']
    ]
    for (const [error,reason] of cases) {
      const before = await r.calls()
      if (error.error === 'recovering') await r.fail('open',recovery)
      await r.fail('frame',error)
      await r.page.waitForFunction(reason => document.querySelector('#reason').textContent === reason,reason)
      const saved = await r.page.evaluate(id => JSON.parse(sessionStorage.getItem('wut.network.tab.v1.'+id)),r.id)
      assert.equal(saved.host,r.initial.host)
      assert.equal(saved.token,r.initial.token)
      assert.equal(saved.opened,true)
      await r.onlineAfterFrame(before.filter(call => call.op === 'frame').length+2)
      const calls = await r.calls()
      assert.equal(calls.filter(call => call.op === 'open').length,error.error === 'recovering' ? 2 : 1,
        'only an authenticated dormant-frame result authorizes the existing idempotent reopen')
      assert.equal(calls.filter(call => ['control','navigate','reload','back','forward'].includes(call.op)).length,0)
      await r.unchanged()
    }
  })

test('authenticated recovery never replays keyboard input or unnumbered navigation',
  {timeout:20000},async t => {
    const r = await receiver(t)
    await r.fail('control',recovery)
    await r.page.locator('main').focus()
    await r.page.keyboard.press('a')
    await r.page.waitForFunction(() => window.receiverFixture.calls.some(call => call.op === 'control'))
    await r.page.waitForFunction(() => window.wutTab.info().status === 'Online')
    await r.fail('navigate',recovery)
    assert.equal(await r.page.evaluate(() => window.wutTab.navigate('https://game.example/other')),false)
    await r.page.waitForFunction(() => window.wutTab.info().status === 'Online')
    const calls = await r.calls()
    const binding = {op:'control',host:r.initial.host,token:r.initial.token,id:r.initial.id}
    assert.deepEqual(calls.filter(call => call.op === 'control'),[
      {...binding,seq:r.initial.seq+1,commands:[{op:'game',type:'key',key:'KeyA',down:true}]},
      {...binding,seq:r.initial.seq+1,commands:[{op:'game',type:'key',key:'KeyA',down:false}]}
    ],'one original press and exactly its numbered release cleanup on the same capability')
    assert.equal(calls.filter(call => call.op === 'navigate').length,1,'an unnumbered navigation is never replayed')
    assert.equal(calls.filter(call => call.op === 'open').length,1,'only a frame may ask to reopen')
    await r.unchanged(r.initial.seq+1)
  })

test('closing or hiding a pane before a held recovery reply prevents reopening it',
  {timeout:30000},async t => {
    for (const action of ['close','hide']) await t.test(action,async t => {
      const r = await receiver(t)
      await r.fail('frame',recovery,true)
      await r.page.waitForFunction(() => window.receiverFixture.held === 1)
      const before = await r.page.evaluate(() => window.receiverFixture.settled)
      await r.page.evaluate(action => {
        if (action === 'close') window.wutTab.close()
        else window.wutTab.visible(false)
        window.receiverFixture.release()
      },action)
      await r.page.waitForFunction(before => window.receiverFixture.settled > before,before)
      if (action === 'hide') await r.page.waitForFunction(() => window.receiverFixture.calls.some(call =>
        call.op === 'frame' && call.metadataOnly && call.suspend))
      else {
        await r.page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        assert.equal(await r.page.evaluate(id => sessionStorage.getItem('wut.network.tab.v1.'+id),r.id),null)
      }
      const calls = await r.calls()
      assert.equal(calls.filter(call => call.op === 'open').length,1)
      assert.equal(calls.filter(call => call.op === 'close').length,action==='close'?1:0)
      await r.unchanged()
    })
  })

test('a missed live draw retries capture without reopening, blocking controls or showing restoration',
  {timeout:15000},async t => {
    const r = await receiver(t,{limit:0})
    await r.page.evaluate(()=>{ window.receiverFixture.pendingDraws=3 })
    await r.page.waitForFunction(()=>window.receiverFixture.pendingDraws===1)
    assert.equal(await r.page.evaluate(()=>window.wutTab.info().status),'Online')
    await r.page.waitForFunction(()=>window.receiverFixture.pendingDraws===0)
    await r.onlineAfterFrame(5)
    assert.equal((await r.calls()).filter(b=>b.op==='open').length,1)
    await r.unchanged()
  })

test('paired receiver negotiates 15 and 30, suspends, reconnects and falls back in the same tab',
  {timeout:45000},async t => {
    const r = await receiver(t,{limit:0,video:true})
    const {page} = r
    page.setDefaultTimeout(9500)
    await page.locator('#signal').click()
    const choices = await page.locator('#rate option').evaluateAll(list=>list
      .filter(opt=>Number(opt.value)>1 && !opt.disabled).map(opt=>Number(opt.value)))
    assert.deepEqual(choices,[15,30])
    await page.locator('#mode').selectOption('kb128')
    assert.equal(await page.locator('#rate option[value="15"]').evaluate(option=>option.disabled && option.hidden),true)
    await page.locator('#mode').selectOption('auto')
    const playing = () => page.waitForFunction(()=>!document.querySelector('video').hidden &&
      document.querySelector('video').videoWidth===640 && window.wutTab.roomReady())
    for (const rate of [15,30]) {
      if (rate===30) await page.evaluate(()=>{window.receiverFixture.inspectAnswer=true})
      await page.locator('#rate').selectOption(String(rate))
      await playing()
      const number = () => page.evaluate(()=>document.querySelector('video').getVideoPlaybackQuality().totalVideoFrames)
      const start = await number(), at = performance.now()
      await page.waitForTimeout(2200)
      const displayed = await number() - start
      t.diagnostic(JSON.stringify({loopbackVideo:true,rate,displayed,elapsed:performance.now()-at}))
      assert.ok(displayed>=5)
    }
    await page.waitForFunction(()=>window.receiverFixture.samples.some(s=>s?.mode==='rtc' && s.presented>0))
    assert.equal(await page.evaluate(()=>window.receiverFixture.samples.some(s=>s?.mode==='rtc' && s.painted!=null)),false)
    await page.evaluate(()=>window.wutTab.visible(false))
    await page.waitForFunction(()=>window.receiverFixture.calls.some(c=>c.suspend) && !document.querySelector('video').srcObject)
    assert.equal(await page.evaluate(()=>window.wutTab.roomReady()),false)
    await page.evaluate(()=>window.wutTab.visible(true))
    await playing()
    await page.context().setOffline(true)
    await page.waitForFunction(()=>window.wutTab.info().status==='Offline' && !document.querySelector('video').srcObject)
    assert.equal(await page.evaluate(()=>window.wutTab.roomReady()),false)
    await page.setViewportSize({width:960,height:540})
    await page.waitForTimeout(400)
    assert.deepEqual((await r.calls()).filter(c=>c.prepareVideo).map(c=>c.prepareVideo),[15,30,30],
      'the stale JPEG and an offline pane resize cannot trigger another offer')
    await page.context().setOffline(false)
    await playing()
    await page.evaluate(()=>{window.receiverFixture.reject=true})
    const frames = await page.locator('#snapshot').getAttribute('data-frame')
    await page.locator('#rate').selectOption('15')
    await page.waitForFunction(before=>!document.querySelector('#snapshot').hidden &&
      document.querySelector('#snapshot').dataset.frame!==before,frames)
    assert.match(await page.textContent('#notice'),/Snapshot/)
    const calls = await r.calls()
    assert.deepEqual(calls.filter(c=>c.prepareVideo).map(c=>c.prepareVideo),[15,30,30,30,15])
    assert.equal(calls.filter(c=>c.op==='open').length,1)
    assert.equal(calls.filter(c=>c.op==='control').length,0)
    for (const offer of calls.filter(c=>c.op==='rtc')) {
      assert.match(offer.offer.sdp,/a=recvonly/)
      assert.doesNotMatch(offer.offer.sdp,/m=audio|m=application/)
      assert.equal(offer.token, r.initial.token)
    }
    await r.unchanged()
  })

test('an ended video session closes locally without a new frame, quality request or open',async t => {
  const r = await receiver(t,{limit:0,video:true})
  const {page} = r
  await page.locator('#signal').click()
  await page.locator('#rate').selectOption('15')
  await page.waitForFunction(()=>!document.querySelector('video').hidden)
  await r.fail('frame',{status:410},true)
  // Wait for the actual 10-second video heartbeat.
  await page.waitForFunction(()=>window.receiverFixture.held===1,null,{timeout:16000})
  const count = (await r.calls()).length
  assert.ok((await r.calls()).at(-1).videoId)
  await page.evaluate(()=>window.receiverFixture.release())
  await page.waitForFunction(()=>window.wutTab.info().status==='Unreachable' && !document.querySelector('video').srcObject)
  await page.waitForTimeout(1150)
  assert.equal((await r.calls()).length,count)
  await r.unchanged()
})

test('paired video stays unavailable with a shared snapshot budget',async t => {
  const r = await receiver(t,{limit:128,video:true})
  assert.equal(await r.page.locator('#rate option').evaluateAll(list=>list.some(opt=>Number(opt.value)>1 && !opt.disabled)),false)
  assert.equal((await r.calls()).some(c=>c.op==='rtc'),false)
  await r.unchanged()
})

test('room commands wait for a fresh picture on the same Cloud session after a hidden tab wakes',
  {timeout:20000}, async t => {
    const r = await receiver(t, {limit:0, video:true})
    await r.page.waitForFunction(() => window.wutTab.roomReady())
    const previous = await r.page.evaluate(() => {
      window.wutTab.visible(false)
      window.receiverFixture.pendingDraws = 2
      return document.querySelector('#snapshot').dataset.frame
    })
    assert.equal(await r.page.evaluate(() => window.wutTab.roomReady()), false)
    await r.page.waitForFunction(() => window.receiverFixture.calls.some(x => x.suspend))
    assert.equal(await r.page.evaluate(() => {
      window.wutTab.visible(true)
      return window.wutTab.roomReady()
    }), false)
    await r.page.waitForFunction(() => window.receiverFixture.pendingDraws < 2)
    await r.page.waitForFunction(old => window.wutTab.roomReady() &&
      document.querySelector('#snapshot').dataset.frame !== old, previous)
    assert.equal(await r.page.evaluate(() => {
      window.dispatchEvent(new Event('online'))
      return window.wutTab.roomReady()
    }), false, 'The connection change invalidates the pre-recovery image')
    await r.page.waitForFunction(() => window.wutTab.roomReady())
    await r.unchanged()
  })
