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
    const button = '<button>'+text+'</button>'
    await load(button+'<button>เริ่มเล่น</button>')
    assert.equal((await inspect(command))[0],command)
    assert.equal(await inspect(command==='CONTINUE'?'REPLAY':'CONTINUE'),null)
    assert.equal(await inspect('START'),null)
    await load('<div role="dialog"><h2>แพ้</h2>'+button+'</div>')
    assert.equal((await inspect(command))[0],command)
    for (const html of [button+button, button+join, button+'<div role="dialog">อื่น ๆ</div>',
      '<button disabled>'+text+'</button>', '<button hidden>'+text+'</button>',
      '<button aria-disabled="true">'+text+'</button>', '<p>'+text+'</p>',
      button+'<div style="position:fixed;inset:0"></div>']) {
      await load(html)
      assert.equal(await inspect(command),null,html)
    }
  }
  // Mixed panes must expose only the requested button. A probe does not press it.
  const panes = [join, room, '<button>ดำเนินการต่อ</button>', '<button>เล่นกับเพื่อนอีกครั้ง</button>', '<p>แพ้</p>']
  const commands = ['INVITE','START','CONTINUE','REPLAY']
  await page.evaluate(()=>{ window.presses=0; document.addEventListener('click',()=>window.presses++) })
  for (const [i, html] of panes.entries()) {
    await load(html)
    for (const cmd of commands) {
      const hit = await inspect(cmd)
      assert.equal(hit?.[0] ?? null, commands[i] === cmd ? (cmd === 'INVITE' ? 'JOIN' : cmd) : null)
    }
    await load(html+'<div class="cf-turnstile">Verify</div>')
    for (const cmd of commands) assert.equal(await inspect(cmd), null)
  }
  assert.equal(await page.evaluate(()=>window.presses),0)
  await load(room)
  assert.equal((await inspect('START'))[0],'START')
  assert.equal(await inspect('INVITE'),null)
  for (const state of ['ปิดการเชิญจากทุกคน','เปิดการเชิญจากทุกคน','ปิด การเชิญจากทุกคน','เปิด<br>การเชิญจากทุกคน']) {
    await load('<p>ผู้เล่น เข้าร่วม</p><button>'+state+'</button>' +
      '<div tabindex="0" style="cursor:pointer">เริ่มเกม</div>')
    const [kind,x,y] = await inspect('START')
    assert.equal(kind,'START')
    assert.equal(await page.evaluate(([x,y]) => document.elementFromPoint(x*innerWidth,y*innerHeight).innerText,[x,y]),'เริ่มเกม')
    assert.equal(await inspect('INVITE'),null)
    await load('<button>'+state+'</button>')
    assert.equal(await inspect('START'),null)
  }
  for(const html of [
    '<button>เริ่มเล่น</button><button>เล่นทันที</button>', '<span>เริ่มเกม</span>', '<button>เริ่มเกม</button>',
    room+'<button>เริ่มเกม</button>', room+'<iframe></iframe>', room.replace('>เริ่มเกม',' disabled>เริ่มเกม'),
    room+'<div style="position:fixed;inset:0"></div>', room+join]) {
    await load(html)
    assert.equal(await inspect('START'),null,html)
  }
  await load('<button aria-label="คำเชิญใหม่"> </button><button>ข้อความ</button>')
  assert.equal((await inspect('INVITE'))[0],'ENVELOPE')
  await load('<button aria-label="คำเชิญใหม่">✉</button><button aria-label="ข้อความ">✉</button>')
  assert.equal((await inspect('INVITE'))?.[0],'ENVELOPE', 'Invitation name on the icon button')
  for (const content of ['<button>✉</button>', '<button aria-label="ข้อความ">✉</button>',
    '<button aria-label="คำเชิญใหม่">ยกเลิก</button>']) {
    await load(content)
    assert.equal(await inspect('INVITE'),null,content)
  }
  // Two distinct targets in one pane. The button only exists after opening the envelope.
  await page.setViewportSize({width:176,height:396})
  const envelope = '<button id="mail"><span role="img" aria-label="คำเชิญเล่นเกม" style="display:block;width:25px;height:22px"></span></button>'
  await load(envelope + envelope)
  assert.equal(await inspect('INVITE'), null)
  await load(envelope.replace('คำเชิญเล่นเกม','ข้อความ'))
  assert.equal(await inspect('INVITE'), null)
  await load(envelope)
  await page.evaluate(html => {
    window.taps = []
    document.querySelector('#mail').onclick = () => {
      window.taps.push('envelope')
      document.body.innerHTML = html
      for (const button of document.querySelectorAll('button')) button.onclick = () => window.taps.push(button.textContent)
    }
  }, join)
  for (const target of ['ENVELOPE','JOIN']) {
    const [kind,x,y] = await inspect('INVITE')
    assert.equal(kind,target)
    assert.deepEqual(await inspect('INVITE',false,x,y),[kind,x,y])
    await page.mouse.click(x*176,y*396)
  }
  assert.deepEqual(await page.evaluate(() => window.taps), ['envelope','เข้าร่วม'])
  await page.setViewportSize({width:360,height:800})
  await load(join)
  assert.equal((await inspect('INVITE'))[0],'JOIN')
  await load(join.replace('คำเชิญใหม่','อื่น ๆ'))
  assert.equal(await inspect('INVITE'),null)
  // Local HTML games can paint the envelope as an unnamed image without a canvas.
  // Only request visual recognition here. The native result must hit that image again.
  const icon = '<div tabindex="0" style="position:absolute;left:18px;top:520px;width:40px;height:40px;cursor:pointer">' +
    '<img alt="" style="display:block;width:40px;height:40px;pointer-events:none"></div>'
  const picture = ['FRAME',0,0,1,1,'ENVELOPE']
  for (const html of [icon, icon.replace(/<img[^>]+>/,'<div style="width:40px;height:40px;background-image:url(data:,x)"></div>')]) {
    await load(html)
    assert.deepEqual(await inspect('INVITE'),picture)
    assert.deepEqual(await inspect('INVITE',false,.105,.67),picture)
    assert.equal(await inspect('INVITE',false,.8,.67),null,'tap must stay on the icon')
    assert.equal(await inspect('START'),null)
    await load(html+'<div style="position:fixed;inset:0"></div>')
    assert.equal(await inspect('INVITE',false,.105,.67),null,'covered image')
  }
  for (const html of [icon.replace('tabindex','aria-disabled="true" tabindex'),
    icon.replace('alt=""','alt="ข้อความ"'), icon.replace('tabindex','aria-label="ข้อความ" tabindex'),
    icon+'<iframe></iframe>', icon+'<div role="dialog">อื่น ๆ</div>',
    '<div>ผู้เล่น เข้าร่วม</div>', '<div tabindex="0">เข้าร่วม</div>']) {
    await load(html)
    assert.equal(await inspect('INVITE'),null,html)
  }
  const webJoin = '<div role="dialog"><div>คำเชิญใหม่</div><div>เชิญคุณให้เล่น</div>' +
    '<div tabindex="0" style="cursor:pointer">ยกเลิก</div><div tabindex="0" style="cursor:pointer">เข้าร่วม</div></div>'
  await load(webJoin)
  assert.equal((await inspect('INVITE'))?.[0],'JOIN')
  await load(webJoin.replace('ยกเลิก','ปิด'))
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
  await page.evaluate(()=>{window.wutTab={roomReady:()=>false,info:()=>({url:'https://www.wolvesville.com/?play',status:'Online'})}})
  assert.equal(await inspect('INVITE',true),null,'stale background picture is never a touch target')
  await page.evaluate(()=>{window.wutTab.roomReady=()=>true})
  assert.deepEqual(await inspect('INVITE',true),['FRAME',0,.05,1,.9])
  await page.evaluate(()=>{window.wutTab.info=()=>({url:'https://www.wolvesville.com/?play',status:'Offline'})})
  assert.equal(await inspect('INVITE',true),null)
  console.log('Room probe passed · exact Thai actions, wrong lobby, obstructed controls, canvas, origin and remote frame')
} finally {await browser.close()}
