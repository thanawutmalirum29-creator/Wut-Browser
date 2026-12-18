import {controls} from './native-input';

export type Slot = {id:string; host:string; user:number; vm:string; app:string; model:string; width:number; height:number};
export type Instance = {
  id:string; slot:string; name:string; group:string; run:string; encoder:string|null;
  observedError:'anr'|'crash'|null; canInput:boolean; display:number|null; visible:boolean; streaming:boolean; mine:string|null; busy:boolean;
  hardwareLimit:number; height:number; fps:number; status:string; metrics:Record<string,number>;
};
export type Send = (msg:Record<string,unknown>)=>void;
export const status:Record<string,string>={
  stopped:'ปิดอยู่', starting:'กำลังเริ่ม', running:'ทำงาน', hidden:'รอจอที่อนุญาต',
  disconnected:'โฮสต์หลุด', unavailable:'ตรวจสิทธิ์และการติดตั้ง', unresponsive:'โฮสต์ไม่ตอบสนอง'
};
export function button(label:string, action:()=>void){
  const b=document.createElement('button');
  b.type='button'; b.textContent=label; b.onclick=action;
  return b;
}

export function nativePlayer(pane:HTMLElement, id:string, send:Send, manage:()=>void){
  const wrap=document.createElement('section'), stage=document.createElement('div');
  wrap.className='native-player'; stage.className='native-stage';
  const video=document.createElement('video'), image=new Image(), hint=document.createElement('span');
  video.muted=true; video.autoplay=true; video.playsInline=true;
  image.alt=''; image.draggable=false; hint.setAttribute('role','status');
  video.hidden=image.hidden=true;
  stage.append(video,image,hint);
  let shown=false, paused=false, control=false, angle=0, fallback=false, pending=false;
  let token='', run='', url='', sent=false, ready=false, timer=0, retry=0;
  let pc:RTCPeerConnection|undefined, instance:Instance|undefined;
  const command=(op:string,data?:Record<string,unknown>)=>{ if(token) send({op,id,token,...data}); };
  // A decoded frame and an old catalog snapshot can cross on the wire.
  // Accept controls only after the broker confirms this exact subscription.
  const confirmed=()=>!!token && instance?.mine===token && instance.streaming && instance.visible;
  const dimensions=()=>[video.videoWidth || image.naturalWidth,video.videoHeight || image.naturalHeight,angle];
  const release=controls(stage,dimensions,()=>control && shown && ready && confirmed(),command);
  const size=()=>{
    const side=angle%180!==0;
    for(const el of [image,video]){
      el.style.width=(side?stage.clientHeight:stage.clientWidth)+'px';
      el.style.height=(side?stage.clientWidth:stage.clientHeight)+'px';
      el.style.transform='translate(-50%,-50%) rotate('+angle+'deg)';
    }
  };
  const observer=new ResizeObserver(size);
  observer.observe(stage);
  const select=(name:string,values:number[],suffix:string)=>{
    const list=document.createElement('select');
    list.setAttribute('aria-label',name);
    for(const n of values) list.add(new Option(n+suffix,String(n)));
    list.onchange=()=>command('quality',quality());
    return list;
  };
  const height=select('ความละเอียด',[144,240,360,480,720,1080],'p');
  const fps=select('อัตราเฟรม',[1,5,10,15,30,60],' FPS');
  height.value='720'; fps.value='15';
  // Avoid one software video encoder per tile in a large overview. Keep
  // the user's ceilings so focusing the pane restores its original quality.
  let overview=false;
  const quality=()=>overview
    ? {height:Math.min(+height.value,240),fps:Math.min(+fps.value,5)}
    : {height:+height.value,fps:+fps.value};
  const bar=document.createElement('header');
  const toggle=button('พักภาพ',()=>{
    paused=!paused;
    toggle.textContent=paused?'ส่งภาพ':'พักภาพ';
    if(paused) stop();
    update();
  });
  bar.append(toggle,height,fps,button('หมุน',()=>{release();angle=(angle+90)%360;size();}),button('จัดการ',manage));
  wrap.append(bar,stage); pane.append(wrap);

  function stop(){
    release();
    if(sent) command('pause');
    token=''; sent=ready=pending=false;
    clearTimeout(timer);
    pc?.close(); pc=undefined;
    video.srcObject=null; video.hidden=image.hidden=true;
    image.removeAttribute('src');
    if(url) URL.revokeObjectURL(url);
    url='';
  }
  function snapshots(){
    if(!token || fallback) return;
    stop(); fallback=true; update();
  }
  async function start(row:Instance){
    run=row.run;
    const current=token=crypto.randomUUID();
    let offer:string|undefined;
    if(!overview && !fallback && typeof RTCPeerConnection==='function'){
      try {
        const connection=pc=new RTCPeerConnection({iceServers:[]});
        connection.addTransceiver('video',{direction:'recvonly'});
        connection.ontrack=e=>{
          if(token!==current) return;
          video.srcObject=new MediaStream([e.track]);
          void video.play().catch(()=>{if(token===current) snapshots();});
        };
        connection.onconnectionstatechange=()=>{
          if(token===current && ['failed','disconnected'].includes(connection.connectionState)) snapshots();
        };
        await connection.setLocalDescription(await connection.createOffer());
        if(connection.iceGatheringState!=='complete') await new Promise<void>(resolve=>{
          const timeout=setTimeout(resolve,2000);
          connection.onicegatheringstatechange=()=>{
            if(connection.iceGatheringState==='complete'){clearTimeout(timeout);resolve();}
          };
        });
        offer=connection.localDescription?.sdp;
        if(!offer?.includes('a=candidate:')){if(current===token) snapshots();return;}
      } catch { if(token===current) snapshots(); return; }
    }
    if(current!==token) return;
    sent=true;
    command('watch',{run,offer,...quality()});
    if(offer) timer=window.setTimeout(snapshots,10000);
  }
  function update(){
    const row=instance;
    if(!shown || paused || !row?.visible || row.run!==run || row.busy || row.status!=='running'){
      if(token) stop();
    }
    if(row?.visible && row.status==='running' && !row.busy && !paused && shown && !token && Date.now()>retry)
      void start(row);
    if(!confirmed() && ready) { release(); ready=false; video.hidden=image.hidden=true; }
    if(confirmed() && !ready && pc && video.srcObject && video.readyState>=2) {
      ready=true; video.hidden=false;
    }
    hint.hidden=ready;
    hint.textContent=paused?'พักการส่งภาพ':!row?'รอเชื่อมต่อโฮสต์':row.busy?'มีผู้ชมอยู่':
      row.visible?'กำลังรับภาพ…':status[row.status] || 'รอตรวจสอบ';
  }
  video.onplaying=()=>{
    if(!token || !pc || !video.srcObject) return;
    clearTimeout(timer);
    if(confirmed()){ ready=true; video.hidden=false; hint.hidden=true; }
  };
  image.onload=()=>{
    if(!token || !url || image.src!==url) return;
    pending=false;
    if(confirmed()){ ready=true; image.hidden=false; hint.hidden=true; }
  };
  image.onerror=()=>{ pending=false; };
  return {
    get token(){return token;}, snapshots,
    show(value:boolean,large=false){
      if(overview!==large && token) stop();
      overview=large;
      shown=value;
      update();
    },
    state(row:Instance|undefined, canControl:boolean){
      control=canControl && row?.canInput===true; instance=row;
      if(!row) { fallback=false; stop(); }
      update();
    },
    frame(data:ArrayBuffer){
      if(!token || pc || pending) return;
      pending=true;
      if(url) URL.revokeObjectURL(url);
      image.src=url=URL.createObjectURL(new Blob([data],{type:'image/jpeg'}));
    },
    answer(sdp:string){
      const old=pc;
      old?.setRemoteDescription({type:'answer',sdp}).catch(()=>{if(pc===old) snapshots();});
    },
    failed(){ if(token && !ready){retry=Date.now()+2000;stop();} },
    release,
    close(){shown=false; stop(); observer.disconnect();}
  };
}
