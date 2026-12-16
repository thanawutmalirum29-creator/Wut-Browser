import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

// Run only against the installed receiver assets with a simulated, app-private JS bridge.
test('Android local-only hotspot opens and paints while internet is offline', {timeout:30000}, async t => {
  const browser = await chromium.launch({executablePath:process.env.WUT_CHROMIUM, chromiumSandbox:true})
  t.after(() => browser.close())
  const page = await browser.newPage()
  const host = '1'.repeat(64), id = 'a6746407-2275-42ce-b8cb-baa86b53a824'
  const origin = 'https://wut-cloud.invalid/receiver/'
  const calls = []
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', async route => {
    const url = route.request().url()
    if (!url.startsWith(origin)) return route.abort()
    const name = new URL(url).pathname.split('/').pop()
    if (name === 'direct-config.json') return route.fulfill({json:[{peer:true,id:host}]})
    if (!/^[a-z-]+\.(js|css|html)$/.test(name)) return route.abort()
    await route.fulfill({body:await readFile(new URL('../../app/src/main/assets/cloud/'+name,import.meta.url)),
      contentType:name.endsWith('js')?'text/javascript':name.endsWith('css')?'text/css':'text/html'})
  })
  await page.exposeFunction('observeOperation', op => calls.push(op))
  await page.addInitScript(({host,id}) => {
    Object.defineProperty(navigator,'onLine',{get:()=>false})
    window.WutPeer = {async postMessage(text) {
      const {request,host:target,body} = JSON.parse(text)
      if (target!==host || (body.op!=='info' && body.id!==id)) throw Error('Wrong binding')
      await window.observeOperation(body.op)
      const value = {id:host,name:'Fixture',status:'Online',unbounded:true,sessions:1,seq:0}
      if (body.op==='frame') {
        const canvas = document.createElement('canvas')
        canvas.width=180
        canvas.height=320
        canvas.getContext('2d').fillRect(0,0,180,320)
        value.data=canvas.toDataURL('image/jpeg').split(',')[1]
        value.hash='sample'
      }
      window.WutPeer.onmessage({data:JSON.stringify({request,value})})
    }}
  },{host,id})
  await page.goto(origin+'unified.html#'+new URLSearchParams({id,host,url:'https://fixture.example/',lang:'th'}))
  try {
    await page.waitForSelector('#snapshot[data-frame]',{timeout:8000})
    await page.evaluate(()=>window.dispatchEvent(new Event('offline')))
    await page.waitForFunction(()=>Number(document.querySelector('#snapshot').dataset.frame)>1,null,{timeout:8000})
  } catch (e) {
    assert.fail(JSON.stringify({calls,errors,status:await page.locator('#reason').textContent()}))
  }
  assert.equal(calls.filter(x=>x==='open').length,1)
  assert.equal(calls.includes('control'),false)
  assert.deepEqual(errors,[])
})
