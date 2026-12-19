// Run explicitly with node host/test/strict-matrix.mjs on a sandbox-capable Linux host.
import {launchTab} from '../browser.mjs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes,randomUUID} from 'node:crypto'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {setTimeout as delay} from 'node:timers/promises'

const site = 'https://fixture.example.test'
const probe = readFileSync(new URL('../../../web/tests/strict-site/probe.js',import.meta.url))
const worker = readFileSync(new URL('../../../web/tests/strict-site/worker.js',import.meta.url))
const root = mkdtempSync(join(tmpdir(),'wut-owned-'))
const rows = [], faults = [], accounts = new Map()
async function open(row) {
  const tab = await launchTab({state:row.state, profile:join(root,row.state.profileId),
    executablePath:process.env.WUT_CHROMIUM || '/usr/bin/chromium',
    async save(){}, onFault(){faults.push(row.index)}, async onPage(page,id) {
      assert.equal(id,row.state.profileId)
      row.page = page
      await page.route(site+'/**', async route => {
        const request = route.request(), path = new URL(request.url()).pathname
        const token = (await request.allHeaders()).cookie?.match(/owned=([a-f0-9-]+)/)?.[1]
        if (path === '/login') {
          const key = randomUUID()
          accounts.set(key,request.postData())
          return route.fulfill({headers:{'Set-Cookie':'owned='+key+'; Path=/; Secure; HttpOnly; Max-Age=600'},body:'ok'})
        }
        if (path === '/logout') {accounts.delete(token); return route.fulfill({body:'ok'})}
        if (path === '/me') return route.fulfill({body:accounts.get(token)??''})
        if (path === '/http-cache') return route.fulfill({body:'routing disables HTTP cache'})
        if (path === '/worker.js') return route.fulfill({contentType:'application/javascript',body:worker})
        if (path === '/probe.js') return route.fulfill({contentType:'application/javascript',body:probe})
        return route.fulfill({contentType:'text/html',body:'<!doctype html><script src="/probe.js"></script>'})
      })
    }})
  row.tab = tab
  await row.page.waitForFunction(() => !!window.probe,null,{timeout:10000})
}
const restored = {session:0,history:0}
function verify(actual,value,live,auth=value??'') {
  for (const key of ['local','indexed','cache']) assert.equal(actual[key],value,key)
  assert.equal(actual.auth,auth)
  // Chromium may restore the same top-level session on process restart.
  // A fresh profile must start empty. A retained one can only have its own marker.
  for (const key of ['session','history']) {
    if (live || !value) assert.equal(actual[key],value,key)
    else if (actual[key] !== null) {
      assert.equal(actual[key],value,key)
      restored[key]++
    }
  }
  assert.equal(actual.sharedWorker,live ? value : null)
  assert.equal(actual.opener,false)
  assert.deepEqual(actual.signals,{storage:[],broadcast:[],message:[]})
}
try {
  for (const count of [2,4,8,16]) {
    while (rows.length<count) {
      const index = rows.length
      const row = {index,marker:'marker-'+index,state:{session:randomBytes(32).toString('hex'),
        profileId:randomUUID(),url:site+'/',seq:0,height:360,fps:1}}
      rows.push(row)
      await open(row)
      const before = await row.page.evaluate(marker => window.probe.seed(marker,false),row.marker)
      verify(before,null,false)
    }
    await Promise.all(rows.map(row=>row.page.evaluate(marker=>probe.emit(marker),row.marker+'-'+count)))
    await delay(400)
    for (const row of rows) {
      await row.page.bringToFront()
      verify(await row.page.evaluate(()=>probe.read()),row.marker,true)
      assert.equal(await row.page.evaluate(()=>probe.permission()),'denied')
    }
    assert.deepEqual(faults,[])
    console.log(JSON.stringify({count,live:'matched',engine:rows[0].page.context().browser()?.version()}))
  }
  await rows[0].page.evaluate(()=>probe.logout())
  assert.equal(await rows[0].page.evaluate(async()=>(await probe.read()).auth),'')
  assert.equal(await rows[1].page.evaluate(async()=>(await probe.read()).auth),rows[1].marker)
  for (const row of rows) {await row.tab.close(); row.tab=null}
  for (const row of rows) {
    await open(row)
    const actual = await row.page.evaluate(()=>probe.read())
    verify(actual,row.marker,false,row.index ? row.marker : '')
    await row.tab.close()
    row.tab=null
  }
  assert.deepEqual(faults,[])
  console.log(JSON.stringify({processRelaunch:16,restored,logout:'matched',faults:0}))
} finally {
  await Promise.allSettled(rows.map(row=>row.tab?.close()))
  rmSync(root,{recursive:true,force:true,maxRetries:4})
}
