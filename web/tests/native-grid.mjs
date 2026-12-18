// Short, end-to-end overview check. Count only decoded, marker-matching
// pictures in the actual receiver. Neither WebSocket packets nor game FPS.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {chromium,webkit,devices} from 'playwright';

const targets=process.argv.slice(2);
assert.ok(targets.length>4 && new Set(targets).size===targets.length);
const engine=process.env.WUT_RECEIVER_ENGINE || 'chromium';
const broker=spawn(process.env.WUT_PYTHON || 'python3',[
  fileURLToPath(new URL('../../native/tests/android_broker.py',import.meta.url)), '--grid', ...targets
],{stdio:['pipe','pipe','inherit']});
const lines=createInterface({input:broker.stdout})[Symbol.asyncIterator]();
async function reply(command) {
  if(command) broker.stdin.write(command+'\n');
  const line=await lines.next();
  if(line.done) throw Error('Counter grid broker stopped');
  return line.value;
}
let browser;
try {
  const token=await reply();
  const initial=JSON.parse(await reply('sample'));
  const marks=initial.map(r=>0x10000|parseInt(r.marker.slice(0,4),16));
  assert.equal(new Set(marks).size,targets.length);
  browser=await ({chromium,webkit})[engine].launch({
    executablePath:process.env['WUT_TEST_'+engine.toUpperCase()+'_EXECUTABLE']
  });
  const page=await browser.newPage({...devices['iPad Pro 11 landscape'],locale:'th-TH'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.name));
  page.setDefaultTimeout(45000);
  const base='http://127.0.0.1:18432';
  await page.route(/^https?:/,r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
  await page.goto(base+'/#wut-native');
  const center=page.locator('#native-center');
  await center.locator('input[type=password]').fill(token);
  await center.getByRole('button',{name:'เชื่อมต่อ',exact:true}).click();
  await center.getByRole('button',{name:'เปิดจอที่กำลังทำงานทั้งหมด',exact:true}).click();
  await page.waitForFunction(n=>document.querySelectorAll('.pane:not([hidden]) .native-stage img:not([hidden])').length===n,
    targets.length);
  const report=await page.evaluate(async marks=>{
    const images=[...document.querySelectorAll('.pane:not([hidden]) .native-stage img:not([hidden])')];
    const start=performance.now();
    const results=images.map((image,i)=>{
      const canvas=document.createElement('canvas');
      canvas.width=120; canvas.height=240;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      const result={pictures:0,bad:0,changes:0,last:start,gap:0};
      let last='';
      const measure=()=>{
        if(image.hidden || !image.getClientRects().length || image.naturalHeight!==240) { result.bad++; return; }
        ctx.drawImage(image,0,0,120,240);
        const row=ctx.getImageData(0,40,120,1).data;
        let actual=0;
        for(let bit=0;bit<18;bit++) if(row[4*Math.floor((2*bit+1)*120/36)+1]>127) actual|=1<<bit;
        if(actual!==marks[i]) { result.bad++; return; }
        result.pictures++;
        // Counter's dot moves on the lower row. Detect a frozen picture even
        // if the same JPEG is sent repeatedly.
        const current=ctx.getImageData(0,192,120,1).data.join(',');
        if(current!==last) {
          const now=performance.now();
          result.gap=Math.max(result.gap,now-result.last);
          result.last=now;
          result.changes++;
          last=current;
        }
      };
      image.addEventListener('load',measure);
      return {result,stop:()=>image.removeEventListener('load',measure)};
    });
    await new Promise(resolve=>setTimeout(resolve,10000));
    const end=performance.now();
    return {seconds:(end-start)/1000,screens:results.map(({result,stop})=>{
      stop();
      return {pictures:result.pictures,changes:result.changes,bad:result.bad,
        maxGapMs:Math.ceil(Math.max(result.gap,end-result.last))};
    })};
  },marks);
  console.log(engine,targets.length,'Counter overview',JSON.stringify(report));
  assert.equal(report.screens.length,targets.length);
  assert.ok(report.screens.every(s=>s.bad===0 && s.changes>=2 && s.maxGapMs<=5000));
  const stages=page.locator('.pane:not([hidden]) .native-stage');
  await stages.last().tap();
  await page.waitForTimeout(1500);
  const after=JSON.parse(await reply('sample'));
  assert.equal(after.length,initial.length);
  for(const [i,r] of after.entries()) {
    assert.ok(r.launch===initial[i].launch && r.marker===initial[i].marker && r.frames>initial[i].frames);
    assert.equal(r.taps||0,(initial[i].taps||0)+Number(i===after.length-1));
    assert.equal(r.contacts,0);
  }
  // Keep all Android launches alive and exercise the receiver's normal
  // layout controls. Check the pixels of each visible pane, including video
  // after switching out of JPEG overview. Do not retry any input.
  for(const count of [16,12,8,4,2,1,0]){
    if(count>=marks.length) continue;
    await page.click('#room-ball');
    await page.locator('#room-panel button').filter({hasText:'แบ่งหน้าจอ'}).click();
    await page.click('#split-sheet [data-count="'+count+'"]');
    const expected=marks.slice(0,count || marks.length);
    await page.waitForFunction(n=>{
      const shown=document.querySelectorAll('.pane:not([hidden]) .native-stage :is(video,img):not([hidden])');
      const hidden=document.querySelectorAll('.pane[hidden] .native-stage :is(video,img):not([hidden])');
      return shown.length===n && hidden.length===0;
    },expected.length);
    const values=await page.evaluate(async ()=>{
      const media=[...document.querySelectorAll('.pane:not([hidden]) .native-stage :is(video,img):not([hidden])')];
      const canvas=document.createElement('canvas');
      canvas.width=120; canvas.height=240;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      // Image.decode() rejects if the next JPEG replaces src mid-decode.
      // Read each first *new* decoded frame inside its event, before another
      // network task can replace it. A load error or wrong marker still fails.
      return Promise.all(media.map((el,index)=>new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('No fresh frame on pane '+index)),15000);
        const sample=()=>{
          clearTimeout(timer);
          try {
            if(el.hidden || !el.getClientRects().length) throw Error('Pane hidden '+index);
            ctx.drawImage(el,0,0,120,240);
            const row=ctx.getImageData(0,40,120,1).data;
            let actual=0;
            for(let bit=0;bit<18;bit++) if(row[4*Math.floor((2*bit+1)*120/36)+1]>127) actual|=1<<bit;
            resolve(actual);
          } catch(error) { reject(error); }
        };
        if(el.tagName==='IMG'){
          const failed=()=>{clearTimeout(timer); reject(Error('JPEG decode failed on pane '+index));};
          el.addEventListener('error',failed,{once:true});
          el.addEventListener('load',()=>{el.removeEventListener('error',failed);sample();},{once:true});
        } else if(el.requestVideoFrameCallback) el.requestVideoFrameCallback(sample);
        else el.addEventListener('timeupdate',sample,{once:true});
      })));
    });
    assert.ok(values.every((value,i)=>value===expected[i]) && values.length===expected.length,
      'Unexpected Counter picture after layout change to '+expected.length);
    console.log(engine,'Counter grid pixels verified',expected.length);
  }
  const final=JSON.parse(await reply('sample'));
  assert.equal(final.length,after.length);
  assert.ok(final.every((r,i)=>r.launch===after[i].launch && r.marker===after[i].marker &&
    r.frames>after[i].frames && r.taps===after[i].taps && r.keys===0 && r.contacts===0));
  assert.deepEqual(errors,[]);
  console.log(engine,'All Counter markers advanced, isolated last-pane tap verified');
} finally {
  broker.stdin.end();
  await browser?.close();
}
