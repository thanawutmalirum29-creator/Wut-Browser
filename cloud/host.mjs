import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { browserControls } from './control.mjs'
import { gpuActive } from './runtime.mjs'
import { chromium, errors } from 'playwright-core'

// Both capture paths use a fresh, non-persistent store. Callers install narrowly
// scoped page routes. The context also covers any unapproved popup's first request.
export async function createSessionContext(browser, viewport) {
  const context = await browser.newContext({
    viewport, hasTouch: true, serviceWorkers: 'block', permissions: [], acceptDownloads: false
  })
  try {
    await context.route('**/*', route => route.abort())
    return context
  } catch (error) {
    await context.close().catch(() => {})
    throw error
  }
}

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
export async function usage(cdp, sampleGPU = false) {
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
  const kb = await Promise.all(processInfo.map(async ({ id }) => {
    const data = await readFile('/proc/' + id + '/smaps_rollup', 'utf8').catch(() => '')
    return Number(/^Pss:\s+(\d+)/m.exec(data)?.[1])
  }))
  return {
    ...(sampleGPU ? { gpuActive: await gpuActive(processInfo.map(p => p.id)) } : {}),
    pssMiB: kb.length && kb.every(Number.isFinite) ? Math.round(kb.reduce((a, b) => a + b) / 1024) : null,
    cpuSeconds: processInfo.reduce((sum, p) => sum + p.cpuTime, 0)
  }
}

const valid = n => Number.isFinite(n) && n >= 0 && n <= 1
const keys = /^(?:Arrow(?:Left|Up|Down|Right)|Key[A-Z]|Digit[0-9]|Space|Enter|Escape|ShiftLeft|Backspace)$/
const validInput = msg => Number.isSafeInteger(msg?.id) && msg.id > 0 && (
  (['down', 'move', 'up', 'tap'].includes(msg.type) && valid(msg.x) && valid(msg.y)) ||
  (msg.type === 'key' && typeof msg.key === 'string' && keys.test(msg.key) && typeof msg.down === 'boolean'))
export async function dispatchInput(page, msg) {
  if (!validInput(msg)) return false
  const { width, height } = page.viewportSize?.() ?? { width: 1280, height: 720 }
  if (['down', 'move', 'up'].includes(msg.type) && valid(msg.x) && valid(msg.y)) {
    await page.mouse.move(Math.round(msg.x * (width - 1)), Math.round(msg.y * (height - 1)))
    if (msg.type !== 'move') await page.mouse[msg.type]()
    return true
  }
  if (msg.type === 'tap' && valid(msg.x) && valid(msg.y)) {
    await page.touchscreen.tap(Math.round(msg.x * (width - 1)), Math.round(msg.y * (height - 1)))
    return true
  }
  if (msg.type === 'key' && typeof msg.key === 'string' && keys.test(msg.key) && typeof msg.down === 'boolean') {
    if (msg.down) await page.keyboard.down(msg.key)
    else await page.keyboard.up(msg.key)
    return true
  }
  return false
}

export const inputLeaseMs = 15000

// Frames keep the session alive, not its held input. Serialize native input and
// lease cleanup so a delayed down cannot land after its corresponding release.
export function gameInput(page) {
  const held = new Set()
  let dragging = false, stopped = false, timer, generation = 0, deadline = 0
  let tail = Promise.resolve()
  const enqueue = operation => {
    const pending = tail.then(operation)
    tail = pending.catch(() => {})
    return pending
  }
  function clearLease() {
    clearTimeout(timer)
    timer = undefined
    deadline = 0
    generation++
  }
  async function releaseHeld() {
    clearLease()
    const pointer = dragging, keys = [...held]
    dragging = false
    held.clear()
    let failed = false
    if (pointer) try { await page.mouse.up() } catch { failed = true }
    for (const key of keys) try { await page.keyboard.up(key) } catch { failed = true }
    if (failed) {
      // Preserve the publisher's release rejection, and do not keep a live
      // Snapshot page with an unknown held-input state after cleanup failed.
      stopped = true
      void page.close().catch(() => {})
      throw new Error('input-release')
    }
    return true
  }
  function renew() {
    clearLease()
    if (stopped || (!dragging && !held.size)) return
    deadline = performance.now() + inputLeaseMs
    const expected = generation
    const expire = () => {
      timer = undefined
      void enqueue(async () => {
        if (stopped || generation !== expected) return
        // A timer may fire early. Only this unchanged lease can reschedule it.
        const remaining = deadline - performance.now()
        if (remaining > 0) { timer = setTimeout(expire, remaining).unref(); return }
        await releaseHeld()
      }).catch(() => {})
    }
    timer = setTimeout(expire, inputLeaseMs).unref()
  }
  return {
    dispatch(message) {
      const msg = { ...message }
      if (stopped || (!validInput(msg) && !(Number.isSafeInteger(msg.id) && msg.id > 0 &&
          ['keep', 'release'].includes(msg.type)))) return Promise.resolve(false)
      return enqueue(async () => {
        if (stopped) return false
        if (msg.type === 'release') return releaseHeld()
        if (msg.type === 'keep') { renew(); return true }
        // Late keyup/pointerup after expiry acknowledges the original command
        // without sending a second native release or recreating the hold.
        if ((msg.type === 'key' && !msg.down && !held.has(msg.key)) || (msg.type === 'up' && !dragging)) {
          renew()
          return true
        }
        // Own a down before awaiting the browser: a rejected/late native reply
        // can have an unknown outcome and still needs the bounded cleanup.
        if (msg.type === 'key' && msg.down) held.add(msg.key)
        if (msg.type === 'down') dragging = true
        renew()
        if (!await dispatchInput(page, msg)) return false
        if (msg.type === 'key' && !msg.down) held.delete(msg.key)
        if (msg.type === 'up') dragging = false
        if (!dragging && !held.size) clearLease()
        return true
      })
    },
    release() { return enqueue(releaseHeld) },
    close() {
      stopped = true
      clearLease()
      return enqueue(releaseHeld)
    }
  }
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

export async function loadGame(page, game, audio, maxFps) {
  if (!game.url) {
    await page.route('**/*', serveOrbit)
    await page.goto(origin + '/')
    await page.evaluate(({ audio, maxFps }) => window.startOrbit(audio, maxFps), { audio, maxFps })
    return
  }
  // The operator may opt in specific HTTPS asset origins. Navigation stays pinned.
  const allowed = new URL(game.url)
  allowed.hash = ''
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    url.hash = ''
    // Avoid downloading standalone audio assets in video-only sessions.
    if (!audio && /\.(?:aac|flac|m4a|mp3|oga|ogg|opus|wav)$/i.test(url.pathname)) return route.abort()
    if (request.isNavigationRequest() ? url.href !== allowed.href :
        url.origin !== allowed.origin && !game.assets?.includes(url.origin)) {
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
    if (ws.protocol === 'wss:' && (ws.host === allowed.host || game.sockets?.includes('https://' + ws.host))) socket.connectToServer()
    else socket.close()
  })
  const response = await page.goto(game.url, { waitUntil: 'domcontentloaded', timeout: 15_000 })
  if (!response?.ok()) throw new Error(response?.status() === 403 ? 'game-denied' : 'game-unavailable')
}

// Retry only the browser process, before there is a game or a peer to duplicate.
// Both attempts share the original reservation, abort signal and handshake deadline.
export async function launchChromium(options, signal, browserType = chromium) {
  signal.throwIfAborted()
  try {
    return await browserType.launch(options)
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error
    signal.throwIfAborted()
    console.warn('Cloud Play Chromium startup timed out. Retrying once.')
    await delay(250, undefined, { signal })
    signal.throwIfAborted()
    return browserType.launch(options)
  }
}

export async function launchGame({
  executablePath, sandbox, game, audio = false, offer, rtc, signal, connected, end, onResume, onMetrics, onControl,
  maxHeight = 720, maxFps = 30
}) {
  const marker = 'WutCapture-' + randomUUID()
  const options = {
    executablePath, chromiumSandbox: sandbox, timeout: 12_000,
    ignoreDefaultArgs: audio ? ['--mute-audio'] : [],
    args: [audio ? '--autoplay-policy=no-user-gesture-required' : '--disable-audio-output',
      '--auto-select-tab-capture-source-by-title=' + marker, ...(game.url ? [] : ['--disable-gpu'])],
    env: { HOME: process.env.HOME, PATH: process.env.PATH, LANG: 'en_US.UTF-8' }
  }
  let stage = 'Chromium launch'
  let browser
  let input
  let grace
  let timer
  const close = () => {
    clearTimeout(grace)
    clearTimeout(timer)
    return Promise.allSettled([input?.close(), browser?.close()])
  }
  try {
    browser = await launchChromium(options, signal)
    signal.throwIfAborted()
    signal.addEventListener('abort', close, { once: true })
    stage = 'tab setup'
    browser.once('disconnected', end)
    const viewport = { width: maxHeight * 16 / 9, height: maxHeight }
    const context = await createSessionContext(browser, viewport)
    const page = await context.newPage()
    const publisher = await context.newPage()
    context.on('page', popup => popup.close().catch(() => {}))
    for (const tab of [page, publisher]) {
      tab.on('crash', end)
      tab.on('close', end)
    }
    // Use a host timer. Chromium may throttle timers in the background sender tab.
    await publisher.exposeFunction('suspended', () => {
      if (!signal.aborted) grace ??= setTimeout(end, 60_000)
    })
    await publisher.exposeFunction('connected', () => {
      clearTimeout(grace)
      grace = undefined
      connected()
    })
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
    input = gameInput(page)
    onControl?.(browserControls(page, input), { inputLeaseMs })
    await publisher.exposeFunction('dispatchInput', input.dispatch)
    await publisher.exposeFunction('releaseInput', input.release)
    await publisher.goto('https://sender.wut.invalid/')
    await publisher.bringToFront()
    stage = 'tab capture'
    await publisher.evaluate(args => window.captureTab(args), { ...viewport, maxFps, audio })
    stage = 'game load'
    await loadGame(page, game, audio, maxFps)
    await page.bringToFront()
    stage = 'WebRTC negotiation'
    const publish = args => publisher.evaluate(data => window.publish(data), args)
    const answer = await publish({ rtc, offer })
    onResume?.(publish)
    stage = 'metrics setup'
    const cdp = await browser.newBrowserCDPSession()
    let previous
    let previousDraws
    async function report() {
      try {
        const metrics = await usage(cdp, process.env.WUT_GPU_TELEMETRY === '1')
        const stream = await publisher.evaluate(() => window.encoderStats()).catch(() => null)
        if (stream) {
          if (!game.url) {
            const draws = await page.evaluate(() => window.orbitDraws)
            const at = performance.now()
            stream.gameFps = previousDraws ? Math.round((draws - previousDraws.draws) * 1000 / (at - previousDraws.at)) : null
            previousDraws = { draws, at }
          }
          metrics.stream = { ...stream, gpuActive: metrics.gpuActive ?? null, renderHeight: viewport.height, measuredAt: Date.now() }
          onMetrics?.(metrics.stream)
        }
        const now = performance.now()
        const delta = metrics.cpuSeconds - previous?.cpuSeconds
        // 100% represents one CPU core. A process leaving the tree can lower
        // the total, so skip samples when that would give a negative result.
        metrics.cpuPercent = delta >= 0 && now > previous.time
          ? Math.round(delta * 100_000 / (now - previous.time)) : null
        previous = { time: now, cpuSeconds: metrics.cpuSeconds }
        await publisher.evaluate(value => window.reportUsage(value), metrics)
      } catch { /* Metrics can be unavailable during shutdown. */ }
      if (!signal.aborted) timer = setTimeout(report, 2000)
    }
    if (!signal.aborted) timer = setTimeout(report, 2000)
    return answer
  } catch (error) {
    // Playwright exceptions can contain URLs or signaling data. Only log fixed labels.
    if (!signal.aborted) {
      const reason = error instanceof errors.TimeoutError ? 'timed out' : 'failed'
      console.warn('Cloud Play ' + stage + ' ' + reason)
    }
    await close()
    throw error
  }
}
