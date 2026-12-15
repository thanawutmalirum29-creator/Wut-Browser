// Run against two real gateway HTTP/WS listeners and the actual app
// UI. The owned HTTPS fixture replaces only the upstream website.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { _electron } from 'playwright-core'
import electron from 'electron'
import { createGateway } from '../../cloud/public/server.mjs'
import { startHost } from '../host/index.mjs'
import { exerciseFullRouteRecovery } from './full-route-recovery.mjs'

const root = join(import.meta.dirname, '..')
await mkdir(join(root, 'test-output'), { recursive: true })
const dir = await mkdtemp(join(root, 'test-output/network-'))
const ui = join(dir, 'app-ui')
const networkFile = join(dir, 'network.json')
const gateways = [createGateway(), createGateway()]
const origins = await Promise.all(gateways.map(async server => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port
}))
const config = JSON.stringify({ gateway: origins[0], backup: origins[1] })
const hosts = async () => (await (await fetch(origins[1] + '/v1/hosts')).json()).hosts
async function until(check, message) {
  const start = Date.now()
  while (!await check()) {
    if (Date.now() - start > 30000) throw new Error(message)
    await delay(150)
  }
}
const tabs = new Map()
let app, page, stop
const useKeyring = process.env.WUT_TEST_KEYRING === '1'
const user = join(dir, 'user')
async function launch() {
  app = await _electron.launch({ executablePath:electron, args:[dir,'--user-data-dir=' + user,
    ...(useKeyring ? ['--password-store=gnome-libsecret'] : [])], chromiumSandbox:true, timeout:90000 })
  page = await app.firstWindow()
  page.setDefaultTimeout(45000)
  page.on('pageerror', err => console.error(err.message))
  await page.waitForSelector('#compute-source')
}
try {
  // Keep the fixture and the unpacked Electron entry points in lockstep.
  // In particular tabs.cjs requires local-quality.cjs before the first window.
  const manifest = await readFile(join(root, 'electron-builder.yml'), 'utf8')
  const modules = (await readdir(root)).filter(name => name.endsWith('.cjs')).sort()
  const packaged = [...manifest.matchAll(/^  - ([\w-]+\.cjs)\r?$/gm)].map(match => match[1]).sort()
  assert.deepEqual(packaged, modules, 'Every top-level Desktop module must ship in the installer')
  for (const file of ['package.json', ...packaged, 'host', 'supervisor', 'app-ui']) {
    await cp(join(root, file), join(dir, file), { recursive: true })
  }
  await writeFile(networkFile, config)
  await writeFile(join(ui, 'network/network.json'), config)
  const headers = join(ui, '_headers')
  await writeFile(headers, (await readFile(headers, 'utf8')).replace("connect-src 'self';",
    "connect-src 'self' " + origins.join(' ') + ';'))
  stop = await startHost({
    directory: join(dir, 'test-machine'), networkFile, signal: new AbortController().signal, report() {},
    onPage: async (remote, profile) => {
      tabs.set(profile, remote)
      await remote.route('https://game.example.test/**', route => route.fulfill({ contentType: 'text/html',
        body: '<!doctype html><title>Fixture</title><input autofocus><script>window.instance=crypto.randomUUID()</script>' }))
    }
  })
  await until(async () => (await hosts()).length === 1, 'Host not registered')
  const machine = (await hosts())[0]
  await launch()
  for (const target of ['auto', machine.id]) {
    if (tabs.size) await page.click('#new-tab')
    await page.selectOption('#compute-source', target)
    await page.fill('#address','https://game.example.test/')
    await page.press('#address','Enter')
    const count = target === 'auto' ? 1 : 2
    await page.waitForFunction(n => [...document.querySelectorAll('.pane iframe')]
      .filter(frame => frame.contentWindow.wutTab?.info().status === 'Online' &&
        frame.contentDocument.querySelector('#snapshot').height === 360).length === n, count)
    assert.equal(tabs.size, count)
  }
  const [first, second] = [...tabs.values()]
  const instance = await second.evaluate(() => window.instance)
  await first.evaluate(() => { document.cookie = 'test=one'; localStorage.test = sessionStorage.test = 'one' })
  assert.deepEqual(await second.evaluate(() => [document.cookie, localStorage.test, sessionStorage.test]), ['', undefined, undefined])
  const frames = page.frames().filter(f => f.url().includes('/network/unified.html'))
  assert.equal(frames.length, 2)
  await page.click('#pane-tabs button:nth-child(2)')
  await frames[0].evaluate(() => window.wutTab.keyboard())
  assert.equal(await frames[0].evaluate(() => WutKeyboard.target.send({ op:'insert', text:'ไทย' })), true)
  assert.equal(await first.locator('input').inputValue(), 'ไทย')
  assert.equal(await second.locator('input').inputValue(), '')
  await frames[0].evaluate(() => WutKeyboard.hide())
  if (process.platform === 'win32') {
    const {exerciseCloud} = await import('./windows-keyboard.cjs')
    await exerciseCloud({app, page, frames, remotes:[first,second],
      output:join(root,'../evidence/desktop/windows-cloud-keyboard')})
  }
  await exerciseFullRouteRecovery({app, page, frames, tabs, gateways, origins, machine, createGateway, until,
    output:join(root,'../evidence/desktop/full-route-recovery')})
  await page.fill('#address', 'https://game.example.test/next')
  await page.press('#address','Enter')
  await first.waitForURL('**/next')
  await page.click('[data-page=back]')
  await first.waitForURL('https://game.example.test/')
  await page.click('[data-page=forward]')
  await first.waitForURL('**/next')
  await Promise.all([first.waitForEvent('framenavigated'), page.click('[data-page=reload]')])
  await first.waitForLoadState()
  assert.equal(await first.evaluate(() => localStorage.test), 'one')
  await gateways[0].shutdown()
  await page.locator('.pane[data-kind=cloud]:visible [data-connection]').first().click()
  await frames[0].selectOption('#height','480')
  try {
    await frames[0].waitForFunction(() => document.querySelector('#snapshot').height === 480)
  } catch (error) {
    // Only geometry and status. Never include a URL, session, credential or user input.
    console.error('Backup gateway snapshot', await frames[0].evaluate(() => ({
      status: window.wutTab.info().status, selected: document.querySelector('#height').value,
      received: document.querySelector('#snapshot').height, mode: document.querySelector('#mode').value,
      viewport: [innerWidth, innerHeight], visibility: document.visibilityState
    })))
    throw error
  }
  assert.equal(await second.evaluate(() => window.instance), instance)
  assert.equal(tabs.size, 2)
  const identities = await page.evaluate(async () => {
    const rows = await wutDesktop.loadCloudTabs()
    return rows.map(row => row.id)
  })
  assert.equal(new Set(identities).size, 2)
  await page.click('.pane:not([hidden]) [data-close-pane]')
  await page.click('#dialog-form [type=submit]')
  await until(() => first.isClosed(), 'Closing a pane did not close the remote tab')
  assert.equal(await second.evaluate(() => window.instance), instance)
  await page.waitForFunction(async () => (await wutDesktop.loadCloudTabs()).length === 1)
  assert.equal(await page.evaluate(id => wutDesktop.readSession(id), identities[0]), null)
  const reopen = useKeyring || process.platform === 'win32'
  if (reopen) {
    const bytes = await readFile(join(user, 'cloud-tabs.enc'))
    assert.ok(!bytes.includes(identities[1]) && !bytes.includes('game.example.test'))
    await app.close()
    await launch()
  } else {
    // Systems without OS-backed encryption keep capabilities only in memory.
    await page.reload()
  }
  await page.waitForFunction(() => document.querySelector('.pane iframe')?.contentWindow.wutTab?.info().status === 'Online')
  assert.deepEqual(await page.evaluate(async () => (await wutDesktop.loadCloudTabs()).map(row => row.id)), [identities[1]])
  assert.equal(await second.evaluate(() => window.instance), instance)
  assert.equal(tabs.size, 2, 'Reopening must not create another remote tab')
  await page.evaluate(() => wutDesktop.setHost(true))
  await until(async () => (await hosts()).length === 2, 'Built-in host did not register')
  await page.evaluate(() => wutDesktop.setHost(false))
  await until(async () => (await hosts()).length === 1, 'Owner stop did not remove the built-in host')
  assert.equal((await hosts())[0].id, machine.id)
  console.log(JSON.stringify({status:'passed', platform:process.platform, scope:'cloud-profiles-input-navigation-failover-and-host',
    recovery:reopen ? 'os-vault-reopen' : 'renderer-reload',
    versions:await app.evaluate(() => ({electron:process.versions.electron, chrome:process.versions.chrome}))}))
} finally {
  if (page && !page.isClosed()) await page.evaluate(() => wutDesktop.setHost(false)).catch(() => {})
  await app?.close()
  await stop?.()
  for (const gateway of gateways) if (gateway.listening) await gateway.shutdown()
  await rm(dir, {recursive:true, force:true, maxRetries:10})
}
