// Real Counter -> private display -> broker -> built receiver. No external requests.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {chromium, webkit} from 'playwright';

const engine = process.env.WUT_RECEIVER_ENGINE || 'chromium';
const host = spawn(process.env.WUT_PYTHON || 'python3', [
  fileURLToPath(new URL('../../native/tests/android_broker.py', import.meta.url)), ...process.argv.slice(2)
], {stdio:['pipe','pipe','inherit']});
const lines = createInterface({input:host.stdout})[Symbol.asyncIterator]();
const reply = async command => {
  if (command) host.stdin.write(command+'\n');
  const line = await lines.next();
  if (line.done) throw Error('Counter broker stopped');
  return line.value;
};
const sample = async () => JSON.parse(await reply('sample'));
const observer = async (predicate, timeout=15000) => {
  const end = Date.now()+timeout;
  do {
    const rows = await sample();
    if (predicate(rows)) return rows;
    await new Promise(resolve=>setTimeout(resolve,250));
  } while (Date.now()<end);
  console.error('Counter input state', (await sample()).map(({taps,contacts,keys,focused,resumed})=>
    ({taps,contacts,keys,focused,resumed})));
  throw Error('Missing Android Counter transition: '+predicate.toString());
};
let browser;
try {
  const token = await reply();
  browser = await ({chromium,webkit})[engine].launch({
    executablePath:process.env['WUT_TEST_'+engine.toUpperCase()+'_EXECUTABLE']
  });
  const page = await browser.newPage({viewport:{width:1180,height:820}, locale:'th-TH',
    hasTouch:true, serviceWorkers:'block'});
  page.setDefaultTimeout(30000);
  const base = 'http://127.0.0.1:18432';
  await page.route(/^https?:/,r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
  const errors = [];
  page.on('pageerror',e=>errors.push(e.name));
  await page.addInitScript(()=>{
    const WS=window.WebSocket;
    window.WebSocket = class extends WS {
      constructor(...args){
        super(...args);
        if (new URL(this.url).pathname==='/native') window.counterSocket=this;
      }
    };
  });
  await page.goto(base+'/#wut-native');
  const center = page.locator('#native-center');
  const menu = async () => { await page.click('#new-tab'); await page.click('#native-open'); };
  const open = n=>center.locator('article').nth(n).getByText('เปิดจอ',{exact:true}).click();
  await center.waitFor({state:'visible'});
  await center.locator('input').fill(token);
  await center.getByRole('button',{name:'เชื่อมต่อ',exact:true}).click();
  await open(0);
  const panes = page.locator('[data-kind=native]');
  const first = panes.nth(0), second = panes.nth(1);
  async function picture(p){
    const media = p.locator('.native-stage :is(video,img):not([hidden])');
    await media.waitFor({state:'visible'});
    return media.evaluate(el=>el.tagName==='IMG'?'JPEG':'WebRTC');
  }
  await picture(first);
  await menu();
  await open(1);
  const split = async n=>{
    await page.click('#room-ball');
    await page.locator('#room-panel button').filter({hasText:'แบ่งหน้าจอ'}).click();
    await page.click('#split-sheet [data-count="'+n+'"]');
  };
  await split(2);
  await Promise.all([picture(first),picture(second)]);
  console.log(engine, 'two visible streams', await picture(first), await picture(second));
  const initial = await sample();
  assert.ok(initial[0].marker!==initial[1].marker);
  const taps = r=>r.taps||0;
  const stable = rows => rows.every((r,n)=>r.marker===initial[n].marker && r.launch===initial[n].launch);
  const checkPixels = async (pane,index)=>{
    const matched = await pane.locator('.native-stage :is(video,img):not([hidden])').evaluate((el,expected)=>{
      const canvas=document.createElement('canvas');
      canvas.width=360; canvas.height=720;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(el,0,0,360,720);
      let actual=0;
      for(let i=0;i<18;i++) if(ctx.getImageData(i*20+10,120,1,1).data[1]>127) actual|=1<<i;
      return actual===expected;
    }, 0x10000|parseInt(initial[index].marker.slice(0,4),16));
    assert.ok(matched, 'Counter pixels do not match Android storage for pane '+index);
  };
  await checkPixels(first,0);
  await checkPixels(second,1);
  await first.locator('.native-stage').tap();
  // A Playwright tap can complete before Android assigns key focus.
  // Observe that single tap and focus on both sides before pressing the key.
  const selected=await observer(([a])=>taps(a)===taps(initial[0])+1 && a.focused===1);
  assert.ok(stable(selected) && taps(selected[1])===taps(initial[1]) && selected.every(r=>!r.keys && !r.contacts));
  assert.ok(await first.locator('.native-stage').evaluate(el=>document.activeElement===el && el.classList.contains('native-active')));
  await page.keyboard.down('a');
  const held=await observer(([a])=>a.keys===1);
  assert.ok(stable(held) && taps(held[0])===taps(initial[0])+1 && taps(held[1])===taps(initial[1]) && held[1].keys===0);
  await second.locator('.native-stage').tap();
  await page.keyboard.up('a');
  const switched=await observer(([a,b])=>a.keys===0 && taps(b)===taps(initial[1])+1);
  assert.ok(stable(switched) && taps(switched[0])===taps(held[0]) && switched[1].keys===0);
  console.log(engine,'Android input and focus switch verified');
  await first.getByText('พักภาพ',{exact:true}).click();
  await picture(second);
  const resumed = await observer(rows=>rows.every((r,n)=>r.frames>switched[n].frames));
  assert.ok(stable(resumed));
  await first.getByText('ส่งภาพ',{exact:true}).click();
  await picture(first);
  await page.evaluate(()=>window.counterSocket.close());
  await first.locator('.native-stage :is(video,img):visible').waitFor({state:'hidden'});
  await Promise.all([picture(first),picture(second)]);
  assert.ok(stable(await sample()));
  assert.equal(await panes.count(),2);
  await checkPixels(first,0);
  await checkPixels(second,1);
  console.log(engine,'Counter runs retained through viewer reconnect');
  const disruptions=process.env.WUT_TEST_RECONNECT==='1'?['reconnect']:[];
  if(disruptions.length && process.env.WUT_TEST_REBOOT==='1') disruptions.push('reboot');
  for(const action of disruptions){
    const previous=await sample();
    assert.equal(await reply(action),'lost');
    await first.locator('.native-stage :is(img,video):visible').waitFor({state:'hidden'});
    await picture(second);
    assert.equal(await reply(),'recovered');
    await picture(first);
    await checkPixels(first,0);
    await checkPixels(second,1);
    const recovered=await sample();
    for(let i=0;i<2;i++){
      assert.ok(recovered[i].marker===initial[i].marker && taps(recovered[i])===taps(switched[i]));
      assert.ok(recovered[i].keys===0 && recovered[i].contacts===0);
    }
    assert.ok(recovered[1].launch===initial[1].launch && recovered[1].frames>previous[1].frames);
    if(action==='reboot') assert.notEqual(recovered[0].launch,previous[0].launch);
    console.log(engine,action==='reboot'?'Android guest rebooted':'ADB transport reconnected',
      'original storage, no repeated input, survivor intact');
  }
  assert.equal(await reply('detach'),'detached');
  await first.getByText('โฮสต์หลุด',{exact:true}).waitFor();
  await picture(second);
  await second.locator('.native-stage').tap();
  const unaffected = await observer(([,b])=>taps(b)===taps(switched[1])+1);
  assert.ok(unaffected[1].launch===initial[1].launch);
  await menu();
  await open(0);
  await picture(first);
  const final=await sample();
  assert.ok(final[0].marker===initial[0].marker && final[1].launch===initial[1].launch);
  assert.deepEqual(errors,[]);
  console.log(engine,'Independent bridge detach, survivor input and manual reopen verified');
} finally {
  host.stdin.end();
  await browser?.close();
}
