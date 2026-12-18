import './shared-apps.css';

type Send = (data: Record<string,unknown>) => Promise<unknown>;
type App = {id: string, name: string};
const valid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);

export function appButton(host: string, name: string, device: string, mode: string, send: Send, playWolves: (target:string) => void) {
  const tr = (en: string, th: string) => document.documentElement.lang === 'th' ? th : en;
  const button = (text: string, click: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.onclick = click;
    return b;
  };
  const entry = button(tr('Play host apps', 'เล่นแอปบนโฮสต์'), show);
  entry.className = 'primary app-entry';
  function show() {
    const dialog = document.createElement('dialog');
    dialog.className = 'shared-apps';
    const bar = document.createElement('div'), heading = document.createElement('strong');
    const message = document.createElement('p'), list = document.createElement('div');
    message.setAttribute('role','status');
    heading.textContent = name + ' · ' + device;
    dialog.setAttribute('aria-label',entry.textContent!);
    const back = button(tr('Choose another app','เปลี่ยนแอป'), () => { leave(); void load(); });
    back.hidden = true;
    bar.append(heading,back,button(tr('Close','ปิด'),()=>dialog.close()));
    dialog.append(bar, message, list);
    document.body.append(dialog);
    let epoch = 0, timer = 0, expires = 0;
    let session: Record<string,string> | undefined;
    let picture: HTMLImageElement | undefined;
    const call = (action: string, data: Record<string,unknown> = {}) => send({action, host, device, ...data});
    function leave() {
      epoch++;
      clearTimeout(timer);
      clearTimeout(expires);
      picture?.removeAttribute('src');
      picture = undefined;
      dialog.classList.remove('streaming');
      list.replaceChildren();
      if (session) void call('leave',session).catch(()=>{});
      session = undefined;
      back.hidden = true;
    }
    const hide = () => { if (document.hidden) dialog.close(); };
    const close = () => dialog.close();
    document.addEventListener('visibilitychange',hide);
    window.addEventListener('pagehide',close);
    dialog.onclose = () => {
      leave();
      dialog.remove();
      document.removeEventListener('visibilitychange',hide);
      window.removeEventListener('pagehide',close);
    };
    const current = (n: number) => dialog.open && !document.hidden && epoch === n;
    const waiting = tr('On Android, go to Cloud Host → Manage host → Paired devices. Match the code above, choose Share apps with this device, then choose view only or control.',
      'บน Android เปิด Cloud Host → จัดการโฮสต์ → อุปกรณ์ที่จับคู่ ตรวจรหัสด้านบนแล้วกด “แชร์แอปให้เครื่องนี้” เลือกแอป แล้วเลือกให้ดูอย่างเดียวหรือให้ควบคุม');
    function retry(error: string) {
      leave();
      message.textContent = error;
      list.append(button(tr('Refresh apps','โหลดรายการอีกครั้ง'),()=>void load()));
    }
    async function load() {
      list.replaceChildren();
      const n = ++epoch;
      message.textContent = tr('Checking access…','กำลังตรวจสิทธิ์…');
      if (mode === 'legacy' || mode === 'unsupported') {
        message.textContent = mode === 'legacy' ? tr('Update the Android host to 0.4.7 first.','อัปเดต Wut ที่เครื่องโฮสต์ Android เป็น 0.4.7 ก่อน')
          : tr('The host needs Android 14 or later.','เครื่องโฮสต์ต้องใช้ Android 14 ขึ้นไป');
        return;
      }
      try {
        const data = await call('list') as {apps: App[], lease:string, mode:string};
        if (!current(n)) return;
        if (!valid(data.lease) || !Array.isArray(data.apps) || !data.apps.length || data.apps.length>24) throw Error();
        const allow = data.mode==='control';
        message.textContent = allow ? tr('Choose an app to open on the host.','เลือกแอปเพื่อเปิดบนเครื่องโฮสต์')
          : tr('View only. The owner must open the app first.','ดูอย่างเดียว เจ้าของต้องเปิดแอปก่อน');
        const search = document.createElement('input');
        search.type = 'search';
        search.placeholder = tr('Find game or app','ค้นหาเกมหรือแอป');
        search.setAttribute('aria-label',search.placeholder);
        if (data.apps.length > 4) {
          const empty = document.createElement('p');
          empty.setAttribute('role','status');
          empty.textContent = tr('No matching apps','ไม่พบแอปที่ตรงกัน');
          empty.hidden = true;
          list.append(search,empty);
          search.oninput = () => {
            const query = search.value.trim().toLowerCase();
            for (const b of list.querySelectorAll('button')) b.hidden = !b.textContent?.toLowerCase().includes(query);
            empty.hidden = !!list.querySelector('button:not([hidden])');
          };
        }
        for (const app of data.apps) {
          if (!valid(app.id) || typeof app.name !== 'string') throw Error();
          list.append(button(app.name.slice(0,64),()=>void launch(app,data.lease,allow)));
        }
      } catch { if (current(n)) retry(waiting); }
    }
    async function launch(app: App, lease: string, control: boolean) {
      const n = ++epoch;
      window.WutKeyboard.hide();
      dialog.classList.add('streaming');
      list.replaceChildren();
      message.textContent = tr('Opening…','กำลังเปิด…');
      back.hidden = false;
      const gone = tr('Stream ended. Check the host is unlocked, connected and still sharing.','สตรีมสิ้นสุด ตรวจว่าโฮสต์ปลดล็อกแล้ว เชื่อมต่ออยู่ และยังอนุญาตให้แชร์');
      try {
        const opened = await call('open',{lease,app:app.id}) as {stream: string};
        if (!valid(opened.stream)) throw Error();
        const binding = {lease,app:app.id,stream:opened.stream};
        if (!current(n)) { void call('leave',binding).catch(()=>{}); return; }
        session = binding;
        const img = document.createElement('img');
        img.alt = app.name;
        img.draggable = false;
        img.hidden = true;
        picture = img;
        const actions = document.createElement('div');
        actions.className = 'app-recovery';
        const reopen = button(tr('Reopen app','เปิดแอปอีกครั้ง'), () => { leave(); void launch(app,lease,control); });
        reopen.hidden = true;
        actions.append(reopen,button(tr('Recheck access','ตรวจสิทธิ์อีกครั้ง'), () => { leave(); void load(); }));
        if (/wolvesville/i.test(app.name)) {
          actions.append(button(tr('Play Wolvesville in a new web tab on this host','เล่น Wolvesville ในแท็บเว็บใหม่บนโฮสต์นี้'), () => {
            dialog.close();
            playWolves(host);
          }));
        }
        list.append(img,actions);
        const help = control ? tr('Tap, hold or scroll Android controls. Canvas or SurfaceView games may not support input.','แตะ กดค้าง หรือเลื่อนปุ่มที่ Android ตรวจพบ เกมบน Canvas หรือ SurfaceView อาจไม่รองรับ')
          : tr('View only. To play, ask the owner to change control access, then recheck access.',
            'ดูอย่างเดียว หากต้องการเล่น ให้เจ้าของกด “เปลี่ยนแอปและสิทธิ์ควบคุม” แล้วกดตรวจสิทธิ์อีกครั้ง');
        let token = '', busy = false, hint = '', hintUntil = 0, imageUntil = 0;
        let start: {x:number,y:number,at:number,id:number}|undefined;
        const clear = () => {
          clearTimeout(expires);
          token=''; img.hidden=true; img.removeAttribute('src'); start=undefined;
        };
        const expire = () => { clear(); message.textContent=gone; };
        img.oncontextmenu = e=>e.preventDefault();
        img.onpointerdown = e=>{
          if (!control || !token || busy || !e.isPrimary || e.button !== 0) return;
          if (performance.now() >= imageUntil) { expire(); return; }
          img.setPointerCapture(e.pointerId);
          start = {x:e.clientX,y:e.clientY,at:performance.now(),id:e.pointerId};
        };
        img.onpointercancel = img.onlostpointercapture = () => { start = undefined; };
        img.onpointerup = async e=>{
          if (!start || start.id!==e.pointerId || !current(n) || !token || busy) return;
          if (performance.now() >= imageUntil) { expire(); return; }
          const p = start;
          start = undefined;
          const rect = img.getBoundingClientRect();
          const x = (p.x - rect.left)/rect.width, y = (p.y-rect.top)/rect.height;
          if (!(x >= 0 && x < 1 && y >= 0 && y < 1)) return;
          const dy = e.clientY-p.y;
          const kind = Math.abs(dy)>22 ? dy<0 ? 'forward' : 'backward' : performance.now()-p.at>520 ? 'hold' : 'tap';
          if (Math.abs(e.clientX-p.x)>24 && Math.abs(dy)<=22) return;
          busy = true;
          try {
            const result = await call('input',{...binding,frame:token,x,y,kind}) as {accepted:boolean};
            if (!result.accepted) throw Error();
          } catch {
            if (current(n)) {
              hint = tr('Action unavailable. Try a visible Android button.','สั่งงานไม่ได้ ลองแตะปุ่มที่แอปรองรับ');
              message.textContent=hint;
              hintUntil=performance.now()+2200;
            }
          } finally { busy = false; token = ''; }
        };
        async function refresh() {
          if (!current(n)) return;
          if (start || busy) { timer = window.setTimeout(refresh,120); return; }
          try {
            // The host's one-use token expires 4.5 s after capture. A slow
            // network or a long press must not give an old image a fresh lease.
            const until = performance.now()+4500;
            const next = await call('frame',binding) as {state:string,frame:string,jpeg:string,reason?:string};
            if (!current(n)) return;
            if (next.state==='ready' && valid(next.frame) && typeof next.jpeg==='string' && next.jpeg.length < 1_500_000) {
              const decoded = new Image();
              decoded.src = 'data:image/jpeg;base64,' + next.jpeg;
              await decoded.decode();
              if (!current(n)) return;
              if (decoded.naturalWidth>960 || decoded.naturalHeight>960) throw Error();
              if (performance.now()>=until) expire();
              else if (!start && !busy) {
                imageUntil=until;
                img.src = decoded.src;
                img.hidden=false;
                reopen.hidden=true;
                token=next.frame;
                message.textContent=performance.now()<hintUntil ? hint : app.name+' · '+help;
                clearTimeout(expires);
                expires=window.setTimeout(expire,until-performance.now());
              }
            } else if (next.state!=='wait') {
              clear();
              const protectedWindow = next.reason === 'protected';
              reopen.hidden = !control || protectedWindow;
              message.textContent = protectedWindow
                ? tr('This window blocks capture. Return to a shareable screen on the host.',
                  'หน้าต่างนี้ป้องกันการจับภาพ ให้กลับไปหน้าที่แชร์ได้บนโฮสต์')
                : tr(`Waiting for the selected app. On the host, open ${app.name} and keep it in front. `,
                  `กำลังรอแอปที่เลือก ให้เจ้าของกด “เปิด ${app.name} บนโฮสต์” แล้วค้างไว้หน้าแอป `) +
                  (control ? '' : help);
            }
            timer=window.setTimeout(refresh,600);
          } catch { if (current(n)) retry(gone); }
        }
        await refresh();
      } catch { if (current(n)) retry(gone); }
    }
    dialog.showModal();
    void load();
  }
  return entry;
}
