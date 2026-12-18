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
    const count = mock ? 18 : 2
    await wait(`document.querySelectorAll("#native-center article").length === ${count}`,'Missing receiver catalog')
    await read('Array.from(document.querySelectorAll("#native-center section > button")).find(b=>b.textContent==="เปิดจอที่กำลังทำงานทั้งหมด").click()')
    const media = '.pane:not([hidden]) .native-stage :is(img,video):not([hidden])'
    const visible = n => wait(`document.querySelectorAll('${media}').length === ${n}`, 'Missing pictures for '+n+' panes')
    await visible(count)
    if (mock) {
      await wait('Array.from(document.querySelectorAll(".native-stage img:not([hidden])")).filter(i=>i.naturalHeight===240).length===18','Missing overview pictures')
      for (const n of [16,12,8,4,2,1,0]) {
        await read('document.querySelector("#room-ball").click()')
        await wait('!!document.querySelector("#room-panel[open] button")','Missing room controls')
        await read('Array.from(document.querySelectorAll("#room-panel[open] button")).find(b=>/แบ่งหน้าจอ|Split view/i.test(b.textContent)).click()')
        await wait('!!document.querySelector("#split-sheet[open]")','Missing split sheet')
        await read(`document.querySelector('#split-sheet [data-count="${n}"]').click()`)
        await visible(n || count)
        assert.equal(await read('document.querySelectorAll(".pane[hidden] .native-stage :is(video,img):not([hidden])").length'),0)
      }
      await read('document.querySelector(".native-player header button").click()')
      await visible(17)
      assert.equal(await read('document.querySelector(".native-stage img").hidden'),true)
      console.log(process.platform,'Electron isolated partition, mock layouts 18/16/12/8/4/2/1/18, independent pause verified')
      return
    }
    async function sample() {
      host.stdin.write('sample\n')
      return JSON.parse((await lines.next()).value)
    }
    const counters = await sample()
    const stripes = await read(`Array.from(document.querySelectorAll('${media}'), picture => {
      const canvas=document.createElement('canvas')
      canvas.width=360
      canvas.height=720
      const ctx=canvas.getContext('2d')
      ctx.drawImage(picture,0,0,360,720)
      let value=0
      for (let n=0;n<18;n++) if (ctx.getImageData(n*20+10,120,1,1).data[1]>127) value|=1<<n
      return value
    })`)
    assert.equal(stripes.length,2)
    assert.ok(stripes.every((value,i)=>value===(0x10000|parseInt(counters[i].marker.slice(0,4),16))),
      'Android picture does not match its storage')
    await read('document.querySelector(".native-player header button").click()')
    await visible(1)
    assert.equal(await read('document.querySelector(".native-stage").querySelector("img:not([hidden]),video:not([hidden])") === null'), true)
    await delay(1200)
    const after = await sample()
    assert.ok(after.every((row,i)=>row.launch===counters[i].launch && row.marker===counters[i].marker &&
      row.frames>counters[i].frames && row.taps===counters[i].taps))
    await read('document.querySelector(".native-player header button").click()')
    await visible(2)
    console.log('Desktop isolated partition, two simultaneous Android Counter pictures, independent pause and resume verified')
  } finally {
    if (mock) host.kill()
    else host.stdin.end()
    try { await running?.close() }
    finally { await rm(directory, {recursive:true,force:true,maxRetries:10}) }
  }
}
check().catch(error => { console.error(error.message); process.exitCode = 1 })
