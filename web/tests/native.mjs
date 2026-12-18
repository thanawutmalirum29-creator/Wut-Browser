import {chromium,webkit} from 'playwright';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const engine=process.env.WUT_RECEIVER_ENGINE || 'chromium';
const mock=spawn(process.env.WUT_PYTHON||'python3',[fileURLToPath(new URL('../../native/tests/mock_broker.py',import.meta.url))],
  {stdio:['ignore','pipe','inherit']});
let browser;
try {
  const token=await Promise.race([once(mock.stdout,'data').then(([s])=>s.toString().trim()),
    once(mock,'exit').then(()=>{throw Error('Broker did not start');})]);
  browser=await ({chromium,webkit})[engine].launch({executablePath:process.env['WUT_TEST_'+engine.toUpperCase()+'_EXECUTABLE']});
  const page=await browser.newPage({locale:'th-TH',viewport:{width:1180,height:820},hasTouch:true,serviceWorkers:'block'});
  const errors=[],sent=[];
  if(process.env.TRACE_WUT){
    page.on("pageerror",e=>console.error(e.message));page.on("console",m=>console.error(m.text().slice(0,140)));
    page.on("websocket",ws=>{ ws.on("framesent",m=>console.log("tx",JSON.parse(m.payload).op)); ws.on("framereceived",m=>console.log("rx",typeof m.payload==="string"?JSON.parse(m.payload).op:m.payload.length)); });
  }
  page.on('pageerror',e=>errors.push(e.message));
  page.on('websocket',ws=>ws.on('framesent',({payload})=>{
    const msg=JSON.parse(payload);
    if(msg.op) sent.push(msg);
  }));
  const base='http://127.0.0.1:18431';
  await page.route(/^https?:/,route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
  await page.goto(base);
  page.setDefaultTimeout(18000);
  const center=page.locator('#native-center');
  const menu=async()=>{await page.click('#new-tab');await page.click('#native-open');};
  // Static hosting can fall back to a successful index.html for /native/status.
  // It must never ask for an invitation, nor forward one to a new origin.
  await page.route(base+'/native/status',route=>route.fulfill({status:200,body:'<html></html>'}));
  await menu();
  const address=page.locator('#native-host');
  await address.waitFor();
  const submit=page.locator('#dialog-form button[type=submit]');
  for(const value of ['http://host.lan','http://127.0.0.1:8341','https://host.lan:0','https://host.lan:',
    'https://user@host.lan','https://host.lan/#secret','https://host.lan/?secret',
    'https://host.lan/../','https://host.lan:99999','https://appassets.androidplatform.net']){
    await address.fill(value);
    assert.equal(await submit.isEnabled(),false);
  }
  assert.equal(await center.locator('input').count(),0);
  await page.evaluate(()=>{ window.open=(...args)=>{window.hostArgs=args;return null;}; });
  await address.fill('https://192.168.1.20:8341/');
  await submit.click();
  assert.deepEqual(await page.evaluate(()=>window.hostArgs),
    ['https://192.168.1.20:8341/#wut-native','_blank','noopener,noreferrer']);
  await page.unroute(base+'/native/status');
  await menu();
  await center.locator('input').fill(token);
  await center.getByRole('button',{name:'เชื่อมต่อ',exact:true}).click();
  const pane=page.locator('[data-kind=native]');
  await center.locator('article button').first().click();
  await page.waitForFunction(()=>document.querySelector('.native-stage video')?.videoHeight===720 ||
    document.querySelector('.native-stage img')?.naturalHeight===720);
  console.log(engine, await page.locator('.native-stage video').evaluate(v=>v.videoHeight?'WebRTC':'JPEG fallback'));
  // Stress the JPEG fallback independently of browser WebRTC capabilities.
  await page.evaluate(()=>Object.defineProperty(window,'RTCPeerConnection',{value:undefined}));
  for(let n=1;n<18;n++){
    await menu();
    await center.locator('article').nth(n).locator('button').first().click();
  }
  for(const n of [1,2,4,6,8,9,12,16,0]){
    await page.click('#room-ball');
    await page.locator('#room-panel button').filter({hasText:'แบ่งหน้าจอ'}).click();
    await page.click('#split-sheet [data-count="'+n+'"]');
    await page.waitForFunction(n=>document.querySelectorAll('.pane:not([hidden]) .native-stage img:not([hidden])').length===n,n||18);
  }
  assert.equal(await pane.count(),18);
  const first=pane.first(), second=pane.nth(1);
  await first.locator('select').first().selectOption('144');
  await page.waitForFunction(()=>document.querySelector('.native-stage img').naturalHeight===144);
  await first.getByText('หมุน',{exact:true}).click();
  await first.locator('.native-stage').click();
  await page.keyboard.down('a');
  await second.locator('.native-stage').click();
  await page.keyboard.up('a');
  await page.waitForTimeout(300);
  const press=sent.filter(m=>m.op==='event' && m.kind==='key');
  assert.equal(press.length,1);
  assert.equal(press[0].id,await first.getAttribute('data-tab-id'));
  assert.ok(sent.some(m=>m.op==='release' && m.id===press[0].id));
  assert.equal(new Set(sent.filter(m=>m.op==='event' && m.kind==='down').map(m=>m.id)).size,2);
  await first.getByText('พักภาพ',{exact:true}).click();
  await first.locator('img').waitFor({state:'hidden'});
  await second.locator('img').waitFor({state:'visible'});
  assert.equal(sent.filter(m=>['start','stop','restart','create'].includes(m.op)).length,0);
  const ids=await pane.evaluateAll(panes=>panes.map(p=>p.dataset.tabId));
  await page.addInitScript(()=>Object.defineProperty(window,'RTCPeerConnection',{value:undefined}));
  await page.reload();
  await menu();
  assert.equal(await pane.count(),0);
  await center.locator('input').fill(token);
  await center.getByRole('button',{name:'เชื่อมต่อ',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('[data-kind=native]').length===18);
  assert.deepEqual(await pane.evaluateAll(panes=>panes.map(p=>p.dataset.tabId)),ids);
  assert.equal(sent.filter(m=>['start','stop','restart','create'].includes(m.op)).length,0);
  assert.deepEqual(errors,[]);
  console.log(engine,'18 simulated streams, 9 simulated hosts, grid, input routing and independent pause passed');
} finally { mock.kill(); await browser?.close(); }
