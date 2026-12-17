type Send = (args: Record<string,unknown>) => Promise<unknown>;
type Reply = { screens: {id:string, label:string}[], control:boolean, addition?: {status:string,ticket?:string} };
const valid = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{64}$/.test(id);

// The only session-creation operation is a request for approval on the host.
// No launcher tab, profile, login data or game address enters this viewer.
export function gameButton(host: string, name: string, device: string, send: Send) {
  const th = document.documentElement.lang === 'th';
  function button(label: string, click: () => void) {
    const item = document.createElement('button');
    item.type = 'button'; item.textContent = label; item.onclick = click;
    return item;
  }
  const entry = button(th ? 'รับจอเกมเดิมจากโฮสต์' : 'Receive existing game screens', show);
  entry.className = 'primary app-entry';
  function show() {
    const dialog = document.createElement('dialog');
    dialog.className = 'shared-apps shared-games';
    const heading = document.createElement('strong');
    const header = document.createElement('header');
    const grid = document.createElement('section');
    const note = document.createElement('p');
    note.setAttribute('role','status');
    heading.textContent = name + ' · ' + device;
    const close = () => dialog.close();
    const items = new Map<string, { box: HTMLElement, image: HTMLImageElement, ticket?: string }>();
    const call = (action: string, args: Record<string,unknown> = {}) => send({action,host,device,...args});
    let control = false, focus = '', busy = false, ticket = '', timer = 0, attempts = 0;
    const current = () => dialog.open && !document.hidden;
    const add = button(th ? 'ขอจอเพิ่ม' : 'Request +1', async () => {
      if (busy || !control || !ticket) return;
      busy = true;
      add.disabled = true;
      try { await call('request',{ticket}); }
      catch { note.textContent = th ? 'กำลังตรวจสถานะคำขอ' : 'Checking request status'; }
      finally { busy = false; }
    });
    add.hidden = true;
    header.append(heading,add,button(th ? 'ตัดการเชื่อมต่อ' : 'Disconnect',close));
    dialog.append(header,note,grid);
    document.body.append(dialog);
    dialog.showModal();
    function layout() {
      const n = focus ? 1 : items.size;
      const cols = Math.min(n,Math.max(1,Math.round(Math.sqrt(n * grid.clientWidth / Math.max(1,grid.clientHeight)))));
      for (const [key,{box}] of items) {
        box.hidden = !!focus && key !== focus;
        box.style.flexBasis = (100 / cols) + '%';
        box.style.height = (100 / Math.ceil(n / cols)) + '%';
      }
    }
    const observer = new ResizeObserver(layout);
    observer.observe(grid);
    const hide = () => { if (document.hidden) close(); };
    document.addEventListener('visibilitychange',hide);
    window.addEventListener('pagehide',close);
    dialog.onclose = () => {
      observer.disconnect();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange',hide);
      window.removeEventListener('pagehide',close);
      items.clear();
      dialog.remove();
    };
    function append(id:string,label:string) {
      const box = document.createElement('article'), area = document.createElement('div');
      const image = new Image();
      image.alt = th ? 'รอภาพจากโฮสต์' : 'Waiting for host';
      const item = {box,image,ticket:''};
      image.onclick = async event => {
        if (!current() || !control || !item.ticket || busy || !image.naturalWidth) return;
        const rect = image.getBoundingClientRect();
        const fit = Math.min(rect.width/image.naturalWidth,rect.height/image.naturalHeight);
        const x = .5 + (event.clientX-rect.left-rect.width/2)/(image.naturalWidth*fit);
        const y = .5 + (event.clientY-rect.top-rect.height/2)/(image.naturalHeight*fit);
        if (!(x>=0 && x<=1 && y>=0 && y<=1)) return;
        const frame = item.ticket;
        item.ticket = '';
        busy = true;
        try { await call('tap',{screen:id,frame,x,y}); }
        catch { image.removeAttribute('src'); }
        finally { busy = false; }
      };
      area.append(image);
      box.append(button(label.slice(0,192),()=>{ focus = focus ? '' : id; layout(); }),area);
      grid.append(box);
      items.set(id,item);
    }
    async function poll() {
      if (!current()) return;
      try {
        const data = await call('list') as Reply;
        if (!current()) return;
        const prior = [...items.keys()];
        if (!Array.isArray(data.screens) || !data.screens.length ||
            prior.some((key,i) => data.screens[i]?.id !== key)) throw Error('Offer changed');
        for (const {id,label} of data.screens) {
          if (!valid(id) || typeof label !== 'string') throw Error('Invalid screen');
          if (!items.has(id)) append(id,label);
        }
        control = data.control === true;
        dialog.dataset.control = String(control);
        const change = data.addition;
        ticket = valid(change?.ticket) ? change.ticket : '';
        add.hidden = !control;
        add.disabled = !ticket || busy;
        const states: Record<string,string> = {
          waiting: th ? 'รออนุมัติจากโฮสต์' : 'Awaiting approval',
          opening: th ? 'กำลังเปิดจอที่โฮสต์' : 'Opening on the host',
          added: th ? 'โฮสต์เพิ่มจอแล้ว' : 'Screen added',
          declined: th ? 'ถูกปฏิเสธหรือหมดเวลา' : 'Declined or expired',
          unavailable: th ? 'เพิ่มไม่ได้ ตรวจจอที่โฮสต์' : 'Check the host before retrying'
        };
        note.textContent = states[change?.status || ''] || (control ? '' : th ? 'ดูอย่างเดียว' : 'View only');
        layout();
        const until = performance.now()+1900;
        do {
          for (const [id,item] of items) {
            if (!current()) return;
            if (item.box.hidden) continue;
            try {
              const r = await call('frame',{screen:id,edge:focus || items.size===1 ? 900 : 400}) as {image:string,frame:string};
              if (!current()) return;
              if (!valid(r.frame) || typeof r.image !== 'string' || r.image.length > 320000) throw Error('Invalid frame');
              item.ticket = '';
              item.image.src = 'data:image/jpeg;base64,' + r.image;
              await item.image.decode();
              item.ticket = r.frame;
            } catch {
              item.ticket = '';
              item.image.removeAttribute('src');
            }
          }
          await new Promise(resolve => setTimeout(resolve,180));
        } while (current() && performance.now()<until);
        attempts = 0;
      } catch {
        add.hidden = true;
        attempts++;
        for (const item of items.values()) { item.ticket = ''; item.image.removeAttribute('src'); }
        note.textContent = th ? 'รอสิทธิ์แชร์จอจากโฮสต์เดิม' : 'Waiting for permission from this host';
      }
      if (current()) timer = window.setTimeout(poll, Math.min(10000,attempts*1500));
    }
    void poll();
  }
  return entry;
}
