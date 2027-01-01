import './shared-apps.css';
import {wpLiveLab} from './wp-live-lab';
import {AppVideoDecoder,canDecodeAppVideo,type VideoBatch} from './app-video';

export type Send = (data: Record<string, unknown>) => Promise<unknown>;
export type AppHost = { host: string; device: string; label: string };
export type GameTab = AppHost & { key: string; name: string; independent?: boolean; fullDisplay?:boolean; fullMode?:"snapshot"|"video";wpLab?:boolean };
type App = { id: string; name: string; fullDisplay?:boolean; fullMode?:string; tab?: string; group?: string; pending?: boolean; canRequest?: boolean;wpLab?:boolean };
const valid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const tr = (en:string, th:string) => document.documentElement.lang === 'th' ? th : en;
const button = (text: string, click: () => void) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.onclick = click;
  return b;
};

export async function listApps(peer: AppHost, send: Send) {
  const data = await send({action:'list',host:peer.host,device:peer.device}) as {apps:App[], lease:string, mode:string, independent?:boolean};
  if (!valid(data.lease) || !Array.isArray(data.apps) || !data.apps.length || data.apps.length>24 ||
      !['view','control'].includes(data.mode)) throw Error();
  if (new Set(data.apps.map(app=>app.tab ?? app.id)).size!==data.apps.length) throw Error();
  return data.apps.map(app=>{
    if (!valid(app.id) || typeof app.name !== 'string' || (app.tab != null && !valid(app.tab))) throw Error();
    const tab:GameTab = {...peer,independent:data.independent===true,key:app.tab ?? app.id,name:app.name.slice(0,64),fullDisplay:app.fullDisplay===true,fullMode:app.fullMode==="snapshot"||app.fullMode==="video"?app.fullMode:undefined,wpLab:app.wpLab===true};
    return {tab, app:app.id, lease:data.lease, control:data.mode==='control',
      group:valid(app.group) ? app.group : undefined, pending:app.pending===true, canRequest:app.canRequest===true};
  });
}

export function appButton(peer: AppHost, mode: string, send: Send, play: (tab:GameTab)=>void, playAll: (tabs:GameTab[])=>void) {
  const entry = button(tr('Choose phone sharing','เลือกการแชร์หน้าจอโฮสต์'), show);
  entry.className = 'primary app-entry';
  function show() {
    const dialog = document.createElement('dialog');
    dialog.className = 'shared-apps';
    const bar = document.createElement('div'), heading = document.createElement('strong');
    const message = document.createElement('p'), list = document.createElement('div');
    message.setAttribute('role','status');
    heading.textContent = peer.label + ' · ' + peer.device;
    dialog.setAttribute('aria-label',entry.textContent!);
    bar.append(heading,button(tr('Close','ปิด'),()=>dialog.close()));
    const search = document.createElement('input');
    search.type = 'search';
    search.placeholder = tr('Find game or app','ค้นหาเกมหรือแอป');
    search.setAttribute('aria-label',search.placeholder);
    search.hidden = true;
    const empty = document.createElement('p');
    empty.textContent = tr('No matching apps','ไม่พบแอปที่ตรงกัน');
    empty.hidden = true;
    function filter() {
      const query = search.value.trim().toLowerCase();
      for (const b of list.querySelectorAll<HTMLButtonElement>('button[data-app-choice]')) b.hidden = !b.textContent?.toLowerCase().includes(query);
      empty.hidden = !query || !!list.querySelector('button[data-app-choice]:not([hidden])');
    }
    search.oninput = filter;
    dialog.append(bar, message, search, empty, list);
    document.body.append(dialog);
    let timer = 0, previous = '', pending = false;
    const retry = button(tr('Refresh apps','โหลดรายการอีกครั้ง'),()=>void load());
    async function load() {
      if (!dialog.open || pending || document.hidden) return;
      clearTimeout(timer);
      if (mode === 'legacy' || mode === 'unsupported') {
        message.textContent = mode === 'legacy' ? tr('Update the Android host first.','อัปเดต Wut ที่เครื่องโฮสต์ Android ก่อน')
          : tr('Update the host and share Native displays.','อัปเดตโฮสต์แล้วเลือกแชร์จอ Native');
        return;
      }
      pending = true;
      try {
        const rows = await listApps(peer,send);
        if (!dialog.open || document.hidden) return;
        const next = JSON.stringify(rows);
        if (previous === next) return;
        previous = next;
        message.textContent = tr('Choose a sharing scope. Access is granted by the phone owner.','เลือกขอบเขตที่จะแชร์ สิทธิ์ขึ้นอยู่กับเจ้าของโทรศัพท์');
        search.hidden = rows.length <= 4;
        if (search.hidden) search.value = '';
        const full=rows.filter(r=>r.tab.fullDisplay), apps=rows.filter(r=>!r.tab.fullDisplay);
        const scope=(title:string, choices:typeof rows, unavailable:string)=>{
          const heading=document.createElement('h3');heading.textContent=title;list.append(heading);
          if(!choices.length){const hint=document.createElement('p');hint.textContent=unavailable;list.append(hint);return;}
          for(const {tab,control} of choices){
            const label=tab.fullDisplay
              ? tr('Open entire phone','เปิดทั้งโทรศัพท์')+' · '+(tab.fullMode==='video'?'H.264':'JPEG')
              : tab.name;
            const choice=button(label+' · '+(control?tr('Control allowed','อนุญาตควบคุม'):tr('View only','ดูอย่างเดียว')),()=>{dialog.close();play(tab);});
            choice.dataset.appChoice='true';list.append(choice);
          }
        };
        list.replaceChildren();
        scope(tr('Entire phone display','แชร์ทั้งโทรศัพท์'),full,tr('Not authorized: ask the owner to start full-display sharing on Android.','ยังไม่เปิดสิทธิ์ ให้เจ้าของเปิดแชร์ทั้งโทรศัพท์ใน Android'));
        scope(tr('Selected apps only','แชร์เฉพาะแอป'),apps,tr('No individual apps currently shared.','ยังไม่มีแอปที่เปิดแชร์แยก'));
        if(apps.length>1 && apps.every(r=>r.tab.independent)) list.append(button(
          tr('Open all screens','เปิดทุกจอ'),()=>{dialog.close();playAll(apps.map(r=>r.tab));}));
        filter();
      } catch {
        previous = '';
        search.hidden = empty.hidden = true;
        message.textContent = tr('Waiting for access. On Android, share games with the paired device above. This list updates automatically.',
          'รอสิทธิ์จากโฮสต์ ให้เจ้าของเลือกเกมให้เครื่องรหัสด้านบนใน “อุปกรณ์ที่จับคู่” รายการจะอัปเดตเอง');
        const heading=document.createElement('h3');heading.textContent=tr('Entire phone display','แชร์ทั้งโทรศัพท์');
        const hint=document.createElement('p');hint.textContent=tr('Waiting for the owner to authorize full-display or selected-app sharing.','รอเจ้าของอนุญาตแชร์ทั้งโทรศัพท์หรือแชร์เฉพาะแอป');
        list.replaceChildren(heading,hint,retry);
      } finally {
        pending = false;
        if (dialog.open && !document.hidden) timer = window.setTimeout(load,3000);
      }
    }
    const visibility = () => {
      if (!document.hidden) void load();
      else { clearTimeout(timer); previous = ''; list.replaceChildren(); }
    };
    document.addEventListener('visibilitychange',visibility);
    dialog.onclose = () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange',visibility);
      dialog.remove();
    };
    dialog.showModal();
    message.textContent = tr('Checking access…','กำลังตรวจสิทธิ์…');
    void load();
  }
  return entry;
}

// Pins contain only display labels and routing IDs. Re-read the receiver's
// encrypted grant and current app list before opening a window on the host.
const prefix = 'wut.shared.tab.v1.';
export function saveAppTab(id:string, launcherId:string, tab:GameTab) {
  if(tab.fullDisplay)return; // temporary phone consent is never stored for reopening
  try { localStorage.setItem(prefix+id,JSON.stringify({launcherId,tab})); } catch { /* Memory only */ }
}
export function forgetAppTab(id:string) {
  try { localStorage.removeItem(prefix+id); } catch { /* Memory only */ }
}
export function savedAppTabs() {
  const tabs: {id:string,launcherId:string,tab:GameTab}[] = [];
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const id = key.slice(prefix.length);
      if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) continue;
      try {
        const {launcherId,tab} = JSON.parse(localStorage.getItem(key)!);
        if (typeof launcherId === 'string' && valid(tab.host) && valid(tab.key) && /^[a-f0-9]{10}$/.test(tab.device) &&
            typeof tab.label === 'string' && typeof tab.name === 'string') tabs.push({id,launcherId,tab});
      } catch { /* Ignore an invalid entry. */ }
    }
  } catch { /* Storage is optional. */ }
  return tabs;
}

export function appPlayer(pane:HTMLElement, tab:GameTab, send:Send, change:()=>void, wolves:()=>void, focus:()=>void, add:()=>void) {
  const player = document.createElement('section');
  player.className = 'app-player';
  const bar = document.createElement('header'), message = document.createElement('span');
  const scopeBadge=document.createElement('b');scopeBadge.className='app-scope';
  scopeBadge.textContent=tab.fullDisplay?tr('Entire phone','ทั้งโทรศัพท์'):tr('Single app','เฉพาะแอป');
  const permissionBadge=document.createElement('b');permissionBadge.className='app-permission';
  permissionBadge.textContent=tr('Checking permission','ตรวจสิทธิ์');
  const transport = document.createElement('b');transport.className='app-transport';transport.textContent='—';
  message.setAttribute('role','status');
  const stage = document.createElement('div');
  const img = document.createElement('img');
  img.alt = tab.name;
  img.draggable = false;
  img.hidden = true;
  const canvas=document.createElement('canvas');
  canvas.className='app-video';
  canvas.setAttribute('aria-label',tab.name+' · Video');
  canvas.hidden=true;
  const retry = button(tr('Reconnect','เชื่อมต่ออีกครั้ง'), () => restart());
  const resume = button(tr('Resume ','เล่นต่อ · ')+tab.name,()=>visible ? restart() : focus());
  const back = button(tr('Choose another app','เปลี่ยนแอป'),change);
  const edit = document.createElement('form'), field = document.createElement('input');
  field.autocomplete = 'off';
  field.autocapitalize = 'off';
  field.spellcheck = false;
  field.maxLength = 512;
  field.placeholder = tr('Replace focused text','แทนที่ข้อความในช่องที่เลือก');
  field.setAttribute('aria-label',field.placeholder);
  const apply = button(tr('Send','ส่ง'),()=>{});
  apply.type = 'submit';
  const keyboard = button(tr('Keyboard','แป้นพิมพ์'),()=>showEditor());
  edit.append(field,apply,button(tr('Cancel','ยกเลิก'),()=>resetEditor()));
  edit.hidden = keyboard.hidden = true;
  edit.className = 'app-editor';
  const more = button(tr('+ Add game screen','+ เพิ่มจอเกม'),add);
  more.className='add-screen';
  const homeButton=button('Home',()=>void navigate('home'));
  const backButton=button(tr('Back','ย้อนกลับ'),()=>void navigate('back'));
  homeButton.hidden=backButton.hidden=true;
  bar.append(scopeBadge,permissionBadge,transport,message,homeButton,backButton,more,keyboard,retry,back);
  if (/wolvesville/i.test(tab.name)) bar.append(button(tr('Play Wolvesville in a new web tab on this host','เล่น Wolvesville ในแท็บเว็บใหม่บนโฮสต์นี้'),wolves));
  bar.append(button(tr('Close tab','ปิดแท็บ'),()=>pane.querySelector<HTMLButtonElement>('[data-close-pane]')!.click()));
  stage.append(img,canvas,resume);
  player.append(bar,edit,stage);
  pane.append(player);
  let epoch = 0, inputRevision = 0, timer = 0, expires = 0, until = 0;
  let retries=0, videoExpiry=0, videoWaiting=false, fullRecoveryUsed=false;
  let videoDecoder:AppVideoDecoder|undefined, videoMode=false, snapshotOnly=false, videoFps=0, videoLast=0;
  let videoGrant="", rejectedVideoGrant="", videoStatus="", failedVideoStatus="";
  let videoRequestedEdge=1280,videoRequestedFps=60,videoQualityBusy=false;
  let anchorAt=-Infinity,anchorBusy=false;
  let anchorGeometry:{left:number;top:number;width:number;height:number;displayWidth:number;displayHeight:number}|undefined;
  const stopStreaming=button(tr('Stop video','หยุดวิดีโอ'),()=>fallbackVideo(epoch));
  stopStreaming.hidden=true;
  bar.append(stopStreaming);

  let adjustable = false, requested = 0, rate = 0, maxFps = 0, maxAllowedEdge=960;
  let boosted=false, capturedMs:number|undefined, requestMs:number|undefined;
  function targetEdge() {
    // Performance mode never lowers the user's selected resolution.
    return foreground ? Math.min(requested || maxAllowedEdge,maxAllowedEdge) : Math.min(requested || 240,240);
  }
  const paints:number[] = [];
  const currentFps = ()=>foreground ? rate || maxFps || 2 : 1;
  const ratePreference = 'wut.app.fps.'+pane.dataset.tabId;
  try {
    const saved = Number(localStorage.getItem(ratePreference));
    if ([0,1,2,3,5,10,15].includes(saved)) rate = saved;
  } catch { /* Memory only. */ }
  const sizes = [0,144,240,360,480,720,960];
  const preference = 'wut.app.edge.'+pane.dataset.tabId;
  try {
    const stored = localStorage.getItem(preference) ?? sessionStorage.getItem(preference);
    if (stored !== null && sizes.includes(Number(stored))) {
      requested = Number(stored);
      localStorage.setItem(preference,stored);
    }
  } catch { /* Memory only. */ }
  let foreground = false, editor = "", visible = false, control = false, busy = false, token = '', hintUntil = 0;
  let start: {x:number,y:number,at:number,id:number}|undefined;
  let binding: {app:string,lease:string,stream:string}|undefined;
  const call = (action:string, data:Record<string,unknown>) => send({host:tab.host,device:tab.device,action,...data});
  const lab=wpLiveLab(player,(data)=>{
    if(!binding||!foreground||!visible||document.hidden) return Promise.reject(Error('WP Lab not connected'));
    return call('wpLab',{...data,...binding});
  },()=>!!binding&&foreground&&visible&&!document.hidden,'wut.wp.lab.open.'+pane.dataset.tabId);
  bar.insertBefore(lab.launch,scopeBadge);
  const current = (n:number) => n === epoch && visible && !document.hidden && pane.isConnected;
  const modeLabel=(mode:'waiting'|'snapshot'|'video')=>{
    const value=mode==='video'?'H.264':mode==='snapshot'?'JPEG':tr('Waiting','รอภาพ');if(transport.textContent!==value)transport.textContent=value;
    transport.title=mode==='video'?tr('Continuous AVC video','วิดีโอต่อเนื่อง H.264'):mode==='snapshot'?tr('JPEG snapshots','ภาพนิ่ง JPEG'):tr('No current picture','ยังไม่มีภาพล่าสุด');
  };
  const leave = (old = binding) => { if (old) void call('leave',old).catch(()=>{}); };
  function resetEditor() {
    if (document.activeElement===field) { window.WutKeyboard.hide(); field.blur(); }
    edit.hidden=true;
    field.value='';
  }
  function showEditor() {
    if (!editor || !foreground || !control || !current(epoch)) return;
    edit.hidden=false;
    field.focus({preventScroll:true});
    window.WutKeyboard.focusLocal(field);
  }
  function selectEditor(key?:string) {
    const next = control && foreground && valid(key) ? key : '';
    if (next===editor) return;
    resetEditor();
    editor=next;
    keyboard.hidden=!next;
    if (next && !document.querySelector('dialog[open]')) showEditor();
  }
  edit.onsubmit = async event=>{
    event.preventDefault();
    const n=epoch;
    if (!current(n) || !binding || !control || !foreground || busy || !editor ||
        !token || performance.now()>=until || edit.hidden || field.value.length>512) return;
    busy=true; inputRevision++;
    try {
      const sent=call('input',{...binding,frame:token,kind:'text',editor,text:field.value});
      resetEditor();
      const result=await sent as {accepted:boolean};
      if (!result.accepted) throw Error();
    } catch {
      if (current(n)) {
        message.textContent=tr('Text declined. Select a normal text field again.','ส่งไม่ได้ เลือกช่องข้อความปกติอีกครั้ง');
        hintUntil=performance.now()+2500;
      }
    } finally { if (current(n)) { busy=false; token=''; } }
  };
  async function navigate(kind:'home'|'back'){
    const n=epoch;
    if(!tab.fullDisplay||!current(n)||!binding||!control||!foreground||!token||busy||performance.now()>=until)return;
    busy=true; inputRevision++;
    try{const result=await call('navigate',{...binding,frame:token,kind}) as {accepted:boolean};if(!result.accepted)throw Error();}
    catch{if(current(n))message.textContent=tr('Navigation needs an ordinary visible app.','ต้องอยู่บนหน้าจอแอปทั่วไปก่อนกดปุ่ม');}
    finally{if(current(n)){busy=false;token='';anchorGeometry=undefined;}}
  }
  function clearVideo(notify:boolean) {
    const wasVideo=videoMode, oldGrant=videoGrant;
    videoGrant="";clearTimeout(videoExpiry);videoWaiting=false;
    videoMode=false;videoDecoder?.close();videoDecoder=undefined;videoQualityBusy=false;
    canvas.hidden=true; stopStreaming.hidden=true;
    anchorGeometry=undefined;anchorAt=-Infinity;anchorBusy=false;token='';
    if(notify&&wasVideo&&binding)void call('videoStop',{...binding,...(oldGrant?{videoGrant:oldGrant}:{})}).catch(()=>{});
  }
  function fallbackVideo(n:number,reason="receiver-stopped") {
    if(!current(n)||!videoMode)return;
    rejectedVideoGrant=videoGrant; failedVideoStatus=reason;
    // Only an explicit stop tears down full-display consent. A temporary
    // decoder/transport error leaves the owner's grant available to reconnect.
    snapshotOnly=!videoGrant;clearVideo(!tab.fullDisplay||reason==="receiver-stopped");
    if(tab.fullDisplay&&tab.fullMode==='video'){
      clear();modeLabel('waiting');message.textContent=reason==="receiver-stopped"
        ?tr('Video stopped. Start a new share on the phone.','หยุดวิดีโอแล้ว ให้เจ้าของเริ่มแชร์ใหม่')
        :tr('Video interrupted. Reconnect or ask the owner to renew sharing.','วิดีโอสะดุด กดเชื่อมต่ออีกครั้ง หากสิทธิ์หมดให้โฮสต์เริ่มแชร์ใหม่');
      retry.hidden=false;resume.hidden=false;return;
    }
    modeLabel('snapshot');
    message.textContent=tr('Video stopped · returning to snapshots','วิดีโอหยุด · กลับสู่ภาพนิ่ง');
    clearTimeout(timer);
    timer=window.setTimeout(()=>refresh(n),0);
  }
  async function updateVideoAnchor(n:number) {
    if(!videoMode||canvas.hidden||!control||!foreground||anchorBusy||start||busy||!binding||performance.now()-anchorAt<700)return;
    if(token && until-performance.now()>2200)return;
    const began=performance.now();anchorAt=began;anchorBusy=true;
    try{
      const result=await call('videoAnchor',binding) as {state:string;frame:string;left:number;top:number;width:number;height:number;displayWidth:number;displayHeight:number;frameAgeMs?:number};
      if(!current(n)||!videoMode||videoQualityBusy||start||busy)return;
      if(result.state==='ready'&&valid(result.frame)&&[result.left,result.top,result.width,result.height,result.displayWidth,result.displayHeight].every(Number.isFinite)&&
         result.width>0&&result.height>0&&result.displayWidth>0&&result.displayHeight>0){
        const age=Number.isFinite(result.frameAgeMs)?Math.max(0,Math.min(4500,result.frameAgeMs!)):0;
        until=began+4500-age;
        if(performance.now()<until){token=result.frame;anchorGeometry=result;}
        else{token='';anchorGeometry=undefined;}
      }else{token='';anchorGeometry=undefined;}
    }catch{if(current(n)){token='';anchorGeometry=undefined;}}
    finally{if(current(n))anchorBusy=false;}
  }
  async function refreshVideo(n:number){
    if(!current(n)||!videoMode||!videoDecoder||!binding)return;
    const player=videoDecoder;
    if(videoQualityBusy){timer=window.setTimeout(()=>refreshVideo(n),80);return;}
    void updateVideoAnchor(n);
    try{
      const result=await call('videoFrames',{...binding,after:player.cursor}) as VideoBatch & {state:string;retryMs?:number};
      if(!current(n)||!videoMode||player!==videoDecoder)return;
      if(result.state==='wait'&&(result as any).reason==='display-private'){
        token='';anchorGeometry=undefined;start=undefined;
        if(!videoWaiting){videoWaiting=true;player.close();videoDecoder=makeDecoder(n);}
        message.textContent=tr('Display paused for private or changing window','พักภาพเมื่อเปลี่ยนหน้าต่างหรืออยู่หน้าจอส่วนตัว');
        videoLast=performance.now();
      }else if(result.state==='ready'){
        videoWaiting=false;
        if(!player.push(result))return fallbackVideo(n,"decoder-config");
        // A static display may yield no new encoded units; a valid host
        // heartbeat must not tear down a working video session.
        if(result.units.length||!canvas.hidden)videoLast=performance.now();
        videoFps=result.fps;
        clearTimeout(videoExpiry);
        videoExpiry=window.setTimeout(()=>{if(current(n)&&videoMode&&videoDecoder===player){
          token='';anchorGeometry=undefined;player.close();videoDecoder=makeDecoder(n);
          message.textContent=tr('Waiting for current video','กำลังรอภาพวิดีโอล่าสุด');
        }},4500);
      }
      if(performance.now()-videoLast>12000){if(recoverFullDisplay(n))return;return fallbackVideo(n,"video-timeout");}
      timer=window.setTimeout(()=>refreshVideo(n),Math.min(150,Math.max(0,result.retryMs||0)));
    }catch(error){
      if(!current(n)||!videoMode||player!==videoDecoder)return;
      const status=Number((error as {status?:number})?.status||0);
      token='';anchorGeometry=undefined;
      if(status===403||status===410||performance.now()-videoLast>12000){if(!recoverFullDisplay(n))fallbackVideo(n,"video-disconnected");}
      else{message.textContent=tr('Reconnecting video…','กำลังเชื่อมต่อวิดีโอใหม่…');timer=window.setTimeout(()=>refreshVideo(n),300);}
    }
  }
  function makeDecoder(n:number){
    return new AppVideoDecoder(canvas,()=>fallbackVideo(n,"decoder-config"),()=>{
      if(!current(n)||!videoMode)return;
      clearTimeout(expires);img.hidden=true;img.removeAttribute('src');resume.hidden=retry.hidden=true;
      modeLabel('video');const text=tr('Continuous video · H.264','วิดีโอต่อเนื่อง · H.264');if(message.textContent!==text)message.textContent=text;
    });
  }
  function startVideo(n:number,fps:number,edge?:number,rate?:number,grant?:string){
    selectEditor();token='';
    videoGrant=valid(grant)?grant:"";failedVideoStatus="";videoStatus="";
    videoMode=true;
    if(!canDecodeAppVideo())return fallbackVideo(n,"receiver-unsupported");
    modeLabel('video');videoFps=fps;videoLast=performance.now();anchorAt=-Infinity;
    videoRequestedEdge=edge&&[640,960,1280,1920].includes(edge)?edge:1280;
    videoRequestedFps=rate&&[15,30,60].includes(rate)?rate:fps;
    stopStreaming.hidden=false;
    message.textContent=tr('Continuous video · H.264','วิดีโอต่อเนื่อง · H.264');
    videoDecoder=makeDecoder(n);
    void refreshVideo(n);
  }
  async function configureVideo(edge:number,fps:number){
    const n=epoch;
    if(!current(n)||!videoMode||!binding||videoQualityBusy)return;
    videoQualityBusy=true;token='';anchorGeometry=undefined;
    const oldEdge=videoRequestedEdge,oldRate=videoRequestedFps;
    videoRequestedEdge=edge;videoRequestedFps=fps;
    try{
      const result=await call('videoQuality',{...binding,edge,fps}) as {accepted:boolean;fps:number;requestedEdge:number;requestedFps:number};
      if(!current(n)||!videoMode)return;
      if(!result.accepted){videoRequestedEdge=oldEdge;videoRequestedFps=oldRate;}
      else {
        videoRequestedEdge=result.requestedEdge;videoRequestedFps=result.requestedFps;videoFps=result.fps;
        // New epoch batches reconfigure the decoder. A previous cursor still
        // works because the host resets from the next independently decodable key.
        videoLast=performance.now();anchorAt=-Infinity;
      }
    }catch{if(current(n)&&videoMode){videoRequestedEdge=oldEdge;videoRequestedFps=oldRate;fallbackVideo(n);}}
    finally{if(current(n))videoQualityBusy=false;}
  }
  function clear() {
    if(videoMode)clearVideo(false);
    selectEditor();
    clearTimeout(expires);
    token = ''; start = undefined; paints.length=0; img.hidden = true; img.removeAttribute('src');
  }
  function pause() {
    lab.suspend();
    epoch++;
    clearTimeout(timer);
    // Backgrounding the receiver must not revoke local Android projection consent.
    clearVideo(!tab.fullDisplay);
    clear();
    busy = false;
  }
  function expirePicture(n:number){
    if(!current(n))return;
    token='';start=undefined;selectEditor();img.hidden=true;img.removeAttribute('src');
    if(!videoMode){message.textContent=tr('Waiting for a fresh authorized frame…','รอเฟรมใหม่ที่ได้รับอนุญาต…');modeLabel('snapshot');}
  }
  function unavailable() {
    clear();
    permissionBadge.textContent=tr('Disconnected','ไม่เชื่อมต่อ');
    retry.hidden = false;
    resume.hidden = false;
    message.textContent = tr('Check the host connection and game access.','ตรวจการเชื่อมต่อและสิทธิ์เกมบนโฮสต์');
  }
  async function connect(n:number) {
    try {
      const row = (await listApps({host:tab.host,device:tab.device,label:tab.label},send)).find(r=>r.tab.key===tab.key);
      if (!current(n)) return;
      if (!row || (!foreground && !row.tab.independent)) { unavailable(); return; }
      Object.assign(tab,row.tab);
      more.hidden=tab.fullDisplay===true;
      const {app,lease} = row;
      if(tab.fullDisplay&&tab.fullMode==='video'&&!canDecodeAppVideo()){
        unavailable();message.textContent=tr('Receiver lacks H.264. Choose JPEG on the phone.','เครื่องรับไม่รองรับ H.264 ให้เลือก JPEG ที่โฮสต์');return;
      }
      const {stream,maxEdge,maxFps:cap} = await call('open',{app,lease,performanceV2:true,continuousVideo:canDecodeAppVideo()}) as {stream:string;maxEdge?:number;maxFps?:number};
      if (!valid(stream)) throw Error();
      if (!current(n)) { if(!tab.fullDisplay)leave({app,lease,stream}); return; }
      adjustable = maxEdge===960 || maxEdge===720;
      maxAllowedEdge = maxEdge===720 ? 720 : 960;
      maxFps = cap===3 || cap===10 || cap===15 ? cap : 0;
      if (rate > (maxFps || 2)) rate = 0;
      binding = {app,lease,stream};
      lab.showCapability(tab.wpLab===true);
      control = row.control;
      scopeBadge.textContent=tab.fullDisplay?tr('Entire phone','ทั้งโทรศัพท์'):tr('Single app','เฉพาะแอป');
      permissionBadge.textContent=control?tr('Control allowed','อนุญาตควบคุม'):tr('View only','ดูอย่างเดียว');
      homeButton.hidden=backButton.hidden=!(tab.fullDisplay&&control);
      retries=0;void refresh(n,false);
    } catch { if (current(n)) unavailable(); }
  }
  function restart(recovering=false) {
    if (!visible || document.hidden) return;
    if(!recovering)fullRecoveryUsed=false;
    pause();
    snapshotOnly=false;rejectedVideoGrant="";failedVideoStatus="";
    if(!tab.fullDisplay)leave(); binding = undefined;
    retry.hidden = resume.hidden = true;
    permissionBadge.textContent=tr('Checking permission','ตรวจสิทธิ์');
    message.textContent = tr('Connecting…','กำลังเชื่อมต่อ…');
    void connect(epoch);
  }
  function recoverFullDisplay(n:number):boolean {
    if(!tab.fullDisplay||!current(n)||fullRecoveryUsed)return false;
    fullRecoveryUsed=true;
    restart(true);
    return true;
  }
  async function refresh(n:number, recover = true) {
    if (!current(n) || !binding) return;
    if (start || busy) { timer = window.setTimeout(()=>refresh(n),100); return; }
    try {
      const began = performance.now();
      const beforeInput = inputRevision;
      let deadline = began+4500;
      let retryMs = 0;
      const edge = targetEdge();
      const next = await call('frame',{...binding,...(adjustable && edge ? {maxEdge:edge} : {}),...(maxFps ? {fps:currentFps()} : {}),keyboard:foreground && control,snapshotOnly,rejectedVideoGrant}) as {state:string,frame:string,jpeg:string,reason?:string,editor?:string,overlayCount?:number,retryMs?:number,captureMs?:number,frameAgeMs?:number,fps?:number,requestedEdge?:number,requestedFps?:number,videoGrant?:string,videoStatus?:string};
      if (!current(n)) return;
      if(next.state==='video' && !snapshotOnly){startVideo(n,next.fps||30,next.requestedEdge,next.requestedFps,next.videoGrant);return;}
      if(typeof next.videoStatus==="string")videoStatus=next.videoStatus;
      requestMs=performance.now()-began;retries=0;
      // A slow capture is made before the authenticated response, not when
      // the request was issued. Use a conservative transit bound and host
      // frame age for new hosts; legacy receivers retain the original limit.
      if(Number.isFinite(next.frameAgeMs)&&next.frameAgeMs!>=0&&next.frameAgeMs!<=4500&&
         Number.isFinite(next.captureMs)&&next.captureMs!>=0&&next.captureMs!<=requestMs+5)
        deadline=performance.now()+Math.max(0,4500-next.frameAgeMs!-Math.max(0,requestMs-next.captureMs!));
      capturedMs=typeof next.captureMs==='number' && Number.isFinite(next.captureMs) ?
        Math.max(0,Math.min(4500,next.captureMs)) : undefined;
      if (next.state==='ready' && valid(next.frame) && typeof next.jpeg==='string' && next.jpeg.length<1_500_000) {
        const decoded = new Image();
        decoded.src = 'data:image/jpeg;base64,' + next.jpeg;
        await decoded.decode();
        if (!current(n)) return;
        if (decoded.naturalWidth>960 || decoded.naturalHeight>960) throw Error();
        if (performance.now()>=deadline) expirePicture(n);
        else if (!start && !busy && beforeInput===inputRevision) {
          until=deadline;
          if (!tab.fullDisplay) {
            const count=next.overlayCount;
            scopeBadge.textContent=typeof count==='number' && Number.isSafeInteger(count) && count>0
              ? tr('App + overlays ('+count+')','แอป + หน้าต่างลอย ('+count+')')
              : tr('Single app','เฉพาะแอป');
          }
          img.src = decoded.src;
          img.hidden = false;modeLabel('snapshot');
          paints.push(performance.now());
          while (paints.length && paints[0]<performance.now()-4000) paints.shift();
          retry.hidden = resume.hidden = true;
          token = next.frame;
          selectEditor(next.editor);
          if (performance.now() >= hintUntil) message.textContent = tab.name + ' · ' + (control ?
            tr('Tap, hold or drag','แตะ กดค้าง หรือลาก') : tr('View only','ดูอย่างเดียว'));
          clearTimeout(expires);
          expires = window.setTimeout(()=>expirePicture(n),until-performance.now());
        }
      } else if (next.state==='wait') {
        if(next.reason==='display-private'||next.reason==='projection-ended'){
          clear();modeLabel('waiting');
          message.textContent=tr('Private or system screen. Open a normal app on the phone.','หน้าจอส่วนตัว/ระบบ ให้เจ้าของเปิดแอปทั่วไป');
        } else if (next.reason==='capture-busy') {
          // Keep the last authorized picture until its existing expiry. Do
          // not keep a stale input token or mislabel a temporary capture wait
          // as an app-switch/reconnect. A real hidden/protected reply clears it.
          token=''; start=undefined; selectEditor();
          if (performance.now()>=hintUntil)
            message.textContent=tr('Waiting for next frame…','กำลังรอเฟรมถัดไป…');
          if(tab.fullDisplay&&img.hidden)retry.hidden=false;
        }
        retryMs = Number.isFinite(next.retryMs) ? Math.min(1000,Math.max(50,next.retryMs!)) : 150;
      } else {
        retryMs=1000;
        clear();
        const protectedWindow = next.reason==='protected';
        modeLabel('waiting');
        retry.hidden = !control || protectedWindow;
        message.textContent = next.reason==='display-private'?tr('Private or system screen. Open a normal app on the phone.','หน้าจอส่วนตัว/ระบบ ให้เจ้าของเปิดแอปทั่วไป'): next.reason==='projection-ended'?tr('Full-display consent ended. Start again on the phone.','สิทธิ์แชร์ทั้งจอสิ้นสุด ให้เริ่มใหม่จากโฮสต์'):protectedWindow
          ? tr('This window blocks capture.','หน้าต่างนี้ป้องกันการจับภาพ')
          : tr('Open '+tab.name+' on the host and leave it in front.','กำลังรอแอปที่เลือก เปิด '+tab.name+' บนโฮสต์แล้วค้างไว้หน้าเกม') +
            (control ? '' : tr(' View only. Ask the owner to change access.',' · ดูอย่างเดียว ให้เจ้าของเปลี่ยนแอปและสิทธิ์ควบคุม'));
      }
      // Pace from the start of the last request, not after network + decode.
      // One frame is in flight at a time. Retrying a busy host is bounded.
      const interval = foreground ? Math.ceil(1000/currentFps()) : 1400;
      timer = window.setTimeout(()=>refresh(n),Math.max(0,retryMs,interval-(performance.now()-began)));
    } catch(error) {
      if (!current(n)) return;
      const status=Number((error as {status?:number})?.status||0);
      token='';start=undefined;selectEditor();
      if(status===403||status===410){
        if(recoverFullDisplay(n))return;
        // One foreground stream per Android host. A tab switch or renewed grant
        // invalidates its predecessor. Re-list once and match the opaque tab ID.
        // Never replay input or send leave for an already invalid stream.
        if(!tab.fullDisplay && recover){
          binding=undefined;
          restart(true);
          return;
        }
        unavailable();message.textContent=tr('Host declined the session. Check permission and reconnect.','โฮสต์ปฏิเสธเซสชัน ตรวจสิทธิ์แล้วเชื่อมต่ออีกครั้ง');return;}
      // Transient network failures must not open the app repeatedly (which
      // invalidates a valid stream and stops MediaProjection consent).
      if(binding&&retries++<5){
        message.textContent=tr('Connection interrupted; retrying the same session','การเชื่อมต่อสะดุด · กำลังลองเซสชันเดิม');
        timer=window.setTimeout(()=>refresh(n,recover),Math.min(2000,300*(retries+1)));
      }else unavailable();
    }
  }
  img.oncontextmenu = canvas.oncontextmenu = e=>e.preventDefault();
  img.onpointerdown = canvas.onpointerdown = e=>{
    if (!foreground) { focus(); return; }
    if (!control || !token || busy || !e.isPrimary || e.button!==0 || performance.now()>=until) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start = {x:e.clientX,y:e.clientY,at:performance.now(),id:e.pointerId};
  };
  img.onpointercancel = img.onlostpointercapture = canvas.onpointercancel = canvas.onlostpointercapture = () => { start = undefined; };
  img.onpointerup = canvas.onpointerup = async e=>{
    const n = epoch;
    if (!start || start.id!==e.pointerId || !current(n) || !token || busy || !binding) return;
    const p = start;
    start = undefined;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    let x = (p.x-rect.left)/rect.width, y = (p.y-rect.top)/rect.height;
    let endX = (e.clientX-rect.left)/rect.width, endY = (e.clientY-rect.top)/rect.height;
    if(videoMode){
      const g=anchorGeometry;
      if(!g)return;
      x=(x*g.displayWidth-g.left)/g.width;y=(y*g.displayHeight-g.top)/g.height;
      endX=(endX*g.displayWidth-g.left)/g.width;endY=(endY*g.displayHeight-g.top)/g.height;
    }
    if (performance.now()>=until || ![x,y,endX,endY].every(v=>v>=0 && v<1)) return;
    const dx = e.clientX-p.x, dy = e.clientY-p.y;
    const kind = Math.hypot(dx,dy)>12 ? (Math.abs(dx)>Math.abs(dy) ? 'drag' : dy<0 ? 'forward' : 'backward')
      : performance.now()-p.at>520 ? 'hold' : 'tap';
    busy = true; inputRevision++;
    try {
      const result = await call('input',{...binding,frame:token,x,y,endX,endY,kind}) as {accepted:boolean};
      if (!result.accepted) throw Error();
    } catch {
      if (current(n)) {
        message.textContent = tab.fullDisplay
          ?tr('Touch declined. Wait for a fresh frame; private/system areas remain local.','แตะไม่ได้ รอภาพล่าสุดหรือให้เจ้าของออกจากหน้าจอระบบ/ส่วนตัว')
          :tr('Touch declined. Keep the game visible and unobstructed.','แตะไม่ได้ ตรวจว่าเกมอยู่ด้านหน้าและไม่มีหน้าต่างบัง');
        hintUntil = performance.now()+2200;
      }
    } finally { if (current(n)) { busy=false; token=''; } }
  };
  retry.hidden = true;
  return {
    tab,
    add,
    update(next:GameTab) {
      const changed = tab.independent!==next.independent;
      Object.assign(tab,next);
      img.alt=tab.name;
      pane.dataset.caption=tab.name;
      pane.dataset.copy=String(!!tab.independent);
      pane.querySelector('strong')!.textContent=tab.label+' · '+tab.name;
      if (changed || !binding) restart();
    },
    streamState() {
      if(videoMode)return {online:visible&&!!binding&&!canvas.hidden,connected:visible&&!!binding,
        snapshot:false,edge:true,transport:'H.264',max:1920,requested:videoRequestedEdge,
        target:Math.max(canvas.width,canvas.height),width:canvas.width,height:canvas.height,
        fps:videoDecoder?.fps||'—',rate:'v'+videoRequestedFps,rates:['v15','v30','v60'],videoTargetFps:videoFps,busy:videoQualityBusy};
      return {online:visible && !!binding && !img.hidden, connected:visible && !!binding, snapshot:true, transport:"JPEG", videoStatus:failedVideoStatus||videoStatus, max:adjustable ? maxAllowedEdge : 0,
        requested:adjustable ? requested : 0, target:adjustable ? targetEdge() : 960, edge:true, boosted, capturedMs, requestMs,
        width:img.hidden ? 0 : img.naturalWidth, height:img.hidden ? 0 : img.naturalHeight,
        fps:img.hidden || paints.length<2 || performance.now()-paints[paints.length-1]>2000 ? '—' :
          ((paints.length-1)*1000/Math.max(1,paints[paints.length-1]-paints[0])).toFixed(1),
        rate:rate===0?'auto':'s'+rate, rates:['auto',...[1,2,3,5,10,15].filter(v=>v<=(maxFps||2)).map(v=>'s'+v)]};
    },
    changeStream({height,rate:nextRate,boost}:{height?:number;rate?:string;boost?:boolean}) {
      if(videoMode){
        if(!foreground||videoQualityBusy)return false;
        const edge=height??videoRequestedEdge;
        const fps=nextRate===undefined?videoRequestedFps:Number(nextRate.slice(1));
        if(![640,960,1280,1920].includes(edge)||![15,30,60].includes(fps)||
            (nextRate!==undefined&&nextRate!=='v'+fps))return false;
        void configureVideo(edge,fps);
        return true;
      }
      if (nextRate!==undefined) {
        const value = nextRate==='auto' ? 0 : Number(nextRate.slice(1));
        if (!foreground || !binding || ![0,1,2,3,5,10,15].includes(value) || value>(maxFps||2) ||
            (nextRate!=='auto' && nextRate!=='s'+value)) return false;
        rate=value;
        boosted=boost===true;
        try { localStorage.setItem(ratePreference,String(rate)); } catch { /* Memory only. */ }
        return true;
      }
      if (!visible || !binding || !adjustable || height===undefined || !sizes.includes(height) || height>maxAllowedEdge) return false;
      requested = height;
      try { localStorage.setItem(preference,String(requested)); } catch { /* Memory only. */ }
      return true;
    },
    show(active:boolean, selected=active) {
      foreground=selected;
      if(!foreground)lab.suspend();
      if (!foreground) { selectEditor(); start=undefined; }
      active=active && (selected || tab.independent===true);
      if (visible===active) {if(active&&foreground)lab.resume();return;}
      visible=active;
      if (!active) { pause(); resume.hidden=false; retry.hidden=true; message.textContent=tab.name; }
      else if (tab.fullDisplay) restart();
      else if (binding) { resume.hidden=true;lab.resume();void refresh(epoch); }
      else restart();
    },
    restart,
    close() {
      visible=false; lab.close(); pause(); leave(); binding=undefined;
      try { localStorage.removeItem(preference); sessionStorage.removeItem(preference); localStorage.removeItem(ratePreference); } catch { /* Memory only. */ }
    }
  };
}
