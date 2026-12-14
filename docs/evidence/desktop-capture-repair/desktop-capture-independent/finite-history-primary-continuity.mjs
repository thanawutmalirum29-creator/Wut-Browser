import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

const repo = resolve(process.env.WUT_CAPTURE_REPO || '/workspace/scratch/7b31a3e72acd/Wut-Browser-desktop-capture-lifetime')
const output = resolve(process.env.WUT_CAPTURE_EVIDENCE || '/workspace/scratch/7b31a3e72acd/evidence/desktop-capture-independent')
const { chromium } = await import(pathToFileURL(join(repo, 'desktop/node_modules/playwright-core/index.mjs')))
const { sessions } = await import(pathToFileURL(join(repo, 'desktop/host/sessions.mjs')))
const { hostState } = await import(pathToFileURL(join(repo, 'desktop/host/state.mjs')))
const origin = 'https://capture-review.example.test'
const sources = ['desktop/host/browser.mjs', 'desktop/host/capture-lifetime.mjs', 'desktop/host/sessions.mjs', 'desktop/host/egress.mjs']
async function hashes() {
  return Object.fromEntries(await Promise.all(sources.map(async path => [path, createHash('sha256').update(await readFile(join(repo, path))).digest('hex')])) )
}
function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
async function bounded(promise, ms, message) {
  let timer
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Error(message)), ms) })]) }
  finally { clearTimeout(timer) }
}
const body = `<!doctype html><meta name="viewport" content="width=device-width"><title>Owned capture review</title>
<style>html,body{margin:0;width:100%;height:100%;touch-action:none}body{background:#146a91}input{position:absolute;top:8px;left:8px}</style>
<input autofocus><script>
window.fixtureReady=true;
const add=(kind,e)=>{const key='owned-'+kind;localStorage[key]=Number(localStorage[key]||0)+1;localStorage['owned-last-trusted']=String(e.isTrusted)};
document.addEventListener('keydown',e=>add('key',e));
document.addEventListener('touchstart',e=>add('touchstart',e),{passive:true});
document.addEventListener('touchend',e=>add('touchend',e),{passive:true});
let tick=0;function paint(){document.body.style.backgroundColor='rgb('+(20+(tick++%100))+',106,145)';requestAnimationFrame(paint)}requestAnimationFrame(paint);
</script>`

test('finite history interruptions retain the original page, primary input/touch CDP and screencast', { timeout: 60000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'wut-independent-capture-'))
  const before = await hashes(), started = performance.now()
  const receipt = { schema: 1, status: 'running', scope: 'Actual sandboxed Chromium Host with owned routed HTTPS fixture; raw primary screencast continuity, not WebRTC/WAN qualification.',
    sources: before, events: [], captures: [], primary: {}, pageLaunches: 0 }
  const record = (phase, details = {}) => receipt.events.push({ ms: Math.round(performance.now() - started), phase, ...details })
  const launch = chromium.launchPersistentContext.bind(chromium)
  const pages = [], connections = [], livePrivate = new Set()
  let pool, primary, captureStarted, captureReplyHold, sequence = 0, streamFrames = 0, peakPrivate = 0
  chromium.launchPersistentContext = async (...args) => {
    assert.equal(args[1].chromiumSandbox, true, 'production sandbox remains enabled')
    const context = await launch(...args)
    const attach = context.newCDPSession.bind(context)
    context.newCDPSession = async (...targets) => {
      const connection = await attach(...targets), ordinal = connections.length
      connections.push(connection)
      if (!primary) primary = connection
      else { livePrivate.add(ordinal); peakPrivate = Math.max(peakPrivate, livePrivate.size) }
      connection.once('close', () => livePrivate.delete(ordinal))
      const send = connection.send.bind(connection), detach = connection.detach.bind(connection)
      connection.send = (method, ...params) => {
        if (['Page.captureScreenshot', 'Input.dispatchTouchEvent', 'Page.startScreencast'].includes(method)) record('cdp-send', { ordinal, method })
        const pending = send(method, ...params)
        if (method === 'Page.captureScreenshot' && captureStarted) {
          const entered = captureStarted; captureStarted = undefined; entered.resolve({ ordinal })
        }
        const hold = method === 'Page.captureScreenshot' ? captureReplyHold : null
        if (hold) { captureReplyHold = undefined; return pending.then(async value => { await hold.promise; return value }) }
        return pending
      }
      connection.detach = async () => {
        record('cdp-detach', { ordinal })
        const value = await detach()
        livePrivate.delete(ordinal)
        return value
      }
      return connection
    }
    return context
  }
  try {
    pool = await sessions({ directory, store: await hostState(directory), executablePath: process.env.WUT_CHROMIUM,
      async onPage(page, profileId) {
        pages.push({ page, profileId }); receipt.pageLaunches++
        page.on('close', () => record('page-close', { ordinal: pages.length - 1 }))
        page.on('crash', () => record('page-crash'))
        await page.route(origin + '/**', route => route.fulfill({ contentType: 'text/html', body }))
      } })
    const session = randomBytes(32).toString('hex')
    const send = task => pool.execute({ session, ...task })
    await send({ op: 'open', url: origin + '/', height: 360, fps: 1 })
    const original = pages[0], page = original.page
    await page.waitForFunction(() => window.fixtureReady)
    await page.evaluate(() => { localStorage['owned-profile-sentinel'] = 'retained-capture-fixture' })
    receipt.browser = page.context().browser()?.version() || 'persistent context'
    primary.on('Page.screencastFrame', ({ sessionId }) => {
      streamFrames++
      primary.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
    })
    await primary.send('Page.startScreencast', { format: 'jpeg', quality: 35, everyNthFrame: 1 })
    const control = commands => send({ op: 'control', seq: ++sequence, commands })
    const key = [{ op: 'game', type: 'key', key: 'KeyQ', down: true }, { op: 'game', type: 'key', key: 'KeyQ', down: false }]
    for (let round = 0; round < 2; round++) {
      for (const action of [{ op: 'navigate', url: origin + '/next-' + round }, { op: 'back' }, { op: 'forward' }, { op: 'reload' }]) {
        const acknowledgement = await control(key)
        assert.ok(acknowledgement.results.every(r => r.ok), 'input is acknowledged before the next read')
        const entered = deferred(); captureStarted = entered
        const reading = send({ op: 'frame', capture: { height: 1080, jpeg: 90, fps: 10 } }).then(
          value => ({ status: 'captured', data: !!value.data }), error => ({ status: 'rejected', error: error.message }))
        await bounded(entered.promise, 5000, 'actual screenshot was not dispatched')
        const at = performance.now()
        await send(action)
        await page.waitForFunction(() => window.fixtureReady)
        const frame = await bounded(reading, 5000, 'interrupted capture retained its surface lifetime')
        assert.ok(frame.status === 'captured' || frame.error === 'recovering', 'only a usable frame or typed recovering is expected')
        receipt.captures.push({ operation: action.op, elapsed: Math.round(performance.now() - at), ...frame })
        assert.equal(page.isClosed(), false)
        assert.equal(pages.length, 1, 'a healthy original page must not relaunch')
        assert.deepEqual(await page.evaluate(() => ({ width: innerWidth, height: innerHeight })), { width: 640, height: 360 }, 'private capture cleanup must preserve actual input viewport before a new image')
      }
    }
    assert.ok(receipt.captures.some(r => r.error === 'recovering'), 'the real navigation overlap must exercise cancellation')
    await control(key)
    const sameDocument = deferred(), heldReply = deferred()
    captureStarted = sameDocument; captureReplyHold = heldReply
    let hashSettled = false
    const hashReading = send({ op: 'frame', capture: { height: 360, jpeg: 67, fps: 10 } }).then(
      value => { hashSettled = true; return { status: 'captured', data: !!value.data } },
      error => { hashSettled = true; return { status: 'rejected', error: error.message } })
    try {
      await bounded(sameDocument.promise, 5000, 'same-document control did not dispatch a screenshot')
      const detachCount = receipt.events.filter(e => e.phase === 'cdp-detach').length, attachmentCount = connections.length
      await page.evaluate(() => { location.hash = 'owned-hash'; history.pushState({}, '', '?owned-state=1#owned-hash') })
      await page.waitForURL('**?owned-state=1#owned-hash')
      await delay(30)
      assert.equal(hashSettled, false, 'hash/history-state change must not cancel the held actual capture reply')
      assert.equal(receipt.events.filter(e => e.phase === 'cdp-detach').length, detachCount)
      assert.equal(connections.length, attachmentCount)
      receipt.sameDocument = { retainedPendingCapture: true, attachmentCount, detachCount }
    } finally { heldReply.resolve() }
    assert.deepEqual(await bounded(hashReading, 5000, 'same-document capture did not finish'), { status: 'captured', data: true })
    const streamBefore = streamFrames
    const ack = await control([{ op: 'game', type: 'touchStart', x: 0.7, y: 0.7 }, { op: 'game', type: 'touchEnd', x: 0.7, y: 0.7 }, ...key])
    assert.ok(ack.results.every(r => r.ok), 'primary touch/key input remains usable after private capture cancellation')
    const fresh = await send({ op: 'frame', capture: { height: 360, jpeg: 67, fps: 10 } })
    assert.match(fresh.data, /^\/9j\//)
    const image = await page.evaluate(async data => {
      const img = new Image(); img.src = 'data:image/jpeg;base64,' + data; await img.decode()
      return [img.naturalWidth, img.naturalHeight]
    }, fresh.data)
    assert.deepEqual(image, [640, 360])
    const until = performance.now() + 5000
    while (streamFrames <= streamBefore && performance.now() < until) await delay(25)
    assert.ok(streamFrames > streamBefore, 'the same primary screencast produces fresh frames after cancellation')
    const retained = await page.evaluate(() => ({ sentinel: localStorage['owned-profile-sentinel'], key: Number(localStorage['owned-key']),
      touchStart: Number(localStorage['owned-touchstart']), touchEnd: Number(localStorage['owned-touchend']), trusted: localStorage['owned-last-trusted'] }))
    assert.deepEqual(retained, { sentinel: 'retained-capture-fixture', key: sequence, touchStart: 1, touchEnd: 1, trusted: 'true' })
    assert.equal(receipt.events.filter(e => e.phase === 'cdp-detach' && e.ordinal === 0).length, 0, 'primary input/media CDP was never detached')
    assert.equal(receipt.events.filter(e => e.phase === 'page-crash').length, 0)
    assert.equal(pool.count, 1)
    assert.ok(connections.length > 1, 'real capture-specific sessions were exercised')
    assert.equal(peakPrivate, 1, 'retirement gates replacement so private sessions cannot accumulate')
    receipt.captureSessions = { total: connections.length - 1, peakLive: peakPrivate }
    receipt.primary = { retained, sequence, streamBefore, streamAfter: streamFrames, freshImage: image, neverDetached: true }
    receipt.status = 'passed'
  } catch (error) {
    receipt.status = 'failed'; receipt.error = { name: error.name, message: error.message, stack: error.stack }
    throw error
  } finally {
    receipt.sourcesAfter = await hashes()
    assert.deepEqual(receipt.sourcesAfter, before, 'reviewed source must remain frozen during the test')
    try { await primary?.send('Page.stopScreencast').catch(() => {}); await pool?.stop() }
    finally { chromium.launchPersistentContext = launch; await rm(directory, { recursive: true, force: true, maxRetries: 4 }) }
    receipt.elapsedMs = Math.round(performance.now() - started)
    await writeFile(join(output, 'finite-history-primary-continuity.json'), JSON.stringify(receipt, null, 2) + '\n')
  }
})
