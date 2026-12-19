import {listApps, type GameTab, type Send} from './shared-apps';

const tr = (en:string, th:string) => document.documentElement.lang === 'th' ? th : en;
export const addScreenLabel = () => tr('+ Add game screen', '+ เพิ่มจอเกม');

// Only an already authorized, independently captured screen on this exact
// device can join the grid. Never duplicate a single-window stream.
export function addGameScreen(tab:GameTab, send:Send, visible:()=>string[]|undefined,
                              open:(copies:GameTab[])=>void) {
  if (document.querySelector('dialog[open]') || !visible()) return;
  window.WutKeyboard.hide();
  const panel = document.createElement('dialog');
  panel.className = 'shared-apps add-game-screen';
  panel.setAttribute('aria-label',addScreenLabel());
  const head = document.createElement('div'), title = document.createElement('strong');
  title.textContent = addScreenLabel()+' · '+tab.name;
  const device = document.createElement('small');
  device.textContent = tab.label+' · '+tab.device;
  const message = document.createElement('p'), actions = document.createElement('div');
  message.role = 'status';
  message.textContent = tr('Looking for a free copy…','กำลังค้นหาชุดเกมที่ว่าง…');
  const button = (label:string, click:()=>void) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label; b.onclick = click;
    return b;
  };
  head.append(title,button(tr('Close','ปิด'),()=>panel.close()));
  panel.append(head,device,message,actions);
  document.body.append(panel);
  let timer = 0, busy = false, last = '', waiting = false;
  function live() {
    if (!panel.open || document.hidden) return false;
    if (!visible()) { panel.close(); return false; }
    return true;
  }
  async function refresh() {
    if (!live() || busy) return;
    busy = true;
    clearTimeout(timer);
    try {
      const rows = await listApps({host:tab.host,device:tab.device,label:tab.label},send);
      if (!live()) return;
      const current = rows.find(row=>row.tab.key===tab.key);
      const shown = visible()!;
      const copies = rows.filter(row=>row.tab.independent && !shown.includes(row.tab.key));
      const next = current?.group && current.tab.independent && copies.find(row=>row.group===current.group);
      function join(candidate:GameTab) {
        if (!live() || !current?.tab.independent || candidate.key===current.tab.key) return;
        panel.close();
        open([current.tab,candidate]);
      }
      if (next) { join(next.tab); return; }
      const signature = JSON.stringify([rows,shown]);
      if (signature===last) return;
      last = signature;
      actions.replaceChildren();
      if (!current) {
        message.textContent=tr('Ask the host to include the original screen. You can also open the newly shared screens below.',
          'ให้โฮสต์เลือกจอต้นฉบับด้วย หรือเปิดจอที่โฮสต์เพิ่งแชร์ด้านล่าง');
        if (copies.length>=2) actions.append(button(tr('Open all shared screens','เปิดทุกจอที่แชร์'),()=>{
          if (live()) { panel.close(); open(copies.map(row=>row.tab)); }
        }));
        return;
      }
      if (current.tab.independent && copies.length) {
        // Older hosts do not provide game groups. Only the user may match those screens.
        for (const row of copies) actions.append(button(row.tab.name,()=>join(row.tab)));
      }
      const guide = tr('On Android open Game Manager, open both copies and share both under Devices. Separate screens need Shizuku in ADB mode and device support.',
        'ที่ Android เปิด “จัดการเกม Android” เปิดทั้งสองชุด แล้วเลือกแชร์ทั้งสองจอที่ “อุปกรณ์” จอแยกต้องใช้ Shizuku โหมด ADB และเครื่องที่รองรับ');
      if (current.pending) {
        waiting = true;
        message.textContent=tr('Request sent. Tap the Wut notification on Android and approve the screens. This view will split automatically.',
          'ส่งคำขอแล้ว แตะการแจ้งเตือน Wut บน Android แล้วอนุญาตจอที่ต้องการ หน้านี้จะแบ่งจอให้อัตโนมัติ');
      } else {
        const state = waiting ? tr('Request ended. ','คำขอสิ้นสุดแล้ว ') : current.tab.independent ?
          tr('No other free copy of this game. ','ยังไม่มีชุดอื่นของเกมนี้ที่ว่าง ') :
          tr('The host is sharing one window. ','โฮสต์กำลังแชร์หน้าต่างเดียว ');
        if (current.control && current.canRequest) {
          message.textContent=state+tr('Ask the owner to open a separate copy. Your first tab stays here.',
            'ขอให้เจ้าของเปิดชุดแยกได้ แท็บเดิมจะยังอยู่');
          const ask=button(tr('Request another screen','ขอเพิ่มจอจากโฮสต์'),async()=>{
            if (!live() || ask.disabled) return;
            ask.disabled=true;
            clearTimeout(timer);
            last='';
            try {
              const reply=await send({action:'requestScreen', host:tab.host, device:tab.device,
                app:current.app,lease:current.lease}) as {pending?:boolean};
              if (reply.pending!==true) throw Error();
              waiting=true;
              if (live()) void refresh();
            } catch {
              if (live()) {
                message.textContent=tr('Could not request another screen. ','ส่งคำขอไม่ได้ ')+guide;
                actions.replaceChildren(button(tr('Refresh','โหลดใหม่'),()=>void refresh()));
              }
            }
          });
          actions.prepend(ask);
        } else message.textContent=state+(current.control ?
          tr('Update the host or wait before requesting again. ','อัปเดตโฮสต์หรือรอก่อนขออีกครั้ง ') :
          tr('View only. ','สิทธิ์ดูอย่างเดียว '))+guide;
      }
    } catch {
      if (!live()) return;
      last='';
      message.textContent=tr('Waiting for this host to share the screens. Check the Android host and pairing.',
        'กำลังรอโฮสต์เครื่องนี้แชร์จอ ตรวจการเชื่อมต่อและสิทธิ์บน Android');
      actions.replaceChildren(button(tr('Refresh','โหลดใหม่'),()=>void refresh()));
    } finally {
      busy = false;
      if (live()) timer=window.setTimeout(refresh,2500);
    }
  }
  const visibility=()=>{ if (document.hidden) clearTimeout(timer); else void refresh(); };
  document.addEventListener('visibilitychange',visibility);
  panel.onclose=()=>{
    clearTimeout(timer);
    document.removeEventListener('visibilitychange',visibility);
    panel.remove();
  };
  panel.showModal();
  void refresh();
}
