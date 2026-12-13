import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { chromium } from 'playwright-core'
import { config, createHost } from '../server.mjs'
import { channel } from '../updates.mjs'

test('Cloud Manager refreshes data, keeps secrets in memory and dispatches via the existing player', async t => {
  const key = randomBytes(32).toString('base64url')
  const opt = config({ WUT_CHROMIUM: process.env.WUT_CHROMIUM, WUT_KEYS: key, WUT_SESSION_LIMIT: '2' })
  let update = { schema: 1, revision: 1, providers: ['Demo compute'], mode: 'battery', notice: 'First' }
  opt.settings = channel(opt.games, 'fixture', async () => JSON.stringify(update))
  opt.measure = async () => ({ cores: 4, freeMiB: 1400, totalMiB: 4096, gpus: [], installed: true, measuredAt: Date.now() })
  const host = createHost(opt, async () => { throw new Error('No real game') })
  t.after(host.shutdown)
  host.server.listen(0, '127.0.0.1')
  await once(host.server, 'listening')
  const browser = await chromium.launch({ executablePath: opt.executablePath,
    chromiumSandbox: process.env.WUT_TEST_NO_SANDBOX !== '1' })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 320, height: 660 }, locale: 'th-TH' })
  page.setDefaultTimeout(7000)
  const origin = 'http://127.0.0.1:' + host.server.address().port
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  let launch
  await page.route(origin + '/api/play', async route => {
    launch = route.request().postDataJSON()
    await route.fulfill({ status: 409, json: {} })
  })
  await page.goto(origin)
  await page.evaluate(value => { document.querySelector('#key').value = value }, key)
  await page.click('#login button.primary')
  await page.waitForSelector('#catalog:not([hidden])')
  assert.match(await page.textContent('#revision'), /First/)
  update = { ...update, revision: 2, notice: '<script>broken()</script>',
    games: [{ id: 'extra', title: 'Added', url: 'https://game.example.org/' }] }
  await page.click('#updates')
  await page.waitForFunction(() => document.querySelectorAll('#games button').length === 2)
  assert.match(await page.textContent('#revision'), /<script>/)
  assert.equal(await page.locator('#revision script').count(), 0)
  await page.click('#join')
  await page.fill('#machineName', 'Studio')
  await page.fill('#poolName', 'Home')
  await page.fill('#provider', 'Demo compute')
  await page.click('#editHost button.primary')
  await page.waitForSelector('#hostList .metrics')
  await page.selectOption('#poolChoice', 'Home')
  await page.selectOption('#poolGame', 'extra')
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 860 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  await page.evaluate(() => {
    const records = JSON.stringify(localStorage) + JSON.stringify(sessionStorage)
    if (records.includes(account.key) || document.body.textContent.includes(account.key)) throw new Error('credential exposure')
  })
  await page.click('#dispatchGame')
  await page.waitForFunction(() => !connecting && document.querySelector('#status').textContent.length > 0)
  assert.equal(launch?.game, 'extra')
  assert.equal(launch?.lease?.length, 43)
  await page.click('#manageOpen')
  await page.click('#openController')
  const management = randomBytes(32).toString('base64url')
  const operations = []
  await page.route('https://controller.example.org/api/manage', async route => {
    const body = route.request().postDataJSON()
    operations.push(body.action)
    const json = body.action === 'accounts' ? { accounts: [{ id: 'work', provider: 'aws', owner: 'test' }] } :
      { capabilities: ['instances'], machines: [{ id: 'machine-1', region: 'eu-west-1',
        actions: ['start'], status: 'stopped', cost: { parts: {}, hourly: null } }], templates: [], budgets: [] }
    await route.fulfill({ json, headers: { 'Access-Control-Allow-Origin': origin } })
  })
  await page.fill('#controlURL', 'https://controller.example.org')
  await page.evaluate(value => { document.querySelector('#adminKey').value = value }, management)
  await page.click('#adminLogin button')
  await page.waitForSelector('#nativeList .machine')
  await page.click('#nativeList .machine button')
  await page.fill('.confirmAction input', 'wrong')
  await page.click('.confirmAction button')
  assert.deepEqual(operations, ['accounts', 'list'])
  assert.equal(await page.evaluate(value => JSON.stringify(localStorage).includes(value), management), false)
  await page.click('#signOut')
  await page.evaluate(() => window.onpagehide())
  assert.ok(await page.evaluate(() => !account && [...document.querySelectorAll('input[type=password]')].every(el => !el.value)))
  assert.deepEqual(errors, [])
})
