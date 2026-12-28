import './shared-apps.css';

export type Send = (data: Record<string, unknown>) => Promise<unknown>;
export type AppHost = { host: string; device: string; label: string };
export type GameTab = AppHost & { key: string; name: string; independent?: boolean };
type App = { id: string; name: string; tab?: string; group?: string; pending?: boolean; canRequest?: boolean };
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
    const tab:GameTab = {...peer,independent:data.independent===true,key:app.tab ?? app.id,name:app.name.slice(0,64)};
    return {tab, app:app.id, lease:data.lease, control:data.mode==='control',
      group:valid(app.group) ? app.group : undefined, pending:app.pending===true, canRequest:app.canRequest===true};
  });
}

export function appButton(peer: AppHost, mode: string, send: Send, play: (tab:GameTab)=>void, playAll: (tabs:GameTab[])=>void) {
  const entry = button(tr('Play host apps','เล่นแอปบนโฮสต์'), show);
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
      for (const b of list.querySelectorAll('button')) b.hidden = !b.textContent?.toLowerCase().includes(query);
      empty.hidden = !!list.querySelector('button:not([hidden])');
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
        message.textContent = rows[0].control ? tr('Choose a game to open in a tab.','เลือกเกมเพื่อเปิดในแท็บ')
          : tr('View only. The owner must open the app first.','ดูอย่างเดียว เจ้าของต้องเปิดแอปก่อน');
        search.hidden = rows.length <= 4;
        if (search.hidden) search.value = '';
        list.replaceChildren(...rows.map(({tab})=>button(tab.name,()=>{ dialog.close(); play(tab); })));
        if (rows.length>1 && rows.every(r=>r.tab.independent)) list.prepend(button(
          tr('Open all screens','เปิดทุกจอ'),()=>{ dialog.close(); playAll(rows.map(row=>row.tab)); }));
        filter();
      } catch {
        previous = '';
        search.hidden = empty.hidden = true;
        message.textContent = tr('Waiting for access. On Android, share games with the paired device above. This list updates automatically.',
          'รอสิทธิ์จากโฮสต์ ให้เจ้าของเลือกเกมให้เครื่องรหัสด้านบนใน “อุปกรณ์ที่จับคู่” รายการจะอัปเดตเอง');
        list.replaceChildren(retry);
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
  message.setAttribute('role','status');
  const stage = document.createElement('div');
  const img = document.createElement('img');
  img.alt = tab.name;
  img.draggable = false;
  img.hidden = true;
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
  bar.append(message,more,keyboard,retry,back);
  if (/wolvesville/i.test(tab.name)) bar.append(button(tr('Play Wolvesville in a new web tab on this host','เล่น Wolvesville ในแท็บเว็บใหม่บนโฮสต์นี้'),wolves));
  bar.append(button(tr('Close tab','ปิดแท็บ'),()=>pane.querySelector<HTMLButtonElement>('[data-close-pane]')!.click()));
  stage.append(img,resume);
  player.append(bar,edit,stage);
  pane.append(player);
  let epoch = 0, timer = 0, expires = 0, until = 0;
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
  const current = (n:number) => n === epoch && visible && !document.hidden && pane.isConnected;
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
    busy=true;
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
  function clear() {
    selectEditor();
    clearTimeout(expires);
    token = ''; start = undefined; paints.length=0; img.hidden = true; img.removeAttribute('src');
  }
  function pause() {
    epoch++;
    clearTimeout(timer);
    clear();
    busy = false;
  }
  function unavailable() {
    clear();
    retry.hidden = false;
    resume.hidden = false;
    message.textContent = tr('Check the host connection and game access.','ตรวจการเชื่อมต่อและสิทธิ์เกมบนโฮสต์');
  }
  async function connect(n:number) {
    try {
      const row = (await listApps({host:tab.host,device:tab.device,label:tab.label},send)).find(r=>r.tab.key===tab.key);
      if (!current(n)) return;
      if (!row || (!foreground && !row.tab.independent)) { unavailable(); return; }
      const {app,lease} = row;
      const {stream,maxEdge,maxFps:cap} = await call('open',{app,lease,performanceV2:true}) as {stream:string;maxEdge?:number;maxFps?:number};
      if (!valid(stream)) throw Error();
      if (!current(n)) { leave({app,lease,stream}); return; }
      adjustable = maxEdge===960 || maxEdge===720;
      maxAllowedEdge = maxEdge===720 ? 720 : 960;
      maxFps = cap===3 || cap===10 || cap===15 ? cap : 0;
      if (rate > (maxFps || 2)) rate = 0;
      binding = {app,lease,stream};
      control = row.control;
      void refresh(n,false);
    } catch { if (current(n)) unavailable(); }
  }
  function restart() {
    if (!visible || document.hidden) return;
    pause();
    leave(); binding = undefined;
    retry.hidden = resume.hidden = true;
    message.textContent = tr('Connecting…','กำลังเชื่อมต่อ…');
    void connect(epoch);
  }
  async function refresh(n:number, recover = true) {
    if (!current(n) || !binding) return;
    if (start || busy) { timer = window.setTimeout(()=>refresh(n),100); return; }
    try {
      const began = performance.now();
      const deadline = began+4500;
      let retryMs = 0;
      const edge = targetEdge();
      const next = await call('frame',{...binding,...(adjustable && edge ? {maxEdge:edge} : {}),...(maxFps ? {fps:currentFps()} : {}),keyboard:foreground && control}) as {state:string,frame:string,jpeg:string,reason?:string,editor?:string,retryMs?:number,captureMs?:number};
      if (!current(n)) return;
      requestMs=performance.now()-began;
      capturedMs=typeof next.captureMs==='number' && Number.isFinite(next.captureMs) ?
        Math.max(0,Math.min(4500,next.captureMs)) : undefined;
      if (next.state==='ready' && valid(next.frame) && typeof next.jpeg==='string' && next.jpeg.length<1_500_000) {
        const decoded = new Image();
        decoded.src = 'data:image/jpeg;base64,' + next.jpeg;
        await decoded.decode();
        if (!current(n)) return;
        if (decoded.naturalWidth>960 || decoded.naturalHeight>960) throw Error();
        if (performance.now()>=deadline) unavailable();
        else if (!start && !busy) {
          until=deadline;
          img.src = decoded.src;
          img.hidden = false;
          paints.push(performance.now());
          while (paints.length && paints[0]<performance.now()-4000) paints.shift();
          retry.hidden = resume.hidden = true;
          token = next.frame;
          selectEditor(next.editor);
          if (performance.now() >= hintUntil) message.textContent = tab.name + ' · ' + (control ?
            tr('Tap, hold or drag','แตะ กดค้าง หรือลาก') : tr('View only','ดูอย่างเดียว'));
          clearTimeout(expires);
          expires = window.setTimeout(unavailable,until-performance.now());
        }
      } else if (next.state==='wait') {
        if (next.reason==='capture-busy') {
          // Keep the last authorized picture until its existing expiry. Do
          // not keep a stale input token or mislabel a temporary capture wait
          // as an app-switch/reconnect. A real hidden/protected reply clears it.
          token=''; start=undefined; selectEditor();
          if (performance.now()>=hintUntil)
            message.textContent=tr('Waiting for next frame…','กำลังรอเฟรมถัดไป…');
        }
        retryMs = Number.isFinite(next.retryMs) ? Math.min(1000,Math.max(50,next.retryMs!)) : 150;
      } else {
        retryMs=1000;
        clear();
        const protectedWindow = next.reason==='protected';
        retry.hidden = !control || protectedWindow;
        message.textContent = protectedWindow
          ? tr('This window blocks capture.','หน้าต่างนี้ป้องกันการจับภาพ')
          : tr('Open '+tab.name+' on the host and leave it in front.','กำลังรอแอปที่เลือก เปิด '+tab.name+' บนโฮสต์แล้วค้างไว้หน้าเกม') +
            (control ? '' : tr(' View only. Ask the owner to change access.',' · ดูอย่างเดียว ให้เจ้าของเปลี่ยนแอปและสิทธิ์ควบคุม'));
      }
      // Pace from the start of the last request, not after network + decode.
      // One frame is in flight at a time. Retrying a busy host is bounded.
      const interval = foreground ? Math.ceil(1000/currentFps()) : 1400;
      timer = window.setTimeout(()=>refresh(n),Math.max(0,retryMs,interval-(performance.now()-began)));
    } catch {
      if (!current(n)) return;
      clear();
      if (recover) { binding = undefined; void connect(n); }
      else unavailable();
    }
  }
  img.oncontextmenu = e=>e.preventDefault();
  img.onpointerdown = e=>{
    if (!foreground) { focus(); return; }
    if (!control || !token || busy || !e.isPrimary || e.button!==0 || performance.now()>=until) return;
    img.setPointerCapture(e.pointerId);
    start = {x:e.clientX,y:e.clientY,at:performance.now(),id:e.pointerId};
  };
  img.onpointercancel = img.onlostpointercapture = () => { start = undefined; };
  img.onpointerup = async e=>{
    const n = epoch;
    if (!start || start.id!==e.pointerId || !current(n) || !token || busy || !binding) return;
    const p = start;
    start = undefined;
    const rect = img.getBoundingClientRect();
    const x = (p.x-rect.left)/rect.width, y = (p.y-rect.top)/rect.height;
    const endX = (e.clientX-rect.left)/rect.width, endY = (e.clientY-rect.top)/rect.height;
    if (performance.now()>=until || ![x,y,endX,endY].every(v=>v>=0 && v<1)) return;
    const dx = e.clientX-p.x, dy = e.clientY-p.y;
    const kind = Math.hypot(dx,dy)>12 ? (Math.abs(dx)>Math.abs(dy) ? 'drag' : dy<0 ? 'forward' : 'backward')
      : performance.now()-p.at>520 ? 'hold' : 'tap';
    busy = true;
    try {
      const result = await call('input',{...binding,frame:token,x,y,endX,endY,kind}) as {accepted:boolean};
      if (!result.accepted) throw Error();
    } catch {
      if (current(n)) {
        message.textContent = tr('Touch declined. Keep the game visible and unobstructed.','แตะไม่ได้ ตรวจว่าเกมอยู่ด้านหน้าและไม่มีหน้าต่างบัง');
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
      return {online:visible && !!binding && !img.hidden, connected:visible && !!binding, snapshot:true, max:adjustable ? maxAllowedEdge : 0,
        requested:adjustable ? requested : 0, target:adjustable ? targetEdge() : 960, edge:true, boosted, capturedMs, requestMs,
        width:img.hidden ? 0 : img.naturalWidth, height:img.hidden ? 0 : img.naturalHeight,
        fps:img.hidden || paints.length<2 || performance.now()-paints[paints.length-1]>2000 ? '—' :
          ((paints.length-1)*1000/Math.max(1,paints[paints.length-1]-paints[0])).toFixed(1),
        rate:rate===0?'auto':'s'+rate, rates:['auto',...[1,2,3,5,10,15].filter(v=>v<=(maxFps||2)).map(v=>'s'+v)]};
    },
    changeStream({height,rate:nextRate,boost}:{height?:number;rate?:string;boost?:boolean}) {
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
      if (!foreground) { selectEditor(); start=undefined; }
      active=active && (selected || tab.independent===true);
      if (visible===active) return;
      visible=active;
      if (!active) { pause(); resume.hidden=false; retry.hidden=true; message.textContent=tab.name; }
      else if (binding) { resume.hidden=true; void refresh(epoch); }
      else restart();
    },
    restart,
    close() {
      visible=false; pause(); leave(); binding=undefined;
      try { localStorage.removeItem(preference); sessionStorage.removeItem(preference); localStorage.removeItem(ratePreference); } catch { /* Memory only. */ }
    }
  };
}
