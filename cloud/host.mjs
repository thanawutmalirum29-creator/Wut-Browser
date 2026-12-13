import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const origin = 'https://orbit.wut.invalid'
// The built-in sample uses these exact local files and no upstream HTTP.
const files = new Map([
  ['/orbit.js', [new URL('orbit.js', import.meta.url), 'application/javascript']],
  ['/orbit-worker.js', [new URL('../web/public/runtime/orbit-worker.js', import.meta.url), 'application/javascript']],
  ['/orbit-core.wasm', [new URL('../web/public/runtime/orbit-core.wasm', import.meta.url), 'application/wasm']]
])
const policy = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; worker-src 'self'; connect-src 'self'"

// One fresh Chromium process tree per reservation. Sum proportional memory
// across its processes on Linux, including the renderer, GPU and audio helpers.
export async function usage(cdp) {
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
  const kb = await Promise.all(processInfo.map(async ({ id }) => {
    const data = await readFile('/proc/' + id + '/smaps_rollup', 'utf8').catch(() => '')
    return Number(/^Pss:\s+(\d+)/m.exec(data)?.[1])
  }))
  return {
    pssMiB: kb.length && kb.every(Number.isFinite) ? Math.round(kb.reduce((a, b) => a + b) / 1024) : null,
    cpuSeconds: processInfo.reduce((sum, p) => sum + p.cpuTime, 0)
  }
}

const valid = n => Number.isFinite(n) && n >= 0 && n <= 1
const keys = /^(?:Arrow(?:Left|Up|Down|Right)|Key[A-Z]|Digit[0-9]|Space|Enter|Escape|ShiftLeft|Backspace)$/
export async function dispatchInput(page, msg) {
  if (!Number.isSafeInteger(msg?.id) || msg.id < 1) return false
  if (['down', 'move', 'up'].includes(msg.type) && valid(msg.x) && valid(msg.y)) {
    await page.mouse.move(Math.round(msg.x * 1279), Math.round(msg.y * 719))
    if (msg.type !== 'move') await page.mouse[msg.type]()
    return true
  }
  if (msg.type === 'tap' && valid(msg.x) && valid(msg.y)) {
    await page.touchscreen.tap(Math.round(msg.x * 1279), Math.round(msg.y * 719))
    return true
  }
  if (msg.type === 'key' && typeof msg.key === 'string' && keys.test(msg.key) && typeof msg.down === 'boolean') {
    if (msg.down) await page.keyboard.down(msg.key)
    else await page.keyboard.up(msg.key)
    return true
  }
  return false
}

async function serveOrbit(route) {
  const url = route.request().url()
  const headers = { 'content-security-policy': policy }
  if (url === origin + '/') return route.fulfill({
    contentType: 'text/html', headers,
    body: '<!doctype html><style>body{margin:0;overflow:hidden}</style>' +
      '<canvas width="1280" height="720"></canvas><script src="/orbit.js"></script>'
  })
  const file = files.get(url.slice(origin.length))
  if (!url.startsWith(origin + '/') || !file) return route.abort()
  return route.fulfill({ path: fileURLToPath(file[0]), contentType: file[1], headers })
}

async function loadGame(page, game, audio) {
  if (!game.url) {
    await page.route('**/*', serveOrbit)
    await page.goto(origin + '/')
    await page.evaluate(enabled => window.startOrbit(enabled), audio)
    return
  }
  // Only the deployment owner supplies URLs. Games must be self-contained on
  // one origin. Reject top-level redirects, popups and cross-origin resources.
  const allowed = new URL(game.url)
  allowed.hash = ''
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    url.hash = ''
    // Avoid downloading standalone audio assets in video-only sessions.
    if (!audio && /\.(?:aac|flac|m4a|mp3|oga|ogg|opus|wav)$/i.test(url.pathname)) return route.abort()
    if (url.origin !== allowed.origin || (request.isNavigationRequest() && url.href !== allowed.href)) {
      return route.abort()
    }
    try {
      const response = await route.fetch({ maxRedirects: 0, timeout: 12_000 })
      if (response.status() >= 300 && response.status() < 400) return route.abort()
      await route.fulfill({ response })
    } catch { await route.abort().catch(() => {}) }
  })
  await page.routeWebSocket('**/*', socket => {
    const ws = new URL(socket.url())
    if (ws.protocol === 'wss:' && ws.host === allowed.host) socket.connectToServer()
    else socket.close()
  })
  const response = await page.goto(game.url, { waitUntil: 'domcontentloaded', timeout: 15_000 })
  if (!response?.ok()) throw new Error('Configured game failed to load')
}

export async function launchGame({ executablePath, sandbox, game, audio = false, offer, rtc, signal, connected, end }) {
  const marker = 'WutCapture-' + randomUUID()
  const browser = await chromium.launch({
    executablePath, chromiumSandbox: sandbox, timeout: 12_000,
    ignoreDefaultArgs: audio ? ['--mute-audio'] : [],
    args: [audio ? '--autoplay-policy=no-user-gesture-required' : '--disable-audio-output',
      '--auto-select-tab-capture-source-by-title=' + marker, ...(game.url ? [] : ['--disable-gpu'])],
    env: { HOME: process.env.HOME, PATH: process.env.PATH, LANG: 'en_US.UTF-8' }
  })
  const close = () => browser.close().catch(() => {})
  if (signal.aborted) {
    await close()
    throw new Error('cancelled')
  }
  signal.addEventListener('abort', close, { once: true })
  try {
    browser.once('disconnected', end)
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 }, hasTouch: true,
      serviceWorkers: 'block', permissions: [], acceptDownloads: false
    })
    // Page routes override this default-deny rule. New windows have no routes.
    await context.route('**/*', route => route.abort())
    const page = await context.newPage()
    const publisher = await context.newPage()
    context.on('page', popup => popup.close().catch(() => {}))
    for (const tab of [page, publisher]) {
      tab.on('crash', end)
      tab.on('close', end)
    }
    await publisher.exposeFunction('connected', connected)
    await publisher.exposeFunction('endSession', end)
    await page.route('https://capture.wut.invalid/', route => route.fulfill({
      contentType: 'text/html', body: '<title>' + marker + '</title>'
    }), { times: 1 })
    await page.goto('https://capture.wut.invalid/')
    await publisher.route('https://sender.wut.invalid/', route => route.fulfill({
      contentType: 'text/html', body: '<title>Wut sender</title><script src="/publisher.js"></script>'
    }))
    await publisher.route('https://sender.wut.invalid/publisher.js', route => route.fulfill({
      path: fileURLToPath(new URL('publisher.js', import.meta.url)), contentType: 'application/javascript'
    }))
    await publisher.exposeFunction('dispatchInput', msg => dispatchInput(page, msg))
    await publisher.goto('https://sender.wut.invalid/')
    await publisher.bringToFront()
    await publisher.evaluate(enabled => window.captureTab(enabled), audio)
    await loadGame(page, game, audio)
    await page.bringToFront()
    const answer = await publisher.evaluate(args => window.publish(args), { rtc, offer })
    const cdp = await browser.newBrowserCDPSession()
    const timer = setInterval(async () => {
      try {
        const metrics = await usage(cdp)
        await publisher.evaluate(value => window.reportUsage(value), metrics)
      } catch { /* Metrics can be unavailable during shutdown. */ }
    }, 2000)
    signal.addEventListener('abort', () => clearInterval(timer), { once: true })
    return answer
  } catch (error) {
    await close()
    throw error
  }
}
