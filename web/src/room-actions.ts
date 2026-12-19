import { presets as sizes, rememberGame } from './game-tabs';
import { overlayBounds, watchViewport } from './overlay-bounds';
import { checkScreen, findButton } from './room-vision.js';
import './room-actions.css';

interface Shell {
  panes(): Map<string, HTMLElement>;
  current(): string;
  select(id: string): void;
  workspace(): void;
  game(mode: 'plain'|'tabs'|'floating'|'exit'): void;
  menu(): void;
  settings(): void;
  adControl(): HTMLLabelElement;
  challenge(): {enabled:boolean; toggle(title:string):void} | undefined;
  quality?:()=>void;
  split(): void;
  apps(): void;
  notice(value:string): void;
}

const commands = [
  ['INVITE','MarkEmailUnread','Accept invitation','รับคำเชิญ'],
  ['START','PlayArrow','Start game','เริ่มเกม'],
  ['CONTINUE','SkipNext','Continue','ดำเนินการต่อ'],
  ['REPLAY','Replay','Play with friends again','เล่นกับเพื่อนอีกครั้ง'],
] as const;
const paths:Record<string,string> = {
  GridView:'M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z',
  MarkEmailUnread:'M4 5h11v2H5l7 5 4-3 2 1-6 4-8-6v10h16v-7h2v7q0 2-2 2H4q-2 0-2-2V7q0-2 2-2M19 2a3.5 3.5 0 1 0 .01 0',
  PlayArrow:'M8 5v14l11-7z', SkipNext:'M5 5v14l10-7zM16 5h3v14h-3z',
  Replay:'M12 5V1L7 6l5 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8',
  List:'M3 5h2v2H3zM7 5h14v2H7zM3 11h2v2H3zM7 11h14v2H7zM3 17h2v2H3zM7 17h14v2H7z',
  Block:'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M5.7 7.1l11.2 11.2a8 8 0 0 1-11.2-11.2M7.1 5.7a8 8 0 0 1 11.2 11.2z',
  Settings:'M10 2h4l.7 3 2 .9 3-1 2 3.5-2.2 2.1v3l2.2 2.1-2 3.5-3-1-2 .9-.7 3h-4l-.7-3-2-.9-3 1-2-3.5 2.2-2.1v-3L2.3 8.4l2-3.5 3 1 2-.9zM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  Shield:'M12 2 3 6v6q0 7 9 10 9-3 9-10V6z',
  MonitorHeart:'M2 4h20v7h-6l-3-5-4 9-2-4H2zM2 13h4l3 6 4-9 2 3h7v7H2z',
  Split:'M3 3h8v18H3zm10 0h8v18h-8z',
  Fullscreen:'M3 3h7v2H5v5H3zm11 0h7v7h-2V5h-5zM3 14h2v5h5v2H3zm16 0h2v7h-7v-2h5z',
  Size:'M2 4h20v16H2zm2 2v12h16V6zm2 2h5v2H8v3H6zm10 3h2v5h-5v-2h3z',
  Game:'M7 6h10q3 0 4 5l1 5q1 5-4 2l-3-3H9l-3 3q-5 3-4-2l1-5q1-5 4-5M6 9v2H4v2h2v2h2v-2h2v-2H8V9zm10 0v2h2V9zm-2 3v2h2v-2z',
  Menu:'M3 5h18v2H3zm0 6h18v2H3zm0 6h18v2H3z',
};
function icon(name:string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('viewBox','0 0 24 24');
  const path = document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d',paths[name]);
  path.setAttribute('fill-rule','evenodd');
  svg.append(path);
  return svg;
}
const tr = (en:string, th:string) => document.documentElement.lang === 'th' ? th : en;
const clamp = (v:number) => Math.min(1,Math.max(0,v));
const wait = (ms:number) => new Promise(resolve => setTimeout(resolve,ms));
const allowed = (value?:string) => !!value && /^https:\/\/(?:www\.)?wolvesville\.com\//i.test(value);
const receiver = (pane:HTMLElement) => pane.dataset.kind === 'cloud' ? pane.querySelector('iframe')?.contentWindow?.wutTab : undefined;


// Canvas pixels stay local to this call. No page scripts or external frame documents are read.
function sample(pane:HTMLElement, command:string) {
  const tab = receiver(pane), doc = tab && pane.querySelector('iframe')?.contentDocument;
  if (!tab?.roomReady() || !allowed(tab.info().url) || !doc?.getElementById('details')?.hidden) return;
  const video = doc.querySelector('video'), image = doc.querySelector<HTMLCanvasElement>('#snapshot');
  if (!video || !image) return;
  const frame = video.hidden ? image : video;
  const w = video.hidden ? image.width : video.videoWidth, h = video.hidden ? image.height : video.videoHeight;
  if (!w || !h) return;
  const canvas = document.createElement('canvas');
  const scale = Math.min(1,(command ? 1440 : 320)/Math.max(w,h));
  const width = canvas.width = Math.round(w*scale), height = canvas.height = Math.round(h*scale);
  const ctx = canvas.getContext('2d',{willReadFrequently:true})!;
  ctx.drawImage(frame,0,0,width,height);
  const data = ctx.getImageData(0,0,width,height).data;
  const pixels = new Int32Array(width*height);
  for (let i=0,p=0;i<pixels.length;i++,p+=4) {
    pixels[i] = data[p+3]<<24 | data[p]<<16 | data[p+1]<<8 | data[p+2];
  }
  return command ? findButton(pixels,width,height,command) : checkScreen(pixels,width,height);
}

export function roomActions(shell:Shell) {
  const ball = document.createElement('button'), layer = document.createElement('div');
  ball.id = 'room-ball';
  ball.type = 'button';
  ball.append(icon('GridView'));
  layer.id = 'room-layer';
  layer.append(ball);
  document.body.append(layer);
  const position = 'wut.overlay.room.v1';
  let x = .97, y = .28, dx=0, dy=0;
  try {
    const saved = JSON.parse(localStorage.getItem(position) ?? 'null');
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) { x=clamp(saved.x); y=clamp(saved.y); }
  } catch { /* Session only. */ }
  function draw() {
    // Dock on the tools launcher where every row has tappable controls.
    // Keep the user's drag position for the workspace.
    const hub=document.querySelector('.shell[data-view=home] .home-hub');
    if (hub) {
      if (ball.parentElement!==hub) hub.append(ball);
      ball.style.transform='';
      ball.setAttribute('aria-label',tr('Quick actions','คำสั่งด่วน'));
      return;
    }
    if (ball.parentElement!==layer) layer.append(ball);
    ball.setAttribute('aria-label',tr('Quick actions, drag to move','คำสั่งด่วน ลากเพื่อย้าย'));
    const area = document.querySelector<HTMLElement>('#workspace-view:not([hidden]) .workspace')?.getBoundingClientRect();
    const { left, top, right, bottom } = overlayBounds(shell.panes().values(), area?.height ? area : undefined);
    layer.style.top = top+'px';
    layer.style.left = left+'px';
    layer.style.height = Math.max(0,bottom-top)+'px';
    dx = Math.max(0,right-left-62);
    dy = Math.max(0,bottom-top-62);
    let tx = Math.round(x*dx), ty = Math.round(y*dy);
    // A temporary obstruction never changes the user's saved position.
    let fits = right-left>=62 && bottom-top>=62;
    for (const element of document.querySelectorAll('#scan-now,#tab-ball')) {
      const box = element.getBoundingClientRect();
      if (!box?.height || left+tx+58<=box.left || left+tx+4>=box.right || top+ty+58<=box.top || top+ty+4>=box.bottom) continue;
      if (box.top-top>=62) ty=box.top-top-62;
      else if (bottom-box.bottom>=62) ty=box.bottom-top;
      else if (box.left-left>=62) tx=box.left-left-62;
      else if (right-box.right>=62) tx=box.right-left;
      else fits=false;
    }
    // A split header can have another header just above it. Prefer the
    // nearest clear vertical gap without changing the saved drag position.
    const boxes=[...document.querySelectorAll('#scan-now,#tab-ball,#address-form,#panes .pane:not([hidden]) .pane-head')]
      .map(el=>el.getBoundingClientRect()).filter(b=>b.height && left+tx+58>b.left && left+tx+4<b.right);
    const positions=[ty,...boxes.flatMap(b=>[b.top-top-62,b.bottom-top])];
    const free=positions.filter(v=>v>=0 && v<=dy && boxes.every(b=>top+v+58<=b.top || top+v+4>=b.bottom));
    if (free.length) ty=free.sort((a,b)=>Math.abs(a-ty)-Math.abs(b-ty))[0];
    layer.hidden=!fits || !free.length;
    ball.style.transform = 'translate('+tx+'px,'+ty+'px)';
  }
  const observer = new ResizeObserver(draw);
  observer.observe(document.querySelector('.workspace')!);
  document.querySelectorAll('#scan-now,#address-form,.home-hub').forEach(el=>observer.observe(el));
  watchViewport(draw);
  window.addEventListener('wut-tab-position',draw);
  new MutationObserver(draw).observe(document.getElementById('panes')!,{attributes:true,subtree:true,attributeFilter:['hidden','class']});
  document.querySelector('#main')?.addEventListener('scroll',draw);
  new MutationObserver(draw).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  let moved=false, drag: {x:number,y:number,sx:number,sy:number,id:number}|undefined;
  ball.onpointerdown = e => {
    if (!e.isPrimary || e.button!==0) return;
    moved=false;
    if (ball.parentElement!==layer) return;
    drag={x,y,sx:e.clientX,sy:e.clientY,id:e.pointerId};
    ball.setPointerCapture(e.pointerId);
  };
  ball.onpointermove = e => {
    if (!drag || drag.id!==e.pointerId) return;
    const a=e.clientX-drag.sx, b=e.clientY-drag.sy;
    if (!moved && Math.hypot(a,b)<7) return;
    moved=true;
    x=clamp(drag.x+a/Math.max(1,dx)); y=clamp(drag.y+b/Math.max(1,dy)); draw();
  };
  ball.onlostpointercapture = () => {
    if (moved) try { localStorage.setItem(position,JSON.stringify({x,y})); } catch { /* Session only. */ }
    drag=undefined;
  };
  ball.oncontextmenu=e=>e.preventDefault();
  function dialog(title:string, subtitle='') {
    window.WutKeyboard.hide();
    const panel=document.createElement('dialog');
    panel.className='room-dialog';
    panel.setAttribute('aria-label',title);
    const header=document.createElement('header'), h=document.createElement('h2'), close=document.createElement('button');
    h.textContent=title;
    close.textContent='×';
    close.setAttribute('aria-label',tr('Close','ปิด'));
    close.onclick=()=>panel.close();
    header.append(h,close);
    panel.append(header);
    if (subtitle) {
      const sub=document.createElement('p');
      sub.textContent=subtitle;
      panel.append(sub);
    }
    panel.onclick=e=>{if(e.target===panel && !panel.matches(':hover')) panel.close();};
    panel.onclose=()=>panel.remove();
    document.body.append(panel);
    panel.showModal();
    function item(name:string,label:string,run:()=>void,enabled=true,game=false) {
      const button=document.createElement('button'), box=document.createElement('span');
      box.append(icon(name));
      button.append(box,label);
      button.disabled=!enabled;
      button.dataset.quickAction=name;
      if (game) button.className='game-command';
      button.onclick=()=>{ panel.close(); run(); };
      panel.append(button);
      return button;
    }
    return {panel,item};
  }
  function chooseSize(target?:HTMLElement) {
    const panes=shell.panes();
    if (!panes.size) return;
    const change=(pane:HTMLElement)=>{
      const tab=receiver(pane);
      const {item}=dialog(tr('Change screen size','เปลี่ยนขนาดจอ'),tr('This tab only. The game may need a reload.','เฉพาะแท็บนี้ เกมอาจต้องโหลดใหม่'));
      for (const [w,h] of sizes) {
        const current=tab?.gameSize?.();
        const choice=item('Size',w+' × '+h+(h===800?tr(' · Standard',' · มาตรฐาน'):''),()=>{
          if (tab?.setGameSize?.(w,h)) {
            pane.dataset.size = w+'x'+h;
            rememberGame(pane);
            return;
          }
          if (pane.dataset.kind==='embed') { setLocalSize(pane,w,h); return; }
          shell.notice(tr('Wait for the host, or update it and try again','รอเชื่อมต่อหรืออัปเดตโฮสต์แล้วลองอีกครั้ง'));
        });
        choice.setAttribute('aria-pressed',String(current?.width===w && current?.height===h || pane.dataset.size===w+'x'+h));
      }
    };
    const active=target ?? panes.get(shell.current());
    if (active || panes.size===1) return change(active ?? [...panes.values()][0]);
    const {item}=dialog(tr('Change screen size','เปลี่ยนขนาดจอ'));
    for (const pane of panes.values()) item('Size',nameOf(pane),()=>change(pane));
  }
  const nameOf=(pane:HTMLElement)=>pane.dataset.sessionNumber+' · '+pane.querySelector('strong')?.textContent;
  const games=()=>[...shell.panes()].filter(([,p])=>allowed(receiver(p)?.info().url ?? p.dataset.url));
  let results:string[] = [];
  function report() {
    const {panel}=dialog(tr('Last command results','ผลคำสั่งล่าสุด'));
    for (const line of results) { const p=document.createElement('p'); p.textContent=line; panel.append(p); }
  }
  let cancel:(()=>void)|undefined;
  // As on Android, one gesture inspects a snapshot of tab identities. No delayed retries of input.
  async function inspect(command:string) {
    if (cancel) return;
    const targets=games().map(([id,pane])=>({id,pane,tab:receiver(pane)}));
    const original=shell.current(), panes=shell.panes();
    if (!targets.length) return;
    shell.workspace();
    const progress=document.createElement('button');
    progress.className='room-progress';
    document.body.append(progress);
    let stopped=false;
    const stop=()=>{stopped=true;};
    cancel=stop; progress.onclick=stop;
    const interrupt=(e:Event)=>{ if (e.target!==progress) stop(); };
    document.addEventListener('pointerdown',interrupt,true);
    document.addEventListener('keydown',stop,true);
    document.addEventListener('visibilitychange',stop);
    ball.hidden=true;
    results=[];
    try {
      for (const {id,pane,tab} of targets) {
        if (stopped || panes!==shell.panes() || shell.current()!==original) break;
        if (panes.get(id)!==pane || tab!==receiver(pane)) continue;
        progress.textContent=tr('Checking','กำลังตรวจ')+' '+(results.length+1)+'/'+targets.length+' ×';
        if (!tab) { results.push(nameOf(pane)+' · '+tr('Not ready','ยังไม่พร้อม')); continue; }
        // Selecting a tab would suspend every sibling. A hidden receiver can instead
        // render in place outside grid flow until it supplies a fresh, ready frame.
        const background=pane.hidden;
        if (background) pane.classList.add('room-sampling');
        const current=()=>!stopped && !document.hidden && shell.current()===original && shell.panes()===panes &&
          panes.get(id)===pane && tab===receiver(pane) && allowed(tab.info().url);
        try {
          for (let i=0;i<12 && current() && !tab.roomReady();i++) await wait(100);
          if (!current()) break;
          const scan=()=>current()?sample(pane,command):undefined;
          const first=scan();
          await wait(command?100:200);
          const second=scan();
          let result=tr('Not ready','ยังไม่พร้อม');
          if (!command) {
            const states:Record<string,string>={NORMAL:tr('Normal','ปกติ'),VERIFY:tr('Enlarge to tap','ขยายเพื่อแตะเอง'),BLANK:tr('Blank','จอว่าง'),STRIPES:tr('Stripes','ภาพเป็นแถบ')};
            result=first && first===second && states[first] || tr('Unknown','ยังระบุไม่ได้');
          } else if (first!==undefined && second!==undefined) {
            const stable=(a:string,b:string)=>{
              const [t,x,y]=a.split(','), [kind,s,r]=b.split(',');
              return t && t===kind && Math.abs(+x- +s)<.018 && Math.abs(+y- +r)<.018 && current() ?
                {kind,x:+s,y:+r} : undefined;
            };
            const point=stable(first,second);
            result=tr('No confirmed button','ไม่พบปุ่มที่ยืนยันได้');
            if (point && await tab.roomTap(point.x,point.y)) {
              result=tr('Tapped','แตะแล้ว');
              if (point.kind==='ENVELOPE') {
                result=tr('Opened envelope only','แตะได้เฉพาะซอง');
                for (const delay of [210,260,350,450,550,650,750]) {
                  await wait(delay);
                  if (!current()) break;
                  const a=scan();
                  if (!a?.startsWith('JOIN,')) continue;
                  await wait(100);
                  const join=stable(a,scan()??'');
                  if (join?.kind==='JOIN') {
                    if (await tab.roomTap(join.x,join.y)) result=tr('Joined','เข้าร่วมแล้ว');
                    break;
                  }
                }
              }
            }
          }
          results.push(nameOf(pane)+' · '+result);
        } catch { results.push(nameOf(pane)+' · '+tr('Not ready','ยังไม่พร้อม')); }
        finally { if (background) pane.classList.remove('room-sampling'); }
      }
    } finally {
      document.removeEventListener('pointerdown',interrupt,true);
      document.removeEventListener('keydown',stop,true);
      document.removeEventListener('visibilitychange',stop);
      progress.remove(); cancel=undefined; ball.hidden=false;
      if (!stopped) report();
    }
  }
  function review() {
    const original=shell.current(), ids=[...shell.panes()].filter(([,p])=>!p.hidden).map(([id])=>id);
    if (!ids.length) return;
    shell.workspace();
    const bar=document.createElement('div');
    bar.className='room-review';
    const prev=document.createElement('button'), next=document.createElement('button'), label=document.createElement('strong'), close=document.createElement('button');
    prev.textContent='←'; next.textContent='→'; close.textContent='×';
    let index=0;
    const step=(n:number)=>{
      index=n; shell.select(ids[index]);
      label.textContent=(index+1)+' / '+ids.length;
      prev.disabled=!index; next.disabled=index+1===ids.length;
    };
    prev.onclick=()=>step(index-1); next.onclick=()=>step(index+1);
    const exit=(e:KeyboardEvent)=>{if(e.key==='Escape') close.click();};
    close.onclick=()=>{document.removeEventListener('keydown',exit); bar.remove(); document.body.classList.remove('room-focus'); shell.select(shell.panes().has(original)?original:'');};
    bar.append(prev,icon('Shield'),label,next,close);
    document.body.append(bar);
    document.addEventListener('keydown',exit);
    document.body.classList.add('room-focus');
    step(0);
  }
  function fullscreen() {
    const full=['gaming','floating-tabs','full-tabs'].some(k=>document.body.classList.contains(k));
    if (full) return shell.game('exit');
    let mode='';
    try { mode=localStorage.getItem('wut.fullscreen.mode')??''; } catch { /* Ask */ }
    if (mode==='plain'||mode==='tabs'||mode==='floating') return shell.game(mode);
    const {panel,item}=dialog(tr('Choose full screen mode','เลือกโหมดเต็มจอ'));
    const remember=document.createElement('input');
    remember.type='checkbox';
    const select=(value:'plain'|'tabs'|'floating')=>{
      if (remember.checked) try { localStorage.setItem('wut.fullscreen.mode',value); } catch { /* Session only. */ }
      shell.game(value);
    };
    item('Fullscreen',tr('Full screen','เต็มจอปกติ'),()=>select('plain'));
    item('Split',tr('Full screen with tabs','เต็มจอพร้อมแถบแท็บ'),()=>select('tabs'));
    item('GridView',tr('Floating full screen','เต็มจอพร้อมปุ่มลอยสลับแท็บ'),()=>select('floating'));
    const label=document.createElement('label');
    label.append(remember,tr('Remember my choice','จำตัวเลือกนี้')); panel.append(label);
  }
  ball.onclick=e=>{
    if (moved && e.detail) return;
    const count=games().length, any=!!shell.panes().size;
    const {item,panel}=dialog(tr('Quick actions','คำสั่งด่วน'));
    panel.id='room-panel';
    const privacy=document.createElement('div'), hint=document.createElement('p');
    privacy.className='quick-privacy';
    hint.textContent=window.wutDesktop ? tr('Reload Local pages. Applies to new Cloud tabs.', 'รีโหลดหน้า Local มีผลกับแท็บ Cloud ใหม่') :
      tr('For new Cloud tabs on supported hosts.', 'ใช้กับแท็บ Cloud ใหม่บนโฮสต์ที่รองรับ');
    privacy.append(shell.adControl(),hint);
    const links=document.createElement('div');
    links.className='quick-links';
    links.append(item('Settings',tr('Settings','ตั้งค่า'),shell.settings),item('Menu',tr('Menu','เมนู'),shell.menu));
    panel.append(privacy,links);
    const challenge=shell.challenge();
    if (challenge) {
      const title=challenge.enabled ? tr('Allow Cloudflare again','อนุญาต Cloudflare อีกครั้ง') :
        tr('Try blocking Cloudflare','ลองบล็อก Cloudflare');
      item('Block',title,()=>challenge.toggle(title)).className='challenge-action';
    }
    function heading(label:string) {
      const h=document.createElement('h3');
      h.textContent=label;
      panel.append(h);
    }
    heading(tr('Game buttons · All game tabs','ปุ่มเกม · ทุกแท็บเกม')+' ('+count+')');
    const gamesPad = document.createElement('div');
    gamesPad.className = 'game-keys';
    panel.append(gamesPad);
    for (const [code,path,en,th] of commands) gamesPad.append(item(path,tr(en,th),()=>void inspect(code),count>0,true));
    if (results.length) item('List',tr('Last command results','ผลคำสั่งล่าสุด'),report);
    heading(tr('Screens & display','จัดการหน้าจอ'));
    item('Shield',tr('Cloudflare · Enlarge to tap','Cloudflare · ขยายเพื่อแตะเอง'),review,any);
    item('MonitorHeart',tr('Check game screens','ตรวจสุขภาพจอเกม'),()=>void inspect(''),count>0);
    if (shell.quality) item('MonitorHeart',tr('Picture quality','คุณภาพภาพ'),shell.quality,any);
    item('Size',tr('Change screen size','เปลี่ยนขนาดจอ'),()=>chooseSize(),any);
    item('Game',tr('Play host apps','เล่นแอปบนโฮสต์'),shell.apps);
    item('Split',tr('Split view','แบ่งหน้าจอ'),shell.split);
    const full=document.body.matches('.gaming,.floating-tabs,.full-tabs');
    item('Fullscreen',full?tr('Exit full screen','ออกจากเต็มจอ'):tr('Gaming mode','โหมดเกม'),fullscreen,any);
  };
  draw();
  return {chooseSize,fullscreen,draw};
}

export function setLocalSize(pane:HTMLElement,width:number,height:number) {
  const frame=pane.querySelector('iframe');
  if (!frame || pane.dataset.kind!=='embed') return;
  pane.dataset.size=width+'x'+height;
  rememberGame(pane);
  if (!pane.classList.contains('fixed-local')) {
    pane.classList.add('fixed-local');
    const resize=()=>{
      if (!pane.clientWidth || !pane.clientHeight) return;
      const [w,h]=pane.dataset.size!.split('x').map(Number);
      const top=pane.querySelector<HTMLElement>('.pane-head')?.offsetHeight??0;
      const fit=Math.min(pane.clientWidth/w, (pane.clientHeight-top)/h);
      frame.style.transform='translate(-50%,-50%) scale('+Math.max(0,fit)+')';
      frame.style.top='calc(50% + '+top/2+'px)';
    };
    const observer=new ResizeObserver(()=>{ if (!pane.isConnected) observer.disconnect(); else resize(); });
    observer.observe(pane);
    pane.addEventListener('sizechoice',resize);
  }
  frame.style.width=width+'px'; frame.style.height=height+'px';
  pane.dispatchEvent(new Event('sizechoice'));
}
