// Exercise the *actual* receiver scripts from both revisions. Loopback HTTP,
// no live accounts, external game servers or saved capabilities.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from 'playwright'

const base = '9777ca3d17667d080ecb4e14a2d851fc8c332614'
const root = new URL('../../', import.meta.url)
const assets = 'app/src/main/assets/cloud/'
const cache = new Map()
const digest = data => createHash('sha256').update(data).digest('hex')
function file(revision, name) {
  if (!/^[a-z-]+\.(?:html|js|css)$/.test(name)) return
  const path = assets + name
  const key = revision + ':' + path
  if (!cache.has(key)) cache.set(key, revision === '0.1.8'
    ? execFileSync('git', ['show', base + ':' + path], {cwd:root}) : readFileSync(new URL(path, root)))
  return cache.get(key)
}
const browser = await chromium.launch(process.env.WUT_CHROMIUM ? { executablePath: process.env.WUT_CHROMIUM } : {})
const report = { base, started:new Date().toISOString(), node:process.version, browser:browser.version(),
  benchmarkSha256:digest(readFileSync(new URL(import.meta.url))),
  rates:[], fixture:'Five board states, same 30 s timeline per receiver' }
try {
  const encoder = await browser.newPage()
  const frames = await encoder.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 360
    const ctx = canvas.getContext('2d')
    const images = {}
    for (let state = 0; state < 5; state++) {
      ctx.fillStyle = '#16142a'
      ctx.fillRect(0,0,640,360)
      for (let i = 0; i < 12; i++) {
        const x = 20 + i % 3 * 200, y = 20 + Math.floor(i/3) * 80
        ctx.fillStyle = i === state ? '#175c42' : '#363555'
        ctx.fillRect(x,y,180,60)
        ctx.fillStyle = '#eee'
        ctx.font = '18px sans-serif'
        ctx.fillText('Room ' + (i+1), x+16, y+38)
      }
      for (const height of [144,240,360]) for (const quality of [38,50,67,82]) {
        const scaled = document.createElement('canvas')
        scaled.width = Math.round(height * 16 / 9)
        scaled.height = height
        scaled.getContext('2d').drawImage(canvas,0,0,scaled.width,height)
        images[[state,height,quality]] = scaled.toDataURL('image/jpeg',quality/100).split(',')[1]
      }
    }
    return images
  })
  await encoder.close()
  async function run(revision, kbps) {
    const host = 'a'.repeat(64)
    const row = {revision, kbps, up:0, down:0, frames:0, polls:0, packetsDelayed:0, edits:0, opens:0, heights:[]}
    let start, packet = 0, seq = 0, lost = false, firstToken, controlDigest
    row.controls = 0
    const server = createServer(async (req, res) => {
      const name = req.url.slice(1)
      if (name === 'network.json') return res.end('{"sameOrigin":true}')
      if (!name.startsWith('v1/')) {
        const bytes = file(revision,name)
        if (!bytes) return res.writeHead(404).end()
        res.setHeader('Content-Type',name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html')
        return res.end(bytes)
      }
      let raw = ''
      for await (const chunk of req) raw += chunk
      const task = raw && JSON.parse(raw)
      if (process.env.WUT_TRACE) console.error(revision, kbps, task.op, task.seq, Math.round(performance.now()))
      if (!task) return res.end(JSON.stringify({hosts:[{ id:host, name:'Fixture', status:'Online', capacity:2, sessions:1 }],recommended:host}))
      firstToken ??= task.token
      assert.equal(task.token, firstToken)
      row.up += Buffer.byteLength(raw)
      const reply = {seq}
      if (task.op === 'open') row.opens++
      if (task.op === 'control') {
        controlDigest ??= digest(raw)
        assert.ok(controlDigest === digest(raw), 'only an identical command may be retried')
        row.controls++
        assert.ok(task.seq === seq || task.seq === seq+1)
        if (task.seq > seq) row.edits++
        reply.seq = seq = task.seq
        reply.results = [{ok:true}]
        if (!lost) { lost = true; return res.writeHead(503).end() } // applied, ACK not received
      }
      if (task.op === 'frame' && !task.metadataOnly) {
        row.polls++
        start ??= performance.now()
        const { height = 360, jpeg = 67 } = task.capture ?? {}
        const state = Math.min(4, Math.floor((performance.now()-start)/6000))
        const data = frames[[state,height,jpeg]]
        reply.hash = digest(data)
        if (reply.hash !== task.known) {
          reply.data = data
          row.heights.push(height)
          row.frames++
        }
      }
      const body = JSON.stringify(reply)
      const bytes = Buffer.byteLength(body)
      // Model a lost 1200-byte segment every 41st packet with one RTT
      // retransmission penalty. This is a delay model, not kernel packet loss.
      let resend = 0
      for (let n = 0; n < bytes; n += 1200) if (++packet % 41 === 0) resend++
      row.packetsDelayed += resend
      await sleep((bytes+raw.length)*8/kbps + 100 + [0,35,15,50][row.polls%4] + resend*100)
      if (!res.destroyed) { row.down += bytes; res.end(body) }
    })
    server.listen(0,'127.0.0.1')
    await once(server, 'listening')
    const context = await browser.newContext({viewport:{width:390,height:844}})
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.name))
    // A different JPEG of the same board must not stand in for a missed turn.
    // Read the green cell from the image installed by the actual receiver.
    await page.addInitScript(() => {
      window.boards = []
      function sample(target) {
        if (!target.isConnected) return
        const canvas = document.createElement('canvas')
        canvas.width = 640
        canvas.height = 360
        const ctx = canvas.getContext('2d', { willReadFrequently:true })
        ctx.drawImage(target, 0, 0, 640, 360)
        const active = []
        for (let i = 0; i < 12; i++) {
          const [, g, b] = ctx.getImageData(40 + i % 3 * 200, 32 + Math.floor(i/3) * 80, 1, 1).data
          if (g > b) active.push(i)
        }
        window.boards.push(active.length === 1 ? active[0] : -1)
      }
      document.addEventListener('load', ({ target }) => {
        if (target instanceof HTMLImageElement) sample(target)
      }, true)
      new MutationObserver(records => {
        for (const { target } of records) if (target.id === 'snapshot') sample(target)
      }).observe(document, { subtree:true, attributes:true, attributeFilter:['data-frame'] })
    })
    try {
      const origin = 'http://127.0.0.1:' + server.address().port
      await page.goto(origin + '/unified.html#id=' + randomUUID() + '&host=auto&url=https://fixture.example.test/')
      // Measure from first request after startup; one identical time window for every rate.
      await page.waitForFunction(() => window.wutTab != null)
      await page.waitForFunction(() => (document.querySelector('#snapshot')?.width || document.querySelector('img')?.naturalWidth) > 0)
      const ack = performance.now()
      await page.evaluate(async () => {
        window.wutTab.keyboard()
        if (!await WutKeyboard.target.send({op:'insert',text:'A'})) throw Error('input ' + window.wutTab.info().status)
        WutKeyboard.hide()
      })
      row.ackMs = Math.round(performance.now() - ack)
      await sleep(Math.max(0, start+30000-performance.now()))
      // Freeze the counters before awaiting the DOM or closing the context.
      // A final in-flight request can otherwise mutate the reported totals.
      const measured = structuredClone(row)
      measured.elapsedMs = Math.round(performance.now()-start)
      measured.total = measured.down + measured.up
      measured.boards = await page.evaluate(() => window.boards)
      assert.deepEqual(measured.boards.filter((state, i) => state !== measured.boards[i-1]), [0,1,2,3,4])
      assert.equal(measured.controls,2)
      assert.equal(measured.edits,1)
      assert.equal(measured.opens,1)
      assert.equal(measured.frames >= 5,true)
      assert.deepEqual(errors,[])
      return measured
    } finally {
      await context.close()
      server.closeAllConnections()
      server.close()
    }
  }
  for (const kbps of [64,128,256,512,10000]) {
    const [old, current] = await Promise.all(['0.1.8','0.1.9'].map(rev => run(rev,kbps)))
    report.rates.push({kbps, old, current, savingsPct:+((1-current.total/old.total)*100).toFixed(2)})
  }
  report.sha256 = Object.fromEntries([...cache].map(([name,bytes]) => [name,digest(bytes)]))
  report.finished = new Date().toISOString()
  console.log(JSON.stringify(report,null,2))
} finally { await browser.close() }
