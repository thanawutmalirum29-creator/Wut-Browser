// One PWA page, two separately authorized, direct broker connections.
// --mock uses two synthetic pictures with identical catalog instance IDs.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {chromium,webkit,devices} from 'playwright';

const targets=process.argv.slice(2);
const mock=targets.length===1 && targets[0]==='--mock';
if(!mock) {
  assert.equal(targets.length,2);
  assert.notEqual(targets[0].split(':')[0],targets[1].split(':')[0]);
}
const engine=process.env.WUT_RECEIVER_ENGINE || 'chromium';
const hosts=['a','b'].map((name,i)=>{
  const file=mock?'mock_broker.py':'android_broker.py';
  const worker=spawn(process.env.WUT_PYTHON || 'python3',[
    fileURLToPath(new URL('../../native/tests/'+file,import.meta.url)),
    '--grid-'+name,...(mock?[]:[targets[i]])
  ],{stdio:['pipe','pipe','inherit']});
  const lines=createInterface({input:worker.stdout})[Symbol.asyncIterator]();
  async function reply(command){
    if(command) worker.stdin.write(command+'\n');
    const line=await lines.next();
    if(line.done) throw Error('Broker stopped');
    return line.value;
  }
  return {worker,reply,origin:'http://127.0.0.1:'+(18436+i),sample:async()=>JSON.parse(await reply('sample'))[0]};
});
let browser;
try {
  const [a,b]=hosts;
  const codes=await Promise.all(hosts.map(h=>h.reply()));
  browser=await ({chromium,webkit})[engine].launch({
    executablePath:process.env['WUT_TEST_'+engine.toUpperCase()+'_EXECUTABLE']
  });
  const page=await browser.newPage({...devices['iPad Pro 11 landscape'],locale:'th-TH'});
  const errors=[],auth=[],input=[];
  page.setDefaultTimeout(35000);
  page.on('pageerror',err=>errors.push(err.name));
  page.on('websocket',ws=>ws.on('framesent',({payload})=>{
    const m=JSON.parse(payload);
    const index=hosts.findIndex(h=>ws.url()===h.origin.replace(/^http/,'ws')+'/native');
    if(m.signature) auth.push({index,ok:m.token===codes[index],key:m.key});
    if(m.op==='event' && m.kind==='down') input.push(index);
  }));
  await page.route(/^https?:/,r=>r.request().url().startsWith(a.origin+'/')?r.continue():r.abort());
  await page.goto(a.origin+'/#wut-native');
  const center=page.locator('.native-center[open]');
  const picture='.native-stage :is(video,img):not([hidden])';
  const panes=page.locator('.pane[data-kind=native]');
  for(const [i,host] of hosts.entries()){
    if(i) {
      await page.click('#new-tab');
      await page.click('#native-open');
      await center.locator('select').selectOption(host.origin);
    }
    await center.locator('input[type=password]').fill(codes[i]);
    await center.getByRole('button',{name:'เชื่อมต่อ',exact:true}).click();
    await center.getByText('เปิดจอ',{exact:true}).click();
    await panes.nth(i).locator(picture).waitFor();
  }
  assert.ok(auth.length===2 && auth.every((r,i)=>r.ok && r.index===i) && auth[0].key!==auth[1].key);
  await page.click('#room-ball');
  await page.locator('#room-panel button').filter({hasText:'แบ่งหน้าจอ'}).click();
  await page.click('#split-sheet [data-count="2"]');
  const left=panes.first(),right=panes.nth(1);
  await Promise.all([left.locator(picture).waitFor(),right.locator(picture).waitFor()]);
  assert.notEqual(await left.getAttribute('data-tab-id'),await right.getAttribute('data-tab-id'));
  if(mock) assert.equal(await left.getAttribute('data-native-instance'),await right.getAttribute('data-native-instance'));
  await page.setViewportSize({width:834,height:1194});
  await page.waitForFunction(()=>[...document.querySelectorAll('.native-stage')].every(s=>s.clientWidth && s.clientHeight));
  const before=mock?null:await b.sample();
  const lost=once(a.worker,'exit');
  a.worker.kill();
  await lost;
  await left.locator(picture).waitFor({state:'hidden'});
  await right.locator(picture).waitFor();
  await right.locator('.native-stage').tap();
  await page.waitForTimeout(1500);
  assert.deepEqual(input,[1]);
  if(!mock){
    const after=await b.sample();
    assert.ok(before.marker===after.marker && before.launch===after.launch && after.frames>before.frames);
    assert.equal(after.taps,(before.taps||0)+1);
  }
  if(mock){
    // A second launcher has not authenticated to A. It must not inherit
    // discovered hosts, old account labels or an open stream from the first.
    await page.tap('#room-ball');
    await page.tap('#room-panel [data-quick-action="Menu"]');
    await page.tap('[data-menu=profiles]');
    await page.click('#new-profile',{timeout:8000});
    await page.fill('#profile-name','Second');
    await page.click('#dialog-form button[type=submit]');
    await page.waitForSelector('.profile-tab:nth-child(2)[aria-selected=true]',{state:'attached'});
    assert.equal(await page.locator('.native-center option[value="'+b.origin+'"]').count(),0);
    assert.equal(await page.locator('.native-center article').count(),0);
    assert.equal(await page.locator('.native-stage :is(video,img):not([hidden])').count(),0);
    assert.equal(auth.length,2);
  }
  assert.deepEqual(errors,[]);
  console.log(engine,mock?'mock with duplicate IDs':'Android Counter','two brokers, separate keys, same grid, rotation and survivor input verified');
} finally {
  await browser?.close();
  for(const {worker} of hosts) if(worker.exitCode===null && !worker.killed){
    if(mock) worker.kill(); else worker.stdin.end();
  }
}
