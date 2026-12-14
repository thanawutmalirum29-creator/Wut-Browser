'use strict'
// Run after npm run sync. Seed only the project-owned disposable profile.
const assert = require('node:assert/strict')
const {randomUUID} = require('node:crypto')
const {once} = require('node:events')
const {mkdtemp, rm} = require('node:fs/promises')
const {createServer} = require('node:http')
const {tmpdir} = require('node:os')
const {join} = require('node:path')
const {launch} = require('./desktop-smoke.cjs')
const {TabStore} = require('../tabs.cjs')
const {effective} = require('../local-quality.cjs')

async function check() {
  const directory = await mkdtemp(join(tmpdir(), 'wut-lazy-'))
  const loaded = []
  const server = createServer((req, res) => {
    if (/^\/[1-4]$/.test(req.url)) loaded.push(req.url)
    res.setHeader('Content-Type', 'text/html')
    res.end('<title>Owned lazy fixture</title>')
  })
  let running
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const store = new TabStore(directory)
    const rows = [1,2,3,4].map(n => store.create(randomUUID(), 'http://127.0.0.1:' + server.address().port + '/' + n))
    store.quality.set('tab/' + rows[1].id, {...effective(store.quality, rows[1]), keepAlive:true})
    store.save()
    running = await launch(undefined, directory)
    const {page} = running
    const list = () => page.evaluate(() => wutDesktop.load())
    const device = () => page.evaluate(async id => (await wutDesktop.quality(id)).device, rows[0].id)
    await page.waitForFunction(() => document.querySelectorAll('.pane[data-status=online]').length >= 2)
    assert.deepEqual((await list()).map(row => row.status), ['deferred','online','deferred','online'])
    assert.equal((await device()).deferred, true)
    assert.equal((await device()).resident, 2)
    assert.deepEqual([...loaded].sort(), ['/2','/4'])
    await page.locator('#pane-tabs button').nth(1).click()
    await page.waitForFunction(() => document.querySelectorAll('.pane[data-status=online]').length === 3)
    assert.equal((await device()).resident, 3)
    assert.deepEqual([...loaded].sort(), ['/1','/2','/4'])
    assert.deepEqual((await list()).map(row => [row.profileId,row.sessionId]), rows.map(row => [row.profileId,row.sessionId]))
    console.log('Owned restore fixture loaded visible + Keep running, then selected tab only')
  } finally {
    try { await running?.close() }
    finally { server.close(); await rm(directory, {recursive:true,force:true,maxRetries:10}) }
  }
}
check().catch(error => { console.error(error); process.exitCode = 1 })
