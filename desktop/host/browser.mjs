import adFilter from './ad-filter.cjs'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, firefox } from 'playwright-core'
import { browserOptions, tunnel, website } from './egress.mjs'
import { startSender } from './sender.mjs'
import { captureLifetime } from './capture-lifetime.mjs'

const controls = new URL('./vendor/control.mjs', import.meta.url)
const { browserControls, orderedControl } = await import(controls.href).catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error
  return import('../../cloud/control.mjs')
})

export const heights = [144, 240, 360, 480, 720, 1080]
export const rates = [1, 5, 10, 15, 20, 24, 30, 60]
const gameView = Object.freeze({width:360, height:800, fixed:true})
const isPreset = view => ['360x800','360x640','400x720','800x360'].includes(view?.width + 'x' + view?.height)
const isGame = url => /^https:\/\/(?:[a-z0-9-]+\.)*wolvesville\.com(?=[:/?#]|$)/i.test(url)
// Older clients do not advertise their CSS pane size.
function viewport(height, view) {
  if (!view) return { height, width: Math.round(height * 16 / 9) }
  const { width, height: rows } = view
  if (![width, rows].every(n => Number.isInteger(n) && n >= 64 && n <= 2048) ||
      width * rows > 2400000 || width > rows * 8 || rows > width * 8) throw Error('invalid')
  return { width, height: rows }
}
const load = { waitUntil: 'commit', timeout: 15000 }

// Only the RunPod launcher selects Firefox. Keep CONNECT filtering and
// separate profiles; avoid direct WebRTC, DNS prefetch and local proxy bypass.
const useFirefox = process.env.WUT_POD_BROWSER === 'firefox'
function launch(home, executablePath, proxy, options) {
  const profile = join(home, 'data')
  if (!useFirefox) return chromium.launchPersistentContext(profile, {
    ...browserOptions(executablePath, home, proxy), ...options
  })
  return firefox.launchPersistentContext(profile, {
    executablePath, headless: true, timeout: 20000,
    env: { HOME: home, LANG: 'C.UTF-8', PATH: process.env.PATH },
    proxy: { server: proxy.origin },
    firefoxUserPrefs: {
      'network.proxy.allow_hijacking_localhost': true,
      'network.dns.disablePrefetch': true,
      'network.prefetch-next': false,
      'network.http.speculative-parallel-limit': 0,
      'media.peerconnection.enabled': false,
      'permissions.default.camera': 2,
      'permissions.default.microphone': 2,
      'permissions.default.geo': 2,
      'permissions.default.desktop-notification': 2,
      'dom.events.asyncClipboard.readText': false
    },
    ...options
  })
}

function gameInput(page, cdp) {
  let timer, mouse = false, touch = false
  const keys = new Set()
  const dispatchTouch = (type, touchPoints = []) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  async function release() {
    clearTimeout(timer)
    const held = [...keys]
    keys.clear()
    const pending = held.map(key => page.keyboard.up(key))
    if (mouse) pending.push(page.mouse.up())
    if (touch) pending.push(dispatchTouch('touchCancel'))
    mouse = touch = false
    await Promise.allSettled(pending)
  }
  return { release, async dispatch(c) {
    if (c.type === 'release') { await release(); return true }
    // A lost connection cannot leave buttons down indefinitely. Long holds
    // refresh this lease independently of the frame clock.
    clearTimeout(timer)
    timer = setTimeout(release, 15000).unref()
    if (c.type === 'keep') return true
    if (c.type === 'key') {
      if (c.down) keys.add(c.key)
      else keys.delete(c.key)
      await page.keyboard[c.down ? 'down' : 'up'](c.key)
    } else {
      const { width, height } = page.viewportSize()
      const x = Math.round(c.x * (width - 1)), y = Math.round(c.y * (height - 1))
      if (c.type === 'tap') await page.touchscreen.tap(x, y)
      else if (c.type.startsWith('touch')) {
        if (!cdp) return false
        if (c.type === 'touchStart' && touch) await dispatchTouch('touchCancel')
        if (c.type !== 'touchStart' && !touch) return false
        touch = c.type === 'touchStart' || c.type === 'touchMove'
        await dispatchTouch(c.type, touch ? [{ x, y, id: 1 }] : [])
      } else {
        await page.mouse.move(x, y)
        if (c.type === 'wheel') await page.mouse.wheel(c.dx, c.dy)
        else if (c.type !== 'move') {
          if (c.type === 'up' && !mouse) return false
          mouse = c.type === 'down'
          await page.mouse[c.type]()
        }
      }
    }
    return true
  } }
}

export async function checkBrowser(directory, executablePath) {
  const home = await mkdtemp(join(directory, 'preflight-'))
  let browser, proxy
  try {
    proxy = await tunnel()
    // Probe the same persistent-context launch path as a hosted tab. Use
    // a fresh, disposable profile, never the owner's default browser data.
    browser = await launch(home, executablePath, proxy, {
      viewport: viewport(144), timeout: 30000
    })
    const [page] = browser.pages()
    await page.screenshot({ type: 'jpeg', timeout: 12000 })
  } finally {
    proxy?.close()
    await browser?.close()
    await rm(home, { recursive: true, force: true, maxRetries: 3 })
  }
}

// Scaled CDP captures temporarily change device metrics. If a rotation
// overlapped an older capture, Chromium can have restored the old layout
// while Playwright still remembers the requested size. Reapplying that same
// size through Playwright alone is a no-op. Allow for non-overlay scrollbars.
async function measureSurface(cdp, view, resized = false) {
  let metrics = resized ? null : await cdp.send('Page.getLayoutMetrics')
  const drifted = ({ cssLayoutViewport: layout }) => {
    const dw = view.width - layout.clientWidth, dh = view.height - layout.clientHeight
    return dw < 0 || dh < 0 || dw > 20 || dh > 20
  }
  // Chromium restores the override associated with the capturing CDP
  // session. Keep that session in sync even when another client resized it.
  if (!metrics || drifted(metrics)) {
    if (metrics) await cdp.send('Emulation.clearDeviceMetricsOverride')
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: view.width, height: view.height, screenWidth: view.width, screenHeight: view.height,
      deviceScaleFactor: 1, mobile: false
    })
    metrics = await cdp.send('Page.getLayoutMetrics')
    if (drifted(metrics)) throw Error('recovering')
  }
  return metrics.cssVisualViewport
}

// Immediately after a navigation commit the compositor can still lack a
// surface. Retry only the read, and only for this transient capture error.
export async function captureJpeg(cdp, quality = 67, clip, view = clip) {
  const capture = async () => {
    // CDP clip coordinates are document-relative even when captureBeyondViewport
    // is false. Read the compositor offset on each attempt, including retries.
    const visual = view && await measureSurface(cdp, view)
    const region = clip && { ...clip, x: visual.pageX, y: visual.pageY }
    return cdp.send('Page.captureScreenshot', {
      format: 'jpeg', quality, ...(region ? { clip: region } : {}), optimizeForSpeed: true, captureBeyondViewport: false
    })
  }
  try {
    const frame = await capture()
    if (frame.data) return frame
  } catch (error) {
    if (!/Unable to capture screenshot|Not attached to an active page/i.test(error.message)) throw error
  }
  await delay(100)
  const frame = await capture()
  if (!frame.data) throw new Error('recovering')
  return frame
}

export async function launchTab({ state, profile, executablePath, turn, onPage, onFault, save }) {
  await mkdir(profile, { recursive: true, mode: 0o700 })
  const proxy = await tunnel()
  let context, sender, game, captures, stopped = false
  const fault = () => { if (!stopped) onFault() }
  async function close() {
    stopped = true
    captures?.close()
    proxy.close()
    await game?.release()
    await Promise.allSettled([context?.close(), sender?.close()])
  }
  try {
    // Separate process, HOME, user-data directory, site history, worker
    // registration and cache for every tab, including simultaneous opens.
    let fixedGame = isGame(state.url) || state.view?.fixed === true
    if (fixedGame && !(state.view?.fixed && isPreset(state.view))) state.view = gameView
    context = await launch(profile, executablePath, proxy, {
      hasTouch: true, viewport: viewport(state.height, state.view), acceptDownloads: false,
      downloadsPath: join(profile, 'discard'), permissions: [], serviceWorkers: 'allow'
    })
    const [page, ...extra] = context.pages()
    await Promise.all(extra.map(p => p.close()))
    context.on('page', other => other.close().catch(() => {}))
    context.on('close', fault)
    page.on('crash', fault).on('close', fault)
    page.on('dialog', d => d.dismiss().catch(() => {}))
    page.on('filechooser', f => f.setFiles([]).catch(() => {}))
    page.on('download', d => d.cancel().catch(() => {}))
    const cdp = useFirefox ? null : await context.newCDPSession(page)
    if (cdp) {
      captures = captureLifetime(() => context.newCDPSession(page))
      // This event represents a new document, including history/BFCache and
      // page-initiated navigation. Hash/history state changes have their own
      // navigatedWithinDocument event and leave an active capture intact.
      cdp.on('Page.frameNavigated', ({ frame }) => { if (!frame.parentId) captures.invalidate() })
      await cdp.send('Page.enable')
      await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny' })
      for (const name of ['clipboard-read', 'clipboard-write', 'microphone', 'camera', 'geolocation']) {
        await cdp.send('Browser.setPermission', { permission: { name }, setting: 'denied' })
      }
    }
    let blockChallenge = false
    await context.route('**/*', route => {
      const request = route.request()
      if (!website(request.url())) return route.abort()
      if (blockChallenge && (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) &&
          new URL(request.url()).hostname.replace(/\.$/, '') === 'challenges.cloudflare.com') return route.abort('blockedbyclient')
      if (state.blockAds !== false && (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) &&
          adFilter.blockedAdHost(new URL(request.url()).hostname)) return route.abort('blockedbyclient')
      return route.continue()
    })
    // Local integration tests can serve owned HTTPS fixtures without opening
    // the proxy to private destinations or changing Chromium sandbox settings.
    await onPage?.(page, state.profileId)
    page.on('framenavigated', frame => {
      if (frame !== page.mainFrame()) return
      const url = website(frame.url())
      if (url && url !== state.url) { state.url = url; save().catch(fault) }
    })
    await page.goto(state.url, load)
    const first = state.seq
    game = gameInput(page, cdp)
    const input = browserControls(page, game)
    let reserveInput
    const control = orderedControl(state.session, async command => {
      // orderedControl calls this only after validating the complete batch.
      // Persist the sequence before the first side effect, even if a client
      // retries via the backup gateway after a power loss. Never persist text.
      if (stopped) return { ok: false }
      await reserveInput()
      if (stopped) return { ok: false }
      // All clipboard data passes explicitly through copy/insert. Never
      // generate a native clipboard or browser shortcut from a remote key.
      if (command.op === 'key' && (command.ctrl || command.alt)) return { ok: false }
      return input(command)
    })
    let lastFrame, frameAt = -Infinity, generation = 0, suspended = false
    // Only capture and viewport changes share this per-tab lock. Input,
    // navigation, JPEG transfer and metadata do not wait on the frame queue.
    let surface = Promise.resolve()
    function onSurface(operation) {
      const result = surface.then(operation)
      surface = result.then(() => {}, () => {})
      return result
    }
    async function snapshot(capture) {
      // Scale only the encoded image. Keep the game viewport and pointer coordinates stable.
      if (capture && (!Number.isInteger(capture.height) || capture.height < 64 || capture.height > 1080 || !Number.isInteger(capture.jpeg) ||
          capture.jpeg < 30 || capture.jpeg > 90)) throw new Error('invalid')
      const height = capture?.height ?? state.height
      const quality = capture?.jpeg ?? 67
      const view = page.viewportSize()
      // Scale the whole compositor surface, never the CSS layout. Bound
      // wide split panes to the same pixel budget as a full HD capture.
      const scale = Math.min(height / view.height, 2048 / view.width, Math.sqrt(2100000 / (view.width * view.height)))
      const clip = scale === 1 ? undefined : { ...view, scale }
      const version = generation
      const fps = capture?.fps ?? 1
      if (![1, 2, 5, 10].includes(fps)) throw new Error('invalid')
      if (lastFrame && performance.now() - frameAt < 1000 / fps &&
          lastFrame.height === height && lastFrame.quality === quality) return lastFrame
      const at = performance.now()
      // Firefox provides native viewport JPEGs and has no CDP capture scale.
      const { data } = useFirefox
        ? { data: (await page.screenshot({type:'jpeg', quality, timeout:12000})).toString('base64') }
        : await captures.run(async (surface, cache) => {
            // Scaled captures restore the override associated with their own
            // CDP session. Initialize that baseline and update it after Auto Fit.
            if (cache.width !== view.width || cache.height !== view.height) {
              await measureSurface(surface, view, true)
              cache.width = view.width
              cache.height = view.height
            }
            return captureJpeg(surface, quality, clip, view)
          })
      const frame = { data, height, quality, captureMs: Math.round(performance.now()-at), hash: createHash('sha256').update(data).digest('base64url') }
      // A navigation or resize can finish while a screenshot is encoding.
      if (generation === version) { lastFrame = frame; frameAt = at }
      return frame
    }
    const info = async () => ({
      blockChallenge, autoFit: true, touchScroll: !useFirefox, snapshotV2: !useFirefox, maxSnapshot:1080, url: website(page.url()) || state.url, title: (await page.title()).slice(0, 160), seq: state.seq
    })
    async function execute(task) {
      switch (task.op) {
        case 'open': return info() // idempotent, including after an outage
        case 'frame': {
          const pause = task.metadataOnly ? task.suspend : false
          if (typeof pause === 'boolean' && suspended !== pause) {
            suspended = pause
            await sender?.suspend(pause)
          }
          if (task.metadataOnly) return info()
          const queued = performance.now()
          let started
          const frame = await onSurface(() => {
            started = performance.now()
            return snapshot(task.capture)
          })
          return { ...await info(), hash: frame.hash, captureMs:frame.captureMs,
            queueMs:Math.round(started-queued), data: task.probe || frame.hash === task.known ? null : frame.data }
        }
        case 'control': {
          if (!Number.isSafeInteger(task.seq) || task.seq <= first) throw new Error('invalid')
          let write
          reserveInput = () => {
            if (!write) {
              state.seq = task.seq
              write = save().catch(error => { fault(); throw error })
            }
            return write
          }
          const result = await control({ sessionId: state.session, commands: task.commands, seq: task.seq - first })
          if (!result) throw new Error('invalid')
          generation++
          lastFrame = undefined
          return { seq: state.seq, results: result.results }
        }
        case 'navigate': {
          const url = website(task.url)
          if (!url) throw new Error('invalid')
          if (isGame(url) && !fixedGame) {
            await onSurface(async () => {
              await page.setViewportSize(viewport(state.height,gameView))
              fixedGame = true
              state.view = gameView
              lastFrame = undefined
            })
          }
          await page.goto(url, load)
          break
        }
        case 'back': await page.goBack(load); break
        case 'forward': await page.goForward(load); break
        case 'reload':
          if (typeof task.blockChallenge === 'boolean') blockChallenge = task.blockChallenge
          await page.reload(load)
          break
        case 'quality': {
          if (!heights.includes(task.height) || !rates.includes(task.fps)) throw new Error('invalid')
          const requested = viewport(task.height, task.view ?? state.view)
          const manual = task.view?.fixed === true
          if (manual && !isPreset(requested)) throw Error('invalid')
          const next = manual ? requested : fixedGame ? viewport(task.height, state.view) : isGame(state.url) ? gameView : requested
          fixedGame ||= isGame(state.url) || manual
          await onSurface(async () => {
            const current = page.viewportSize()
            const changed = current.width !== next.width || current.height !== next.height
            if (changed) await page.setViewportSize(next)
            if (cdp) await measureSurface(cdp, next, changed)
            if (fixedGame || task.view) state.view = fixedGame ? {...next, fixed:true} : next
            state.fps = task.fps
            state.height = task.height
            lastFrame = undefined
          })
          if (sender && state.fps === 1) { await sender.close(); sender = undefined }
          if (sender) await sender.quality(state)
          await save()
          break
        }
        case 'rtc': {
          if (!cdp || !turn || state.fps === 1 || task.offer?.type !== 'offer' || typeof task.offer.sdp !== 'string' ||
              task.offer.sdp.length > 65536) throw new Error('invalid')
          if (sender) await sender.close()
          sender = await startSender({ state, cdp, executablePath, profile, turn, offer: task.offer })
          if (stopped) { await sender.close(); throw new Error('gone') }
          if (suspended) await sender.suspend(true)
          return { answer: sender.answer }
        }
        default: throw new Error('invalid')
      }
      generation++
      lastFrame = undefined
      return info()
    }
    if (stopped) throw new Error('gone')
    return { close, execute, async probe() {
      // A normal navigation destroys the previous execution context. Require
      // a live renderer after that transition instead of restarting its profile.
      // Playwright retries context replacement within the existing watchdog
      // deadline; a hung renderer or a closed/crashed page still rejects.
      const alive = await page.waitForFunction(() => true, undefined, { timeout: 8000 })
      await alive.dispose()
    } }
  } catch (error) { await close(); throw error }
}
