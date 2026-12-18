// Run :app:sharedAppsBrowserTest after building web/dist. All named origins are intercepted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { cameraQR, fileQR, localPages, localRelay, origin, root } from './local-fixture.mjs'
import { pagesHeaders } from '../../web/tests/helpers/pages-headers.mjs'
import { engines, selectEngines } from '../../web/tests/local-runtime-support.mjs'

const pages = 'https://wut-browser-web.pages.dev'
const rules = pagesHeaders(await readFile(new URL('_headers',root),'utf8'))

function android(t) {
  assert.ok(process.env.CLASSPATH,'Run with :app:sharedAppsBrowserTest')
  const child = spawn('java',['dev.wut.browser.host.SharedAppBrowserHostKt'],{stdio:['pipe','pipe','inherit']})
  const lines = createInterface({input:child.stdout})[Symbol.asyncIterator]()
  t.after(()=>{ child.stdin.end(); child.kill() })
  // Match each reply to its command, including during parallel discovery and frame reads.
  return async (op,values={})=>{
    child.stdin.write(JSON.stringify({op,...values})+'\n')
    const answer = await lines.next()
    assert.ok(!answer.done,'Local Android fixture exited during '+op)
    return JSON.parse(answer.value)
  }
}

for (const name of selectEngines(process.env.WUT_SHARED_APP_ENGINES || 'chromium,webkit')) {
  test(name+' Pages QR → Worker → Android app permissions and window controls',{timeout:45000},async t=>{
    const host = android(t)
    const browser = await engines[name].launch({
      executablePath:process.env['WUT_TEST_'+name.toUpperCase()+'_EXECUTABLE'],
      ...(name==='chromium' ? {chromiumSandbox:true} : {})
    })
    t.after(()=>browser.close())
    const context = await browser.newContext({serviceWorkers:'block',hasTouch:true,viewport:{width:1180,height:820}})
    const page = await context.newPage()
    page.setDefaultTimeout(9000)
    const jpeg = await page.evaluate(()=>{
      const canvas = document.createElement('canvas')
      canvas.width=320
      canvas.height=180
      canvas.getContext('2d').fillRect(130,60,60,60)
      return canvas.toDataURL('image/jpeg').split(',')[1]
    })
    const {code,id,routeKey,handles} = await host('start',{origin,jpeg})
    const {connect,mf} = localRelay(t,id)
    const bridge = localPages(t,mf,id)
    const {webSocket:ws,status} = await connect(routeKey)
    assert.equal(status,101)
    let active = handles
    ws.addEventListener('message',async ({data})=>{
      if (typeof data==='string') return ws.send(active)
      const packet = Buffer.from(data)
      const reply = await host('packet',{bytes:packet.subarray(16).toString('base64')})
      active = reply.handles
      ws.send(active)
      ws.send(Buffer.concat([packet.subarray(0,16),Buffer.from(reply.bytes,'base64')]))
    })
    ws.accept()
    t.after(()=>ws.close())
    const errors = []
    page.on('pageerror',e=>errors.push(e.name))
    // Route only network requests. Intercepting local blob URLs breaks WebKit's QR reader.
    const serve = async route=>{
      const req = route.request(), url = new URL(req.url())
      if (url.origin===pages && req.method()==='GET') {
        const file = url.pathname==='/' ? 'index.html' : url.pathname.slice(1)
        const headers = {}
        for (const rule of rules) {
          if (rule.path.endsWith('*') ? url.pathname.startsWith(rule.path.slice(0,-1)) : rule.path===url.pathname)
            Object.assign(headers,rule.headers)
        }
        return route.fulfill({path:new URL(file,root).pathname,headers}).catch(()=>route.abort())
      }
      if (url.href!==pages+'/route/'+id || req.method()!=='POST') {
        errors.push('unexpected network request')
        return route.abort()
      }
      const headers = await req.allHeaders()
      assert.equal(headers.origin,pages)
      const result = await bridge.dispatchFetch(url.href,{method:req.method(),headers,body:req.postDataBuffer()})
      return route.fulfill({status:result.status,headers:Object.fromEntries(result.headers),
        body:Buffer.from(await result.arrayBuffer())})
    }
    await context.route(/^https?:/,serve)
    if (name==='chromium') await cameraQR(page,code)
    await page.goto(pages)
    await page.tap('#new-tab')
    assert.equal(await page.getAttribute('html','lang'),'th')
    if (name==='chromium') await page.tap('#new-scan')
    else {
      await page.tap('#new-cloud')
      await fileQR(page,code)
    }
    await page.waitForFunction(()=>document.querySelector('#direct-status')?.textContent==='Phone fixture')
    assert.equal(await page.inputValue('#compute-source'),id)
    assert.match(await page.textContent('#compute-source option:checked'),/12\/∞ tabs/)
    assert.equal(await page.locator('#compute-source option:checked').isDisabled(),false)
    assert.equal(await page.isVisible('#camera-view'),false)
    await page.reload()
    await page.tap('#new-tab')
    await page.tap('#new-cloud')
    await page.tap('#direct-saved .app-entry')
    const dialog = page.locator('dialog.shared-apps')
    const button = name=>dialog.getByRole('button',{name,exact:true})
    const picture = dialog.locator('img')
    const retry = button('โหลดรายการอีกครั้ง')
    const change = button('เปลี่ยนแอป')
    const events = async expected=>{
      for (let n=0;n<60;n++) {
        const {events} = await host('status')
        if (events.length>=expected.length) return assert.deepEqual(events,expected)
        await delay(50)
      }
      assert.fail('Missing fixture event '+expected.at(-1))
    }

    // Pairing by itself grants no app access. Match the host device code before approving.
    await retry.waitFor()
    assert.equal(await dialog.locator('strong').textContent(),'Phone fixture · '+(await host('status')).device)
    assert.equal(await button('Clock').count(),0)
    await host('view')
    await retry.tap()
    const search = dialog.getByRole('searchbox')
    await search.fill('missing')
    await dialog.getByText('ไม่พบแอปที่ตรงกัน').waitFor()
    await search.fill('  cLoc  ')
    assert.equal(await button('Notes').isVisible(),false)
    await button('Clock').tap()
    await dialog.getByText(/กำลังรอแอปที่เลือก/).waitFor()
    assert.equal(await picture.isVisible(),false)
    await dialog.getByText(/เปิด Clock บนโฮสต์.*ดูอย่างเดียว.*เปลี่ยนแอปและสิทธิ์ควบคุม/).waitFor()
    assert.equal(await button('เปิดแอปอีกครั้ง').isVisible(),false)
    await host('visible',{value:true})
    await picture.tap()
    assert.equal(await picture.evaluate(img=>img.naturalWidth),320)
    await host('protected',{value:true})
    await dialog.getByText(/ป้องกันการจับภาพ/).waitFor()
    assert.equal(await picture.isVisible(),false)
    await host('protected',{value:false})
    await picture.waitFor()
    await button('ตรวจสิทธิ์อีกครั้ง').tap()
    await events(['leave'])

    // A new grant must be read before opening another window.
    await button('Notes').waitFor()
    await button('ปิด').tap()
    await dialog.waitFor({state:'detached'})
    await host('control')
    // Reusing WUT2 on A must retain its assigned device and app permissions.
    await fileQR(page,code)
    await page.waitForFunction(()=>document.querySelector('#direct-status')?.textContent==='Phone fixture')
    assert.equal((await host('status')).receivers,1)
    await page.tap('#close-cloud')
    await page.tap('#new-tab')
    await page.tap('#new-apps')
    await button('Clock').tap()
    await picture.tap()
    const tapped = ['leave','open:fixture.clock','tap:fixture.clock']
    await events(tapped)
    await delay(800)
    await picture.click({delay:650})
    tapped.push('hold:fixture.clock')
    await events(tapped)

    for (const [dy,kind] of [[-50,'forward'],[50,'backward']]) {
      await delay(800)
      const rect = await picture.boundingBox()
      const x = rect.x+rect.width/2, y = rect.y+rect.height/2
      await page.mouse.move(x,y)
      await page.mouse.down()
      await page.mouse.move(x,y+dy,{steps:4})
      await page.mouse.up()
      tapped.push(kind+':fixture.clock')
      await events(tapped)
    }

    // A remains connected while a second browser with independent storage pairs as B.
    const other = await browser.newContext({serviceWorkers:'block',hasTouch:true})
    await other.route(/^https?:/,serve)
    const b = await other.newPage()
    b.setDefaultTimeout(7000)
    await b.goto(pages)
    await b.tap('#new-tab')
    await b.tap('#new-cloud')
    await fileQR(b,code)
    await b.waitForFunction(()=>document.querySelector('#direct-status')?.textContent==='Phone fixture')
    assert.equal((await host('status')).receivers,2)
    await b.tap('#direct-saved .app-entry')
    const denied = b.locator('dialog.shared-apps')
    await denied.getByRole('button',{name:'โหลดรายการอีกครั้ง'}).waitFor()
    assert.equal(await denied.getByRole('button',{name:'Clock'}).count(),0)
    assert.equal(await denied.locator('img').count(),0)
    await other.close()
    await events(tapped)
    await change.tap()
    await picture.waitFor({state:'detached'})
    await button('Notes').tap()
    await picture.waitFor()
    assert.equal(await picture.getAttribute('alt'),'Notes')
    await events([...tapped,'leave','open:fixture.notes'])
    // End sharing during a hold. The receiver must clear the image even
    // while polling is suspended, and releasing must not act on the old frame.
    const box = await picture.boundingBox()
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2)
    await page.mouse.down()
    await host('stop')
    await picture.waitFor({state:'hidden'})
    await page.mouse.up()
    await retry.waitFor()
    await events([...tapped,'leave','open:fixture.notes'])
    assert.equal(await picture.count(),0)
    await retry.tap()
    await retry.waitFor()
    assert.equal(await button('Notes').count(),0)

    // A canvas game can lack accessibility actions. Its web shortcut must use the same paired host.
    await host('view')
    await retry.tap()
    await button('Wolvesville').tap()
    await picture.waitFor()
    await page.route('**/network/unified.html*',route=>route.fulfill({contentType:'text/html',body:'<title>Receiver fixture</title>'}))
    await button('เล่น Wolvesville ในแท็บเว็บใหม่บนโฮสต์นี้').tap()
    const receiver = page.locator('.pane[data-wolvesville="1"]')
    await receiver.waitFor()
    assert.equal(await receiver.getAttribute('data-target'),id)
    const params = new URLSearchParams((await receiver.locator('iframe').getAttribute('src')).split('#')[1])
    assert.equal(params.get('url'),'https://www.wolvesville.com/?play')
    assert.equal(params.get('host'),id)
    assert.equal(params.get('game'),'1')
    // Closing the app dialog asynchronously releases its stream. Keep the fixture alive until it receives leave.
    await events([...tapped,'leave','open:fixture.notes','leave'])
    await context.close()
    assert.deepEqual(errors,[])
  })
}
