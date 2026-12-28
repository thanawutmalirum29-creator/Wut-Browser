// Two isolated, trusted TLS names on loopback. Exercise the shipped Web worker,
// independent Chromium profiles, input and snapshots without a gateway.
import { webTools } from '../../../web/tests/helpers/web-tools.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:https'
import { WebSocket } from 'ws'
import { relayServer } from '../relay.mjs'
import { authority } from '../../../desktop/host/peer.mjs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer as tlsServer } from 'node:tls'
import { setTimeout as sleep } from 'node:timers/promises'
import { state } from '../../../desktop/supervisor/state.cjs'
import { sessions } from '../../../desktop/host/sessions.mjs'
import { hostState } from '../../../desktop/host/state.mjs'
import { directServer, pairing } from '../direct.mjs'
import { monitor } from '../../runtime.mjs'
import { terminalInvitation } from '../direct-cli.mjs'
import { engines, frozenBuild, staticOrigin, wait } from '../../../web/tests/local-runtime-support.mjs'

const home = mkdtempSync(join(tmpdir(), 'wut-direct-browser-'))
const endpoint = 'wut.example.test', player = 'player.example.test'
const origin = 'https://' + endpoint, playerOrigin = 'https://' + player
const executablePath = process.env.WUT_CHROMIUM || '/usr/bin/chromium'
const fixture = 'https://owned-game.example.test/'
const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: home, stdio: 'ignore' })
function certificates() {
  const db = join(home, '.pki/nssdb')
  mkdirSync(db, { recursive: true })
  mkdirSync(join(home, '.local/share/pki'), { recursive: true })
  symlinkSync(db, join(home, '.local/share/pki/nssdb'))
  run('openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj',
    '/CN=Wut test CA', '-keyout', 'root.key', '-out', 'root.crt')
  run('openssl', 'req', '-new', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=' + endpoint,
    '-keyout', 'host.key', '-out', 'host.csr')
  writeFileSync(join(home, 'ext'), 'subjectAltName=DNS:' + endpoint + ',DNS:' + player +
    '\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n')
  run('openssl', 'x509', '-req', '-days', '1', '-in', 'host.csr', '-CA', 'root.crt', '-CAkey',
    'root.key', '-CAcreateserial', '-out', 'host.crt', '-extfile', 'ext')
  run('certutil', '-N', '--empty-password', '-d', 'sql:' + db)
  run('certutil', '-A', '-d', 'sql:' + db, '-n', 'Wut test root', '-t', 'C,,', '-i', 'root.crt')
  return { cert: readFileSync(join(home, 'host.crt')), key: readFileSync(join(home, 'host.key')) }
}
async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server.address().port
}

let app, pool, web, edge, shell, browser, socket, relay, disconnected = false
try {
  const directory = join(home, 'machine')
  const machine = await hostState(directory)
  const store = state(home)
  store.set(true)
  const id = machine.id
  const pairs = pairing({ state: store, revision: store.intent(), origin, id })
  const pages = []
  pool = await sessions({ directory, store: machine, executablePath, capacity: 2,
    async onPage(page) {
      pages.push(page)
      await page.route(fixture + '**', route => route.fulfill({ contentType: 'text/html', body:
        `<!doctype html><style>body { margin:0; background:#123 } input { caret-color:transparent } canvas { display:block; width:100%; height:85vh }</style>
        <input autofocus><canvas width="640" height="300"></canvas><script>
        window.instance=crypto.randomUUID(); window.edits=0; window.taps=0
        window.presses=[]
        for(const t of ['pointerdown','pointerup']) document.addEventListener(t,e=>presses.push([t,e.clientX,e.clientY]))
        document.querySelector('input').oninput=()=>window.edits++
        document.querySelector('canvas').onclick=()=>{ window.taps++; document.body.style.background='#cc3300' }
        </script>` }))
    } })
  let shape = 0, pacedBytes = 0, pacedFrames = 0
  let proofs = 0, frames = 0, duplicates = 0, dropReply = true, failDiscovery = false
  const measure = monitor(executablePath)
  await measure()
  app = directServer({ origin, id, pairs, playerOrigins: [playerOrigin], report() {},
    metrics: async () => ({ ...await measure(), capacity: 2, sessions: pool.count, name: 'Test cloud' }),
    pool: { async execute(cmd) {
      const result = await pool.execute(cmd)
      if (cmd.op === 'frame' && !cmd.metadataOnly) {
        frames++
        if (!result.data && cmd.known === result.hash) duplicates++
      }
      return result
    } } })
  const credentials = certificates()
  const peer = authority({pool,metrics:()=>({capacity:2,sessions:pool.count,name:'WUT2 test host'})})
  relay = relayServer({origins:[playerOrigin],allowedHosts:[peer.id]})
  let losePairAck = true
  edge = createServer(credentials)
  for (const event of ['request', 'upgrade']) edge.on(event, (req, ...args) => {
    if (disconnected) return req.socket.destroy()
    if (req.url.startsWith('/route/') || req.url.startsWith('/host/')) {
      if (losePairAck && req.method==='POST') {
        losePairAck=false
        args[0].end=()=>{
          // Send only the headers. A reused HTTP socket that closes before
          // headers can trigger a transparent transport retry in Chromium.
          args[0].flushHeaders()
          setTimeout(()=>req.socket.destroy(),70)
        }
      }
      return relay.emit(event,req,...args)
    }
    if (event === 'upgrade') proofs++
    if (req.method === 'POST' && req.url === '/v1/direct/pair' && dropReply) {
      dropReply = false
      // Drop the connection only after the server has committed the grant.
      args[0].end = () => req.socket.destroy()
    }
    if (req.method === 'GET' && req.url === '/v1/hosts' && failDiscovery) {
      args[0].writeHead(503, { 'Access-Control-Allow-Origin': playerOrigin }).end()
      return
    }
    if (shape && req.url === '/v1/session') {
      const res = args[0], end = res.end.bind(res), kbps = shape
      res.end = data => {
        if (!data || !JSON.parse(data).data) return end(data)
        const body = Buffer.from(data)
        const chunk = Math.floor(kbps * 50 / 8)
        let offset = 0
        const transfer = setInterval(() => {
          if (res.destroyed) return clearInterval(transfer)
          res.write(body.subarray(offset, offset + chunk))
          offset += chunk
          if (offset >= body.length) {
            clearInterval(transfer)
            pacedBytes += body.length
            pacedFrames++
            end()
          }
        }, 50)
      }
    }
    req.headers['x-forwarded-for'] = req.socket.remoteAddress
    req.headers['x-forwarded-proto'] = 'https'
    app.emit(event, req, ...args)
  })
  const port = await listen(edge)
  const dist = await frozenBuild(resolve(import.meta.dirname, '../../../web/dist'), join(home, 'dist'))
  web = await staticOrigin(dist)
  shell = tlsServer(credentials, socket => {
    const dest = connect(Number(new URL(web.origin).port), '127.0.0.1')
    const close = () => { dest.destroy(); socket.destroy() }
    for (const stream of [dest, socket]) stream.on('error', close).on('close', close)
    socket.pipe(dest).pipe(socket)
  })
  const shellPort = await listen(shell)
  browser = await engines.chromium.launch({ chromiumSandbox: true, executablePath,
    env: { HOME: home, PATH: process.env.PATH, LANG: 'en_US.UTF-8' },
    args: [`--host-resolver-rules=MAP ${endpoint}:443 127.0.0.1:${port}, MAP ${player}:443 127.0.0.1:${shellPort}`] })
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 1280, height: 850 } })
  page.setDefaultTimeout(18000)
  await page.goto(playerOrigin)
  await webTools(page, true)
  await page.click('#cloud-play summary')
  const code = pairs.issue()
  await page.click('#manual-pair > summary')
  // No Playwright tracing and no code in locator action logs.
  await page.locator('#direct-code').evaluate((field, value) => { field.value = value }, code)
  await page.click('#direct-connect')
  await page.waitForSelector('#direct-report [data-state=FAIL]')
  assert.equal(pairs.devices().length, 1)
  assert.equal(dropReply, false)
  assert(!await page.locator('#direct-report').evaluate(el => /[a-f0-9]{64}|WUT1\.|Bearer |Authorization/i.test(el.textContent)))
  await page.reload()
  await page.waitForSelector('#compute-source option[data-device]', { state: 'attached' })
  assert.equal(pairs.devices().length, 1)
  await page.click('#cloud-play summary')
  await page.click('#direct-saved button:nth-of-type(2)')
  await page.waitForFunction(() => document.querySelector('#direct-status').textContent === 'Test cloud')
  await page.click('#direct-saved button:first-of-type')
  await page.click('#cloud-play summary')
  assert.equal(await page.inputValue('#direct-code'), '')
  assert.equal(await page.inputValue('#compute-source'), id)
  assert.equal(pairs.devices().length, 1)
  assert.ok(proofs >= 2)
  await page.click('#direct-saved button:nth-of-type(3)')
  await page.fill('#direct-rename input', 'เครื่องทดสอบ A')
  await page.click('#direct-rename button.primary')
  await page.waitForFunction(() => document.querySelector('#direct-status').textContent === 'เครื่องทดสอบ A')
  await page.reload()
  await page.waitForSelector('#compute-source option[data-device]', { state: 'attached' })
  assert.equal(await page.locator('#compute-source option[data-device]').getAttribute('value'), id)
  assert.equal(await page.locator('#compute-source option[data-device]').getAttribute('data-device'), 'เครื่องทดสอบ A')
  pairs.revoke(pairs.devices()[0].device)
  assert.equal(pairs.devices().length, 0)
  await page.click('#cloud-play summary')
  // Reconstruct the terminal's pixels in memory. Only the shipped QR input
  // receives an image. Never log, persist or upload a readable invitation.
  failDiscovery = true
  const qr = terminalInvitation(pairs.issue()).split('\n').map(row => row.slice(9, -4))
  const receiveQR = (lines, camera = false) => page.locator('#direct-image').evaluate(async (field, { lines, camera }) => {
    const canvas = document.createElement('canvas')
    const cell = 8
    canvas.width = lines[0].length * cell
    canvas.height = lines.length * cell * 2
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = 'black'
    lines.forEach((line, r) => Array.from(line).forEach((v, x) => {
      if ('▀█'.includes(v)) ctx.fillRect(x * cell, r * 2 * cell, cell, cell)
      if ('▄█'.includes(v)) ctx.fillRect(x * cell, (r * 2 + 1) * cell, cell, cell)
    }))
    if (camera) {
      // Controlled MediaStream instead of a physical camera or OS permission.
      navigator.mediaDevices.getUserMedia = async constraints => {
        if (constraints.audio !== false) throw Error('Audio must not be requested')
        const stream = canvas.captureStream(5)
        window.testTrack = stream.getVideoTracks()[0]
        const timer = setInterval(() => {
          if (window.testTrack.readyState === 'ended') clearInterval(timer)
          else {
            ctx.fillStyle = 'white'
            ctx.fillRect(0, 0, 1, 1)
            window.testTrack.requestFrame()
          }
        }, 100)
        return stream
      }
      return
    }
    const image = await new Promise(done => canvas.toBlob(done))
    const data = new DataTransfer()
    data.items.add(new File([image], 'invitation.png', { type: 'image/png' }))
    field.files = data.files
    field.dispatchEvent(new Event('change'))
  }, { lines, camera })
  await receiveQR(qr)
  await page.waitForFunction(() => document.querySelector('#direct-report').textContent.includes('HTTP 503'))
  assert.equal(pairs.devices().length, 1)
  failDiscovery = false
  await page.click('#direct-retry')
  await page.waitForFunction(() => document.querySelector('#direct-status').textContent === 'เครื่องทดสอบ A')
  assert.equal(await page.inputValue('#direct-image'), '')
  assert.equal(pairs.devices().length, 1)
  assert.equal(await page.inputValue('#compute-source'), id)
  await page.click('#cloud-play summary')
  const badges = page.locator('.pane[data-kind=cloud]:visible [data-connection]')
  const panel = page.locator('#picture-quality[open]')
  async function details(badge) {
    await badge.click()
    await panel.locator('summary').click()
    await panel.locator('section button').click()
  }
  async function open(target, count) {
    if (count > 1) await page.click('#new-tab')
    await page.selectOption('#compute-source', target)
    await page.fill('#address', fixture)
    await page.click('#address-form button[type=submit]')
    // Managed Web panes start at 720p. Select 360p for the second
    // profile through the user-facing picture controls.
    if (count > 1) {
      await badges.last().click()
      await panel.locator('[data-height="360"]').click()
    }
    await page.waitForFunction(n => [...document.querySelectorAll('.pane iframe')].filter(f =>
      f.contentWindow.wutTab?.info().status === 'Online' && f.contentDocument.querySelector('#snapshot').height === (n === 1 ? 720 : 360)
    ).length === n, count)
    assert.equal(pages.length, count)
    return page.frames().filter(f => f.url().startsWith(playerOrigin + '/network/'))[count - 1]
  }
  const first = await open('auto', 1)
  const game = pages[0]
  async function checkFit(frame, remote) {
    await wait(async () => {
      const [w,h,iw,ih] = await frame.evaluate(() => {
        const stage = document.querySelector('main'), img = document.querySelector('#snapshot')
        return [stage.clientWidth, stage.clientHeight, img.width, img.height]
      })
      const view = remote.viewportSize()
      return w === view.width && h === view.height && ih && Math.abs(iw - ih * w / h) <= 1
    }, 'remote CSS viewport and received aspect follow pane')
    console.error(JSON.stringify({ pane: remote.viewportSize(), image: await frame.evaluate(() =>
      [document.querySelector('#snapshot').width, document.querySelector('#snapshot').height]) }))
  }
  await checkFit(first, game)
  const original = await game.evaluate(() => { localStorage.marker = 'one'; return window.instance })
  await wait(() => duplicates > 0, 'unchanged Direct frame suppressed')
  const before = await first.locator('#snapshot').getAttribute('data-frame')
  await first.locator('main').click()
  await wait(() => game.evaluate(() => window.taps === 1), 'game pointer delivered once')
  await wait(async () => await first.locator('#snapshot').getAttribute('data-frame') !== before, 'changed game frame')
  // Real Chromium touch input over the HTTPS receiver. Down must arrive
  // before release. A long press must produce exactly one up and one click.
  for (const [width, height] of [[820,1180], [1180,820], [1280,850]]) {
    await page.setViewportSize({ width, height })
    await checkFit(first, game)
    assert.equal(await game.evaluate(() => window.instance), original)
    assert.equal(await first.locator('nav').isVisible(), false)
    assert.ok(await first.evaluate(() => [[5,5],[innerWidth-15,18],[innerWidth-115,18],[5,innerHeight-5],[innerWidth-5,innerHeight-5]]
      .every(([x,y]) => document.elementFromPoint(x,y) === document.querySelector('main'))))
    if (width !== 820) continue
    const rect = await first.locator('#snapshot').boundingBox()
    const client = await page.context().newCDPSession(page)
    const point = { x: rect.x + rect.width * .72, y: rect.y + rect.height * .63 }
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    await wait(() => game.evaluate(() => presses.length === 3), 'immediate pointerdown')
    await sleep(1100)
    const events = await game.evaluate(() => presses)
    assert.equal(events.length, 3)
    assert.equal(events[2][0], 'pointerdown')
    assert.ok(Math.abs(events[2][1] - .72 * game.viewportSize().width) < 3)
    assert.ok(Math.abs(events[2][2] - .63 * game.viewportSize().height) < 3)
    assert.equal(await first.locator('main img').count(), 0)
    assert.ok(await first.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2) === document.querySelector('main')))
    assert.ok(await first.locator('main').evaluate(img => ['contextmenu','dragstart','selectstart'].every(type =>
      !img.dispatchEvent(new Event(type, { bubbles: true, cancelable: true })))))
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await wait(() => game.evaluate(() => presses.length === 4 && taps === 2), 'single release')
    await sleep(300)
    assert.deepEqual(await game.evaluate(() => [presses.length, taps]), [4, 2])
  }
  // An actual touch on the former keyboard button reaches the Host.
  const finger = await page.context().newCDPSession(page)
  const box = await first.locator('main').boundingBox()
  const gesture = (type, x, y) => finger.send('Input.dispatchTouchEvent', { type, touchPoints:
    y == null ? [] : [{ x: box.x + box.width * x, y: box.y + box.height * y }] })
  assert.ok(await page.evaluate(({x,y})=>!document.elementFromPoint(x,y)?.closest('#focused-quality'),
    {x:box.x+box.width*.98,y:box.y+box.height*.025}),
    'floating picture controls must leave the former keyboard corner clear')
  await gesture('touchStart', .98, .025)
  await gesture('touchEnd')
  await wait(() => game.evaluate(() => presses.length === 6 && taps === 3), 'former keyboard area is interactive')
  const point = await game.evaluate(() => presses[4])
  assert.ok(point[1] >= box.width * .97 && point[2] < 25)
  await game.evaluate(() => { document.body.style.minHeight = '240vh' })
  await gesture('touchStart', .6, .79)
  await sleep(75)
  await gesture('touchMove', .6, .56)
  await sleep(75)
  await gesture('touchMove', .6, .28)
  await gesture('touchEnd')
  await wait(() => game.evaluate(() => scrollY > 70), 'swipe scrolls remote document')
  assert.equal(await page.evaluate(() => scrollY), 0)
  console.error(JSON.stringify({ scope:'unobstructed corner and touch scroll', point, offset:await game.evaluate(() => scrollY) }))
  await game.evaluate(() => { document.body.style.minHeight = ''; scrollTo(0,0) })
  await wait(() => game.evaluate(() => scrollY === 0), 'scroll restored')
  // A scaled CDP clip starts at the scrolled viewport, not document (0,0).
  await game.evaluate(() => {
    const marker = document.createElement('div')
    marker.id = 'scroll-marker'
    marker.style.cssText = 'position:absolute;top:100vh;left:0;width:100%;height:100vh;background:#00ff00'
    document.body.append(marker)
    scrollTo(0, innerHeight)
  })
  await first.waitForFunction(() => {
    const img = document.querySelector('#snapshot')
    if (!img.width) return false
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(img, 0, 0, 100, 100)
    return [[5,5],[95,5],[50,50],[5,95],[95,95]].every(([x,y]) => {
      const [r,g,b] = ctx.getImageData(x, y, 1, 1).data
      return r < 30 && g > 220 && b < 30
    })
  })
  await game.evaluate(() => { scrollTo(0, 0); document.querySelector('#scroll-marker').remove() })
  await game.locator('input').focus()
  await page.locator('.pane[data-kind=cloud]:visible [data-keys]').first().click()
  assert.equal(await first.evaluate(() => WutKeyboard.target.send({ op: 'insert', text: 'ไทย A9!' })), true)
  await first.evaluate(() => WutKeyboard.hide())
  await page.waitForFunction(() => ['Remote session','Decoded image','Input ACK'].every(name =>
    Array.from(document.querySelectorAll('#direct-report li')).some(li => li.textContent.startsWith(name) && li.dataset.state === 'PASS')))
  const surface = await page.locator('.pane iframe').boundingBox()
  const prior = proofs
  // Interrupt the directory poll as well as the active tab. The picker
  // must resume after the tab recovers, without waiting for its 30s poll.
  disconnected = true
  await page.click('#open-menu')
  await page.click('[data-menu=diagnostics]')
  await page.locator('#report-body').waitFor()
  await page.waitForSelector('#direct-saved button:first-of-type:disabled', { state: 'attached' })
  assert.deepEqual(await page.locator('.pane iframe').boundingBox(), surface)
  await page.click('#close-cloud')
  assert.deepEqual(await page.locator('.pane iframe').boundingBox(), surface)
  await wait(() => first.evaluate(() => wutTab.info().status !== 'Online'), 'Direct disconnect detected')
  disconnected = false
  await wait(() => first.evaluate(() => wutTab.info().status === 'Online'), 'Direct reconnected')
  await page.waitForSelector('#compute-source option[data-device]:enabled', { state: 'attached', timeout: 6000 })
  assert.equal(await page.locator('#test-host').evaluate(el => el.hidden), false)
  assert.ok(proofs > prior)
  assert.deepEqual(await game.evaluate(() => [window.instance, window.edits, window.taps,
    document.querySelector('input').value]), [original, 1, 3, 'ไทย A9!'])
  // Prove adaptive capture on the retained session, then request a stable
  // 360p first pane for the original simultaneous two-image assertion.
  assert.equal(await first.inputValue('#mode'), 'auto')
  await first.waitForFunction(() => document.querySelector('#snapshot').height === 720)
  await badges.first().click()
  await panel.locator('[data-height="240"]').click()
  await first.waitForFunction(() => document.querySelector('#snapshot').height === 240)
  await badges.first().click()
  await panel.locator('[data-height="0"]').click()
  await checkFit(first, game)
  await details(badges.first())
  for (const [kbps, height] of [[64,144], [128,240], [512,360]]) {
    shape = kbps
    pacedBytes = pacedFrames = 0
    const at = performance.now()
    await first.selectOption('#mode', 'kb' + kbps)
    await first.waitForFunction(h => document.querySelector('#snapshot').height === h, height)
    assert.ok(pacedBytes > 0 && pacedFrames > 0)
    assert.equal(await game.evaluate(() => window.instance), original)
    await checkFit(first, game)
    console.error(JSON.stringify({ scope: 'paced loopback image body', kbps, height, pacedBytes,
      switchToDecodeMs: Math.round(performance.now() - at) }))
  }
  shape = 0
  await first.selectOption('#mode', 'balanced')
  await first.click('#close-details')
  await first.waitForFunction(() => document.querySelector('#snapshot').height === 360)
  await details(badges.first())
  for (const rate of ['s2','s5','s10','1']) {
    await first.selectOption('#rate', rate)
    await first.waitForFunction(() => !document.querySelector('#rate').disabled)
    assert.equal(await first.inputValue('#rate'), rate)
  }
  const view = game.viewportSize()
  const bounds = await first.locator('#snapshot').boundingBox()
  const inputBox = await game.locator('input').boundingBox()
  for (const height of [144,480,720,1080,360]) {
    // Change resolution in the same event turn as an Auto Fit request.
    // The host has not acknowledged the fit yet. The latest selection must win.
    if (height === 144) {
      await first.evaluate(() => {
        const refit = document.querySelector('#refit')
        if (refit.hidden) throw Error('Auto Fit unavailable')
        refit.click()
        const choose = value => {
          const field = document.querySelector('#height')
          field.value = value
          field.dispatchEvent(new Event('change', { bubbles: true }))
        }
        choose('480')
        choose('144')
      })
    } else await first.selectOption('#height', String(height))
    await first.waitForFunction(h => document.querySelector('#snapshot').height === h, height)
    assert.deepEqual(game.viewportSize(), view)
    assert.deepEqual(await first.locator('#snapshot').boundingBox(), bounds)
    assert.deepEqual(await game.locator('input').boundingBox(), inputBox)
    console.error(JSON.stringify({ scope: 'snapshot resolution', height, viewport: view }))
  }
  await first.click('#close-details')
  const second = await open(id, 2)
  const tools = page.locator('.pane[data-kind=cloud]:visible [data-connection]')
  assert.equal(await tools.count(), 2)
  await details(tools.last())
  assert.equal(await first.locator('#details').isVisible(), false)
  assert.equal(await second.locator('#details').isVisible(), true)
  await second.click('#close-details')
  assert.equal(await tools.last().getAttribute('aria-expanded'), 'false')
  await checkFit(first, game)
  await checkFit(second, pages[1])
  // Exercise the shipped controller, the authenticated host and both retained documents.
  await details(tools.first())
  const viewportBefore = game.viewportSize()
  await first.locator('#smart-stream details:nth-of-type(2) summary').click()
  await first.selectOption('#stream-resolution','96')
  await first.waitForFunction(()=>document.querySelector('#snapshot').height===96)
  assert.deepEqual(game.viewportSize(),viewportBefore)
  await first.selectOption('#stream-delivery','change')
  await first.click('#stream-pause')
  const frameNumber = () => first.locator('#snapshot').getAttribute('data-frame')
  const frozen = await frameNumber()
  await game.evaluate(()=>{ document.body.style.background = '#a64d21' })
  await sleep(1300)
  assert.equal(await frameNumber(),frozen)
  await first.click('#stream-refresh')
  await wait(async()=>await frameNumber()!==frozen,'manual frame requested during freeze')
  await first.click('#stream-pause')
  await first.selectOption('#stream-resolution','0')
  await first.locator('#smart-stream details:nth-of-type(1) summary').click()
  await first.selectOption('#stream-budget','256')
  await wait(()=>second.inputValue('#stream-budget').then(v=>v==='256'),'shared budget')
  await first.selectOption('#stream-focus','rotate')
  await first.fill('#stream-seconds','1')
  await first.locator('#stream-seconds').blur()
  const priorFocus = await page.evaluate(()=>window.wutStreamGroup.budget.focus)
  await wait(()=>page.evaluate(old=>window.wutStreamGroup.budget.focus!==old,priorFocus),'stream rotation')
  assert.equal(await first.locator('#details').isVisible(),true)
  assert.equal(await page.evaluate(()=>window.wutStreamGroup.budget.views.size),2)
  assert.ok(await page.evaluate(()=>window.wutStreamGroup.budget.ledger.bytes>0))
  await first.selectOption('#stream-focus','touch')
  await first.selectOption('#stream-budget','0')
  await first.click('#close-details')
  await checkFit(first,game)
  console.error('Shared budget, manual refresh, 96p, freeze, retained viewport and independent rotation passed')
  const { cpuPercent, totalMiB, freeMiB, swapMiB } = await measure()
  const sessionRTTms = await first.locator('output').getAttribute('data-rtt')
  console.error(JSON.stringify({ scope: 'loopback, two profiles', cpuPercent, totalMiB, freeMiB, swapMiB, sessionRTTms, frames, duplicates }))
  assert.equal(await game.evaluate(() => window.instance), original)
  assert.deepEqual(await pages[1].evaluate(() => [localStorage.marker, document.querySelector('input').value]), [undefined, ''])
  pairs.revoke(pairs.devices()[0].device)
  await wait(() => pages.every(p => p.isClosed()), 'revoke closes both hosted profiles')
  assert.equal(pairs.devices().length, 0)
  const total = frames
  await sleep(1100)
  assert.equal(frames, total)
  await page.click('[data-nav=home]')
  await receiveQR(terminalInvitation(pairs.issue(), true).split('\n').map(row => row.slice(9, -4)), true)
  await page.click('#scan-now')
  await page.waitForFunction(() => window.testTrack?.readyState === 'ended')
  await page.waitForSelector('#play-now')
  assert.equal(await page.textContent('#play-now'), 'Play Wolvesville')
  assert.equal(await page.evaluate(() => window.testTrack.readyState), 'ended')
  assert.equal(await page.locator('#report-body').isVisible(), false)
  assert.equal(pairs.devices().length, 1)
  await page.click('#direct-saved button:nth-of-type(4)')
  await page.waitForFunction(() => !document.querySelector('#compute-source option[data-device]'))
  assert.equal(await page.locator('#direct-saved button').count(), 0)
  // Forget is local. Device revocation remains in the owner's control.
  pairs.revoke()
  // A real TLS worker, opt-in relay and peer Host use the exact WUT2 wire.
  // This test does not grant a QR permission to choose a relay URL.
  socket = new WebSocket('wss://127.0.0.1:'+port+'/host/'+peer.id,{
    servername:endpoint,ca:readFileSync(join(home,'root.crt')), headers:{Authorization:'Bearer '+peer.routeKey}
  })
  let consumedPacket
  socket.on('message',async packet=>{
    if (peer.active) consumedPacket=Buffer.from(packet.subarray(16))
    const answer=await peer.processPacket(packet.subarray(16))
    socket.send(Buffer.concat([packet.subarray(0,16),answer]))
  })
  await once(socket,'open')
  // Pin the loopback relay so a missing override never sends a test packet
  // to the bundled service and is rejected before spending this ticket.
  const relayHash = createHash('sha256').update(origin).digest('hex')
  const voucher=peer.issue([],true,relayHash).code
  const webPeer = (op,value)=>page.evaluate(([op,value])=>window.WutDirect(op,value,'/network/direct-worker.js'),[op,value])
  await assert.rejects(webPeer('pair',voucher), /Direct host unavailable/)
  assert.equal(peer.active,true)
  await page.locator('#peer-relay').evaluate((el,v)=>{ el.value=v },origin)
  // The first response is cut off after the host spends the ticket. The
  // receiver must prove its saved grant in this scan, before a reload.
  const recovered = await webPeer('pair',voucher)
  assert.equal(recovered.id,peer.id)
  assert.equal(recovered.status,'Online')
  assert.ok(!('token' in recovered || 'grant' in recovered || 'addresses' in recovered))
  assert.equal(peer.active,false)
  assert.equal(losePairAck,false)
  await assert.rejects(peer.processPacket(consumedPacket))
  await page.reload()
  await page.waitForFunction(()=>typeof window.WutDirect==='function')
  const remote=await webPeer('select',peer.id)
  assert.equal(remote.id,peer.id)
  assert.equal(remote.status,'Online')
  assert.ok(!('token' in remote || 'grant' in remote || 'addresses' in remote))
  const request=await page.evaluate(host=>({host,id:crypto.randomUUID(),token:crypto.randomUUID().replaceAll('-','').repeat(2)}),peer.id)
  const session=(op,args={})=>webPeer('session',{...request,op,...args})
  const start=await session('open',{url:fixture,height:360,fps:1,view:{width:320,height:540}})
  assert.equal(start.snapshotV2,true)
  const picture=await session('frame',{capture:{height:180,jpeg:60,fps:1}})
  assert.ok(picture.data?.startsWith('/9j/'))
  const hash=await session('frame',{probe:true,capture:{height:64,jpeg:35,fps:1}})
  assert.ok(hash.hash && !hash.data)
  await session('close')
  await webPeer('forget',peer.id)
  assert.equal(await webPeer('select',peer.id),null)
  await assert.rejects(session('frame'))
  await page.evaluate(()=>{ document.querySelector('#cloud-play').open=true; document.querySelector('#peer-settings').open=true })
  await page.fill('#peer-relay',origin)
  await page.locator('#manual-pair').evaluate(el=>{ el.open=true })
  await page.fill('#direct-code',peer.issue([],true,relayHash).code)
  await page.click('#direct-connect')
  await page.waitForFunction(id=>document.querySelector('#compute-source')?.value===id,peer.id)
  assert.equal(await page.inputValue('#direct-code'),'')
  assert.doesNotMatch(await page.innerText('#report-body'),/WUT2\.|Bearer |[a-f0-9]{64}/i)
  await webPeer('forget',peer.id)
  socket.close()
  console.error('WUT2 worker, HTTPS / WSS relay, lost ACK, reload, peer frame, change probe and close passed')
  console.log('Direct HTTPS/WSS loopback passed: Web pairing, reload, Auto, game frames, input, recovery, profiles and revocation')
} finally {
  socket?.terminate()
  relay?.emit('close')
  await browser?.close()
  shell?.close()
  await web?.stop()
  edge?.close()
  edge?.closeAllConnections()
  app?.shutdown()
  await pool?.stop()
  rmSync(home, { recursive: true, force: true, maxRetries: 5 })
}
