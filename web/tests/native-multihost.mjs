// Two independent broker processes and AVDs on one computer. No physical
// iPad or WAN claims. Use the same browser storage context for both origins.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {chromium,webkit,devices} from 'playwright';

const targets=process.argv.slice(2);
assert.equal(targets.length,2);
assert.notEqual(targets[0].split(':')[0],targets[1].split(':')[0]);
const engine=process.env.WUT_RECEIVER_ENGINE || 'chromium';
const hosts=targets.map((t,i)=>{
  const worker=spawn(process.env.WUT_PYTHON || 'python3',[
    fileURLToPath(new URL('../../native/tests/android_broker.py',import.meta.url)),
    i?'--host-b':'--host-a',t
  ],{stdio:['pipe','pipe','inherit']});
  const lines=createInterface({input:worker.stdout})[Symbol.asyncIterator]();
  const reply=async ()=>{
    const {value,done}=await lines.next();
    if(done) throw Error('Broker stopped unexpectedly');
    return value;
  };
  const sample=async ()=>{
    worker.stdin.write('sample\n');
    return JSON.parse(await reply())[0];
  };
  return {worker,reply,sample,origin:'http://127.0.0.1:'+(18433+i)};
});
let browser;
try {
  browser=await ({chromium,webkit})[engine].launch({
    executablePath:process.env['WUT_TEST_'+engine.toUpperCase()+'_EXECUTABLE']
  });
  const context=await browser.newContext({...devices['iPad Pro 11 landscape'],locale:'th-TH'});
  context.setDefaultTimeout(40000);
  await context.route(/^https?:/,r=>hosts.some(h=>r.request().url().startsWith(h.origin+'/'))?r.continue():r.abort());
  const errors=[];
  const picture='.native-stage :is(img,video):not([hidden])';
  for(const host of hosts){
    const invite=await host.reply();
    const page=host.page=await context.newPage();
    page.on('pageerror',e=>errors.push(e.name));
    await page.goto(host.origin+'/#wut-native');
    const center=page.locator('#native-center');
    await center.locator('input[type=password]').fill(invite);
    await center.getByRole('button',{name:'เชื่อมต่อ',exact:true}).click();
    await center.locator('article').first().waitFor();
    assert.equal(await center.locator('article').count(),1);
    await center.getByText('เปิดจอ',{exact:true}).click();
    await page.locator(picture).waitFor();
    await page.waitForFunction(async ()=>{
      const registration=await navigator.serviceWorker.getRegistration();
      return registration?.active?.state==='activated' && registration.scope===location.origin+'/';
    });
    assert.equal(await page.locator('[data-kind=native]').count(),1);
  }
  const [a,b]=hosts;
  const first=await a.sample(), before=await b.sample();
  assert.notEqual(first.marker,before.marker);
  const lost=once(a.worker,'exit');
  a.worker.kill();
  await lost;
  await a.page.locator(picture).waitFor({state:'hidden'});
  await b.page.bringToFront();
  await b.page.locator(picture).waitFor();
  await b.page.locator('.native-stage').tap();
  let current;
  const deadline=Date.now()+20000;
  do {
    await delay(300);
    current=await b.sample();
  } while (Date.now()<deadline && !(current.taps>(before.taps || 0) && current.frames>before.frames));
  assert.ok(current.marker===before.marker && current.launch===before.launch);
  assert.equal(current.taps,(before.taps||0)+1);
  assert.ok(current.frames>before.frames);
  assert.deepEqual(errors,[]);
  console.log(engine,'iPad viewport, two loopback PWA origins and Android Counters, surviving broker input verified');
} finally {
  await browser?.close();
  for(const {worker} of hosts) if(worker.exitCode===null && !worker.killed) worker.stdin.end();
}
