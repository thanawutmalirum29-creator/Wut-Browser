import './stream-quality.css';
import { overlayBounds, watchViewport } from './overlay-bounds';

export type StreamState = {
  siteRequests?:number; sends?:{frames:number;commands:number};
  online:boolean; connected?:boolean; transport?:string; videoTargetFps?:number; videoStatus?:string; boosted?:boolean; capturedMs?:number; requestMs?:number; serverError?:number; snapshot:boolean; requested:number; target:number; max:number;
  width:number; height:number; fps?:string; sent?:number; rtt?:number; load?:number; busy?:boolean;
  jpeg?:number; encoding?:number; limit?:number; kbps?:number; groupLimit?:number;
  edge?:boolean; rates?:string[]; rate?:string; delivery?:string;
};
export type CaptureChange = {height?:number; jpeg?:number; limit?:number; rate?:string; boost?:boolean};
export interface Stream {
  streamState(): StreamState|undefined;
  changeStream(value:CaptureChange): boolean;
  secondary?(value:boolean): void;
  connection?(): Promise<void>;
}
interface Shell {
  panes():Map<string,HTMLElement>;
  profile():string;
  focused?():string;
  active():boolean;
  shared(pane:HTMLElement):Stream|undefined;
  name(pane:HTMLElement):string;
  notice(message:string):void;
  resize(pane:HTMLElement):void;
}

const tr = (en:string,th:string)=>document.documentElement.lang==='th'?th:en;
const title = ()=>tr('Picture quality','คุณภาพภาพ');
const levels = [0,144,240,360,480,720,1080];
const label = (h:number)=>h ? h+'p' : tr('Auto','อัตโนมัติ');
const saved = (key:string)=>{
  try { return localStorage.getItem(key); } catch { return null; }
};
const defaults = (id:string)=>'wut.quality.height.v1.'+id;
export function initialQuality(profile:string):Record<string,string> {
  const value = saved(defaults(profile));
  return value!==null && levels.includes(Number(value)) ? {defaultHeight:value} : {};
}
const number = (pane:HTMLElement)=>pane.dataset.sessionNumber!;
const screen = (pane:HTMLElement)=>tr('Screen ','จอ ')+number(pane);
const supported = (s?:StreamState)=>!!(s?.online || s?.edge && s.connected) && (!s?.edge || !!s.max);
const actual = (s?:StreamState)=>s?.online && s.height ?
  (s.edge ? Math.max(s.width,s.height)+' px' : s.height+'p') : '—';
const received = (s?:StreamState)=>s?.online && s.height ? s.width+' × '+s.height+' px' : '—';
const heightName = (n:number,edge?:boolean)=>edge && n ? n+' px' : label(n);
const description = (s?:StreamState)=>{
  if(s?.transport==='H.264')return tr('Continuous H.264 video','วิดีโอ H.264 ต่อเนื่อง')+' · '+tr('Negotiated target','เป้าหมายที่เครื่องรองรับ')+' '+(s.videoTargetFps||'—')+' FPS';
  if (s?.edge && (s.online || s.connected)) {
    const status=[tr('Android app · longest side','แอป Android · ด้านยาว')+
      (s.max ? ' ≤ '+s.max+' px' : tr(' · Update host to adjust',' · อัปเดตโฮสต์เพื่อปรับภาพ'))];
    const reasons:Record<string,[string,string]>={
      "not-started":["Host video not started","โฮสต์ยังไม่ได้เริ่มวิดีโอ"],
      "starting":["Waiting for video","กำลังรอวิดีโอ"],
      "encoder-start":["Host encoder failed to start","ตัวเข้ารหัสฝั่งโฮสต์เริ่มไม่สำเร็จ"],
      "encoder-error":["Host encoder failed","ตัวเข้ารหัสฝั่งโฮสต์ขัดข้อง"],
      "encoder-reconfigure":["Host could not change video quality","โฮสต์ปรับคุณภาพวิดีโอไม่ได้"],
      "display-size":["Display size unsupported","ขนาดหน้าจอไม่รองรับ"],
      "projection-ended":["Android ended capture","Android หยุดแชร์หน้าจอ"],
      "projection-hidden":["Capture not visible","หน้าจอที่แชร์ไม่ปรากฏ"],
      "receiver-unsupported":["Receiver lacks video decoder","เบราว์เซอร์รับวิดีโอไม่รองรับ"],
      "decoder-config":["Receiver rejected H.264","ตัวถอดรหัสฝั่งรับไม่รองรับ H.264 ที่ส่งมา"],
      "video-timeout":["No video frames received","ไม่ได้รับเฟรมวิดีโอ"],
      "video-disconnected":["Video connection ended","การเชื่อมต่อวิดีโอหยุด"],
      "receiver-stopped":["Receiver stopped video","ฝั่งรับหยุดวิดีโอ"],
      "receiver-reopened":["Receiver reopened game","ฝั่งรับเปิดเกมใหม่"],
      "viewer-idle":["Viewer idle","ฝั่งรับไม่ได้ใช้งาน"],
      "game-hidden":["Approved game not foreground","เกมที่อนุญาตไม่ได้อยู่ด้านหน้า"],
      "permission-ended":["Sharing permission ended","สิทธิ์แชร์สิ้นสุด"],
      "session-limit":["Video duration limit reached","ครบเวลาสตรีม"]
    };
    status.unshift(tr("Snapshots","ภาพนิ่ง"));
    if(s.videoStatus&&reasons[s.videoStatus])status.push(tr(...reasons[s.videoStatus]));
    if (s.target) status.push(tr('Target','เป้าหมาย')+' '+s.target+' px');
    if (s.capturedMs!==undefined) status.push(tr('Host capture','จับภาพฝั่งโฮสต์')+' '+Math.round(s.capturedMs)+' ms');
    if (s.requestMs!==undefined) status.push(tr('Frame request','คำขอเฟรมรวม')+' '+Math.round(s.requestMs)+' ms');
    if (!s.online) status.push(tr('Waiting for a new frame; settings retained','รอเฟรมใหม่ · คงการตั้งค่าเดิม'));
    return status.join(' · ');
  }
  if (!s?.online) return tr('Waiting for the host','กำลังรอภาพจากโฮสต์');
  const limit = s.kbps || s.limit || s.groupLimit;
  const status = [s.snapshot ? 'Snapshot' : 'WebRTC'];
  if (s.sends) status.push(tr('To host · 60 s · frames/status ','ไปโฮสต์ · 60 วิ · ภาพและสถานะ ')+s.sends.frames+
    tr(' · commands ',' · คำสั่ง ')+s.sends.commands);
  if (s.siteRequests!==undefined) status.push(tr('WebView requests · 60 s · ','คำขอที่ WebView พบ · 60 วิ · ')+s.siteRequests);
  if (s.serverError && Number.isInteger(s.serverError) && (s.serverError===429 || s.serverError>=500 && s.serverError<=599))
    status.push(tr('Site request returned HTTP ','เว็บตอบ HTTP ')+s.serverError+
      tr('. Wait, then retry this tab only.',' รอสักครู่แล้วลองใหม่เฉพาะแท็บนี้'));
  if (s.max) status.push(tr('Host up to ','โฮสต์สูงสุด ')+s.max+'p');
  if (limit) status.push(tr('Data limit ','จำกัดข้อมูล ')+limit+' kbps');
  if (s.delivery==='freeze' || s.delivery==='manual') status.push(tr('Automatic refresh paused','หยุดรับภาพอัตโนมัติ'));
  if (s.load) status.push(tr('Host busy','โฮสต์ทำงานหนัก'));
  if (s.target && s.target!==s.requested) status.push(tr('Current target ','เป้าหมายตอนนี้ ')+s.target+'p');
  return status.join(' · ');
};
function button(text:string, click:()=>void) {
  const el=document.createElement('button');
  el.type='button'; el.textContent=text; el.onclick=click;
  return el;
}
function set(el:HTMLElement,value:string) {
  if (el.textContent!==value) el.textContent=value;
}

export function pictureControls(shell:Shell) {
  const address=document.querySelector<HTMLButtonElement>('#live-quality')!;
  const monitor=document.querySelector<HTMLElement>('#monitor-stream')!;
  const floating=button('',()=>show(active,true));
  floating.id='focused-quality';
  floating.hidden=true;
  floating.setAttribute('aria-haspopup','dialog');
  document.body.append(floating);
  const key=()=> 'wut.quality.focus.v1.'+shell.profile();
  let profile='', smart=false, active:HTMLElement|undefined, redraw:(()=>void)|undefined;
  const visible=()=>[...shell.panes().values()].filter(p=>!p.hidden).sort((a,b)=>+a.style.order- +b.style.order);
  const stream=(p:HTMLElement):Stream|undefined=>p.dataset.kind==='cloud' ?
    p.querySelector('iframe')?.contentWindow?.wutTab : shell.shared(p);
  const remote=(p:HTMLElement)=>p.dataset.kind==='cloud' || p.dataset.kind==='app';
  let observedRoom:HTMLElement|undefined;
  const roomObserver=new MutationObserver(()=>placeFloating());
  function placeFloating() {
    if (floating.hidden) return;
    const area=document.querySelector<HTMLElement>('#workspace-view:not([hidden]) .workspace')?.getBoundingClientRect();
    const bounds=overlayBounds(visible(),area?.height ? area : undefined);
    const {left,top,right,bottom}=bounds;
    const w=floating.offsetWidth, h=floating.offsetHeight;
    const room=document.querySelector<HTMLElement>('#room-ball');
    if (room && room!==observedRoom) {
      roomObserver.disconnect();
      observedRoom=room;
      roomObserver.observe(room,{attributes:true,attributeFilter:['style']});
    }
    // Reserve the top edge for game controls, and keep the existing quick
    // actions, tab switcher and pane toolbars tappable as the layout changes.
    const minY=top+Math.min(64,Math.max(0,(bottom-top-h)/3)), maxY=bottom-h-8;
    const desired=top+(bottom-top-h)*.52;
    const boxes=[...document.querySelectorAll('#room-ball,#tab-ball,#scan-now,#address-form,#panes .pane:not([hidden]) .pane-head')]
      .filter(el=>el.getClientRects().length && getComputedStyle(el).visibility!=='hidden')
      .map(el=>el.getBoundingClientRect());
    // In a dense grid, even a narrow floating badge can cover the centre
    // of an adjacent game pane. Reserve a small touch area around every
    // visible surface centre rather than moving the game itself.
    for (const pane of visible()) {
      const surface=pane.querySelector('iframe,.app-player > div');
      const rect=surface?.getBoundingClientRect();
      if (!rect?.width || !rect.height) continue;
      const cx=rect.left+rect.width/2, cy=rect.top+rect.height/2;
      boxes.push(new DOMRect(cx-22,cy-22,44,44));
    }
    for (const x of [right-w-8,left+8]) {
      if (x<left || x+w>right) continue;
      const blockers=boxes.filter(b=>x+w+6>b.left && x-6<b.right);
      const candidates=[Math.max(minY,Math.min(maxY,desired)),minY,maxY,
        ...blockers.flatMap(b=>[b.top-h-8,b.bottom+8])];
      const free=candidates.filter(y=>y>=minY && y<=maxY &&
        blockers.every(b=>y+h+6<=b.top || y-6>=b.bottom));
      if (free.length) {
        const y=free.sort((a,b)=>Math.abs(a-desired)-Math.abs(b-desired))[0];
        floating.style.left=Math.round(x)+'px';
        floating.style.top=Math.round(y)+'px';
        floating.style.right='auto';
        floating.style.visibility='';
        return;
      }
    }
    // Tiny keyboard-reduced viewports can have no safe gap; the original
    // quality menu remains reachable and the float returns when space opens.
    floating.style.visibility='hidden';
  }
  watchViewport(placeFloating);
  window.addEventListener('wut-tab-position',placeFloating);

  function refresh() {
    if (document.hidden) return;
    if (shell.profile()!==profile) {
      active=undefined; profile=shell.profile(); smart=saved(key())==='1';
    }
    const panes=visible();
    const focused=shell.focused?.();
    if (focused) active=panes.find(p=>p.dataset.tabId===focused);
    if (!active || !panes.includes(active)) active=panes[0];
    const selected=active;
    for (const pane of panes) {
      const on=pane===selected;
      pane.classList.toggle('controlled',on);
      const tab=document.querySelector('#pane-tabs [data-tab-id="'+pane.dataset.tabId+'"]');
      tab?.classList.toggle('controlled',on);
      if (!remote(pane)) continue;
      const bridge=stream(pane);
      bridge?.secondary?.(smart && !on && panes.length>1);
      const state=bridge?.streamState?.();
      const badge=pane.querySelector<HTMLButtonElement>('[data-connection]');
      const paint=(b:HTMLButtonElement)=>{
        const text=actual(state);
        const value=b.querySelector<HTMLElement>('.quality-value');
        if (value) set(value,text);
        const heading=title()+' · '+screen(pane)+' · '+received(state);
        if (b.title!==heading) {
          b.title=heading;
          b.setAttribute('aria-label',heading);
        }
      };
      if (badge) paint(badge);
      if (on) paint(address);
    }
    address.hidden=!selected || !remote(selected) || !shell.active();
    floating.hidden=address.hidden;
    if (!floating.hidden && selected) {
      const info=stream(selected)?.streamState?.();
      set(floating,'⚡ '+screen(selected)+'\n'+(info?.fps && info.fps!=='—' ? Number(info.fps).toFixed(1)+' FPS' : tr('Picture','ภาพ')));
      floating.title=tr('Adjust FPS and resolution for the focused screen only','ปรับ FPS และความละเอียดเฉพาะจอโฟกัส');
      placeFloating();
    }
    if (monitor.getClientRects().length) {
      const info=selected && stream(selected)?.streamState?.();
      const actualFps=info?.fps ?? '—';
      set(monitor.querySelector('strong')!,selected ? screen(selected)+' · '+shell.name(selected) : tr('No active screen','ยังไม่มีจอที่เลือก'));
      set(monitor.querySelector('p')!,!selected || !remote(selected) ?
        tr('Local · the website controls game frame rate','Local · เว็บไซต์เป็นผู้กำหนด FPS ของเกม') :
        tr('Host · ','โฮสต์ · ')+description(info)+' · '+(info?.sent?.toFixed(1) ?? '—')+' FPS\n'+
        tr('This device · ','เครื่องนี้ · ')+received(info)+' · '+actualFps+tr(' stream FPS',' FPS ของสตรีม')+' · RTT '+(info?.rtt ?? '—')+' ms');
      monitor.querySelector('button')!.disabled=!selected;
    }
    redraw?.();
  }
  function select(pane:HTMLElement) {
    if (pane.hidden || shell.panes().get(pane.dataset.tabId!)!==pane) return;
    active=pane;
    refresh();
  }
  function show(pane=active ?? visible()[0], focusedOnly=false) {
    if (!pane || !shell.panes().has(pane.dataset.tabId!)) {
      shell.notice(tr('Open a game tab first','เปิดแท็บเกมก่อน')); return;
    }
    if (document.querySelector('#picture-quality[open]')) return;
    const owner=shell.panes(), anchor=pane;
    const focusedCurrent=()=>!focusedOnly || active===anchor;
    if (pane.dataset.kind==='cloud' && pane.querySelector('iframe')?.contentDocument?.getElementById('details')?.hidden===false)
      void stream(pane)?.connection?.();
    const candidates=visible().filter(remote);
    const local=!remote(anchor);
    const state=()=>stream(anchor)?.streamState?.();
    const app=anchor.dataset.kind==='app';
    const panel=document.createElement('dialog');
    panel.id='picture-quality';
    panel.className='room-dialog';
    panel.setAttribute('aria-labelledby','picture-title');
    panel.innerHTML=`
      <header><h2 id="picture-title">${title()}</h2><button type="button" aria-label="${tr('Close','ปิด')}" data-dismiss>×</button></header>
      <h3></h3>
      <div class="picture-readings">
        <div>${tr('Requested','ตั้งไว้')}<strong></strong></div>
        <div>${tr('Received','รับจริง')}<strong></strong></div>
        <div>${tr('Stream FPS','FPS สตรีม')}<strong></strong></div>
      </div>
      <p class="picture-status"></p>
      <div class="picture-scope"></div>
      <div class="picture-choices" hidden></div>
      <div class="picture-levels"></div>
      <div class="picture-fps" hidden>
        <label>${tr('Target FPS · this screen','เป้าหมาย FPS · จอนี้')}<select data-fps></select></label>
        <button type="button" data-boost>${tr('⚡ Boost stream FPS','⚡ บูสต์ FPS')}</button>
        <p class="hint">${tr('Actual stream FPS depends on the host and network. This does not change game rendering FPS.','FPS ที่รับจริงขึ้นกับโฮสต์และเครือข่าย ไม่ได้เปลี่ยน FPS ภายในเกม')}</p>
      </div>
      <p role="status" class="picture-result"></p>
      <div class="picture-preferences"></div>
      <details><summary>${tr('Advanced · this screen','ขั้นสูง · เฉพาะจอนี้')}</summary><section></section></details>`;
    const find=<T extends HTMLElement=HTMLElement>(selector:string)=>panel.querySelector<T>(selector)!;
    set(find('h3'),screen(anchor)+' · '+shell.name(anchor));
    find('[data-dismiss]').onclick=()=>panel.close();
    const scope=find('.picture-scope'), choices=find('.picture-choices'), quality=find('.picture-levels');
    const result=find('.picture-result'), prefs=find('.picture-preferences');
    const fpsGroup=find('.picture-fps'), rateSelect=find<HTMLSelectElement>('[data-fps]');
    const boost=find<HTMLButtonElement>('[data-boost]');
    let rateSignature='';
    function rateLabel(rate:string) {
      return rate.startsWith('v') ? 'Video · '+rate.slice(1)+' FPS' : rate==='auto' ? tr('Auto','อัตโนมัติ') :
        (rate.startsWith('s') || rate==='1' ? 'Snapshot · '+rate.replace('s','') : 'WebRTC · '+rate)+' FPS';
    }
    function setRate(rate:string,boost=false) {
      if (!focusedCurrent() || shell.panes()!==owner || owner.get(anchor.dataset.tabId!)!==anchor || anchor.hidden) return panel.close();
      if (!stream(anchor)?.changeStream({rate,boost})) set(result,tr('Host busy or unavailable','โฮสต์กำลังทำงานหรือยังปรับไม่ได้'));
      else set(result,screen(anchor)+' · '+rateLabel(rate));
      refresh();
    }
    rateSelect.onchange=()=>setRate(rateSelect.value);
    boost.onclick=()=>{
      const rates=state()?.rates || [];
      const best=['v60','v30','v15','60','30','24','20','15','s15','10','s10','5','s5','s3','s2','auto','s1','1'].find(v=>rates.includes(v));
      if (best) setRate(best,true);
    };
    const offline=button(tr('Connection details','รายละเอียดการเชื่อมต่อ'),()=>{
      panel.close(); void stream(anchor)?.connection?.();
    });
    offline.hidden=true;
    prefs.after(offline);
    const readings=panel.querySelectorAll('strong');
    let mode='one', signature='', advancedSignature='';
    const subset=new Set([anchor]);
    const targets=()=>mode==='one'?[anchor]:candidates.filter(p=>!p.hidden && (mode==='all'||subset.has(p)));
    const available=(p:HTMLElement)=>p===anchor && mode==='one' || !p.hidden;
    const value=(p:HTMLElement)=>owner.get(p.dataset.tabId!)===p && available(p) ? stream(p)?.streamState?.() : undefined;
    function apply(height:number) {
      if (shell.panes()!==owner || !focusedCurrent()) return panel.close();
      const list=targets(), failed:string[]=[];
      for (const p of list) {
        const s=value(p);
        if (!supported(s) || s?.busy || !stream(p)?.changeStream({height})) failed.push(number(p));
      }
      const message=heightName(height,list.every(p=>p.dataset.kind==='app'))+' · '+(list.length-failed.length)+'/'+list.length+tr(' screens',' จอ');
      if (failed.length) set(result,message+tr(' · Unavailable ',' · ยังปรับไม่ได้ จอ ')+failed.join(', '));
      else if (focusedOnly) set(result,message);
      else { panel.close(); shell.notice(message); }
      refresh();
    }
    if (!focusedOnly && !local && !anchor.hidden && candidates.length>1) {
      for (const [id,text] of [['one',tr('This screen','จอนี้')],['all',tr('All visible','ทุกจอที่เห็น')+' ('+candidates.length+')'],['some',tr('Select','เลือกบางจอ')]]) {
        const b=button(text,()=>{ mode=id; choices.hidden=mode!=='some'; result.textContent=''; render(); });
        b.dataset.scope=id; scope.append(b);
      }
      for (const p of candidates) {
        const b=button(number(p)+' · '+shell.name(p),()=>{
          if (!subset.delete(p)) subset.add(p);
          render();
        });
        b.dataset.pick=number(p); choices.append(b);
      }
    } else scope.hidden=true;
    if (!focusedOnly && !local && !app) {
      const focus=button(tr('Prioritize active screen','เน้นจอที่เล่น'),()=>{
        smart=!smart;
        try { localStorage.setItem(key(),smart?'1':'0'); } catch { /* Memory only. */ }
        refresh();
      });
      focus.dataset.priority=''; prefs.append(focus);
      const note=document.createElement('p');
      note.textContent=tr('Auto · 720p active, 480p on other screens. Manual choices stay fixed.',
        'อัตโนมัติ · จอที่แตะ 720p จออื่น 480p จอที่ตั้งเองคงค่าเดิม');
      prefs.append(note);
      const remember=button('',()=>{
        const current=state();
        if (shell.panes()!==owner || !current || !current.snapshot || !levels.includes(current.requested)) return;
        try {
          localStorage.setItem(defaults(profile),String(current.requested));
          set(result,tr('Saved for new Cloud tabs in this profile','บันทึกสำหรับแท็บ Cloud ใหม่ในโปรไฟล์นี้แล้ว'));
        } catch { set(result,tr('Could not save','บันทึกไม่ได้')); }
      });
      remember.dataset.remember=''; prefs.append(remember);
    }
    if (!app && (anchor.dataset.size || anchor.dataset.kind==='embed')) {
      const size=button(tr('Game size','ขนาดจอเกม')+' · '+(anchor.dataset.size?.replace('x',' × ') ?? 'Local')+'  ›',()=>{
        panel.close(); shell.resize(anchor);
      });
      size.dataset.gameSize=''; prefs.append(size);
    }
    function advanced(s:StreamState) {
      const detail=stream(anchor);
      const section=find('section');
      section.replaceChildren();
      function control(name:string,id:string,options:[string,string][],current:string,change:(v:string)=>boolean|undefined) {
        const line=document.createElement('label'), select=document.createElement('select');
        select.dataset.setting=id;
        if (!options.some(([key])=>key===current)) options.push([current,current]);
        for (const [value,text] of options) select.add(new Option(text,value));
        select.value=current;
        select.onchange=()=>{
          if (!change(select.value)) { select.value=current; set(result,tr('Try again when connected','ลองอีกครั้งเมื่อเชื่อมต่อแล้ว')); }
          refresh();
        };
        line.append(name,select); section.append(line);
      }
      if (s.rates?.length) control(tr('Stream FPS','FPS ของสตรีม'),'rate',s.rates.map(r=>[r,r==='auto'?label(0):
        r.startsWith('s')||r==='1'?'Snapshot · '+r.replace('s',''):'WebRTC · '+r]),s.rate!,rate=>detail?.changeStream({rate}));
      if (s.snapshot) {
        control('JPEG','jpeg',[0,38,50,67,72,82,90].map(v=>[String(v),v?String(v):label(0)]),String(s.jpeg),v=>detail?.changeStream({jpeg:+v}));
        control(tr('Screen limit','งบข้อมูลรายจอ'),'limit',[0,64,128,256,512,1000,2000,5000,10000].map(v=>[String(v),v?v+' kbps':tr('Off','ปิด')]),String(s.limit),v=>detail?.changeStream({limit:+v}));
      }
      if (!anchor.hidden && detail?.connection && !document.body.classList.contains('floating-tabs'))
        section.append(button(tr('Connection details and profiles','รายละเอียดการเชื่อมต่อและโปรไฟล์'),()=>{
          panel.close(); void detail.connection?.();
        }));
    }
    function render() {
      if (shell.panes()!==owner || owner.get(anchor.dataset.tabId!)!==anchor || !focusedCurrent()) return panel.close();
      const s=state();
      find('.picture-readings').hidden=local;
      set(readings[0],s ? heightName(s.requested,s.edge) : '—');
      set(readings[1],received(s));
      set(readings[2],s?.fps ?? '—');
      set(find('.picture-status'),local ? tr('Local · this website controls rendering and game FPS.',
        'Local · เว็บไซต์เป็นผู้กำหนดความละเอียดและ FPS ของเกม') : description(s));
      const rates=s?.rates ?? [];
      fpsGroup.hidden=local || !(s?.online || s?.edge && s.connected) || !rates.length;
      const rateKey=JSON.stringify(rates);
      if (rateSignature!==rateKey) {
        rateSignature=rateKey;
        rateSelect.replaceChildren(...rates.map(r=>new Option(rateLabel(r),r)));
      }
      if (s?.rate && rateSelect.value!==s.rate) rateSelect.value=s.rate;
      rateSelect.disabled=boost.disabled=!!s?.busy || mode!=='one' || !focusedCurrent();
      if (app) boost.setAttribute('aria-pressed',String(!!s?.boosted));
      const list=targets();
      const states=new Map(candidates.map(p=>[p,value(p)]));
      states.set(anchor,s);
      const ready=list.map(p=>states.get(p)).filter((v):v is StreamState=>supported(v));
      const edge=ready.length>0 && ready.every(v=>v.edge);
      const cap=Math.min(...ready.map(v=>v.max || 720));
      const options=ready.length ? (ready.every(v=>v.transport==='H.264')?[640,960,1280,1920]:edge?[0,144,240,360,480,720,960]:levels)
        .filter(n=>n<=cap && (n || ready.every(v=>v.snapshot))) : [];
      for (const b of scope.querySelectorAll('button')) b.setAttribute('aria-pressed',String(mode===b.dataset.scope));
      choices.querySelectorAll('button').forEach((b,i)=>{
        b.disabled=!supported(states.get(candidates[i]));
        b.setAttribute('aria-pressed',String(subset.has(candidates[i])));
      });
      const next=JSON.stringify([options,edge]);
      if (signature!==next) {
        signature=next;
        quality.replaceChildren(...options.map(n=>{
          const b=button(heightName(n,edge),()=>apply(n));
          b.dataset.height=String(n); return b;
        }));
      }
      for (const b of quality.querySelectorAll('button'))
        b.setAttribute('aria-pressed',String(ready.every(v=>v.requested===Number(b.dataset.height))));
      const focus=find<HTMLButtonElement>('[data-priority]');
      if (focus) {
        focus.setAttribute('aria-pressed',String(smart));
        const remember=find<HTMLButtonElement>('[data-remember]');
        remember.disabled=!s?.snapshot || !levels.includes(s.requested);
        set(remember,tr('Save as default','จำเป็นค่าเริ่มต้น')+' · '+(s?label(s.requested):'—'));
      }
      offline.hidden=!!s?.online || !stream(anchor)?.connection || anchor.hidden || document.body.classList.contains('floating-tabs');
      find('details').hidden=app || !s?.online;
      const nextAdvanced=JSON.stringify([s?.rates,s?.rate,s?.jpeg,s?.limit,s?.snapshot]);
      if (s && !app && advancedSignature!==nextAdvanced) { advancedSignature=nextAdvanced; advanced(s); }
    }
    const badge=anchor.querySelector('[data-connection]');
    badge?.setAttribute('aria-expanded','true');
    window.WutKeyboard.hide();
    panel.onclose=()=>{
      if (redraw===render) redraw=undefined;
      if (anchor.querySelector('iframe')?.contentDocument?.getElementById('details')?.hidden!==false)
        badge?.setAttribute('aria-expanded','false');
      panel.remove();
    };
    panel.onclick=e=>{
      const box=panel.getBoundingClientRect();
      if (e.target===panel && (e.clientX<box.left || e.clientX>box.right || e.clientY<box.top || e.clientY>box.bottom)) panel.close();
    };
    redraw=render;
    document.body.append(panel);
    panel.showModal(); render();
  }
  address.onclick=()=>show();
  monitor.querySelector('button')!.onclick=()=>show();
  window.setInterval(()=>{ if (shell.active() || redraw || monitor.getClientRects().length) refresh(); },900);
  return {refresh,show,select};
}
