import './wp-live-lab.css';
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
export function wpLiveLab(player:HTMLElement,send:Transport,available:()=>boolean){
  const panel=node('aside');panel.className='wp-live-lab';panel.hidden=true;
  const title=node('strong','WP Live Physics Lab');const status=node('div');status.setAttribute('role','status');
  const header=node('div');header.className='wp-lab-header';
  const full=button(tr('Full screen','เต็มจอ'),()=>{
    player.classList.toggle('wp-lab-expanded');
    full.textContent=player.classList.contains('wp-lab-expanded')?tr('Exit full screen','ออกเต็มจอ'):tr('Full screen','เต็มจอ');
  });
  const hide=button(tr('Close Lab','ปิด Lab'),()=>close());
  header.append(title,full,hide);
  let rev=-1,scope='',ready=false,busy=false,opened=false,epoch=0,timer=0,schema:JObject[]=[],values:JObject={};
  let latest: JObject|undefined, evidence: JObject|undefined;
  let boardTimer=0, boardEnabled=false, liveMode=true, lastPreviewAt=0;
  const controls=node('div');controls.className='wp-lab-actions';
  const approve=button(tr('Request owner consent','ขอสิทธิ์เจ้าของ'),()=>void run(async()=>{
    const r=object(await send({labAction:'authorize'}));showHost(r);
    if(r.state==='PENDING_OWNER')schedule();
  }));
  const refresh=button(tr('Refresh','ตรวจสถานะ'),()=>void run(load));
  const stop=button(tr('Stop remote','หยุดควบคุม'),()=>void run(async()=>{
    await command('stop',{},-1);scope='';ready=false;boardEnabled=false;clearTimeout(boardTimer);rev=-1;schema=[];values={};paintFields();status.textContent=tr('Remote stopped','หยุดควบคุมแล้ว');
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
  const freeze=button(tr('Freeze','พักภาพ'),()=>void run(async()=>{const r=await command('freezeSnapshot',{frozen:true});if(r.ok){liveMode=false;await preview();}}));
  const live=button(tr('Live','ภาพสด'),()=>void run(async()=>{const r=await command('freezeSnapshot',{frozen:false});if(r.ok){liveMode=true;await preview();}}));
  const view=button(tr('Preview lines','ดูเส้นทำนาย'),()=>void run(async()=>{evidence=undefined;await preview()}));
  const edits=node('div');edits.className='wp-lab-actions';edits.append(apply,reset,save,freeze,live,view);
  const actualTitle=node('strong',tr('Live board · WutFlow observations','กระดานสด · WutFlow อ่านจากเกมจริง'));
  const actualStatus=node('div',tr('Waiting for observed board','รอตำแหน่งลูกจริง'));actualStatus.className='wp-lab-result';
  const actualCanvas=node('canvas');actualCanvas.width=800;actualCanvas.height=400;actualCanvas.setAttribute('aria-label','Live game ball positions and observed pockets');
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
  panel.append(header,status,controls,actualTitle,actualCanvas,actualStatus,filters,fields,edits,predictionTitle,canvas,result,replayHeader,evidenceActions,readout);
  player.append(panel);
  function showHost(r:JObject){
    status.textContent=r.state==='PAIR_PERMISSION_REQUIRED'?tr('Enable the WP setup preset for this paired device on the host; no new QR needed.','บนโฮสต์เลือก ตั้งค่า WP ครบชุด ให้เครื่องนี้ครั้งเดียว ไม่ต้องสแกน QR ใหม่'):
      r.state==='STOPPED_ON_HOST'?tr('Owner stopped remote tuning. Reapprove in host pairing settings.','เจ้าของหยุดจูนแล้ว ให้เปิดสิทธิ์ WP อีกครั้งจากอุปกรณ์ที่จับคู่'):
      r.state==='PENDING_OWNER'?tr('On the Android host, tap WP Lab notification and approve once.','แตะการแจ้งเตือน WP Lab บนโฮสต์ Android แล้วอนุญาตหนึ่งครั้ง'):
      r.state==='AUTHORIZED'?tr('Paired WP access: ','สิทธิ์ WP: ')+String(r.scope):
      String(r.state||'NOT_READY');
  }
  async function command(name:string,args:JObject={},expected=rev){
    const r=object(await send({labAction:'command',command:name,args,requestId:crypto.randomUUID(),expectedRevision:expected}));
    if(number(r.appliedRevision))rev=r.appliedRevision;
    if(r.status==='STALE_REVISION') {status.textContent=tr('Revision changed; refresh before applying.','ค่าถูกเปลี่ยนแล้ว ตรวจสถานะก่อนส่งใหม่');ready=false;}
    else status.textContent=(r.ok?'OK · ':'')+String(r.status||r.state||'NOT_READY')+' · rev '+rev;
    if(r.state==='CONSENT_REQUIRED'||r.status==='NOT_AUTHORIZED'){ready=false;scope='';}
    renderButtons();
    return r;
  }
  function setProfile(p:JObject){
    values=object(p.parameters);
    result.textContent=tr('Profile ','โปรไฟล์ ')+String(p.model||'')+' · '+String(p.origin||'')+' · '+String(p.profileRevision??'');
    paintFields();
  }
  async function load(){
    const r=object(await send({labAction:'status'}));showHost(r);scope=String(r.scope||'');ready=false;
    if(r.state==='PENDING_OWNER'){schedule();return;}
    if(r.state!=='AUTHORIZED'){schema=[];values={};changes.clear();paintFields();renderButtons();return;}
    const st=await command('getStatus',{},-1);ready=st.ok===true&&st.result?.ready===true;
    boardEnabled=ready&&Array.isArray(st.result?.capabilities)&&st.result.capabilities.includes('getBoard');
    if(!ready){
      if(r.paired===true&&st.status==='NOT_READY'){
        status.textContent=tr('Starting WP Live Lab on the paired host…','กำลังเปิด WP Live Lab บนโฮสต์ที่อนุญาตแล้ว…');schedule();
      }else if(st.status==='UPDATE_WUTFLOW_REQUIRED')status.textContent=tr('Update WutFlow to the paired-grant version','อัปเดต WutFlow รุ่นรองรับสิทธิ์ QR');
      else status.textContent=tr('Open WutFlow → WP → Physics → Live Lab once on host.','เปิด WutFlow → WP → ฟิสิกส์ → Live Lab บนโฮสต์หนึ่งครั้ง');
      renderButtons();return;
    }
    const sc=await command('getSchema',{},-1);
    if(sc.ok&&Array.isArray(sc.result?.parameters)){
      schema=sc.result.parameters.filter((p:unknown)=>typeof object(p).id==='string');
      const current=group.value;
      group.replaceChildren(new Option(tr('All groups','ทุกกลุ่ม'),''));
      for(const g of new Set(schema.map(p=>String(p.group))))group.add(new Option(g,g));
      if([...group.options].some(o=>o.value===current))group.value=current;
    }
    const pr=await command('getProfile',{},-1);
    if(pr.ok)setProfile(object(pr.result));
    renderButtons();scheduleBoard();
  }
  function renderButtons(){
    const edit=ready&&scope==='EXPERIMENT';
    for(const b of [apply,reset,save,freeze,live,view,replay])b.disabled=!edit||busy;
    list.disabled=compare.disabled=!ready||busy;
    stop.disabled=!scope||busy;
    exportEvidence.disabled=copyEvidence.disabled=!evidence||busy;
    approve.disabled=busy;refresh.disabled=busy;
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
    if(r.ok){latest=object(r.result);if(!evidence||evidence.kind!=="replay-comparison")evidence={kind:"preview",ack:r,parameters:{...values}};drawPreview(latest);result.textContent='Frame '+String(r.frameId??'—')+' · '+String(latest.powerPct??'—')+'% · '+(latest.complete?tr('Prediction only','คำทำนายเท่านั้น'):tr('Incomplete','ยังไม่ครบ'));}
    else if(r.status==='NOT_READY') schedulePreview();
  }
  const ballColors=['#fff','#e5bd23','#3569cb','#d6403b','#8246aa','#ef8a33','#269752','#8c3529','#171a20'];
  function drawBoard(target:HTMLCanvasElement,board:JObject){
    const ctx=target.getContext('2d');if(!ctx)return;
    const w=target.width,h=target.height,x=(v:number)=>v*w/2,y=(v:number)=>v*h;
    ctx.fillStyle='#16515b';ctx.fillRect(0,0,w,h);ctx.strokeStyle='#bb794f';ctx.lineWidth=9;ctx.strokeRect(5,5,w-10,h-10);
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
  function drawPreview(data:JObject){
    drawBoard(canvas,object(data.board));
    const ctx=canvas.getContext('2d');if(!ctx)return;
    ctx.lineWidth=3;
    for(const [key,color,dash] of [['original','#57e1fa',[9,5]],['experimental','#ffb34c',[]]] as [string,string,number[]][]){
      ctx.strokeStyle=color;ctx.setLineDash(dash);
      for(const line of object(data[key]).lines||[]){if(!Array.isArray(line.points))continue;ctx.beginPath();let start=true;
        for(const p of line.points){if(!Array.isArray(p)||!number(p[0])||!number(p[1]))continue;
          const x=p[0]*canvas.width/2,y=p[1]*canvas.height;if(start){ctx.moveTo(x,y);start=false;}else ctx.lineTo(x,y);}
        ctx.stroke();}
    }
    ctx.setLineDash([]);
  }
  function scheduleBoard(){
    clearTimeout(boardTimer);
    if(!opened||!ready||!boardEnabled||!available())return;
    boardTimer=window.setTimeout(async()=>{
      if(!opened||!ready||!available())return;
      if(busy){scheduleBoard();return;}
      busy=true;const generation=epoch;
      try{
        const r=await command('getBoard',{},-1);
        if(generation!==epoch||!opened)return;
        if(r.ok){
          const b=object(r.result);drawBoard(actualCanvas,b);actualStatus.textContent=(b.stationary?tr('Stationary','โต๊ะนิ่ง'):tr('Not confirmed stationary','ยังไม่ยืนยันนิ่ง'))+' · '+(b.complete?tr('Observed','ตรวจพบจริง'):tr('Partial observation','เห็นบางส่วน'))+' · '+String(b.ageMs??'—')+' ms';
          if(liveMode&&!b.stationary&&latest)result.textContent=tr('Previous stationary prediction (balls not confirmed stopped)','คำทำนายเฟรมนิ่งก่อนหน้า (ยังไม่ยืนยันว่าลูกหยุด)');
          if(liveMode&&scope==='EXPERIMENT'&&b.stationary&&Date.now()-lastPreviewAt>1500){
            lastPreviewAt=Date.now();
            const p=await command('preview');
            if(generation!==epoch||!opened)return;
            if(p.ok){latest=object(p.result);drawPreview(latest);result.textContent='Frame '+String(p.frameId??'—')+' · '+String(latest.powerPct??'—')+'%';if(!evidence||evidence.kind!=='replay-comparison')evidence={kind:'preview',ack:p,parameters:{...values}};}
          }
        }else {drawBoard(actualCanvas,{});actualStatus.textContent=tr('No fresh observed board','ไม่มีข้อมูลกระดานล่าสุด');}
      }catch{actualStatus.textContent=tr('Board unavailable','ข้อมูลกระดานไม่พร้อม');}
      finally{busy=false;renderButtons();if(generation===epoch)scheduleBoard();}
    },650);
  }
  function schedule(){clearTimeout(timer);if(opened)timer=window.setTimeout(()=>void run(load),1800);}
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
    try{await work();}catch{if(e===epoch)status.textContent=tr('Command unavailable; check host or consent.','ส่งคำสั่งไม่ได้ ตรวจโฮสต์หรือสิทธิ์');}
    finally{busy=false;renderButtons();}
  }
  function close(){opened=false;boardEnabled=false;clearTimeout(boardTimer);evidence=undefined;changes.clear();epoch++;clearTimeout(timer);panel.hidden=true;player.classList.remove('wp-lab-expanded','wp-lab-open');full.textContent=tr('Full screen','เต็มจอ');}
  const launch=button('WP Lab',()=>{if(!available())return;opened=true;epoch++;panel.hidden=false;player.classList.add('wp-lab-open','wp-lab-expanded');full.textContent=tr('Exit full screen','ออกเต็มจอ');void run(load);});
  launch.hidden=true;
  return {launch,showCapability(value:boolean){launch.hidden=!value;if(!value)close();},close};
}
