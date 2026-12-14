import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { launchTab } from '../browser.mjs'
import { sessions } from '../sessions.mjs'
import { hostState } from '../state.mjs'

const executablePath = process.env.WUT_CHROMIUM || '/usr/bin/chromium'
const origin = 'https://health.example.test'
async function fixture(page) {
  await page.route(origin + '/**', route => route.fulfill({ contentType: 'text/html',
    body: '<!doctype html><title>Healthy renderer</title><input>' }))
}

test('renderer health probes survive explicit and page-initiated navigation', { timeout: 45000 }, async t => {
  const profile = await mkdtemp(join(tmpdir(), 'wut-health-'))
  const state = { url: origin + '/start', height: 360, fps: 1, seq: 7,
    profileId: randomUUID(), session: randomBytes(32).toString('hex') }
  const identity = { profileId: state.profileId, session: state.session }
  let tab, page, faults = 0
  t.after(async () => {
    try { await tab?.close() }
    finally { await rm(profile, { recursive: true, force: true, maxRetries: 4 }) }
  })
  tab = await launchTab({ state, profile, executablePath, async save() {},
    onFault() { faults++ }, async onPage(p) { page = p; await fixture(p) } })
  await page.evaluate(() => { localStorage.retained = 'owned-fixture' })
  for (let i = 0; i < 4; i++) {
    const explicit = origin + '/explicit-' + i
    await Promise.all([tab.execute({ op: 'navigate', url: explicit }), tab.probe()])
    assert.equal(page.url(), explicit)
    const initiated = origin + '/self-' + i
    await Promise.all([
      page.evaluate(url => { location.href = url }, initiated),
      tab.probe(),
      page.waitForURL(initiated)
    ])
    // The probe must execute in a live renderer. Navigation alone is not a
    // successful health result, and no replacement profile is acceptable.
    await tab.probe()
    assert.equal(await page.evaluate(() => localStorage.retained), 'owned-fixture')
    assert.equal(state.seq, 7)
    assert.deepEqual({ profileId: state.profileId, session: state.session }, identity)
  }
  assert.equal(faults, 0)
  assert.equal(page.isClosed(), false)
})

test('the unchanged health deadline recovers a frozen renderer and a closed page', { timeout: 45000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'wut-watchdog-'))
  const pages = []
  let pool
  // Advance only the monitor schedule. Its eight-second timeout and real
  // Chromium execution remain on the wall clock, including recovery cleanup.
  t.mock.timers.enable({ apis: ['setInterval'] })
  t.after(async () => {
    try { await pool?.stop() }
    finally { await rm(directory, { recursive: true, force: true, maxRetries: 4 }) }
  })
  pool = await sessions({ directory, store: await hostState(directory), executablePath,
    async onPage(page, profileId) { pages.push({ page, profileId }); await fixture(page) } })
  const request = { session: randomBytes(32).toString('hex'), op: 'open', url: origin + '/start', height: 360, fps: 1 }
  await pool.execute(request)
  const first = pages[0]
  await first.page.evaluate(() => { localStorage.retained = 'owned-fixture' })
  const debuggerSession = await first.page.context().newCDPSession(first.page)
  await debuggerSession.send('Debugger.enable')
  await debuggerSession.send('Debugger.pause')
  const closed = first.page.waitForEvent('close')
  const started = performance.now()
  t.mock.timers.tick(10000)
  await closed
  const elapsed = performance.now() - started
  assert.ok(elapsed >= 7800 && elapsed < 12000, 'the real eight-second watchdog closes the unresponsive renderer')
  async function replacement(index) {
    const deadline = performance.now() + 15000
    while (!pages[index]) {
      assert.ok(performance.now() < deadline, 'the same profile is relaunched')
      await delay(50)
    }
    const next = pages[index]
    await next.page.waitForURL(origin + '/start')
    assert.equal(next.profileId, first.profileId)
    assert.equal(await next.page.evaluate(() => localStorage.retained), 'owned-fixture')
    assert.equal(pool.count, 1)
    return next
  }
  const second = await replacement(1)
  await second.page.close()
  await replacement(2)
  assert.equal(pages.length, 3, 'each fault restores only the affected profile once')
})
