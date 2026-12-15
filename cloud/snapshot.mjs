import { setTimeout as delay } from 'node:timers/promises'
import { createHash } from 'node:crypto'
import { gameInput, inputLeaseMs, launchChromium, loadGame } from './host.mjs'
import { browserControls } from './control.mjs'

export function readSnapshot(body, games, maxHeight) {
  if (!games.has(body?.game) || Object.keys(body).some(k => !['game','height','quality','format','lease','requestId'].includes(k))) return
  const { height = 360, quality = 65, format = 'webp', lease, requestId } = body
  if (![360,480,720,1080].includes(height) || height > maxHeight ||
      !Number.isInteger(quality) || quality < 20 || quality > 95 ||
      !['webp','jpeg'].includes(format) || !/^[a-f0-9-]{36}$/.test(requestId)) return
  return { game: games.get(body.game), snapshot: { height, quality, format }, requestId, lease }
}

// One capture at a time, no frame queue. Do not compare against "last sent".
// The client may have lost that response or discarded the frame.
export function captureLatest(capture, format, now = Date.now) {
  let inFlight, last, at = -Infinity, pending
  return async (known, options) => {
    const profile = options ? [options.height, options.quality].join(':') : ''
    // Never queue competing requests or serve the previous quality after a switch.
    if (inFlight && profile !== pending) return null
    if (!inFlight && (options || now() - at >= 160)) {
      pending = profile
      // Coalesce one scheduled read, including refreshes just after input.
      // The receiver requests 10 FPS for one-shots, so these wait at most
      // 100 ms for the next slot and do not reuse a pre-input image.
      const wait = options ? 1000 / options.fps - (now() - at) : 0
      inFlight = (async () => {
        if (wait > 0) await delay(wait)
        at = now()
        const bytes = await capture(options)
        const hash = createHash('sha256').update(bytes).digest('base64url')
        last = { hash, bytes, format, profile, captureMs: Math.max(0, Math.round(now() - at)) }
      })().finally(() => { inFlight = undefined })
    }
    await inFlight
    return !last || last.profile !== profile || known === last.hash ? null : last
  }
}

export async function launchSnapshot({ executablePath, sandbox, game, snapshot, signal, end, connected, onControl, onFrame }) {
  const browser = await launchChromium({
    executablePath, chromiumSandbox: sandbox, timeout: 12000, args: ['--disable-audio-output'],
    env: { HOME: process.env.HOME, PATH: process.env.PATH, LANG: 'en_US.UTF-8',
      ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP } : {}) }
  }, signal)
  let input
  const close = () => Promise.allSettled([input?.close(), browser.close()])
  try {
    signal.throwIfAborted()
    signal.addEventListener('abort', close, { once: true })
    browser.once('disconnected', end)
    const { height, quality, format } = snapshot
    const context = await browser.newContext({ viewport: { height, width: Math.round(height * 16 / 9) },
      hasTouch: true, serviceWorkers: 'block', permissions: [], acceptDownloads: false })
    await context.route('**/*', route => route.abort())
    const page = await context.newPage()
    context.on('page', popup => popup.close().catch(() => {}))
    page.on('crash', end)
    page.on('close', end)
    await loadGame(page, game, 10)
    const cdp = await context.newCDPSession(page)
    const capture = async options => {
      let clip
      if (options && options.height !== height) {
        const { cssVisualViewport: view } = await cdp.send('Page.getLayoutMetrics')
        clip = { ...page.viewportSize(), x: view.pageX, y: view.pageY, scale: options.height / height }
      }
      const { data } = await cdp.send('Page.captureScreenshot', {
        format, quality: options?.quality ?? quality, optimizeForSpeed: true, captureBeyondViewport: false,
        ...(clip && { clip })
      })
      return Buffer.from(data, 'base64')
    }
    onFrame(captureLatest(capture, format))
    input = gameInput(page)
    onControl(browserControls(page, input), { inputLeaseMs })
    connected()
  } catch (error) {
    await close()
    throw error
  }
}
