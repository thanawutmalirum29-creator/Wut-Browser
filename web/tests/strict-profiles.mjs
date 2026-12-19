// Run after npm ci in web and cloud. Results are scoped to these exact engines.
import {chromium, firefox, webkit} from 'playwright'
import {createSessionContext} from '../../cloud/host.mjs'
import {start} from './strict-site/server.mjs'
import {strict as assert} from 'node:assert'
import {writeFileSync, mkdirSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'

const name = process.argv[2]
const cloud = name === 'cloud'
const engine = {chromium,firefox,webkit,cloud:chromium}[name]
const browser = await engine.launch({executablePath:engine.executablePath()})
const report = {engine:name, version:browser.version(), started:new Date().toISOString(),
  scope:cloud?'Wut Cloud Chromium context factory with owned page route':'Playwright browser contexts as reference controls only',
  results:[]}
mkdirSync('test-results',{recursive:true})
const save = () => writeFileSync('test-results/strict-'+name+'.json', JSON.stringify(report,null,2)+'\n')
const read = page => page.evaluate(() => probe.read())
function check(row, marker, session, features) {
  assert.equal(row.auth, marker ?? '', 'auth')
  assert.equal(row.cookieHidden, true)
  assert.equal(row.opener, false)
  for (const key of ['local','indexed','cache','serviceWorker','sharedWorker'])
    assert.equal(row[key], features[key] === false ? null : marker, key)
  assert.equal(row.session, session, 'session')
  assert.equal(row.history, session, 'history')
}
async function matrix(count, result) {
  const site = await start()
  const contexts = []
  const open = async context => {
    const page = await context.newPage()
    if (cloud) await page.route(site.origin+'/**', route => route.continue())
    await page.goto(site.origin)
    return page
  }
  try {
    const started = performance.now()
    for (let i=0;i<count;i++) contexts.push(cloud ?
      await createSessionContext(browser,{width:640,height:480}) : await browser.newContext())
    const pages = await Promise.all(contexts.map(open))
    const features = result.features = await pages[0].evaluate(() => ({
      sharedWorker:!!self.SharedWorker, serviceWorker:!!navigator.serviceWorker, locks:!!navigator.locks
    }))
    if (cloud) features.serviceWorker = false
    const values = pages.map((_,i) => 'profile-'+i)
    const initial = await Promise.all(pages.map((p,i) => p.evaluate(args => probe.seed(...args), [values[i],features.serviceWorker])))
    initial.forEach(before => check(before,null,null,features))
    const readAll = () => Promise.all(pages.map(read))
    for (let i=0;i<count*2;i++) await pages[(i*3)%count].bringToFront()
    const rows = await readAll()
    rows.forEach((row,i) => check(row,values[i],values[i],features))
    assert.equal(new Set(rows.map(x=>x.http)).size,count,'unexpected shared HTTP response')
    result.httpCache = rows.every((row,i) => row.http === initial[i].http) ? 'isolated with positive reuse' : 'not verified - cache not reused'
    const same = await open(contexts[0])
    const sameRow = await read(same)
    check(sameRow,values[0],null,features)
    if (features.locks) assert.equal(await same.evaluate(() => probe.available()),false)
    if (!cloud) {
      await pages[0].evaluate(() => probe.popup())
      await pages[0].waitForFunction(() => probe.signals.message.includes('owned-return'),null,{timeout:5000})
      result.opener = 'same-profile popup returned'
    } else result.opener = 'unsupported by cloud capture policy'
    await pages[0].evaluate(() => probe.emit('positive'))
    await same.waitForFunction(() => probe.signals.storage.length && probe.signals.broadcast.length,null,{timeout:5000})
    await Promise.all(pages.map((p,i) => p.evaluate(value => probe.emit(value),values[i])))
    await delay(450)
    const final = await readAll()
    for (const [i,row] of final.entries()) {
      check(row,values[i],values[i],features)
      assert.deepEqual(row.signals,{broadcast:[],storage:[],message:!cloud && !i ? ['owned-return']:[]})
    }
    assert.deepEqual((await read(same)).signals,{broadcast:['positive',values[0]],storage:['positive',values[0]],message:[]})
    if (!cloud) {
      try {
        await contexts[0].grantPermissions(['geolocation'],{origin:site.origin})
        const states = await Promise.all(pages.map(p => p.evaluate(() => probe.permission())))
        assert.equal(states[0],'granted')
        assert.ok(states.slice(1).every(s=>s!=='granted'))
        result.permissions = 'geolocation grant confined'
      } catch (error) {
        if (error instanceof assert.AssertionError) throw error
        result.permissions = 'not verified - '+error.message.split('\n')[0].slice(0,100)
      }
    } else result.permissions = 'not verified - no grants requested'
    await pages[0].evaluate(() => probe.logout())
    assert.equal((await read(same)).auth,'')
    const sibling = await read(pages[1])
    assert.equal(sibling.auth,values[1])
    await pages[1].close()
    const reopened = await open(contexts[1])
    const after = await read(reopened)
    result.reopened = Object.fromEntries(['auth','local','indexed','cache','serviceWorker'].map(key =>
      [key, features[key] === false ? 'unsupported' : after[key] === values[1] ? 'retained' :
        after[key] === null || after[key] === '' ? 'missing' : 'unexpected']))
    // A worker may live beyond the final document, but cannot return a foreign value.
    assert.ok(after.sharedWorker === null || after.sharedWorker === values[1])
    check(after,values[1],null,{...features,sharedWorker:after.sharedWorker !== null})
    result.elapsedMs = Math.round(performance.now()-started)
    result.status = 'observations matched'
  } finally {
    await Promise.allSettled(contexts.map(ctx=>ctx.close()))
    site.close()
  }
}
try {
  for (const count of [2,4,8,16]) {
    const result = {count,status:'running'}
    report.results.push(result)
    save()
    try {await matrix(count,result)}
    catch (error) {result.status='failed'; result.error=String(error.stack).slice(0,1000); process.exitCode=1}
    save()
    console.log(name,count,result.status,result.error?.slice(0,240)??'')
    // Independent fresh contexts for the next sample, even after a failure.
  }
} finally {
  await browser.close()
  report.finished = new Date().toISOString()
  save()
}
