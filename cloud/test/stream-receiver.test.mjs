import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'

test('a receiver charges a frame body arriving after the pane closes without restoring its lease',
  { timeout: 15000 }, async t => {
    const browser = await chromium.launch({ executablePath: process.env.WUT_CHROMIUM,
      chromiumSandbox: true })
    t.after(() => browser.close())
    const context = await browser.newContext()
    const host = 'f'.repeat(64), origin = 'https://receiver.wut.invalid'
    const requested = Promise.withResolvers(), release = Promise.withResolvers()
    t.after(() => release.resolve())
    const body = JSON.stringify({ seq:0, title:'Owned fixture', url:'https://game.example/',
      data:'x'.repeat(20000), hash:'test-frame' })
    const assets = new Set(['unified.html','unified.css','unified.js','editor.js','direct-client.js',
      'direct-worker.js','smart-network.js','stream-budget.js','stream-controls.js','keyboard.js'])
    const operations = []
    await context.route(origin+'/**', async route => {
      const path = new URL(route.request().url()).pathname.slice(1)
      if (path==='network.json') return route.fulfill({ json:{sameOrigin:true} })
      if (path==='v1/hosts') return route.fulfill({ json:{recommended:host,
        hosts:[{id:host,name:'Owned fixture',status:'Online',unbounded:true,sessions:0,rtc:false}]} })
      if (path==='v1/session') {
        const request = route.request().postDataJSON()
        operations.push(request.op)
        if (request.op==='frame' && !request.metadataOnly) {
          requested.resolve()
          await release.promise
          return route.fulfill({contentType:'application/json',body})
        }
        return route.fulfill({json:{seq:0,url:'https://game.example/',title:'Owned fixture',
          autoFit:false,snapshotV2:true,maxSnapshot:720}})
      }
      if (!assets.has(path)) return route.fulfill({status:404})
      return route.fulfill({contentType:path.endsWith('.js')?'text/javascript':
        path.endsWith('.css')?'text/css':'text/html',
        body:await readFile(new URL('../../app/src/main/assets/cloud/'+path,import.meta.url))})
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(5000)
    await page.addInitScript(() => localStorage.setItem('wut.stream.v1.config',JSON.stringify({limit:4})))
    await page.goto(origin+'/unified.html#'+new URLSearchParams({id:randomUUID(),host,url:'https://game.example/'}))
    await requested.promise
    await page.evaluate(() => window.wutTab.close())
    assert.equal(await page.evaluate(() => window.wutStreamGroup.budget.views.size),0)
    release.resolve()
    await page.waitForFunction(bytes => window.wutStreamGroup.budget.ledger.bytes===bytes,Buffer.byteLength(body))
    assert.equal(await page.evaluate(() => window.wutStreamGroup.budget.views.size),0)
    assert.equal(await page.evaluate(() => window.wutStreamGroup.budget.ledger.bytes),Buffer.byteLength(body))
    assert.deepEqual(operations,['open','frame','close'])
    assert.deepEqual(errors,[])
  })
