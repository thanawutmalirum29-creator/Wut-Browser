import {createServer} from 'vite';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const server=await createServer({root:process.cwd(),server:{host:'127.0.0.1',port:0},plugins:[{name:'fixture',configureServer(s){s.middlewares.use('/__display',(_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<html lang="th"><body></body></html>')})}}]});
await server.listen();const browser=await chromium.launch({executablePath:process.env.WUT_CHROMIUM});
try{
 const page=await browser.newPage({viewport:{width:1100,height:750}});
 await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/__display');
 await page.evaluate(async()=>{
  document.body.innerHTML='<article class="pane" data-tab-id="test" style="height:700px;width:1000px"><strong>Fixture</strong><button data-close-pane></button></article>';
  window.WutKeyboard={hide(){},focusLocal(){}};
  const {appPlayer,listApps,appButton}=await import('/src/shared-apps.ts');
  const app='a'.repeat(64),lease='b'.repeat(64),stream='c'.repeat(64),host='d'.repeat(64);
  const c=document.createElement('canvas');c.width=320;c.height=180;const ctx=c.getContext('2d');ctx.fillStyle='#44aa77';ctx.fillRect(0,0,320,180);
  const jpeg=c.toDataURL('image/jpeg').split(',')[1];
  window.opens=0;window.frameCount=0;window.onlyApps=false;window.viewOnly=false;window.chosen=null;window.nav=[];window.privateScreen=false;window.nextFailure=false;window.leaves=0;window.expired=false;window.input=[];
  const send=async r=>{
   if(r.action==='list'&&window.expired)throw Object.assign(Error('expired'),{status:403});
   if(r.action==='list')return{lease,mode:window.viewOnly?'view':'control',apps:window.onlyApps?[{id:'f'.repeat(64),name:'Fixture app'}]:[{id:app,tab:app,name:'หน้าจอโทรศัพท์',fullDisplay:true,fullMode:'snapshot'}]};
   if(r.action==='open'){window.opens++;return{stream,maxEdge:960,maxFps:15}}
   if(r.action==='frame'){
    if(window.nextFailure){window.nextFailure=false;throw Object.assign(Error('temporarily unavailable'),{status:503});}
    if(window.privateScreen)return{state:'hidden',reason:'display-private'};
    await new Promise(r=>setTimeout(r,2600));
    if(window.privateScreen)return{state:'hidden',reason:'display-private'};
    window.frameCount++;return{state:'ready',frame:'e'.repeat(64),jpeg,captureMs:2500,frameAgeMs:0};
   }
   if(r.action==='navigate'){window.nav.push(r.kind);return{accepted:true};}
   if(r.action==='input'){window.input.push([r.x,r.y]);return{accepted:true};}
   if(r.action==='leave'){window.leaves++;window.expired=true;return{};}
   throw Error('Unexpected '+r.action);
  };
  document.body.append(appButton({host,device:'fixture',label:'Host'},'native',send,t=>window.chosen=t,()=>{}));
  const rows=await listApps({host,device:'fixture',label:'Host'},send);
  window.tab=rows[0].tab;
  window.player=appPlayer(document.querySelector('.pane'),window.tab,send,()=>{},()=>{},()=>{},()=>{});
  window.player.show(true);
 });
 await page.waitForFunction(()=>window.frameCount===1&&document.querySelector('.app-player img').hidden===false);
 assert.equal(await page.locator('.app-transport').innerText(),'JPEG');
 assert.equal(await page.locator('.app-scope').innerText(),'ทั้งโทรศัพท์');
 assert.equal(await page.locator('.app-permission').innerText(),'อนุญาตควบคุม');
 await page.locator('.app-entry').click();
 await page.getByRole('heading',{name:'แชร์ทั้งโทรศัพท์',exact:true}).waitFor();
 await page.getByRole('heading',{name:'แชร์เฉพาะแอป',exact:true}).waitFor();
 await page.getByRole('button',{name:'เปิดทั้งโทรศัพท์ · JPEG · อนุญาตควบคุม'}).click();
 assert.equal(await page.evaluate(()=>window.chosen.fullDisplay),true);
 await page.evaluate(()=>{window.onlyApps=true;window.viewOnly=true;});
 await page.locator('.app-entry').click();
 await page.getByText('ยังไม่เปิดสิทธิ์ ให้เจ้าของเปิดแชร์ทั้งโทรศัพท์ใน Android').waitFor();
 await page.getByRole('button',{name:'Fixture app · ดูอย่างเดียว'}).click();
 assert.equal(await page.evaluate(()=>window.chosen.fullDisplay),false);
 await page.evaluate(()=>{window.onlyApps=false;window.viewOnly=false;});
 assert.equal(await page.evaluate(()=>window.tab.fullDisplay),true);
 // Original request-start TTL would blank the first picture before the
 // second 2.6s capture finished. Fresh authenticated host-age metadata
 // prevents that without extending the verified frame-age limit.
 await page.waitForTimeout(2100);
 assert.equal(await page.locator('.app-player img').isVisible(),true);
 await page.waitForFunction(()=>window.frameCount>=2);
 await page.getByRole('button',{name:'Home',exact:true}).click();
 await page.waitForFunction(()=>window.nav.includes('home'));
 await page.evaluate(()=>{window.nextFailure=true;});
 await page.waitForTimeout(3400);
 assert.equal(await page.evaluate(()=>window.opens),1,'transient failure must not reopen host');
 await page.evaluate(()=>{window.privateScreen=true;});
 await page.waitForFunction(()=>document.querySelector('.app-player img').hidden===true&&document.querySelector('.app-player header span').textContent.includes('หน้าจอส่วนตัว'));
 assert.equal(await page.evaluate(()=>window.opens),1);
 await page.evaluate(()=>{window.privateScreen=false;window.player.show(false);});
 await page.waitForFunction(()=>document.querySelector('.app-player img').hidden);
 await page.evaluate(()=>window.player.show(true));
 await page.waitForFunction(()=>window.opens===2&&!document.querySelector('.app-player img').hidden);
 assert.equal(await page.evaluate(()=>window.leaves),0,'background/resume must retain the local consent');
 await page.locator('.app-player img').click();
 await page.waitForFunction(()=>window.input.length===1);
 await page.evaluate(()=>window.player.restart());
 await page.waitForFunction(()=>window.opens===3&&!document.querySelector('.app-player img').hidden);
 assert.equal(await page.evaluate(()=>window.leaves),0,'explicit reconnect must not revoke the consent');
 await page.evaluate(()=>window.player.close());
 await page.waitForFunction(()=>window.leaves===1);
 console.log('PASS: full-display listing, actual JPEG badge, slow frame continuity, token-bound Home, transient retry, privacy pause');
}finally{await browser.close();await server.close()}
