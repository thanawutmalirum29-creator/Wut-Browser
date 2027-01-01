import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { sessions } from '../sessions.mjs'
import { hostState } from '../state.mjs'

test('a finite history transition abandons only its capture and keeps the same profile ready for fresh scaled images',
  // Two real persistent Chromium launches can consume up to 30s each on
  // hosted Windows. The 18s operation and 8s health deadlines still apply.
  { timeout: 90000 }, async t => {
    const directory = await mkdtemp(join(tmpdir(), 'wut-hist-'))
    const pages = [], profiles = []
    let pool
    t.after(async () => {
      try { await pool?.stop() }
      finally { await rm(directory, { recursive: true, force: true, maxRetries: 4 }) }
    })
    const origin = 'https://capture-history.example.test'
    pool = await sessions({ directory, store: await hostState(directory),
      executablePath: process.env.WUT_CHROMIUM || '/usr/bin/chromium',
      async onPage(page, profile) {
        pages.push(page)
        profiles.push(profile)
        await page.route(origin + '/**', route => route.fulfill({ contentType: 'text/html',
          body: '<!doctype html><title>Owned history fixture</title><input autofocus>' }))
      }
    })
    const ids = [randomBytes(32).toString('hex'), randomBytes(32).toString('hex')]
    for (const session of ids) await pool.execute({ session, op: 'open', url: origin + '/', height: 360, fps: 1 })
    const [first, sibling] = pages
    const profile = profiles[0]
    await first.evaluate(() => { localStorage.retained = 'owned-history' })
    await sibling.evaluate(() => { window.retainedSibling = 'still-running' })

    // Real navigation overlaps real CDP capture. The old implementation
    // leaves Page.captureScreenshot pending even after this finite sequence
    // ends, then closes the healthy profile at its 18 s operation deadline.
    const pending = pool.execute({ session: ids[0], op: 'frame', capture: { height: 360, jpeg: 67, fps: 1 } })
      .then(value => ({ value }), error => ({ error }))
    const began = performance.now()
    for (const task of [{ op: 'navigate', url: origin + '/next' }, { op: 'back' }, { op: 'forward' }, { op: 'reload' }]) {
      await pool.execute({ session: ids[0], ...task })
    }
    const historyMs = Math.round(performance.now() - began)
    const outcome = await pending
    assert.notEqual(outcome.error?.message, 'unresponsive', 'a navigation-stale image must not restart a healthy renderer')
    assert.ok(!outcome.error || outcome.error.message === 'recovering')
    assert.equal(first.isClosed(), false)
    assert.equal(pages.length, 2)
    assert.equal(profiles[0], profile)
    assert.equal(pool.count, 2)
    assert.equal(await first.evaluate(() => localStorage.retained), 'owned-history')
    await first.evaluate(() => { window.finalDocument = 'retained-after-history' })

    const view = { width: 901, height: 701 }
    await pool.execute({ session: ids[0], op: 'quality', view, height: 360, fps: 1 })
    const frame = await pool.execute({ session: ids[0], op: 'frame', capture: { height: 180, jpeg: 67, fps: 1 } })
    assert.ok(frame.data)
    const decoded = await first.evaluate(async data => {
      const image = new Image()
      image.src = 'data:image/jpeg;base64,' + data
      await image.decode()
      return { width: image.naturalWidth, height: image.naturalHeight }
    }, frame.data)
    assert.equal(decoded.height, 180)
    assert.ok(Math.abs(decoded.width / decoded.height - view.width / view.height) < .02)
    assert.deepEqual(await first.evaluate(() => ({ width: innerWidth, height: innerHeight })), view)
    assert.equal(await first.evaluate(() => window.finalDocument), 'retained-after-history')
    assert.equal(await sibling.evaluate(() => window.retainedSibling), 'still-running')
    assert.equal(first.isClosed(), false)
    assert.equal(pages.length, 2, 'no replacement browser or profile was launched')
    t.diagnostic(JSON.stringify({ historyMs, initialCapture: outcome.error?.message || 'completed', decoded,
      samePage: true, profileLaunches: pages.length }))
  })
