import {button, nativePlayer, status, type Slot, type Instance, type Send} from './native-player';
import {proof} from './native-device';
import {validateUrl} from './model';
import './native.css';

export function receiverAddress(value:string,desktop=false):string|undefined {
  const raw=value.trim();
  if(desktop && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/?$/.test(raw)) {
    try { return new URL(raw).origin+'/#wut-native'; } catch { return; }
  }
  if(!/^https:\/\/[^/?#@\s]+\/?$/i.test(raw) || /:\/?$/.test(raw) || raw.length>2048) return;
  try {
    const url=new URL(validateUrl(raw));
    if(url.hostname.endsWith('.') || url.hostname.endsWith('.invalid') ||
        url.hostname==='appassets.androidplatform.net' || url.port==='0') return;
    return url.origin+'/#wut-native';
  } catch { return; }
}

// Only offer the invitation field on the receiver's own origin. A generic
// static installation may return its index document for all unknown paths.
export async function hasReceiver():Promise<boolean> {
  if(!window.isSecureContext || !/^https?:$/.test(location.protocol)) return false;
  const abort=new AbortController();
  const timer=setTimeout(()=>abort.abort(),3500);
  try {
    const response=await fetch('/native/status',{cache:'no-store',redirect:'error',
      credentials:'omit',mode:'same-origin',signal:abort.signal});
    return response.status===204 && response.headers.get('Wut-Native')==='1';
  } catch { return false; }
  finally { clearTimeout(timer); }
}

type State={peers?:string[];mode:'control'|'view';slots:Slot[];instances:Instance[]};
type Hooks={grid:(ids:string[])=>void;open:(row:Instance,slot:Slot,restore:boolean,origin:string,instanceId:string)=>void; changed:()=>void; notice:(text:string)=>void};
const title=(slot:Slot,row:Instance)=>slot.app+' · '+row.name;
const describe=(s:Slot)=>s.host+' · '+(s.vm || s.model)+' · Android '+s.user;
const input=(label:string)=>{
  const field=document.createElement('input');
  field.placeholder=label; field.setAttribute('aria-label',label); field.maxLength=60; field.autocomplete='off';
  return field;
};

// One independent socket, key, invitation and set of players per broker.
// Only the site's own authenticated catalog may offer another broker.
export function nativeWorkspace(hooks:Hooks){
  const sessions=new Map<string,ReturnType<typeof brokerSession>>();
  // Retain player objects for hidden launchers, but only offer origins
  // discovered by the currently authenticated launcher.
  const offered=new Set([location.origin]);
  let current=location.origin, profile='';
  function show(origin=current){
    if(!offered.has(origin)) origin=location.origin;
    current=origin;
    for(const session of sessions.values()) session.dismiss();
    sessions.get(origin)!.show([...offered]);
  }
  function add(origin:string){
    if(sessions.has(origin)) return;
    const session=brokerSession(hooks,origin,show,discover);
    sessions.set(origin,session);
    session.profile(profile);
  }
  function discover(peers:string[]){
    for(const peer of peers){
      if(typeof peer!=='string') continue;
      const local=location.protocol==='http:' && location.hostname==='127.0.0.1';
      const url=receiverAddress(peer,local);
      if(url && url===peer+'/#wut-native' && new URL(url).protocol===location.protocol){
        add(peer);
        offered.add(peer);
      }
    }
    for(const session of sessions.values()) session.options([...offered]);
  }
  add(location.origin);
  return {
    show:()=>show(),
    connected:()=>[...sessions.values()].some(s=>s.connected()),
    profile(id:string){
      if(profile===id) return;
      profile=id; current=location.origin;
      offered.clear(); offered.add(current);
      for(const session of sessions.values()) session.profile(id);
    },
    attach(pane:HTMLElement,id:string,origin:string){
      pane.dataset.nativeOrigin=origin;
      pane.dataset.nativeInstance=id;
      sessions.get(origin)!.attach(pane,id);
    },
    close(pane:HTMLElement){sessions.get(pane.dataset.nativeOrigin || '')?.close(pane);},
    display(active:boolean){
      const visible=(pane:HTMLElement)=>active && !pane.hidden && pane.dataset.launcherId===profile;
      const count=[...sessions.values()].reduce((n,s)=>n+s.count(visible),0);
      for(const session of sessions.values()) session.display(visible,count>4);
    }
  };
}

function brokerSession(hooks:Hooks,origin:string,switchTo:(origin:string)=>void,discover:(peers:string[])=>void){
  const home=origin===location.origin;
  const dialog=document.createElement('dialog');
  dialog.className='native-center';
  if(home) dialog.id='native-center';
  const hosts=document.createElement('select');
  hosts.setAttribute('aria-label','เลือกโฮสต์ Android');
  hosts.hidden=true;
  hosts.onchange=()=>switchTo(hosts.value);
  function options(origins:string[]){
    hosts.replaceChildren(...origins.map(item=>new Option(item,item)));
    hosts.value=origin;
    hosts.hidden=origins.length<2;
  }
  dialog.setAttribute('aria-label','ชุดเกมและโฮสต์ Android');
  const head=document.createElement('header'), summary=document.createElement('strong');
  head.append(summary,button('ปิด',()=>dialog.close()));
  const note=document.createElement('p'), content=document.createElement('section');
  note.setAttribute('role','status');
  dialog.append(head,hosts,note,content); document.body.append(dialog);
  const players=new Map<HTMLElement,ReturnType<typeof nativePlayer>>();
  let ws:WebSocket|undefined, state:State|undefined;
  let retry=0, ping=0, latency=0, profile='', lastSignature='';
  let credential='';
  const scope=()=>home?profile:profile+'|'+origin;
  const pin=(id:string)=>'wut.native.v1.'+scope()+'.'+id;
  // A cloned catalog can have the same instance UUID on two brokers. The
  // secondary receives a distinct, persistent local ID for saved layouts.
  const aliases=new Map<string,string>();
  function tabId(id:string){
    if(home) return id;
    const key=pin(id);
    let alias=aliases.get(key);
    if(!alias){
      try { alias=localStorage.getItem(key) || ''; } catch { /* memory only */ }
      if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(alias || '')) alias=crypto.randomUUID();
      aliases.set(key,alias!);
    }
    return alias!;
  }
  function mount(row:Instance,slot:Slot,restore:boolean){
    hooks.open({...row,id:tabId(row.id)},slot,restore,origin,row.id);
  }
  function remember(id:string,value:boolean){
    try { if(value) localStorage.setItem(pin(id),home?'1':tabId(id)); else localStorage.removeItem(pin(id)); }
    catch { /* Live tabs remain usable without local storage. */ }
  }
  const send:Send=data=>{
    if(ws?.readyState===WebSocket.OPEN) ws.send(JSON.stringify(data));
  };
  function disconnect(){
    clearTimeout(retry); clearInterval(ping);
    credential=''; state=undefined;
    ws?.close(); ws=undefined;
    for(const player of players.values()) player.state(undefined,false);
    lastSignature='';
  }
  function connect(){
    const socket=ws=new WebSocket(new URL('/native',origin.replace(/^http/,'ws')));
    socket.binaryType='arraybuffer';
    socket.onclose=e=>{
      if(ws!==socket) return;
      clearInterval(ping);
      ws=state=undefined;
      for(const player of players.values()) player.state(undefined,false);
      if(e.code===4003) credential='';
      lastSignature='';
      if(dialog.open) {
        draw();
        if(!credential) note.textContent='รหัสหรือเครื่องรับไม่ตรงกับสิทธิ์ที่อนุมัติ';
      }
      if(credential) retry=window.setTimeout(connect,3000);
    };
    socket.onmessage=e=>{
      if(ws!==socket) return;
      if(e.data instanceof ArrayBuffer){
        const token=new TextDecoder().decode(e.data.slice(0,36));
        for(const player of players.values()) if(player.token===token) player.frame(e.data.slice(36));
        return;
      }
      const data=JSON.parse(e.data);
      if(data.op==='challenge'){
        void proof(scope(),data.nonce).then(device=>{
          if(ws!==socket || socket.readyState!==WebSocket.OPEN) return;
          send({token:credential,...device});
          ping=window.setInterval(()=>send({op:'ping',time:performance.now()}),1000);
        }).catch(()=>{
          if(ws!==socket) return;
          disconnect(); draw(); note.textContent='ต้องใช้ HTTPS และอนุญาตให้บันทึกกุญแจเครื่องรับ';
        });
      } else if(data.op==='state'){
        const restore=!state;
        state=data as State;
        if(restore){
          if(home && Array.isArray(state.peers)) discover(state.peers);
          // Pins are opaque. Rebuild panes only from a newly authorized catalog.
          for(const row of state.instances) {
            let pinned=false;
            try { pinned=localStorage.getItem(pin(row.id))===(home?'1':tabId(row.id)); } catch { /* session only */ }
            if(pinned) mount(row,state.slots.find(s=>s.id===row.slot)!,true);
          }
          hooks.changed();
        }
        let changed=false;
        for(const [pane,player] of players){
          const row=state.instances.find(i=>i.id===pane.dataset.nativeInstance && profile===pane.dataset.launcherId);
          player.state(row,state.mode==='control');
          if(row){
            const caption=title(state.slots.find(s=>s.id===row.slot)!,row);
            if(pane.dataset.caption!==caption){
              pane.querySelector('strong')!.textContent=pane.dataset.caption=caption;
              changed=true;
            }
          }
        }
        if(changed) hooks.changed();
        if(dialog.open) draw();
      } else if(data.op==='fallback'){
        for(const player of players.values()) if(player.token===data.token) player.snapshots();
      } else if(data.op==='answer'){
        for(const player of players.values()) if(player.token===data.token) player.answer(data.sdp);
      } else if(data.op==='created'){
        const row=state?.instances.find(i=>i.id===data.id);
        if(row) open(row);
      } else if(data.op==='pong'){
        latency=Math.round(performance.now()-data.time);
      } else if(data.op==='error'){
        const error='ทำรายการไม่ได้ ตรวจสิทธิ์ การเชื่อมต่อ และสถานะจอ';
        if(dialog.open) note.textContent=error; else hooks.notice(error);
        for(const [pane,player] of players) if(pane.dataset.nativeInstance===data.id) player.failed();
      }
    };
  }

  function open(row:Instance){
    if(!state) return;
    dialog.close();
    if(state.mode==='control' && !['starting','running','hidden'].includes(row.status))
      send({op:'start',id:row.id,run:row.run});
    remember(row.id,true);
    mount(row,state.slots.find(s=>s.id===row.slot)!,false);
  }

  function edit(slot:Slot,row?:Instance){
    const form=document.createElement('dialog');
    form.className='native-form';
    const label=document.createElement('strong'), name=input('ชื่อชุดบัญชี'), group=input('กลุ่ม (ไม่บังคับ)');
    label.textContent=slot.app+' · '+describe(slot);
    name.value=row?.name || ''; group.value=row?.group || '';
    const save=button(row?'บันทึก':'สร้างและเปิด',()=>{
      if(!name.value.trim()){name.focus();return;}
      send({op:row?'edit':'create',id:row?.id,run:row?.run,slot:slot.id,name:name.value,group:group.value});
      form.close();
    });
    form.append(label,name,group,save,button('ยกเลิก',()=>form.close()));
    dialog.append(form); form.onclose=()=>form.remove(); form.showModal(); name.focus();
  }

  const cards=new Map<string,HTMLElement>();
  function draw(){
    const signature=JSON.stringify(state && [state.mode,state.slots,state.instances.map(
      i=>[i.id,i.name,i.group,i.status,i.run,i.busy])]) || (credential?'connecting':'offline');
    const rebuild=signature!==lastSignature;
    if(rebuild){content.replaceChildren();cards.clear();lastSignature=signature;note.textContent='';}
    if(!state){
      if(!rebuild) return;
      summary.textContent='เชื่อมต่อโฮสต์ Android';
      note.textContent=credential?'กำลังเชื่อมต่อ…':'ตรวจสอบโฮสต์ '+origin+' ก่อนใส่รหัสที่เจ้าของออกให้เครื่องนี้';
      const field=input('รหัสเครื่องรับ');
      field.type='password';
      const connectButton=button('เชื่อมต่อ',()=>{
        if(!/^[A-Za-z0-9_-]{43}$/.test(field.value.trim())){note.textContent='ตรวจรหัสเครื่องรับ';return;}
        disconnect(); credential=field.value.trim(); field.value=''; connect(); draw();
      });
      if(credential) content.append(button('ยกเลิก',()=>{disconnect();draw();}));
      else content.append(field,connectButton);
      return;
    }
    const {slots,instances,mode}=state;
    const running=instances.filter(i=>i.status==='running').length;
    summary.textContent='กำลังทำงาน '+running+' · ส่งภาพ '+instances.filter(i=>i.streaming).length+
      ' · '+(mode==='control'?'ควบคุม':'ดูอย่างเดียว')+(latency?' · '+latency+' ms':'');
    if(rebuild){
      content.append(button('ตัดการเชื่อมต่อ',()=>{disconnect();draw();}));
      const available=instances.filter(i=>i.status==='running' && !i.busy);
      if(available.length>1) content.append(button('เปิดจอที่กำลังทำงานทั้งหมด',()=>{
        dialog.close();
        for(const row of available) {
          remember(row.id,true);
          mount(row,slots.find(s=>s.id===row.slot)!,true);
        }
        hooks.grid(available.map(row=>tabId(row.id)));
      }));
      for(const slot of slots){
        const row=instances.find(i=>i.slot===slot.id);
        const card=document.createElement('article'), name=document.createElement('strong');
        name.textContent=row?title(slot,row)+(row.group?' · '+row.group:''):slot.app;
        const detail=document.createElement('small'); detail.textContent=describe(slot);
        card.append(name,detail,document.createElement('p'));
        if(row){
          card.append(button('เปิดจอ',()=>open(row)));
          if(mode==='control'){
            card.append(button('แก้ไขชื่อและกลุ่ม',()=>edit(slot,row)));
            const action=(op:string)=>send({op,id:row.id,run:row.run});
            if(row.status==='stopped') card.append(button('ลบชุด',()=>{
              if(confirm('ลบรายการนี้ออกจาก Wut ข้อมูลใน Android จะยังอยู่')) action('remove');
            }));
            else if(row.status!=='starting') card.append(
              button('เริ่มใหม่',()=>{ if(confirm('เริ่มแอปชุดนี้ใหม่?')) action('restart'); }),
              button('ปิดเกม',()=>{ if(confirm('ปิดแอปชุดนี้บนโฮสต์?')) action('stop'); }));
          }
        } else if(mode==='control') card.append(button('สร้างชุดเกมใหม่',()=>edit(slot)));
        cards.set(slot.id,card); content.append(card);
      }
      if(!slots.some(s=>!instances.some(i=>i.slot===s.id)))
        note.textContent='หากต้องการชุดเพิ่ม ให้เจ้าของอนุญาตโปรไฟล์ Android หรือ VM ที่มีพื้นที่ข้อมูลแยก';
    }
    for(const row of instances){
      const host=slots.find(s=>s.id===row.slot)!.host;
      const local=instances.filter(i=>slots.find(s=>s.id===i.slot)?.host===host);
      const m=row.metrics, values=[status[row.status],row.busy?'มีผู้ชมอยู่':'',row.display!=null?'จอ '+row.display:'',
        row.observedError==='anr'?'พบแอปไม่ตอบสนองในรอบนี้':row.observedError==='crash'?'พบแอปขัดข้องในรอบนี้':'',
        row.visible && !row.canInput?'ดูอย่างเดียว · Android ระบุ UID ของผู้รับอินพุตไม่ได้':'',
        row.encoder?row.encoder+' · '+row.height+'p / เป้า '+row.fps+' FPS':'',
        'โฮสต์นี้ '+local.filter(i=>i.status==='running').length+' เกม · ส่ง '+local.filter(i=>i.streaming).length+' จอ',
        row.hardwareLimit?'H.264 '+local.filter(i=>i.encoder==='h264').length+' / อุปกรณ์แจ้ง '+row.hardwareLimit:'',
        m.ramKiB && m.freeKiB!=null?'RAM ว่าง '+Math.round(m.freeKiB/1024)+' / '+Math.round(m.ramKiB/1024)+' MB':'',
        m.pssKiB?'PSS '+Math.round(m.pssKiB/1024)+' MB':'',m.cpu!=null?'CPU '+m.cpu+'%':'',
        m.batteryC!=null?'แบตเตอรี่ '+m.batteryC+'°C':'',m.thermal!=null?'Thermal '+m.thermal:'',
        m.gpu!=null?'GPU '+m.gpu+'%':'',m.psi!=null?'PSI '+m.psi+'%':'',
        m.zramBytes!=null?'zRAM '+Math.round(m.zramBytes/1048576)+' MB':'',
        m.pressure?'ทรัพยากรตึงตัว ลองปิดแอปที่ไม่ได้ใช้':''];
      cards.get(row.slot)!.querySelector('p')!.textContent=values.filter(Boolean).join(' · ');
    }
  }

  function show(origins:string[]){
    options(origins);
    lastSignature='';draw();dialog.showModal();
  }
  window.addEventListener('blur',()=>players.forEach(player=>player.release()));
  window.addEventListener('pagehide',()=>{disconnect();dialog.close();});
  return {
    show,options,
    dismiss(){
      for(const player of players.values()) player.release();
      if(dialog.open) dialog.close();
    },
    connected:()=>!!credential,
    profile(id:string){
      if(profile===id) return;
      disconnect(); dialog.close();
      dialog.querySelectorAll('.native-form').forEach(form=>form.remove());
      aliases.clear(); cards.clear();
      content.replaceChildren(); hosts.replaceChildren(); hosts.hidden=true;
      summary.textContent=note.textContent='';
      profile=id;
    },
    attach(pane:HTMLElement,id:string){players.set(pane,nativePlayer(pane,id,send,()=>switchTo(origin)));},
    close(pane:HTMLElement){
      if(players.has(pane)) remember(pane.dataset.nativeInstance!,false);
      players.get(pane)?.close();players.delete(pane);
    },
    count(visible:(pane:HTMLElement)=>boolean){return [...players.keys()].filter(visible).length;},
    display(visible:(pane:HTMLElement)=>boolean,large:boolean){
      for(const [pane,player] of players) player.show(visible(pane),large);
    },
  };
}
