// Local fixtures only. No live game, accounts, Cloud server or user screenshots.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from '../cloud/node_modules/playwright-core/index.mjs'
const probe = await readFile(new URL('../app/src/main/assets/room-probe.js', import.meta.url),'utf8')
const browser = await chromium.launch({executablePath:process.env.WUT_CHROMIUM || '/usr/bin/chromium',headless:true})
try {
  const page = await browser.newPage({viewport:{width:360,height:800}})
  await page.route('**/*', route => route.fulfill({contentType:'text/html',body:'<!doctype html><body style="margin:0"></body>'}))
  const inspect = (cmd, cloud=false, x=null, y=null) => page.evaluate('('+probe+')('+JSON.stringify(cmd)+','+cloud+','+x+','+y+')')
  const load = async html => page.evaluate(html=>{ document.body.innerHTML=html },html)
  await page.goto('https://www.wolvesville.com/?play')
  const room='<button>เชิญ</button><button>เริ่มเกม</button>'
  const join='<div role="dialog"><h2>คำเชิญใหม่</h2><button>ยกเลิก</button><button>เข้าร่วม</button></div>'
  for (const [command, text] of [['CONTINUE','ดำเนินการต่อ'],['REPLAY','เล่นกับเพื่อนอีกครั้ง']]) {
    await load('<button>'+text+'</button><button>เริ่มเล่น</button>')
    assert.equal((await inspect(command))[0],command)
    assert.equal(await inspect(command==='CONTINUE'?'REPLAY':'CONTINUE'),null)
    assert.equal(await inspect('START'),null)
    await load('<button disabled>'+text+'</button>')
    assert.equal(await inspect(command),null)
  }
  await load(room)
  assert.equal((await inspect('START'))[0],'START')
  assert.equal(await inspect('INVITE'),null)
  for(const html of [
    '<button>เริ่มเล่น</button><button>เล่นทันที</button>', '<span>เริ่มเกม</span>', '<button>เริ่มเกม</button>',
    room+'<button>เริ่มเกม</button>', room+'<iframe></iframe>', room.replace('>เริ่มเกม',' disabled>เริ่มเกม'),
    room+'<div style="position:fixed;inset:0"></div>', room+join]) {
    await load(html)
    assert.equal(await inspect('START'),null,html)
  }
  await load('<button aria-label="คำเชิญใหม่"> </button><button>ข้อความ</button>')
  assert.equal((await inspect('INVITE'))[0],'ENVELOPE')
  await load(join)
  assert.equal((await inspect('INVITE'))[0],'JOIN')
  await load(join.replace('คำเชิญใหม่','อื่น ๆ'))
  assert.equal(await inspect('INVITE'),null)
  await load('<canvas width="360" height="800"></canvas>')
  assert.deepEqual(await inspect('START'),['FRAME',0,0,1,1])
  await load('<canvas width="360" height="800"></canvas><div style="position:absolute;top:0;left:0;width:100px;height:100px"></div>')
  assert.equal(await inspect('START',false,.1,.05),null)
  await page.goto('https://www.wolvesville.com.invalid/')
  await load(room)
  assert.equal(await inspect('START'),null)
  await page.goto('https://wut-cloud.invalid/receiver/unified.html')
  await load('<main><canvas id="snapshot" style="width:360px;height:800px;pointer-events:none" width="360" height="720"></canvas></main><div id="details" hidden></div>')
  await page.evaluate(()=>{window.wutTab={info:()=>({url:'https://www.wolvesville.com/?play',status:'Online'})}})
  assert.deepEqual(await inspect('INVITE',true),['FRAME',0,.05,1,.9])
  await page.evaluate(()=>{window.wutTab.info=()=>({url:'https://www.wolvesville.com/?play',status:'Offline'})})
  assert.equal(await inspect('INVITE',true),null)
  console.log('Room probe passed · exact Thai actions, wrong lobby, obstructed controls, canvas, origin and remote frame')
} finally {await browser.close()}
