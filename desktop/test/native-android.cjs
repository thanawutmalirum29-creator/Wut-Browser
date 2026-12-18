'use strict'
// Disposable desktop profile. Real, byte-verified Counter pair by default.
// --mock is a separate Windows receiver check with synthetic JPEG images.
const assert = require('node:assert/strict')
const {spawn} = require('node:child_process')
const {mkdtemp, rm} = require('node:fs/promises')
const {tmpdir} = require('node:os')
const {join} = require('node:path')
const {createInterface} = require('node:readline')
const {setTimeout: delay} = require('node:timers/promises')
const {launch} = require('./desktop-smoke.cjs')

async function check() {
  const directory = await mkdtemp(join(tmpdir(), 'wut-native-'))
  const mock = process.argv.length === 3 && process.argv[2] === '--mock'
  const host = spawn(process.env.WUT_PYTHON || 'python3', [
    join(__dirname, '../../native/tests/', mock ? 'mock_broker.py' : 'android_broker.py'),
    ...(mock ? [] : process.argv.slice(2))
  ], {stdio:['pipe','pipe','inherit']})
  const lines = createInterface({input:host.stdout})[Symbol.asyncIterator]()
  const origin = mock ? 'http://127.0.0.1:18431' : 'http://127.0.0.1:18432'
  const url = origin + '/#wut-native'
  let running
  try {
    const {value:invite} = await lines.next()
    if (!/^[A-Za-z0-9_-]{43}$/.test(invite ?? '')) throw Error('Counter broker unavailable')
    running = await launch(undefined, directory)
    const {page,app} = running
    await page.click('#native-home')
    const address = page.locator('#native-host')
    const submit = page.locator('#dialog-form button[type=submit]')
    for (const rejected of ['http://192.168.1.20:8341','http://127.0.0.1:8341@evil.invalid',
      origin+'/?invite',origin+'/#key','http://127.0.0.1:65536']) {
      await address.fill(rejected)
      assert.equal(await submit.isEnabled(), false)
    }
    await address.fill(origin)
    await submit.click()
    await page.waitForSelector('.pane[data-status=online]')
    const rows = await page.evaluate(() => wutDesktop.load())
    assert.deepEqual(rows.map(r => r.url), [url])
    const read = code => app.evaluate(({BrowserWindow}, [url,code]) => {
      const guest = BrowserWindow.getAllWindows()[0].contentView.children[0].children[0].webContents
      if (guest.getURL() !== url) throw Error('Unexpected receiver origin')
      return guest.executeJavaScript(code)
    }, [url,code])
    async function wait(code, message) {
      const deadline = Date.now()+25000
      while (Date.now()<deadline) {
        if (await read(code)) return
        await delay(200)
      }
      throw Error(message)
    }
    await wait('!!document.querySelector("#native-center[open] input[type=password]")','No receiver invitation field')
    assert.equal(await read('typeof window.wutDesktop'), 'undefined')
    await read('document.querySelector("#native-center input").focus()')
    await app.evaluate(async ({BrowserWindow}, [url,invite]) => {
      const guest = BrowserWindow.getAllWindows()[0].contentView.children[0].children[0].webContents
      if (guest.getURL() !== url) throw Error('Unexpected receiver origin')
      await guest.insertText(invite)
    }, [url,invite])
    await read('document.querySelector("#native-center section button").click()')
    if (mock) {
      await wait('document.querySelectorAll("#native-center article").length === 18','Missing mock catalog')
      await read('Array.from(document.querySelectorAll("#native-center section > button")).find(b=>b.textContent==="เปิดจอที่กำลังทำงานทั้งหมด").click()')
      await wait('Array.from(document.querySelectorAll(".native-stage img:not([hidden])")).filter(i=>i.naturalHeight===240).length===18','Missing overview pictures')
      await read('document.querySelector(".native-player header button").click()')
      await wait('document.querySelectorAll(".native-stage img:not([hidden])").length===17','Pause affected another tile')
      assert.equal(await read('document.querySelector(".native-stage img").hidden'),true)
      console.log(process.platform,'Electron isolated partition, 18 mock images, independent pause verified')
      return
    }
    await wait('document.querySelectorAll("#native-center article").length === 2','Missing Android catalog')
    await read('document.querySelector("#native-center article button").click()')
    await wait('!!document.querySelector(".native-stage :is(img,video):not([hidden])")','No Android picture')
    host.stdin.write('sample\n')
    const counters = JSON.parse((await lines.next()).value)
    const stripe = await read(`(() => {
      const canvas=document.createElement('canvas')
      canvas.width=360
      canvas.height=720
      const ctx=canvas.getContext('2d')
      ctx.drawImage(document.querySelector('.native-stage :is(img,video):not([hidden])'),0,0,360,720)
      let value=0
      for (let n=0;n<18;n++) if (ctx.getImageData(n*20+10,120,1,1).data[1]>127) value|=1<<n
      return value
    })()`)
    assert.ok(stripe === (0x10000|parseInt(counters[0].marker.slice(0,4),16)), 'Wrong Android picture')
    console.log('Desktop local partition, broker invitation, two Counter rows and first Android picture verified')
  } finally {
    if (mock) host.kill()
    else host.stdin.end()
    try { await running?.close() }
    finally { await rm(directory, {recursive:true,force:true,maxRetries:10}) }
  }
}
check().catch(error => { console.error(error.message); process.exitCode = 1 })
