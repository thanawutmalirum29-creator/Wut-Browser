import { createHash } from 'node:crypto'
import { gameInput, inputLeaseMs, launchChromium, loadGame } from './host.mjs'
import { browserControls } from './control.mjs'

export function readSnapshot(body, games, maxHeight) {
  if (!games.has(body?.game) || Object.keys(body).some(k => !['game','height','quality','format','lease','requestId'].includes(k))) return
  const { height = 360, quality = 65, format = 'webp', lease, requestId } = body
  if (![360,480,720,1080].includes(height) || height > maxHeight ||
      !Number.isInteger(quality) || quality < 20 || quality > 95 ||
      !['webp','jpeg'].includes(format) || !/^[a-f0-9-]{36}$/.test(requestId)) return
  return { game: games.get(body.game), snapshot: { height, quality, format }, requestId, audio: false, lease }
}

// One capture at a time, no frame queue. Do not compare against "last sent".
// The client may have lost that response or discarded the frame.
export function captureLatest(capture, format, now = Date.now) {
  let inFlight, last, at = -Infinity
  return async known => {
    if (!inFlight && now() - at >= 160) {
      at = now()
      inFlight = capture().then(bytes => {
        const hash = createHash('sha256').update(bytes).digest('base64url')
        last = { hash, bytes, format }
      }).finally(() => { inFlight = undefined })
    }
    await inFlight
    return !last || known === last.hash ? null : last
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
    await loadGame(page, game, false, 10)
    const cdp = await context.newCDPSession(page)
    const capture = async () => {
      const { data } = await cdp.send('Page.captureScreenshot', { format, quality, optimizeForSpeed: true })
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
