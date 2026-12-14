import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { browserOptions, tunnel, website } from './egress.mjs'
import { startSender } from './sender.mjs'

const controls = new URL('./vendor/control.mjs', import.meta.url)
const { browserControls, orderedControl } = await import(controls.href).catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error
  return import('../../cloud/control.mjs')
})

export const heights = [144, 240, 360, 480, 720, 1080]
export const rates = [1, 5, 10, 15, 20, 24, 30, 60]
// Older clients do not advertise their CSS pane size.
function viewport(height, view) {
  if (!view) return { height, width: Math.round(height * 16 / 9) }
  const { width, height: rows } = view
  if (![width, rows].every(n => Number.isInteger(n) && n >= 64 && n <= 2048) ||
      width * rows > 2400000 || width > rows * 8 || rows > width * 8) throw Error('invalid')
  return { width, height: rows }
}
const load = { waitUntil: 'commit', timeout: 15000 }

function gameInput(page) {
  // orderedControl performs the same bounds, key and type checks as 0.1.6.
  return { async dispatch(c) {
    if (c.type === 'key') {
      await page.keyboard[c.down ? 'down' : 'up'](c.key)
    } else {
      const { width, height } = page.viewportSize()
      const x = Math.round(c.x * (width - 1)), y = Math.round(c.y * (height - 1))
      if (c.type === 'tap') await page.touchscreen.tap(x, y)
      else {
        await page.mouse.move(x, y)
        if (c.type !== 'move') await page.mouse[c.type]()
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
    browser = await chromium.launchPersistentContext(join(home, 'data'), {
      ...browserOptions(executablePath, home, proxy), viewport: viewport(144), timeout: 30000
    })
    const [page] = browser.pages()
    await page.screenshot({ type: 'jpeg', timeout: 12000 })
  } finally {
    proxy?.close()
    await browser?.close()
    await rm(home, { recursive: true, force: true, maxRetries: 3 })
  }
}

// Immediately after a navigation commit the compositor can still lack a
// surface. Retry only the read, and only for this transient capture error.
export async function captureJpeg(cdp, quality = 67, clip) {
  const capture = async () => {
    // CDP clip coordinates are document-relative even when captureBeyondViewport
    // is false. Read the compositor offset on each attempt, including retries.
    let region
    if (clip) {
      const { cssVisualViewport: { pageX, pageY } } = await cdp.send('Page.getLayoutMetrics')
      region = { ...clip, x: pageX, y: pageY }
    }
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
  let context, sender, stopped = false
  const fault = () => { if (!stopped) onFault() }
  async function close() {
    stopped = true
    proxy.close()
    await Promise.allSettled([context?.close(), sender?.close()])
  }
  try {
    // Separate process, HOME, user-data directory, site history, worker
    // registration and cache for every tab, including simultaneous opens.
    context = await chromium.launchPersistentContext(join(profile, 'data'), {
      ...browserOptions(executablePath, profile, proxy),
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
    const cdp = await context.newCDPSession(page)
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny' })
    for (const name of ['clipboard-read', 'clipboard-write', 'microphone', 'camera', 'geolocation']) {
      await cdp.send('Browser.setPermission', { permission: { name }, setting: 'denied' })
    }
    await context.route('**/*', route => {
      if (!website(route.request().url())) return route.abort()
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
    const input = browserControls(page, gameInput(page))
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
    async function snapshot(capture) {
      // Scale only the encoded image. Keep the game viewport and pointer coordinates stable.
      if (capture && (!heights.includes(capture.height) || !Number.isInteger(capture.jpeg) ||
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
      const { data } = await captureJpeg(cdp, quality, clip)
      const frame = { data, height, quality, hash: createHash('sha256').update(data).digest('base64url') }
      // A navigation or resize can finish while a screenshot is encoding.
      if (generation === version) { lastFrame = frame; frameAt = at }
      return frame
    }
    const info = async () => ({
      autoFit: true, url: website(page.url()) || state.url, title: (await page.title()).slice(0, 160), seq: state.seq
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
          const frame = await snapshot(task.capture)
          return { ...await info(), hash: frame.hash, data: frame.hash === task.known ? null : frame.data }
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
          await page.goto(url, load)
          break
        }
        case 'back': await page.goBack(load); break
        case 'forward': await page.goForward(load); break
        case 'reload': await page.reload(load); break
        case 'quality': {
          if (!heights.includes(task.height) || !rates.includes(task.fps)) throw new Error('invalid')
          const next = viewport(task.height, task.view ?? state.view)
          const current = page.viewportSize()
          if (current.width !== next.width || current.height !== next.height) await page.setViewportSize(next)
          if (task.view) state.view = next
          state.fps = task.fps
          state.height = task.height
          if (sender && state.fps === 1) { await sender.close(); sender = undefined }
          if (sender) await sender.quality(state)
          await save()
          break
        }
        case 'rtc': {
          if (!turn || state.fps === 1 || task.offer?.type !== 'offer' || typeof task.offer.sdp !== 'string' ||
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
    return { close, execute, probe: () => page.evaluate(() => true) }
  } catch (error) { await close(); throw error }
}
