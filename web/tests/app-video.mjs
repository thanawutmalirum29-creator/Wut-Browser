import {createServer} from 'vite';
import {chromium} from 'playwright';
import {execFileSync} from 'node:child_process';import assert from 'node:assert/strict';
const server=await createServer({root:process.cwd(),server:{host:'127.0.0.1',port:0},plugins:[{name:'fixture',configureServer(s){s.middlewares.use('/__app-video',(_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<html lang="th"><body></body></html>')})}}]});
await server.listen();const browser=await chromium.launch({executablePath:process.env.WUT_CHROMIUM});
try{
 const p=await browser.newPage({viewport:{width:1180,height:820},hasTouch:true});
 await p.goto('http://127.0.0.1:'+server.httpServer.address().port+'/__app-video');
 // Original synthetic test pattern, no account or real host. AUD marks access
 // units; repeat headers guarantee independently decodable IDRs.
 const bytes=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=320x180:rate=30','-t','6','-c:v','libx264','-profile:v','baseline','-preset','ultrafast','-tune','zerolatency','-x264-params','aud=1:repeat-headers=1:keyint=30:min-keyint=30:scenecut=0','-f','h264','pipe:1'],{maxBuffer:8*1024*1024});
 const nals=[];
 for(let i=0;i<bytes.length-3;){
   const n=bytes[i]===0&&bytes[i+1]===0?(bytes[i+2]===1?3:bytes[i+2]===0&&bytes[i+3]===1?4:0):0;
   if(n){nals.push({at:i,header:i+n,type:bytes[i+n]&31});i+=n;}else i++;
 }
 const sps=nals.find(x=>x.type===7), starts=nals.filter(x=>x.type===9);
 assert.ok(sps&&starts.length===180);
 const data={codec:'avc1.'+bytes.subarray(sps.header+1,sps.header+4).toString('hex'),units:starts.map((a,i)=>{
   const end=starts[i+1]?.at??bytes.length;
   return {sequence:i+1,ptsUs:Math.round(i*1e6/30),key:nals.some(n=>n.at>=a.at&&n.at<end&&n.type===5),data:bytes.subarray(a.at,end).toString('base64')};
 })};
 await p.evaluate(async ({data,fullDisplay})=>{
   document.body.innerHTML='<button id="live-quality">quality</button><div id="monitor-stream" hidden><strong></strong><p></p><button></button></div><div id="workspace-view"><div class="workspace"><div id="pane-tabs"></div><div id="panes"><article class="pane" data-kind="app" data-tab-id="fixture" data-session-number="1"><strong>Fixture</strong><button data-close-pane></button></article></div></div></div>';
   document.querySelector('.workspace').style='height:700px;width:1120px';document.querySelector('.pane').style='height:650px;width:1100px';
   window.WutKeyboard={hide(){},focusLocal(){}};const {appPlayer}=await import('/src/shared-apps.ts');
   const {pictureControls}=await import('/src/stream-quality.ts');
   let opens=0,rate=30,edge=1280,generation=0;const key='b'.repeat(64),host='a'.repeat(64),lease='c'.repeat(64),stream='d'.repeat(64);
   window.events=[];window.videoEnabled=true;window.videoGrant="1".repeat(64);window.reapprove=()=>{window.videoGrant="2".repeat(64);window.videoEnabled=true;generation=0};const send=async req=>{
      window.events.push(req.action);
      if(req.action==='list')return{apps:[{id:key,name:'Fixture',fullDisplay,fullMode:fullDisplay?'video':undefined}],lease,mode:'control'};
      if(req.action==='open'){opens++;window.fixtureOpens=opens;window.negotiated=req.continuousVideo;return{stream,maxEdge:960,maxFps:3}}
      if(req.action==='frame'){
         if(window.videoEnabled&&!req.snapshotOnly&&req.rejectedVideoGrant!==window.videoGrant)return{state:'video',videoGrant:window.videoGrant,width:320,height:180,fps:30,requestedEdge:edge,requestedFps:rate};
         const c=document.createElement('canvas');c.width=320;c.height=180;
         return{state:'ready',frame:'f'.repeat(64),jpeg:c.toDataURL('image/jpeg').split(',')[1]};
      }
      if(req.action==='videoAnchor')return{state:'ready',frame:'f'.repeat(64),left:0,top:0,width:320,height:180,displayWidth:320,displayHeight:180};
      if(req.action==='videoFrames'){
         await new Promise(r=>setTimeout(r,100));
         const first=1+generation*30;
         const after=Math.max(req.after,first-1);
         const units=data.units.filter(u=>u.sequence>after).slice(0,3);
         return{state:'ready',codec:data.codec,epoch:'test'+generation,width:320,height:180,fps:30,reset:req.after===0||req.after<first-1,units,retryMs:0}
      }
      if(req.action==='videoQuality'){edge=req.edge;rate=req.fps;generation++;return{accepted:true,width:320,height:180,fps:30,requestedEdge:edge,requestedFps:rate}}
      if(req.action==='videoStop'){if(req.videoGrant===window.videoGrant)window.videoEnabled=false;return{}}
      if(req.action==='input'){window.input=[req.x,req.y];return {accepted:true}}
      if(req.action==='leave')return{};
      throw Error('unexpected '+req.action);
   };
   const pane=document.querySelector('.pane');window.paneMap=new Map([['fixture',pane]]);
   const player=appPlayer(pane,{host,device:'fixture',label:'Host',key,name:'Fixture',fullDisplay,fullMode:fullDisplay?'video':undefined},send,()=>{},()=>{},()=>{},()=>{});
   pictureControls({panes:()=>window.paneMap,profile:()=> 'main',focused:()=> 'fixture',active:()=>true,shared:()=>player,name:()=> 'Fixture',notice:()=>{},resize:()=>{}});
   window.player=player;player.show(true);
 },{data,fullDisplay:process.env.WUT_TEST_FULL_VIDEO==='1'});
 await p.waitForFunction(()=>window.player.streamState().transport==='H.264'&&window.player.streamState().online);
 assert.equal(await p.evaluate(()=>window.negotiated),true);
 await p.waitForFunction(()=>window.player.streamState().fps!=='—'&&window.events.includes('videoAnchor'));
 await p.locator('canvas.app-video').tap();
 await p.waitForFunction(()=>window.input?.length===2);
 assert.ok(await p.evaluate(()=>Math.abs(window.input[0]-.5)<.05&&Math.abs(window.input[1]-.5)<.05));
 await p.tap('#focused-quality');
 await p.tap('#picture-quality [data-boost]');
 await p.waitForFunction(()=>window.player.streamState().rate==='v60');
 assert.equal(await p.locator('#picture-quality [data-fps]').inputValue(),'v60');
 await p.tap('#picture-quality [data-height="960"]');
 await p.waitForFunction(()=>window.player.streamState().requested===960);
 await p.locator('#picture-quality [data-dismiss]').tap();
 await p.waitForFunction(()=>window.player.streamState().fps!=='—');
 const info=await p.evaluate(()=>window.player.streamState());console.log('video state',info);
 assert.equal(info.videoTargetFps,30);
 assert.equal(await p.evaluate(()=>window.fixtureOpens),1);
 if(process.env.WUT_TEST_FULL_VIDEO==='1'){
   await p.evaluate(()=>window.player.show(false));
   await p.waitForFunction(()=>!window.player.streamState().online);
   await p.evaluate(()=>window.player.show(true));
   await p.waitForFunction(()=>window.fixtureOpens===2&&window.player.streamState().online);
   assert.equal(await p.evaluate(()=>window.events.filter(x=>x==='videoStop'||x==='leave').length),0);
   await p.getByRole('button',{name:'หยุดวิดีโอ',exact:true}).tap();
   await p.waitForFunction(()=>window.events.includes('videoStop'));
   assert.equal(await p.locator('canvas.app-video').isVisible(),false);
   console.log('PASS: full display H.264 background/resume preserves consent; explicit stop revokes');
 }else{
 await p.getByRole('button',{name:'หยุดวิดีโอ',exact:true}).tap();
 await p.waitForFunction(()=>window.player.streamState().snapshot&&window.player.streamState().online);
 assert.equal(await p.locator('canvas.app-video').isVisible(),false);
 assert.equal(await p.evaluate(()=>window.player.streamState().videoStatus),'receiver-stopped');
 await p.evaluate(()=>window.reapprove());
 await p.waitForFunction(()=>window.player.streamState().transport==='H.264'&&window.player.streamState().online);
 assert.equal(await p.evaluate(()=>window.fixtureOpens),1);
 console.log('PASS: continuous video, mapped touch, requested vs negotiated FPS, resolution control, snapshot fallback, fresh host grant on same session');
 }
}finally{await browser.close();await server.close()}
