// Isolated UI test, no accounts, host, game, or network.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { chromium } from 'playwright';
const source = name => stripTypeScriptTypes(readFileSync(new URL('../src/'+name+'.ts',import.meta.url),'utf8'));
const browser = await chromium.launch({executablePath:process.env.WUT_CHROMIUM});
try {
  const page = await browser.newPage({viewport:{width:900,height:720}});
  await page.setContent('<html lang="th"><body></body></html>');
  await page.addStyleTag({content:readFileSync(new URL('../src/shared-apps.css',import.meta.url),'utf8')});
  await page.addScriptTag({content:source('page-fit')});
  await page.addScriptTag({content:source('game-screens').replace('export function gameButton','function gameButton')});
  await page.evaluate(() => {
    const image=document.createElement('canvas');
    image.width=120; image.height=180;
    const jpeg=image.toDataURL('image/jpeg').split(',')[1];
    window.calls=[];
    window.control=true;
    window.count=12;
    window.sent=false;
    window.failNext=false;
    const send=async data => {
      calls.push(data);
      if(data.action==='list'){
        if(failNext){window.failNext=false;throw Error('lost reply');}
        return {control, screens:Array.from({length:count},(_,i)=>({id:(i+1).toString(16).padStart(64,'0'),label:'Host '+(i+1)})),
          addition:sent ? {status:count===12?'waiting':'added'} : {status:'idle',ticket:'d'.repeat(64)}};
      }
      if(data.action==='request'){window.sent=true;return {status:'waiting'};}
      if(data.action==='frame')return {image:jpeg,frame:'f'.repeat(64)};
      return {};
    };
    document.body.append(gameButton('a'.repeat(64),'Host','device',send));
  });
  assert.equal(await page.evaluate(()=>window.dispatchEvent(new WheelEvent('wheel',{ctrlKey:true,cancelable:true}))),false);
  await page.locator('.app-entry').click();
  const pictures=page.locator('.shared-games img');
  await page.waitForFunction(()=>document.querySelectorAll('img[src]').length===12);
  assert.equal(await pictures.count(),12);
  await pictures.first().click();
  await page.waitForFunction(()=>calls.some(c=>c.action==='tap'));
  const point=await page.evaluate(()=>calls.find(c=>c.action==='tap'));
  assert.ok(Math.abs(point.x-.5)<.03 && Math.abs(point.y-.5)<.03);
  await page.getByText('ขอจอเพิ่ม').click();
  await page.waitForFunction(()=>sent);
  assert.equal(await pictures.count(),12);
  await page.evaluate(()=>{window.failNext=true;window.count=13;});
  await page.waitForFunction(()=>document.querySelectorAll('img[src]').length===13);
  assert.equal(await page.evaluate(()=>calls.filter(c=>c.action==='request').length),1);
  assert.ok(await page.evaluate(()=>calls.every(c=>['list','frame','tap','request'].includes(c.action))));
  await page.getByText('ตัดการเชื่อมต่อ').click();
  await page.waitForFunction(()=>!document.querySelector('dialog'));
  await page.evaluate(()=>{window.control=false});
  await page.locator('.app-entry').click();
  await page.waitForFunction(()=>document.querySelectorAll('img[src]').length===13);
  await pictures.first().click();
  assert.equal(await page.evaluate(()=>calls.filter(c=>c.action==='tap').length),1);
  assert.equal(await page.getByText('ขอจอเพิ่ม').isVisible(),false);
  console.log('Passed: 12 shared screens, request +1, lost reply, 13 on reconnect, read-only, tap mapping and zoom guard');
} finally {await browser.close();}
