import './wp-live-lab.css';
import {matchedBoardGeometry} from './wp-board-match';
type JObject=Record<string,any>;
type Transport=(value:JObject)=>Promise<unknown>;
const tr=(en:string,th:string)=>document.documentElement.lang==='th'?th:en;
const node=<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string)=>{
  const element=document.createElement(tag);if(text!==undefined)element.textContent=text;return element;
};
const object=(value:unknown):JObject=>value&&typeof value==='object'&&!Array.isArray(value)?value as JObject:{};
const button=(text:string,run:()=>void)=>{const b=node('button',text);b.type='button';b.onclick=run;return b;};
const number=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);

/** The panel is local DOM, not a clicker on the video. All values travel
 * through the authenticated selected app grant. No keys/requests persist. */
export function wpLiveLab(player:HTMLElement,send:Transport,available:()=>boolean,preferenceKey?:string){
  const panel=node('aside');panel.className='wp-live-lab';panel.hidden=true;
  const title=node('strong','WP Live Physics Lab');const status=node('div');status.setAttribute('role','status');
  const header=node('div');header.className='wp-lab-header';
  const full=button(tr('Full screen','เต็มจอ'),()=>{
    expanded=player.classList.toggle('wp-lab-expanded');
    full.textContent=player.classList.contains('wp-lab-expanded')?tr('Exit full screen','ออกเต็มจอ'):tr('Full screen','เต็มจอ');
  });
  const hide=button(tr('Close Lab','ปิด Lab'),()=>close());
  header.append(title,full,hide);
  let rev=-1,scope='',ready=false,busy=false,opened=false,epoch=0,timer=0,schema:JObject[]=[],values:JObject={};
  let latest: JObject|undefined, evidence: JObject|undefined;
  let latestAt=0, gridVisible=true, predictionVisible=true, originalVisible=true, boardExpiryTimer=0;
  let boardTimer=0, boardEnabled=false, liveMode=true, lastPreviewAt=0,recoveryTimer=0;
  let wanted=false,expanded=true,ownerStopped=false,capable=false,boardMisses=0;
  let capabilities=new Set<string>(),actualBoard:JObject|undefined,boardReceivedAt=0;
  let recording:JObject={},recordingAt=0,practiceSubmitting=false,practiceNoticeUntil=0,angleEdited=false;
  let pendingPractice:{id:string;until:number}|undefined;
  let mode:'move'|'aim'='move';
  let drag:{pointer:number;ball:JObject;index:number;startX:number;startY:number}|undefined;
  let marker:{x:number;y:number}|undefined;
  try{wanted=!!preferenceKey&&localStorage.getItem(preferenceKey)==='1';}catch{}
  function setWanted(v:boolean){wanted=v;try{if(preferenceKey){if(v)localStorage.setItem(preferenceKey,'1');else localStorage.removeItem(preferenceKey);}}catch{}}

  const controls=node('div');controls.className='wp-lab-actions';
  const approve=button(tr('Request owner consent','ขอสิทธิ์เจ้าของ'),()=>void run(async()=>{
    const r=object(await send({labAction:'authorize'}));showHost(r);
    if(r.state==='AUTHORIZED'||r.state==='PENDING_OWNER'){ownerStopped=false;schedule(50);}
  }));
  const refresh=button(tr('Refresh','ตรวจสถานะ'),()=>void run(load));
  const stop=button(tr('Stop remote','หยุดควบคุม'),()=>void run(async()=>{
    const r=await command('stop',{},-1);if(!r.ok)return;ownerStopped=true;scope='';ready=false;boardEnabled=false;clearTimeout(boardTimer);clearTimeout(recoveryTimer);rev=-1;schema=[];values={};paintFields();status.textContent=tr('Remote stopped','หยุดควบคุมแล้ว');
  }));
  controls.append(approve,refresh,stop);
  const group=node('select');group.setAttribute('aria-label','Physics parameter group');
  const search=node('input');search.type='search';search.placeholder=tr('Find parameter ID','ค้นหา ID ค่า');
  search.setAttribute('aria-label','Search WP physics parameters');
  const filters=node('div');filters.className='wp-lab-actions';filters.append(group,search);
  const fields=node('div');fields.className='wp-lab-fields';
  const changes=new Map<string,number>();
  const apply=button(tr('Apply values','ใช้ค่าทดลอง'),()=>void run(async()=>{
    if(!changes.size)return;const r=await command('setParameters',{parameters:Object.fromEntries(changes)});
    if(r.ok){changes.clear();setProfile(object(r.result));await preview();}
  }));
  const reset=button(tr('Reset','คืนเดิม'),()=>void run(async()=>{const r=await command('resetExperiment');if(r.ok){changes.clear();setProfile(object(r.result));await preview();}}));
  const save=button(tr('Save experiment','เก็บชุดทดลอง'),()=>void run(async()=>{await command('saveExperiment');}));
  const freeze=button(tr('Freeze','พักภาพ'),()=>void run(async()=>{const r=await command('freezeSnapshot',{frozen:true});if(r.ok){liveMode=false;drawActual();await preview();}}));
  const live=button(tr('Live','ภาพสด'),()=>void run(async()=>{const r=await command('freezeSnapshot',{frozen:false});if(r.ok){liveMode=true;await preview();}}));
  const view=button(tr('Preview lines','ดูเส้นทำนาย'),()=>void run(async()=>{evidence=undefined;await preview()}));
  const edits=node('div');edits.className='wp-lab-actions';edits.append(apply,reset,save,freeze,live,view);
  const actualTitle=node('strong',tr('Live board · WutFlow observations','กระดานสด · WutFlow อ่านจากเกมจริง'));
  const boardView=node('div');boardView.className='wp-lab-actions wp-lab-board-tools';
  function toggleView(label:string,initial:boolean,update:(v:boolean)=>void){
    const l=node('label');const c=node('input');c.type='checkbox';c.checked=initial;c.onchange=()=>{update(c.checked);drawActual();};l.append(c,document.createTextNode(label));boardView.append(l);
  }
  toggleView(tr('Grid','ตาราง'),true,v=>{gridVisible=v;});
  toggleView(tr('Prediction','เส้นทดลอง'),true,v=>{predictionVisible=v;});
  toggleView(tr('Original','เส้นเดิม'),true,v=>{originalVisible=v;});
  const boardInfo=node('div');boardInfo.className='wp-lab-board-info';boardInfo.setAttribute('aria-live','polite');
  const boardLegend=node('small');boardLegend.className='wp-lab-legend';
  const aimLegend=node('span',tr('White: measured aim','ขาว: มุมจริง'));aimLegend.className='wp-lab-legend-aim';
  const aLegend=node('span',tr('Blue dashed: original','ฟ้าประ: สูตรเดิม'));aLegend.className='wp-lab-legend-original';
  const bLegend=node('span',tr('Orange: experimental','ส้ม: สูตรทดลอง'));bLegend.className='wp-lab-legend-experiment';
  boardLegend.append(aimLegend,aLegend,bLegend);
  const actualStatus=node('div',tr('Waiting for observed board','รอตำแหน่งลูกจริง'));actualStatus.className='wp-lab-result';
  const actualCanvas=node('canvas');actualCanvas.width=800;actualCanvas.height=400;actualCanvas.setAttribute('aria-label','Live game ball positions and observed pockets');
  actualCanvas.className='wp-lab-live-canvas';
  const practiceStatus=node('div',tr('Practice controls require a fresh verified board.','จัดโต๊ะจริงได้เมื่อได้รับข้อมูลกระดานล่าสุดที่ยืนยันแล้ว'));practiceStatus.setAttribute('role','status');practiceStatus.className='wp-lab-result';
  const practiceControls=node('div');practiceControls.className='wp-lab-actions wp-lab-practice';
  const modeMove=button(tr('Move ball','ย้ายลูก'),()=>setMode('move'));
  const modeAim=button(tr('Rotate cue','หมุนไม้คิว'),()=>setMode('aim'));
  const ballSelect=node('select');ballSelect.setAttribute('aria-label','Practice ball');
  function numeric(label:string,min:number,max:number,step:string){
    const n=node('input');n.type='number';n.min=String(min);n.max=String(max);n.step=step;n.setAttribute('aria-label',label);n.placeholder=label;return n;
  }
  const targetX=numeric('Target X (0–2 H)',0,2,'0.001'),targetY=numeric('Target Y (0–1 H)',0,1,'0.001');
  const angle=numeric('Aim angle (degrees)',0,360,'0.1');angle.oninput=()=>{angleEdited=true;};
  const useBall=button(tr('Use ball X/Y','ใช้พิกัดลูก'),()=>{const b=actualBoard?.balls?.[Number(ballSelect.value)];if(number(b?.x)&&number(b?.y)){targetX.value=b.x.toFixed(3);targetY.value=b.y.toFixed(3);}});
  ballSelect.onchange=()=>{drawActual();};
  const moveButton=button(tr('Move to X/Y','ย้ายไป X/Y'),()=>void sendPractice('move',Number(ballSelect.value),targetX.valueAsNumber,targetY.valueAsNumber));
  const aimButton=button(tr('Rotate to angle','หมุนตามองศา'),()=>void sendPractice('aim',-1,angle.valueAsNumber,0));
  const positionFields=node('div');positionFields.className='wp-lab-actions';positionFields.append(ballSelect,targetX,targetY,useBall,moveButton);
  const angleFields=node('div');angleFields.className='wp-lab-actions';angleFields.append(angle,aimButton);
  practiceControls.append(modeMove,modeAim);
  const powerActions=node('div');powerActions.className='wp-lab-actions wp-lab-power-actions';
  powerActions.append(node('strong',tr('Shot power','แรงแทง')));
  const powerChoices=[25,50,75,100].map(v=>{const b=button(v+'%',()=>void sendPower(v));b.setAttribute('aria-pressed','false');powerActions.append(b);return {v,b};});
  const practiceHint=node('small',tr('Offline practice only. Drag a ball or point along the desired cue line; edits are confirmed by WutFlow camera frames, not by the drawing.','โต๊ะฝึกออฟไลน์เท่านั้น ลากลูกหรือแตะทิศทางไม้คิว ระบบยืนยันจากภาพจริง ไม่ใช่ภาพวาด'));
  const practicePanel=node('section');practicePanel.className='wp-lab-practice-panel';practicePanel.append(practiceControls,positionFields,angleFields,powerActions,practiceStatus,practiceHint);
  const recordingPanel=node('section');recordingPanel.className='wp-lab-practice-panel';
  const recordingStatus=node('div',tr('Recording unavailable','ยังไม่พร้อมบันทึก'));recordingStatus.setAttribute('role','status');
  const recordStart=button(tr('Record practice','อัดคลิปฝึก'),()=>void run(()=>recordCommand('startPracticeRecording')));
  const recordStop=button(tr('Stop recording','หยุดอัดคลิป'),()=>void run(()=>recordCommand('stopPracticeRecording')));
  const recordSend=button(tr('Send this clip','ส่งคลิปนี้'),()=>void run(async()=>{if(recording.state==='OFFER_READY'&&typeof recording.clipId==='string')await recordCommand('sendPracticeRecording',{clipId:recording.clipId});}));
  const recordingActions=node('div');recordingActions.className='wp-lab-actions';recordingActions.append(recordStart,recordStop,recordSend);
  recordingPanel.append(recordingActions,recordingStatus);
  const predictionTitle=node('strong',tr('Prediction A/B · matched snapshot','ทำนาย A/B · จากเฟรมกระดานเดียวกัน'));
  const canvas=node('canvas');canvas.width=800;canvas.height=400;canvas.setAttribute('aria-label','Original and experimental predicted paths');
  const result=node('div');result.className='wp-lab-result';
  const exportEvidence=button(tr('Download JSON','ดาวน์โหลดข้อมูล JSON'),()=>{
    if(!evidence)return;
    const url=URL.createObjectURL(new Blob([JSON.stringify(evidence,null,2)],{type:'application/json'}));
    const a=node('a');a.href=url;a.download='wp-lab-evidence-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  const copyEvidence=button(tr('Copy JSON','คัดลอก JSON'),()=>void (async()=>{
    if(!evidence)return;
    try{await navigator.clipboard.writeText(JSON.stringify(evidence,null,2));status.textContent=tr('Evidence copied','คัดลอกข้อมูลแล้ว');}
    catch{status.textContent=tr('Use Download JSON instead','ใช้ปุ่มดาวน์โหลด JSON แทน');}
  })());
  const evidenceActions=node('div');evidenceActions.className='wp-lab-actions';evidenceActions.append(exportEvidence,copyEvidence);

  const replayHeader=node('div');replayHeader.className='wp-lab-actions';
  const shots=node('select');shots.setAttribute('aria-label','Recorded WP shot');
  const list=button(tr('Shots','รายชื่อช็อต'),()=>void run(loadShots));
  const replay=button(tr('Replay','ทวนช็อต'),()=>void run(async()=>{if(!shots.value)return;const r=await command('replayShot',{shotId:shots.value});if(r.ok)showComparison(r);else if(r.result?.queued)pollComparison(shots.value);}));
  const compare=button(tr('Compare','ผลทวน'),()=>void run(async()=>{if(shots.value)showComparison(await command('getComparison',{shotId:shots.value},-1));}));
  replayHeader.append(shots,list,replay,compare);
  const readout=node('pre');readout.className='wp-lab-readout';readout.setAttribute('aria-label','Replay comparison and metrics JSON');
  panel.append(header,status,controls,actualTitle,boardView,actualCanvas,boardInfo,actualStatus,boardLegend,practicePanel,recordingPanel,filters,fields,edits,predictionTitle,canvas,result,replayHeader,evidenceActions,readout);
  player.append(panel);
  function showHost(r:JObject){
    status.textContent=r.state==='PAIR_PERMISSION_REQUIRED'?tr('Enable the WP setup preset for this paired device on the host; no new QR needed.','บนโฮสต์เลือก ตั้งค่า WP ครบชุด ให้เครื่องนี้ครั้งเดียว ไม่ต้องสแกน QR ใหม่'):
      (r.state==='STOPPED_ON_HOST'||r.status==='OWNER_REVOKED')?tr('Owner stopped remote tuning. Reapprove in host pairing settings.','เจ้าของหยุดจูนแล้ว ให้เปิดสิทธิ์ WP อีกครั้งจากอุปกรณ์ที่จับคู่'):
      r.state==='PENDING_OWNER'?tr('On the Android host, tap WP Lab notification and approve once.','แตะการแจ้งเตือน WP Lab บนโฮสต์ Android แล้วอนุญาตหนึ่งครั้ง'):
      r.state==='AUTHORIZED'?tr('Paired WP access: ','สิทธิ์ WP: ')+String(r.scope):
      String(r.state||'NOT_READY');
  }
  async function command(name:string,args:JObject={},expected=rev){
    const e=epoch;const r=object(await send({labAction:'command',command:name,args,requestId:crypto.randomUUID(),expectedRevision:expected}));
    if(e!==epoch||!opened)return {ok:false,status:'SUSPENDED'};
    if(number(r.appliedRevision))rev=r.appliedRevision;
    if(r.status==='STALE_REVISION') {status.textContent=tr('Revision changed; refresh before applying.','ค่าถูกเปลี่ยนแล้ว ตรวจสถานะก่อนส่งใหม่');ready=false;}
    else status.textContent=(r.ok?'OK · ':'')+String(r.status||r.state||'NOT_READY')+' · rev '+rev;
    if(r.state==='STOPPED_ON_HOST'||r.status==='OWNER_REVOKED'||r.state==='PAIR_PERMISSION_REQUIRED'){
      ownerStopped=true;ready=false;scope='';clearTimeout(recoveryTimer);actualBoard=undefined;practiceSubmitting=false;pendingPractice=undefined;showHost(r);
    }else if(r.state==='CONSENT_REQUIRED'||['RECONNECTING','NOT_AUTHORIZED','EXPIRED'].includes(r.status)){
      ready=false;actualBoard=undefined;schedule();
    }
    renderButtons();
    return r;
  }
  function setProfile(p:JObject){
    latest=undefined;latestAt=0;drawActual();values=object(p.parameters);
    result.textContent=tr('Profile ','โปรไฟล์ ')+String(p.model||'')+' · '+String(p.origin||'')+' · '+String(p.profileRevision??'');
    paintFields();
  }
  async function load(){
    const e=epoch;
    const r=object(await send({labAction:'status'}));if(e!==epoch||!opened)return;
    showHost(r);scope=String(r.scope||'');ready=false;
    if(r.state==='PENDING_OWNER'){schedule();return;}
    if(r.state!=='AUTHORIZED'){
      ownerStopped=['STOPPED_ON_HOST','PAIR_PERMISSION_REQUIRED','DENIED'].includes(r.state);
      actualBoard=undefined;boardEnabled=false;drawBoard(actualCanvas,{});renderButtons();
      if(!ownerStopped)schedule();return;
    }
    ownerStopped=false;
    const st=await command('getStatus',{},-1);if(e!==epoch||!opened)return;
    ready=st.ok===true&&st.result?.ready===true;
    capabilities=new Set(Array.isArray(st.result?.capabilities)?st.result.capabilities:[]);
    boardEnabled=ready&&capabilities.has('getBoard');
    if(!ready){
      if(ownerStopped){renderButtons();return;}
      if(st.status==='UPDATE_WUTFLOW_REQUIRED')status.textContent=tr('Update WutFlow to the paired-grant version','อัปเดต WutFlow รุ่นรองรับสิทธิ์ QR');
      else {status.textContent=tr('Waiting for authorized WutFlow Live Lab; reconnecting automatically…','รอ WutFlow Live Lab ที่ได้รับอนุญาต เชื่อมต่อใหม่อัตโนมัติ…');schedule();}
      renderButtons();return;
    }
    boardMisses=0;
    const sc=await command('getSchema',{},-1);if(e!==epoch||!opened)return;
    if(sc.ok&&Array.isArray(sc.result?.parameters)){
      schema=sc.result.parameters.filter((p:unknown)=>typeof object(p).id==='string');
      const current=group.value;
      group.replaceChildren(new Option(tr('All groups','ทุกกลุ่ม'),''));
      for(const g of new Set(schema.map(p=>String(p.group))))group.add(new Option(g,g));
      if([...group.options].some(o=>o.value===current))group.value=current;
    }
    const pr=await command('getProfile',{},-1);if(e!==epoch||!opened)return;
    if(pr.ok)setProfile(object(pr.result));else paintFields();
    renderButtons();scheduleBoard();
  }
  function renderButtons(){
    const edit=ready&&scope==='EXPERIMENT';
    for(const b of [apply,reset,save,freeze,live,view,replay])b.disabled=!edit||busy;
    list.disabled=compare.disabled=!ready||busy;
    stop.disabled=!scope||busy;
    exportEvidence.disabled=copyEvidence.disabled=!evidence||busy;
    approve.disabled=busy;refresh.disabled=busy;renderPractice();renderRecording();
  }
  function paintFields(){
    fields.replaceChildren();
    const query=search.value.toLowerCase().trim();
    for(const p of schema.filter(p=>(!group.value||p.group===group.value)&&(!query||p.id.toLowerCase().includes(query)))){
      const label=node('label');label.className='wp-lab-field';
      const info=node('span',p.id+' · '+String(p.unit||''));
      const hint=node('small',tr('Default ','เดิม ')+p.baseline+(p.editable?' · '+p.min+'…'+p.max:tr(' · Read only',' · อ่านอย่างเดียว')));
      info.append(hint);
      const input=node('input');input.type='number';input.step=p.type==='INT'?'1':'any';input.setAttribute('aria-label',p.id);
      if(number(p.min))input.min=String(p.min);if(number(p.max))input.max=String(p.max);
      input.value=String(changes.get(p.id)??values[p.id]??'');input.disabled=!ready||scope!=='EXPERIMENT'||!p.editable;
      input.oninput=()=>{
        input.setCustomValidity('');
        const v=input.valueAsNumber;
        if(number(v)&&input.validity.valid){changes.set(p.id,v);input.setCustomValidity('');}
        else {changes.delete(p.id);input.setCustomValidity('Invalid range');}
      };
      label.append(info,input);fields.append(label);
    }
    renderButtons();
  }
  group.onchange=search.oninput=paintFields;
  async function preview(){
    const r=await command('preview');
    if(r.ok){latest=object(r.result);latestAt=performance.now();drawActual();if(!evidence||evidence.kind!=="replay-comparison")evidence={kind:"preview",ack:r,parameters:{...values}};drawPreview(latest);result.textContent='Frame '+String(r.frameId??'—')+' · '+String(latest.powerPct??'—')+'% · '+(latest.complete?tr('Prediction only','คำทำนายเท่านั้น'):tr('Incomplete','ยังไม่ครบ'));}
    else if(r.status==='NOT_READY') schedulePreview();
  }
  const ballColors=['#fff','#e5bd23','#3569cb','#d6403b','#8246aa','#ef8a33','#269752','#8c3529','#171a20'];
  function drawGrid(ctx:CanvasRenderingContext2D,w:number,h:number){
    ctx.save();
    for(let i=1;i<20;i++){
      const x=i*w/20;ctx.strokeStyle=i%5===0?'rgba(255,255,255,.36)':'rgba(255,255,255,.14)';
      ctx.lineWidth=i%5===0?1.4:1;ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke();
    }
    for(let i=1;i<10;i++){
      const y=i*h/10;ctx.strokeStyle=i%5===0?'rgba(255,255,255,.36)':'rgba(255,255,255,.14)';
      ctx.lineWidth=i%5===0?1.4:1;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();
    }
    ctx.font='bold 15px sans-serif';ctx.fillStyle='#e2edf2';ctx.textAlign='center';ctx.textBaseline='top';
    for(let i=2;i<20;i+=2)ctx.fillText((i/10).toFixed(1),i*w/20,11);
    ctx.textAlign='left';ctx.textBaseline='middle';
    for(let i=2;i<10;i+=2)ctx.fillText((i/10).toFixed(1),12,i*h/10);
    ctx.font='bold 14px sans-serif';ctx.textAlign='right';ctx.fillText('X 2.0H',w-12,18);
    ctx.textAlign='left';ctx.fillText('Y 1.0H',12,h-18);ctx.restore();
  }
  function drawBoard(target:HTMLCanvasElement,board:JObject,grid=false){
    const ctx=target.getContext('2d');if(!ctx)return;
    const w=target.width,h=target.height,x=(v:number)=>v*w/2,y=(v:number)=>v*h;
    ctx.fillStyle='#16515b';ctx.fillRect(0,0,w,h);if(grid)drawGrid(ctx,w,h);ctx.strokeStyle='#bb794f';ctx.lineWidth=9;ctx.strokeRect(5,5,w-10,h-10);
    for(const p of Array.isArray(board.pockets)?board.pockets:[]){if(!Array.isArray(p)||!number(p[0])||!number(p[1]))continue;ctx.fillStyle='#12151b';ctx.beginPath();ctx.arc(x(p[0]),y(p[1]),h*.035,0,Math.PI*2);ctx.fill();}
    for(const b of Array.isArray(board.balls)?board.balls:[]){
      if(!number(b.x)||!number(b.y)||!number(b.radius)||b.radius<=0)continue;
      const id=number(b.number)?b.number:null,tint=number(b.displayNumber)?b.displayNumber:null;
      const family=tint===null?null:tint>8?tint-8:tint;
      const color=family!==null?ballColors[family]||'#999':'#999';
      const radius=Math.max(3,b.radius*h);ctx.beginPath();ctx.arc(x(b.x),y(b.y),radius,0,Math.PI*2);
      ctx.fillStyle=color;ctx.fill();ctx.strokeStyle='#181d22';ctx.lineWidth=1;ctx.stroke();
      if(id!==null&&id!==0){ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(x(b.x),y(b.y),radius*.53,0,Math.PI*2);ctx.fill();ctx.fillStyle='#151515';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font=Math.max(8,radius*.85)+'px sans-serif';ctx.fillText(String(id),x(b.x),y(b.y));}
    }
  }
  function observedAngle(b:JObject){return number(b.aimDeg)?b.aimDeg:number(b.aimAngle)?b.aimAngle:null;}
  function normalizedAngle(a:number){return (a%360+360)%360;}
  function predictionMatchesBoard(b:JObject){
    if(!latest||!liveMode||latest.frozen===true||!freshBoard()||performance.now()-latestAt>2500||pendingPractice||practiceSubmitting||drag)return false;
    return matchedBoardGeometry(b,object(latest.board));
  }
  function drawPaths(target:HTMLCanvasElement,data:JObject,showOriginal=true,showExperiment=true){
    const ctx=target.getContext('2d');if(!ctx)return;ctx.save();ctx.lineWidth=3;
    for(const [key,color,dash,visible] of [['original','#57e1fa',[9,5],showOriginal],['experimental','#ffb34c',[],showExperiment]] as [string,string,number[],boolean][]){
      if(!visible)continue;ctx.strokeStyle=color;ctx.setLineDash(dash);
      for(const line of object(data[key]).lines||[]){if(!Array.isArray(line.points))continue;ctx.beginPath();let start=true;
        for(const p of line.points){if(!Array.isArray(p)||!number(p[0])||!number(p[1]))continue;
          const x=p[0]*target.width/2,y=p[1]*target.height;if(start){ctx.moveTo(x,y);start=false;}else ctx.lineTo(x,y);}
        ctx.stroke();}
    }
    ctx.restore();
  }
  function drawActual(){
    const b=actualBoard||{};drawBoard(actualCanvas,b,gridVisible);
    const ctx=actualCanvas.getContext('2d');if(!ctx)return;
    const w=actualCanvas.width,h=actualCanvas.height;
    const matching=predictionMatchesBoard(b);if(matching&&(predictionVisible||originalVisible))drawPaths(actualCanvas,latest!,originalVisible,predictionVisible);
    const observed=observedAngle(b),power=number(b.power)?b.power*100:null;
    const age=number(b.ageMs)?Math.round(b.ageMs+performance.now()-boardReceivedAt):null;
    const select=b.balls?.[Number(ballSelect.value)];
    boardInfo.textContent=[
      observed===null?tr('Aim —','มุม —'):tr('Aim ','มุม ')+normalizedAngle(observed).toFixed(1)+'°',
      number(b.cueAngle)?tr('Cue ','ไม้คิว ')+normalizedAngle(b.cueAngle).toFixed(1)+'°':'',
      power!==null?tr('Measured ','แรงจริง ')+power.toFixed(1)+'%':'',
      number(b.powerPct)?tr('Selected power ','ตั้งแรง ')+b.powerPct.toFixed(0)+'%':'',
      matching&&number(latest?.powerPct)?tr('Prediction ','แรงทำนาย ')+latest!.powerPct.toFixed(1)+'%':'',
      number(select?.x)&&number(select?.y)?tr('Selected ','ลูกที่เลือก ')+select.x.toFixed(3)+', '+select.y.toFixed(3)+'H':'',
      age!==null?age+' ms':'',
      matching?tr('Matched paths','เส้นตรงเฟรม'):tr('Waiting for matched prediction','รอเส้นที่ตรงกับภาพจริง')
    ].filter(Boolean).join(' · ');
    if(number(select?.x)&&number(select?.y)&&number(select?.radius)){ctx.strokeStyle='#a7ffba';ctx.lineWidth=2;ctx.beginPath();ctx.arc(select.x*w/2,select.y*h,select.radius*h+5,0,Math.PI*2);ctx.stroke();}
    const cue=Array.isArray(b.balls)?b.balls.find((p:JObject)=>p.number===0):undefined;
    if(cue&&number(cue.x)&&number(cue.y)&&observed!==null){
      const a=observed*Math.PI/180;
      ctx.strokeStyle='#f9f9ff';ctx.lineWidth=2;ctx.setLineDash([7,5]);
      ctx.beginPath();ctx.moveTo(cue.x*w/2,cue.y*h);ctx.lineTo((cue.x+Math.cos(a)*.65)*w/2,(cue.y+Math.sin(a)*.65)*h);ctx.stroke();ctx.setLineDash([]);
      const cueA=number(b.cueAngle)?b.cueAngle*Math.PI/180:a;
      ctx.strokeStyle='#a27c55';ctx.lineWidth=5;ctx.beginPath();
      ctx.moveTo((cue.x-Math.cos(cueA)*.07)*w/2,(cue.y-Math.sin(cueA)*.07)*h);
      ctx.lineTo((cue.x-Math.cos(cueA)*.27)*w/2,(cue.y-Math.sin(cueA)*.27)*h);ctx.stroke();
      ctx.fillStyle='#f9f9ff';ctx.font='bold 15px sans-serif';ctx.fillText(normalizedAngle(observed).toFixed(1)+'°',Math.min(w-64,Math.max(9,cue.x*w/2+14)),Math.min(h-10,Math.max(18,cue.y*h-10)));
    }
    if(marker){ctx.strokeStyle='#ffd270';ctx.lineWidth=3;ctx.setLineDash([5,4]);ctx.beginPath();ctx.arc(marker.x*w/2,marker.y*h,Math.max(7,h*.025),0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);}
  }
  function freshBoard(){
    return !!actualBoard&&typeof actualBoard.frameId==='string'&&actualBoard.source==='ANDROID_GAME_CAPTURE'&&actualBoard.stationary===true&&actualBoard.complete===true&&number(actualBoard.ageMs)&&actualBoard.ageMs>=0&&actualBoard.ageMs+performance.now()-boardReceivedAt<=1500;
  }
  function canPractice(kind:'move'|'aim'){
    return opened&&available()&&ready&&scope==='EXPERIMENT'&&!ownerStopped&&!pendingPractice&&!practiceSubmitting&&freshBoard()&&
      (kind==='move'?actualBoard?.practiceReady===true&&actualBoard.editorOpen===true&&capabilities.has('movePracticeBall'):actualBoard?.aimReady===true&&capabilities.has('aimPracticeCue'));
  }
  function setMode(next:'move'|'aim'){mode=next;marker=undefined;drag=undefined;renderPractice();drawActual();}
  function announcePractice(text:string){practiceStatus.textContent=text;practiceNoticeUntil=performance.now()+6000;}
  function renderPractice(){
    practicePanel.hidden=!capabilities.has('movePracticeBall')&&!capabilities.has('aimPracticeCue')&&!capabilities.has('setPracticePower');
    powerActions.hidden=!capabilities.has('setPracticePower');
    for(const {v,b} of powerChoices){b.disabled=!canPractice('aim')||!capabilities.has('setPracticePower');b.setAttribute('aria-pressed',String(actualBoard?.powerPct===v));}
    const blocked=(!canPractice('move')&&!canPractice('aim'));
    modeMove.disabled=practiceSubmitting||!!pendingPractice;modeAim.disabled=modeMove.disabled;
    modeMove.setAttribute('aria-pressed',String(mode==='move'));modeAim.setAttribute('aria-pressed',String(mode==='aim'));
    positionFields.hidden=mode!=='move';angleFields.hidden=mode!=='aim';
    moveButton.disabled=!canPractice('move');aimButton.disabled=!canPractice('aim');useBall.disabled=!freshBoard();
    actualCanvas.style.cursor=blocked?'default':mode==='move'?'grab':'crosshair';
    if(!practiceSubmitting&&!pendingPractice&&!drag&&!marker&&performance.now()>practiceNoticeUntil){
      if(!freshBoard())practiceStatus.textContent=tr('Waiting for fresh observed practice frame.','รอภาพจริงของโต๊ะฝึก');
      else if(mode==='move'&&!canPractice('move'))practiceStatus.textContent=tr('Open Edit in offline practice to move balls.','เปิด Edit ในโต๊ะฝึกออฟไลน์เพื่อย้ายลูก');
      else if(mode==='aim'&&!canPractice('aim'))practiceStatus.textContent=tr('Close Edit; wait until offline practice cue is ready.','ปิด Edit และรอไม้คิวพร้อม');
      else practiceStatus.textContent=mode==='move'?tr('Drag an observed ball or enter coordinates.','ลากลูกที่ตรวจพบจริงหรือกรอกพิกัด'):tr('Point from the white cue ball or enter degrees.','แตะทิศทางจากลูกขาวหรือกรอกองศา');
    }
  }
  function syncBallChoices(){
    if(!actualBoard)return;const balls=Array.isArray(actualBoard.balls)?actualBoard.balls:[];
    const keep=ballSelect.value;const old=Array.from(ballSelect.options).map(o=>o.text);
    const labels=balls.map((b:JObject,i:number)=>b.number===0?tr('White cue ball','ลูกขาว'):b.number!=null?tr('Ball ','ลูก ')+b.number:tr('Observed ball ','ลูกที่ตรวจพบ ')+(i+1));
    if(old.join('|')!==labels.join('|')){ballSelect.replaceChildren(...labels.map((v:string,i:number)=>new Option(v,String(i))));if([...ballSelect.options].some(o=>o.value===keep))ballSelect.value=keep;}
  }
  function point(e:PointerEvent){const r=actualCanvas.getBoundingClientRect();return {x:Math.min(2,Math.max(0,(e.clientX-r.left)*2/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))};}
  actualCanvas.onpointerdown=e=>{
    if(!e.isPrimary||!canPractice(mode)||!actualBoard)return;
    const p=point(e),balls=Array.isArray(actualBoard.balls)?actualBoard.balls:[];
    const i=mode==='aim'?balls.findIndex((b:JObject)=>b.number===0):balls.findIndex((b:JObject)=>number(b.x)&&number(b.y)&&number(b.radius)&&Math.hypot(b.x-p.x,b.y-p.y)<=Math.max(b.radius*1.9,.035));
    if(i<0)return;
    e.preventDefault();actualCanvas.setPointerCapture(e.pointerId);
    drag={pointer:e.pointerId,ball:{...balls[i]},index:i,startX:p.x,startY:p.y};marker=p;drawActual();
  };
  actualCanvas.onpointermove=e=>{if(drag?.pointer!==e.pointerId)return;marker=point(e);drawActual();};
  actualCanvas.onpointercancel=e=>{if(drag?.pointer!==e.pointerId)return;drag=undefined;marker=undefined;drawActual();};
  actualCanvas.onpointerup=e=>{
    if(drag?.pointer!==e.pointerId)return;const d=drag;drag=undefined;
    const p=point(e);e.preventDefault();marker=undefined;drawActual();
    if(!actualBoard||!canPractice(mode))return;
    const balls=actualBoard.balls||[],currentBall=balls[d.index];
    // The live board can change while dragging. Do not silently act on a
    // re-identified/reordered ball or replay a stale gesture.
    if(!currentBall||currentBall.number!==d.ball.number||Math.hypot(currentBall.x-d.ball.x,currentBall.y-d.ball.y)>.035){announcePractice(tr('Board changed during drag; select the ball again.','กระดานเปลี่ยนระหว่างลาก เลือกลูกใหม่'));return;}
    if(mode==='move'){targetX.value=p.x.toFixed(3);targetY.value=p.y.toFixed(3);ballSelect.value=String(d.index);void sendPractice('move',d.index,p.x,p.y);}
    else {if(Math.hypot(p.x-currentBall.x,p.y-currentBall.y)<.04)return;const deg=(Math.atan2(p.y-currentBall.y,p.x-currentBall.x)*180/Math.PI+360)%360;angle.value=deg.toFixed(1);void sendPractice('aim',d.index,deg,0);}
  };
  async function sendPractice(kind:'move'|'aim',index:number,a:number,b:number){
    if(!canPractice(kind)||!number(a)||!(kind==='move'?number(b)&&a>=0&&a<=2&&b>=0&&b<=1&&Number.isInteger(index)&&index>=0&&index<(actualBoard?.balls?.length??0):a>=0&&a<=360))return;
    const e=epoch;const selectedIndex=kind==='aim'?actualBoard!.balls.findIndex((ball:JObject)=>ball.number===0):index;const selectedBall={...actualBoard!.balls[selectedIndex]};if(!number(selectedBall.x)||!number(selectedBall.y))return;practiceSubmitting=true;marker=kind==='move'?{x:a,y:b}:undefined;renderButtons();drawActual();
    practiceStatus.textContent=tr('Sending gesture; waiting for real confirmation…','กำลังส่งคำสั่งและรอภาพจริงยืนยัน…');
    try{
      // Let an in-flight read finish, reconcile the actual observed ball, and send exactly once.
      const deadline=performance.now()+2500;
      while(busy&&performance.now()<deadline&&e===epoch)await new Promise(resolve=>setTimeout(resolve,40));
      const current=actualBoard?.balls?.[selectedIndex];
      if(e!==epoch||!opened||!available()||busy||!ready||!freshBoard()||!current||current.number!==selectedBall.number||Math.hypot(current.x-selectedBall.x,current.y-selectedBall.y)>.035||(kind==='move'?actualBoard?.practiceReady!==true||actualBoard.editorOpen!==true:actualBoard?.aimReady!==true)){announcePractice(tr('Board changed; please retry.','ภาพเปลี่ยนแล้ว ลองใหม่ได้เลย'));return;}
      const selectedFrame=actualBoard!.frameId;if(kind==='aim')angleEdited=false;
      busy=true;renderButtons();
      const args=kind==='move'?{frameId:selectedFrame,ballIndex:index,x:a,y:b}:{frameId:selectedFrame,angleDeg:(a+360)%360};
      const r=await command(kind==='move'?'movePracticeBall':'aimPracticeCue',args);
      if(e!==epoch||!opened)return;
      if(r.ok&&typeof r.result?.operationId==='string'){
        pendingPractice={id:r.result.operationId,until:performance.now()+20000};
        await practiceResult();
      }else announcePractice(tr('Gesture not confirmed: ','ยังไม่ยืนยันคำสั่ง: ')+String(r.status||r.state||'NOT_READY'));
    }catch{announcePractice(tr('Connection interrupted; inspect the actual board before trying again.','การเชื่อมต่อสะดุด ตรวจตำแหน่งจริงก่อนสั่งใหม่'));}
    finally{if(e===epoch){busy=false;practiceSubmitting=false;if(!pendingPractice)marker=undefined;drawActual();renderButtons();scheduleBoard(80);}}
  }
  async function sendPower(powerPct:number){
    if(!canPractice('aim')||!capabilities.has('setPracticePower'))return;
    const e=epoch;practiceSubmitting=true;announcePractice(tr('Setting practice power…','ตั้งแรงแทงฝึก…'));renderButtons();
    try{
      const deadline=performance.now()+2500;
      while(busy&&performance.now()<deadline&&e===epoch)await new Promise(resolve=>setTimeout(resolve,40));
      if(e!==epoch||busy||!opened||!ready||!freshBoard()||actualBoard?.aimReady!==true)return;
      busy=true;const r=await command('setPracticePower',{powerPct});
      if(e!==epoch||!opened)return;
      if(r.ok&&typeof r.result?.operationId==='string'){pendingPractice={id:r.result.operationId,until:performance.now()+20000};await practiceResult();}
      else announcePractice(tr('Power unchanged: ','ยังไม่เปลี่ยนแรง: ')+String(r.status||'NOT_READY'));
    }catch{announcePractice(tr('Check the actual setting before retrying.','ตรวจแรงจริงก่อนลองใหม่'));}
    finally{if(e===epoch){busy=false;practiceSubmitting=false;drawActual();renderButtons();scheduleBoard(80);}}
  }
  async function practiceResult(){
    const p=pendingPractice;if(!p)return;
    if(performance.now()>p.until){pendingPractice=undefined;marker=undefined;announcePractice(tr('No confirmation; inspect the actual board before retrying.','ยังไม่ได้รับผลยืนยัน ตรวจตำแหน่งจริงก่อนสั่งซ้ำ'));return;}
    const r=await command('getPracticeAction',{operationId:p.id},-1);
    if(r.ok&&r.result?.phase==='PENDING')return;
    if(r.ok&&r.result?.phase==='CONFIRMED'){
      pendingPractice=undefined;marker=undefined;
      const a=object(r.result.actual);
      announcePractice(tr('Confirmed in real game: ','เกมจริงยืนยันแล้ว: ')+(number(a.powerPct)?a.powerPct.toFixed(0)+'%':number(a.angleDeg)?a.angleDeg.toFixed(1)+'°':number(a.x)&&number(a.y)?a.x.toFixed(3)+', '+a.y.toFixed(3):String(r.result.frameId||'OK')));
    }else if(r.ok&&r.result?.phase==='FAILED'||!r.ok&&!['BUSY','NOT_READY','RECONNECTING','SUSPENDED'].includes(r.status)){
      pendingPractice=undefined;marker=undefined;announcePractice(tr('Not confirmed: ','ยังไม่ยืนยัน: ')+String(r.result?.reason||r.status||'FAILED'));
    }
  }
  function renderRecording(){
    recordingPanel.hidden=!capabilities.has('getRecordingStatus');
    const allowed=opened&&ready&&scope==='EXPERIMENT'&&!ownerStopped&&available()&&!busy;
    recordStart.disabled=!allowed||!capabilities.has('startPracticeRecording')||!['IDLE','SENT','FAILED'].includes(recording.state);
    recordStop.disabled=!allowed||!capabilities.has('stopPracticeRecording')||recording.state!=='RECORDING';
    recordSend.disabled=!allowed||!capabilities.has('sendPracticeRecording')||recording.state!=='OFFER_READY'||typeof recording.clipId!=='string';
    const names:Record<string,[string,string]>={IDLE:['Idle','พร้อมอัด'],RECORDING:['Recording','กำลังอัด'],FINALIZING:['Finalizing','กำลังปิดคลิป'],OFFER_READY:['Clip ready; choose Send','คลิปพร้อม กดส่งได้'],UPLOADING:['Uploading','กำลังส่ง'],SENT:['Sent','ส่งแล้ว'],FAILED:['Failed','ไม่สำเร็จ'],UNAVAILABLE:['Unavailable','ยังไม่พร้อม']};
    const name=names[recording.state]||names.UNAVAILABLE;
    recordingStatus.textContent=tr(...name)+(number(recording.progressPct)?' · '+recording.progressPct.toFixed(0)+'%':'')+(number(recording.bytes)?' · '+(recording.bytes/1048576).toFixed(1)+' MB':'')+(number(recording.durationMs)?' · '+(recording.durationMs/1000).toFixed(1)+'s':'')+(typeof recording.reason==='string'?' · '+recording.reason:'');
  }
  async function recordCommand(name:string,args:JObject={},expected=rev){
    const r=await command(name,args,expected);if(r.ok){recording=object(r.result);recordingAt=Date.now();}
    else if(!['NOT_READY','RECONNECTING','BUSY','SUSPENDED'].includes(r.status))recordingStatus.textContent=String(r.status||'FAILED');
    renderRecording();
  }
  function drawPreview(data:JObject){
    drawBoard(canvas,object(data.board),gridVisible);
    drawPaths(canvas,data);
  }
  function scheduleBoard(delay=450){
    clearTimeout(boardTimer);
    if(!opened||!ready||!available()||ownerStopped)return;
    boardTimer=window.setTimeout(async()=>{
      if(!opened||!ready||!available()||ownerStopped)return;
      if(busy||practiceSubmitting){scheduleBoard(100);return;}
      busy=true;const generation=epoch;
      try{
        if(boardEnabled){
          const r=await command('getBoard',{},-1);
          if(generation!==epoch||!opened)return;
          if(r.ok){
            const b=object(r.result);actualBoard=b;boardReceivedAt=performance.now();boardMisses=0;syncBallChoices();drawActual();clearTimeout(boardExpiryTimer);boardExpiryTimer=window.setTimeout(()=>{drawActual();renderPractice();},Math.max(10,1505-Number(b.ageMs||0)));actualStatus.textContent=(b.stationary?tr('Stationary','โต๊ะนิ่ง'):tr('Not confirmed stationary','ยังไม่ยืนยันนิ่ง'))+' · '+(b.complete?tr('Observed','ตรวจพบจริง'):tr('Partial observation','เห็นบางส่วน'))+' · '+String(b.ageMs??'—')+' ms';
            if(number(b.aimDeg)&&!angleEdited&&document.activeElement!==angle&&!drag&&!pendingPractice)angle.value=String(((b.aimDeg%360+360)%360).toFixed(1));
            if(liveMode&&!b.stationary&&latest)result.textContent=tr('Previous stationary prediction (balls not confirmed stopped)','คำทำนายเฟรมนิ่งก่อนหน้า (ยังไม่ยืนยันว่าลูกหยุด)');
            if(liveMode&&scope==='EXPERIMENT'&&b.stationary&&!pendingPractice&&Date.now()-lastPreviewAt>1500){
              lastPreviewAt=Date.now();
              const p=await command('preview');
              if(generation!==epoch||!opened)return;
              if(p.ok){latest=object(p.result);latestAt=performance.now();drawPreview(latest);drawActual();result.textContent='Frame '+String(p.frameId??'—')+' · '+String(latest.powerPct??'—')+'%';if(!evidence||evidence.kind!=='replay-comparison')evidence={kind:'preview',ack:p,parameters:{...values}};}
            }
          }else{actualBoard=undefined;drawActual();actualStatus.textContent=tr('No fresh observed board','ไม่มีข้อมูลกระดานล่าสุด');if(++boardMisses>=4){ready=false;schedule();}}
        }
        if(generation!==epoch||!opened||!ready||ownerStopped)return;
        if(pendingPractice)await practiceResult();
        if(ready&&!ownerStopped&&capabilities.has('getRecordingStatus')&&Date.now()-recordingAt>1000){recordingAt=Date.now();await recordCommand('getRecordingStatus',{},-1);}
      }catch{
        if(generation===epoch){actualBoard=undefined;drawActual();actualStatus.textContent=tr('Reconnecting to authorized host…','กำลังเชื่อมกับโฮสต์ที่อนุญาตใหม่…');ready=false;schedule();}
      }finally{if(generation===epoch){busy=false;renderButtons();if(ready)scheduleBoard(pendingPractice?250:450);}}
    },delay);
  }
  function schedule(delay=1800){
    clearTimeout(recoveryTimer);
    if(opened&&available()&&!ownerStopped)recoveryTimer=window.setTimeout(()=>{
      if(busy){schedule(250);return;}
      void run(load);
    },delay);
  }
  function schedulePreview(){clearTimeout(timer);if(opened&&ready&&scope==='EXPERIMENT')timer=window.setTimeout(()=>void run(preview),650);}
  async function loadShots(){
    const r=await command('getComparison',{},-1);if(!r.ok)return;
    const keep=shots.value;shots.replaceChildren();
    for(const row of r.result?.shots||[]){if(typeof row.shot_id==='string')shots.add(new Option(row.shot_id.slice(0,12)+(row.has_snapshot?' ✓':' · missing'),row.shot_id));}
    if([...shots.options].some(o=>o.value===keep))shots.value=keep;
  }
  function showComparison(r:JObject){
    if(!r.ok)return;
    evidence={kind:"replay-comparison",ack:r,parameters:{...values}};
    const p=object(r.result),summary={status:p.status,shotId:p.shot_id,frameId:p.frameId,traceOmitted:p.traceOmitted,reasons:p.reasons,original:object(p.a).metrics,experimental:object(p.b).metrics};
    readout.textContent=JSON.stringify(summary,null,2);
  }
  function pollComparison(id:string){
    clearTimeout(timer);if(opened)timer=window.setTimeout(()=>void run(async()=>{const r=await command('getComparison',{shotId:id},-1);if(r.ok)showComparison(r);else if(r.status==='NOT_READY')pollComparison(id);}),700);
  }
  async function run(work:()=>Promise<void>){
    if(!opened||busy||!available())return;
    busy=true;renderButtons();const e=epoch;
    try{await work();}catch{if(e===epoch){status.textContent=tr('Connection interrupted; reconnecting to authorized host…','การเชื่อมต่อสะดุด กำลังเชื่อมสิทธิ์เดิมใหม่…');ready=false;actualBoard=undefined;schedule();}}
    finally{if(e===epoch){busy=false;renderButtons();}}
  }
  function suspend(){
    opened=false;ready=false;boardEnabled=false;actualBoard=undefined;boardMisses=0;clearTimeout(boardTimer);clearTimeout(recoveryTimer);clearTimeout(timer);clearTimeout(boardExpiryTimer);
    epoch++;busy=false;practiceSubmitting=false;pendingPractice=undefined;drag=undefined;marker=undefined;drawActual();
    panel.hidden=true;player.classList.remove('wp-lab-expanded','wp-lab-open');
  }
  function resume(){
    if(!wanted||!capable||opened||!available())return;
    opened=true;epoch++;panel.hidden=false;player.classList.add('wp-lab-open');player.classList.toggle('wp-lab-expanded',expanded);
    full.textContent=expanded?tr('Exit full screen','ออกเต็มจอ'):tr('Full screen','เต็มจอ');
    void run(load);
  }
  function close(){setWanted(false);suspend();evidence=undefined;changes.clear();}
  const launch=button('WP Lab',()=>{if(!available())return;setWanted(true);resume();});
  launch.hidden=true;
  return {launch,showCapability(value:boolean){capable=value;launch.hidden=!value;if(!value)suspend();else resume();},suspend,resume,close};
}
