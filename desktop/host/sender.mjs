// A separate trusted sender, never the remote website, owns the peer.
// Forward only that tab's compositor frames. No display-capture grants,
// host microphone, local ICE candidates or user-provided TURN endpoints.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { browserOptions, tunnel, website } from './egress.mjs'

export async function readTurn(directory) {
  let data
  try { data = JSON.parse(await readFile(join(directory, 'turn.json'), 'utf8')) }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
  const { urls, username, credential } = data
  const host = Array.isArray(urls) && urls.length === 1 && /^turns:([a-z0-9.-]+):443\?transport=tcp$/.exec(urls[0])?.[1]
  if (!host || !website('https://' + host) || typeof username !== 'string' || !username ||
      typeof credential !== 'string' || !credential) throw new Error('Invalid host TURN settings')
  return { host, ice: { urls, username, credential } }
}

export async function startSender({ state, cdp, executablePath, profile, turn, offer }) {
  const proxy = await tunnel({ onlyHost: turn.host })
  let browser
  async function close() {
    proxy.close()
    await browser?.close().catch(() => {})
  }
  try {
    browser = await chromium.launch(browserOptions(executablePath, profile, proxy))
    const source = await browser.newPage()
    await source.route('**/*', r => r.abort())
    const peer = await relayCompositor({ state, cdp, source, ice: turn.ice, offer })
    return { ...peer, async close() { await peer.close(); await close() } }
  } catch (error) { await close(); throw error }
}

// The compositor/SDP part can be tested against an isolated loopback relay.
// Only startSender creates a production publisher or chooses its network.
export async function relayCompositor({ state, cdp, source, ice, offer }) {
  let sending, closed = false, paused = false, last = -Infinity
  const paint = async ({ sessionId, data }) => {
    try {
      if (!closed && !paused && !sending && performance.now() - last >= 1000 / state.fps - 1) {
        sending = true
        last = performance.now()
        try { await source.evaluate(data => window.paint(data), data) }
        finally { sending = false }
      }
    } catch { /* A lost transport never restarts the game. */ }
    finally { await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {}) }
  }
  async function close() {
    if (closed) return
    closed = true
    cdp.off('Page.screencastFrame', paint)
    await cdp.send('Page.stopScreencast').catch(() => {})
    await source.evaluate(() => window.stopRelay?.()).catch(() => {})
  }
  try {
    const answer = await source.evaluate(async ({ ice, offer, height, fps, view }) => {
      const pc = new RTCPeerConnection({ iceServers: [ice], iceTransportPolicy: 'relay' })
      window.stopRelay = () => pc.close()
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { alpha: false })
      window.paint = async data => {
        const image = new Image()
        image.src = 'data:image/jpeg;base64,' + data
        await image.decode()
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      }
      await pc.setRemoteDescription({ type: 'offer', sdp: offer.sdp })
      const stream = canvas.captureStream(60)
      const sender = pc.addTrack(stream.getVideoTracks()[0], stream)
      window.suspend = async paused => {
        const config = sender.getParameters()
        config.encodings[0].active = !paused
        await sender.setParameters(config)
      }
      window.quality = async ({ height, fps, view }) => {
        const ratio = view ? view.width / view.height : 16 / 9
        const rows = Math.min(height, 2048 / ratio, Math.sqrt(2100000 / ratio))
        canvas.height = Math.round(rows)
        canvas.width = Math.round(rows * ratio)
        const config = sender.getParameters()
        config.encodings[0].maxFramerate = fps
        config.encodings[0].maxBitrate = 4000000
        await sender.setParameters(config)
      }
      await pc.setLocalDescription(await pc.createAnswer())
      await window.quality({ height, fps, view })
      if (pc.iceGatheringState !== 'complete') await new Promise(resolve => {
        const timeout = setTimeout(resolve, 6000)
        pc.onicegatheringstatechange = () => {
          if (pc.iceGatheringState === 'complete') { clearTimeout(timeout); resolve() }
        }
      })
      if (!/ typ relay /.test(pc.localDescription.sdp)) throw new Error('No operator relay')
      return pc.localDescription.toJSON()
    }, { ice, offer, height: state.height, fps: state.fps, view: state.view })
    cdp.on('Page.screencastFrame', paint)
    const capture = () => cdp.send('Page.startScreencast', { format: 'jpeg', quality: 73 })
    await capture()
    // Serialise setParameters calls. Hidden tabs keep their page and peer
    // alive but neither capture new frames nor encode them for the network.
    let changes = Promise.resolve()
    function change(fn) {
      const task = changes.then(() => !closed && fn())
      changes = task.catch(() => {})
      return task
    }
    const quality = ({ height, fps, view }) => change(() => source.evaluate(p => window.quality(p), { height, fps, view }))
    const suspend = value => change(async () => {
      if (paused === value) return
      await source.evaluate(value => window.suspend(value), value)
      if (closed) return
      if (value) await cdp.send('Page.stopScreencast')
      else await capture()
      paused = value
    })
    return { answer, quality, suspend, close }
  } catch (error) { await close(); throw error }
}
