import { fixture } from './fixture.mjs'

const count = Number(process.argv[2] ?? 1)
if (![1, 2].includes(count)) throw new Error('Benchmark with one or two sessions')
const run = await fixture()
try {
  const pages = await Promise.all(Array.from({ length: count }, (_, n) => run.receive(n)))
  await Promise.all(pages.map(run.start))
  await Promise.all(pages.map(p => p.waitForTimeout(3500)))
  const results = await Promise.all(pages.map(page => page.evaluate(async () => {
    const video = document.querySelector('video')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 32
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const ack = []
    const rendered = []
    const memory = []
    const cpu = []
    const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
    const quantile = (array, q) => array.slice().sort((a, b) => a - b)[Math.ceil(q * array.length) - 1] ?? null
    const stats = async () => [...(await window.peers[0].getStats()).values()]
      .find(report => report.type === 'inbound-rtp' && report.kind === 'video')
    const sample = event => {
      const msg = JSON.parse(event.data)
      if (msg.type === 'usage') {
        if (msg.pssMiB) memory.push(msg.pssMiB)
        cpu.push([performance.now(), msg.cpuSeconds])
      }
    }
    active.channel.addEventListener('message', sample)
    const first = await stats()
    for (let n = 0; n < 12; n++) {
      // Alternate the cursor between two points. Detect the white ring in
      // decoded pixels, separately from the server acknowledging dispatch.
      const x = n % 2 ? 760 : 520
      const y = 320
      const started = performance.now()
      send(active, { type: 'tap', x: x / 1280, y: y / 720 })
      const id = active.id
      while (performance.now() - started < 2000) {
        await Promise.race([new Promise(resolve => video.requestVideoFrameCallback(resolve)), delay(200)])
        const scale = video.videoWidth / 1280
        ctx.drawImage(video, (x - 16) * scale, (y - 16) * scale, 32 * scale, 32 * scale, 0, 0, 32, 32)
        const pixels = ctx.getImageData(0, 0, 32, 32).data
        let bright = 0
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i] > 180 && pixels[i + 1] > 180 && pixels[i + 2] > 180) bright++
        }
        if (bright >= 65) {
          rendered.push(Math.round(performance.now() - started))
          break
        }
      }
      await delay(Math.max(0, 800 - (performance.now() - started)))
      if (!active.pending.has(id)) ack.push(active.ack)
    }
    const last = await stats()
    active.channel.removeEventListener('message', sample)
    const seconds = (last.timestamp - first.timestamp) / 1000
    const [t0, c0] = cpu[0] || []
    const [t1, c1] = cpu.at(-1) || []
    return {
      seconds: +seconds.toFixed(2), resolution: [last.frameWidth, last.frameHeight],
      decodedFps: +((last.framesDecoded - first.framesDecoded) / seconds).toFixed(1),
      dropped: last.framesDropped - first.framesDropped,
      freezes: Number.isFinite(last.freezeCount) ? last.freezeCount - first.freezeCount : null,
      browserPssMiB: quantile(memory, 0.5),
      browserCpuCores: t1 > t0 ? +((c1 - c0) * 1000 / (t1 - t0)).toFixed(2) : null,
      sent: 12, acknowledged: ack.length, detected: rendered.length,
      ackMs: { median: quantile(ack, 0.5), p95: quantile(ack, 0.95) },
      cursorVisibleMs: { median: quantile(rendered, 0.5), p95: quantile(rendered, 0.95) }
    }
  })))
  console.log(JSON.stringify({ count, relay: process.env.WUT_RELAY_ONLY === '1', results }, null, 2))
} finally { await run.close() }
