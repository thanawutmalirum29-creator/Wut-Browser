// One sandboxed, offline Chromium. Same CDP capture path as the Desktop host.
// This is a codec experiment only. There is no partial-frame wire protocol.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const hash = data => createHash('sha256').update(data).digest('hex')
const report = {
  started: new Date().toISOString(), benchmarkSha256: hash(await readFile(new URL(import.meta.url))),
  platform: process.platform, arch: process.arch, node: process.version,
  viewport: { width: 640, height: 360 }, region: { x: 448, y: 16, width: 176, height: 32, scale: 1 },
  samples: 40, framesPerTurn: 8, observations: []
}
const variants = [
  { format: 'jpeg', quality: 67 }, { format: 'jpeg', quality: 40 },
  { format: 'webp', quality: 67 }, { format: 'webp', quality: 40 },
  { format: 'png' }, { format: 'jpeg', quality: 67, clip: report.region }
]

// Count the same Chromium processes at both boundaries. RSS can double-count
// shared pages. Missing counters / a changed PID set must not become zero.
async function sample(cdp) {
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
  const cpu = new Map(processInfo.map(p => [p.id, p.cpuTime]))
  const rss = await Promise.all(processInfo.map(async ({ id }) => {
    if (process.platform !== 'linux') return
    const status = await readFile('/proc/' + id + '/status', 'utf8').catch(() => '')
    return Number(/^VmRSS:\s+(\d+)/m.exec(status)?.[1])
  }))
  return { cpu, rssKiB: rss.length && rss.every(Number.isFinite) ? rss.reduce((a, b) => a + b) : null }
}

function cpuMs(before, after) {
  if (!before.size || before.size !== after.size) return null
  const values = [...after].map(([id, time]) => time - before.get(id))
  return values.every(v => v >= 0 && Number.isFinite(v)) ? Math.round(values.reduce((a, b) => a + b) * 1000) : null
}

// Owned static text board. A single opaque turn counter changes in a known
// rectangle. Generic web pages do not supply this rectangle to the host.
function board({ viewport, region }) {
  const canvas = document.body.appendChild(document.createElement('canvas'))
  canvas.width = viewport.width
  canvas.height = viewport.height
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#142234'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.font = 'bold 20px sans-serif'
  ctx.fillStyle = '#e3f2ff'
  ctx.fillText('Trail log · 8 players', 20, 38)
  for (let i = 0; i < 8; i++) {
    const y = 78 + i * 35
    ctx.fillStyle = 'hsl(' + i * 41 + ',60%,66%)'
    ctx.beginPath()
    ctx.arc(30, y, 11, 0, Math.PI * 2)
    ctx.fill()
    ctx.font = 'bold 14px sans-serif'
    ctx.fillText('Player ' + (i + 1), 55, y + 5)
    ctx.fillStyle = '#ebf3fc'
    ctx.font = '14px sans-serif'
    ctx.fillText('Found ' + (i + 1) + ' stones at the ' + (i % 2 ? 'north' : 'south') + ' gate.', 145, y + 5)
  }
  window.turn = n => {
    const { x, y, width, height } = region
    ctx.fillStyle = '#1a634e'
    ctx.fillRect(x, y, width, height)
    ctx.fillStyle = '#ffffff'
    ctx.font = 'bold 16px sans-serif'
    ctx.fillText('Turn ' + n, x + 12, y + 22)
  }
  window.turn(0)
}

async function run(page, client, processes, variant, round) {
  const { clip, ...codec } = variant
  const capture = area => client.send('Page.captureScreenshot', {
    ...codec, optimizeForSpeed: true, captureBeyondViewport: false, ...(area && { clip: area })
  })
  await page.evaluate(() => window.turn(0))
  for (let warmup = 0; warmup < 4; warmup++) await capture()
  const start = await capture()
  // Decode one full image outside the measurement window for a fidelity check.
  const rgbRmse = await page.evaluate(async ({ data, format }) => {
    const image = new Image()
    image.src = 'data:image/' + format + ';base64,' + data
    await image.decode()
    const source = document.querySelector('canvas')
    const target = new OffscreenCanvas(image.naturalWidth, image.naturalHeight)
    if (source.width !== target.width || source.height !== target.height) throw Error('Unexpected capture size')
    target.getContext('2d').drawImage(image, 0, 0)
    const pixels = c => c.getContext('2d').getImageData(0, 0, c.width, c.height).data
    const a = pixels(source), b = pixels(target)
    let error = 0
    for (let i = 0; i < a.length; i++) if (i % 4 !== 3) error += (a[i] - b[i]) ** 2
    return Math.sqrt(error / (source.width * source.height * 3))
  }, { data: start.data, format: codec.format })
  if (codec.format === 'png') assert.equal(rgbRmse, 0)
  const times = []
  let transmitted = 0, binaryBytes = 0, base64Bytes = 0, previous
  const before = await sample(processes)
  for (let i = 0; i < report.samples; i++) {
    const change = i % report.framesPerTurn === 0
    if (change) await page.evaluate(n => window.turn(n), i / report.framesPerTurn + 1)
    // In the clip trial, the fixture itself discloses the changed rectangle.
    // Static polls still capture to account for their cost.
    const begin = performance.now()
    const { data } = await capture(i ? clip : undefined)
    const current = hash(data)
    assert.ok(data.length)
    assert.equal(previous !== current, change)
    if (previous !== current) {
      transmitted++
      binaryBytes += Buffer.byteLength(data, 'base64')
      base64Bytes += data.length
    }
    // A crop cannot be compared with a full-image hash. Charge the first
    // poll for a second capture to prime the crop hash on this static board.
    previous = clip && !i ? hash((await capture(clip)).data) : current
    times.push(performance.now() - begin)
  }
  const after = await sample(processes)
  assert.equal(transmitted, report.samples / report.framesPerTurn)
  times.sort((a, b) => a - b)
  const ms = p => +times[Math.ceil(p * times.length) - 1].toFixed(2)
  return {
    round, ...codec, regionAfterFirst: !!clip, transmitted, binaryBytes, base64Bytes,
    p50Ms: ms(0.5), p95Ms: ms(0.95), cpuMs: cpuMs(before.cpu, after.cpu),
    rssKiB: after.rssKiB, firstImageRgbRmse: +rgbRmse.toFixed(3)
  }
}

const browser = await chromium.launch({ executablePath: process.env.WUT_CHROMIUM || '/usr/bin/chromium', chromiumSandbox: true })
try {
  report.browser = browser.version()
  const page = await browser.newPage({ viewport: report.viewport, offline: true, serviceWorkers: 'block' })
  await page.setContent('<!doctype html><body style="margin:0;overflow:hidden">')
  await page.evaluate(board, { viewport: report.viewport, region: report.region })
  const client = await page.context().newCDPSession(page)
  const processes = await browser.newBrowserCDPSession()
  for (const [round, order] of [variants, variants.toReversed()].entries()) {
    for (const variant of order) {
      const row = await run(page, client, processes, variant, round + 1)
      report.observations.push(row)
      console.error(JSON.stringify(row))
    }
  }
  report.finished = new Date().toISOString()
  console.log(JSON.stringify(report, null, 2))
} finally { await browser.close() }
