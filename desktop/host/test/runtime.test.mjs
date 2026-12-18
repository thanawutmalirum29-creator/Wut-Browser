import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes, randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { command } from '../../../cloud/public/protocol.mjs'
import { createGateway } from '../../../cloud/public/server.mjs'
import { captureJpeg, launchTab } from '../browser.mjs'
import { startHost } from '../index.mjs'
import { hostState } from '../state.mjs'
import { resolveTarget, website } from '../egress.mjs'

test('deny private, metadata, alternate schemes/ports and mixed DNS answers', async () => {
  for (const url of ['http://example.org', 'file:///etc/hosts', 'https://localhost', 'https://[::1]/',
    'https://[::ffff:127.0.0.1]/', 'https://169.254.169.254/', 'https://100.100.100.200/',
    'https://168.63.129.16/', 'https://10.0.0.1/', 'https://user@foo.example', 'https://example.org:8443/']) {
    assert.equal(website(url), null, url)
  }
  const mixed = async () => [{ address: '1.1.1.1' }, { address: '192.168.1.10' }]
  await assert.rejects(resolveTarget('owned.example:443', mixed))
  await assert.rejects(resolveTarget('owned.example:80', mixed))
  assert.equal(await resolveTarget('owned.example:443', async () => [{ address: '1.1.1.1' }]), '1.1.1.1')
})

test('machine identity survives restart and altered session records are never restored', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'wut-key-'))
  t.after(() => rm(directory, { force: true, recursive: true }))
  const first = await hostState(directory)
  await first.save([{ url: 'https://owned.invalid/' }])
  const second = await hostState(directory)
  assert.equal(second.id, first.id)
  assert.deepEqual(await second.load(), [{ url: 'https://owned.invalid/' }])
  const file = join(directory, 'tabs.bin')
  const encrypted = await readFile(file)
  assert.equal(encrypted.includes('owned.invalid'), false)
  encrypted[28] ^= 1
  await writeFile(file, encrypted)
  await assert.rejects(second.load())
})

async function until(fn, timeout = 30000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    const value = await fn()
    if (value) return value
    await sleep(100)
  }
  throw new Error('Timeout awaiting host state')
}

async function gateway(t, port = 0) {
  const server = createGateway()
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve))
  t.after(() => server.listening ? server.shutdown() : null)
  const origin = 'http://127.0.0.1:' + server.address().port
  return {
    origin, port: server.address().port, stop: () => server.shutdown(),
    hosts: async () => (await (await fetch(origin + '/v1/hosts')).json()).hosts,
    async send(body, expected = 200) {
      const result = await fetch(origin + '/v1/session', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      })
      assert.equal(result.status, expected, body.op + ' HTTP status ' + result.status)
      return result.json()
    }
  }
}

test('fixed game layout survives fitting, touch, capture and restart through the gateway protocol', async t => {
  const profile = await mkdtemp(join(tmpdir(),'wut-game-'))
  let tab, page, loads=0
  t.after(async () => {
    try { await tab?.close() }
    finally { await rm(profile,{recursive:true,force:true,maxRetries:4}) }
  })
  const auth = {id:randomUUID(), host:randomBytes(32).toString('hex'), token:randomBytes(32).toString('hex')}
  const quality = view => command({...auth,op:'quality',height:360,fps:1,view})
  assert.equal(quality({width:321,height:640,fixed:true}),undefined)
  const start = command({...auth,op:'open',url:'https://www.wolvesville.com/?play',height:360,
    fps:1,view:{width:1180,height:688}})
  const state = {...start,profileId:randomUUID(),session:randomBytes(32).toString('hex'),seq:0}
  const launch = () => launchTab({
    state,profile,executablePath:process.env.WUT_CHROMIUM || '/usr/bin/chromium',
    async save() {}, onFault() { assert.fail('lost session') },
    async onPage(p) {
      page=p
      await page.route(state.url,route=>{
        loads++
        return route.fulfill({contentType:'text/html',body:'<!doctype html><script>window.first=[innerWidth,innerHeight];window.taps=[];onpointerdown=e=>taps.push([e.clientX,e.clientY])</script>'})
      })
    }
  })
  tab=await launch()
  assert.deepEqual(await page.evaluate(()=>window.first),[360,800])
  let seq=0
  for (const [width,height] of [[360,800],[360,640],[400,720],[800,360]]) {
    const fixed = {width,height,fixed:true}
    assert.deepEqual(quality(fixed).view,fixed)
    await tab.execute(quality(fixed))
    await tab.execute(quality({width:980,height:554}))
    await tab.execute({op:'frame',capture:{height:240,jpeg:67,fps:10}})
    assert.deepEqual(await page.evaluate(()=>[innerWidth,innerHeight]),[width,height])
    const commands = [[0,0],[1,0],[0,1],[1,1],[.5,.5]].map(([x,y])=>({op:'game',type:'tap',x,y}))
    const request = command({...auth,op:'control',seq:++seq,commands})
    await tab.execute(request)
    const points = await page.evaluate(()=>window.taps.splice(0))
    assert.equal(points.length,commands.length)
    commands.forEach(({x,y},i)=>{
      assert.ok(Math.abs(points[i][0]-x*(width-1))<=1 && Math.abs(points[i][1]-y*(height-1))<=1)
    })
  }
  assert.equal(loads,1,'changing the preset or capture size never reloads the document')
  await tab.close()
  tab=await launch()
  assert.deepEqual(await page.evaluate(()=>window.first),[800,360])
  assert.equal(loads,2)
})

test('first paint retries a missing surface once without swallowing CDP failures', async () => {
  let reads = 0
  const cdp = { async send(method) {
    assert.equal(method, 'Page.captureScreenshot')
    if (++reads === 1) throw Error('Protocol error (Page.captureScreenshot): Unable to capture screenshot')
    return { data: '/9j/' }
  } }
  assert.equal((await captureJpeg(cdp)).data, '/9j/')
  assert.equal(reads, 2)
  reads = 0
  await assert.rejects(captureJpeg({ async send() { reads++; throw Error('Target closed') } }), /Target closed/)
  assert.equal(reads, 1)
  reads = 0
  await assert.rejects(captureJpeg({ async send() { reads++; return { data: '' } } }), /recovering/)
  assert.equal(reads, 2)
})

test('scaled capture cannot roll back a concurrent Auto Fit, and a stale renderer is repaired', { timeout: 90000 }, async t => {
  const profile = await mkdtemp(join(tmpdir(), 'wut-fit-'))
  let tab
  // Windows locks the persistent profile while Chromium is alive. Keep cleanup
  // ordered even when a launch or a viewport assertion fails.
  t.after(async () => {
    try { await tab?.close() }
    finally { await rm(profile, { recursive: true, force: true, maxRetries: 4 }) }
  })
  const large = { width: 889, height: 966 }, small = { width: 889, height: 545 }
  const state = { url: 'https://fit.example.test/', height: 360, fps: 1, view: small,
    profileId: randomUUID(), session: randomBytes(32).toString('hex'), seq: 0 }
  let page
  tab = await launchTab({
    state, profile, executablePath: process.env.WUT_CHROMIUM || '/usr/bin/chromium',
    async save() {}, onFault() { assert.fail('lost session') },
    async onPage(p) {
      page = p
      await p.route(state.url, r => r.fulfill({contentType:'text/html', body:
        '<!doctype html><style>html{background:#191b1d}body{margin:0;height:100vh;background:#00ff00}</style><script>window.marker=crypto.randomUUID()</script>'}))
    }
  })
  const marker = await page.evaluate(() => window.marker)
  const resize = view => tab.execute({ op:'quality', height:360, fps:1, view })
  const capture = height => tab.execute({ op:'frame', capture:{ height, jpeg:67, fps:10 } })
  const actual = () => page.evaluate(() => ({width:innerWidth,height:innerHeight}))
  for (const ms of [0,2,5,10,15,25]) {
    await resize(small)
    await Promise.all([capture(360), sleep(ms).then(() => resize(large))])
    assert.deepEqual(await actual(), large)
  }
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setDeviceMetricsOverride', { ...small, deviceScaleFactor:1, mobile:false })
  assert.deepEqual(page.viewportSize(), large)
  assert.deepEqual(await actual(), small)
  const {data} = await capture(480)
  assert.deepEqual(await actual(), large)
  const green = await page.evaluate(async jpeg => {
    const img = new Image()
    img.src = 'data:image/jpeg;base64,' + jpeg
    await img.decode()
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(img,0,0,100,100)
    return ctx.getImageData(50,97,1,1).data[1]
  }, data)
  assert.ok(green > 220, 'the bottom of the portrait frame contains the rendered page')
  for (const view of [{width:1180,height:688}, large]) {
    await resize(view)
    await capture(240)
    assert.deepEqual(await actual(), view)
  }
  assert.equal(await page.evaluate(() => window.marker), marker)
})

test('real sandboxed Chromium tabs, gateway failover and per-tab/runtime recovery', { timeout: 150000 }, async t => {
  const primary = await gateway(t)
  const backup = await gateway(t)
  const directory = await mkdtemp(join(tmpdir(), 'wut-host-'))
  const networkFile = join(directory, 'network.json')
  const pages = new Map()
  const statuses = []
  let stop
  t.after(async () => {
    await stop?.()
    await rm(directory, { force: true, recursive: true, maxRetries: 4 })
  })
  await writeFile(networkFile, JSON.stringify({ gateway: primary.origin, backup: backup.origin }))
  const options = {
    directory, networkFile, report: s => statuses.push(s),
    signal: new AbortController().signal,
    onPage: async (page, id) => {
      pages.set(id, page)
      await page.route('https://owned.invalid/**', route => route.fulfill({
        contentType: 'text/html',
        body: '<title>' + new URL(route.request().url()).pathname + '</title><input autofocus>'
      }))
    }
  }
  stop = await startHost(options)
  const online = async node => until(async () => (await node.hosts())[0])
  const host = await online(primary)
  assert.equal(host.id, (await online(backup)).id)
  assert.equal(statuses.at(-1), 'Online')
  const fresh = () => ({ host: host.id, id: randomUUID(), token: randomBytes(32).toString('hex') })
  const a = fresh(), b = fresh()
  const open = { op: 'open', url: 'https://owned.invalid/game' }
  const [first, second] = await Promise.all([primary.send({ ...a, ...open }), primary.send({ ...b, ...open })])
  assert.notEqual(first.id, second.id)
  assert.equal(pages.size, 2)
  const [[id1, page1], [id2, page2]] = pages.entries()
  await page1.evaluate(async () => {
    document.cookie = 'login=alice; Secure; Max-Age=300'
    localStorage.login = 'alice'
    sessionStorage.login = 'alice'
    await caches.open('alice')
    await new Promise(resolve => { indexedDB.open('alice').onsuccess = resolve })
  })
  assert.deepEqual(await page2.evaluate(async () => [
    document.cookie, localStorage.login, sessionStorage.login, await caches.keys(), await indexedDB.databases()
  ]), ['', undefined, undefined, [], []])
  const frame = await primary.send({ ...a, op: 'frame' })
  assert.match(frame.data, /^\/9j\//)
  const input = { ...a, op: 'control', seq: 1, commands: [{ op: 'insert', text: 'Wut ทดสอบ' }] }
  assert.ok((await primary.send(input)).results[0].ok)
  assert.ok((await backup.send(input)).results[0].ok)
  assert.deepEqual((await Promise.all([page1, page2].map(p => p.locator('input').inputValue()))).sort(), ['', 'Wut ทดสอบ'])
  assert.equal((await primary.send({ ...a, op: 'navigate', url: 'https://owned.invalid/next' })).url, 'https://owned.invalid/next')
  assert.equal((await primary.send({ ...a, op: 'back' })).url, open.url)
  assert.equal((await primary.send({ ...a, op: 'forward' })).url, 'https://owned.invalid/next')
  await primary.send({ ...a, op: 'reload' })
  await primary.stop()
  assert.equal((await backup.send({ ...a, op: 'frame' })).seq, 1)
  const replacement = await gateway(t, primary.port)
  assert.equal((await online(replacement)).id, host.id)
  await replacement.send({ ...a, op: 'frame', token: fresh().token }, 410)
  assert.equal(pages.size, 2)
  await page1.close()
  await until(() => pages.get(id1) !== page1)
  assert.equal(pages.get(id2), page2)
  await until(() => pages.get(id1).url() === open.url || pages.get(id1).url().endsWith('/next'))
  assert.equal(await pages.get(id1).evaluate(() => localStorage.login), 'alice')
  await stop({ forget: false })
  const previous = new Map(pages)
  stop = await startHost(options)
  assert.equal((await online(backup)).id, host.id)
  // onPage runs before navigation. Require both original profiles and their
  // owned documents, regardless of which browser was first to restart.
  await Promise.all([...previous].map(async ([id, old]) => {
    const page = await until(() => pages.get(id) !== old && pages.get(id))
    await page.waitForURL(/^https:\/\/owned\.invalid\/(game|next)$/, { waitUntil: 'domcontentloaded' })
    await page.locator('input').waitFor({ state: 'visible' })
  }))
  const restored = await backup.send({ ...a, op: 'frame' })
  assert.equal(restored.seq, 1)
  assert.match(restored.data, /^\/9j\//)
  assert.equal(restored.url, 'https://owned.invalid/next')
  assert.equal(pages.size, 2)
  assert.equal(await pages.get(id1).evaluate(() => localStorage.login), 'alice')
  await backup.send({ ...a, op: 'close' })
  await backup.send({ ...a, op: 'frame' }, 410)
  await backup.send({ ...b, op: 'frame' })
  await stop()
  assert.equal(statuses.at(-1), 'Offline')
  await until(async () => !(await backup.hosts()).length)
  assert.deepEqual(await (await hostState(directory)).load(), [])
})
