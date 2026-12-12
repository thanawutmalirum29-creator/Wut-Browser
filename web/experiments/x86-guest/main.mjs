import { OwnedX86Controller } from './controller.mjs';
import { LIMITS, UPSTREAM_COMMIT } from './contract.mjs';

const words = {
  en: {
    title: 'Owned x86 guest experiment', language: 'Language',
    scope: 'This runs one original Wut 16-bit counter program on an emulated x86 CPU. No Android, APK, Roblox, external game, OS image or arbitrary code upload. Two guest instances is an experimental safeguard, unrelated to Android tab admission.',
    memory: 'Each guest is configured with 8 MiB guest memory, 2 MiB VGA memory and a 1 MiB generated blank disk. These are virtual device sizes, not measured browser/process RAM. Actual process RAM, CPU usage and game FPS are unavailable here.',
    snapshotScope: 'Pause before taking or restoring a native CPU snapshot. One snapshot per instance stays only in this page’s memory. Closing that instance or reloading loses it. There is no file import, persistent save, PWA or offline claim.',
    lifecycle: 'I increments the counter modulo 16; Z resets; Q asks the actual guest to print it. The guest uses HLT between UART interrupts. Browser/OS background suspension is outside our control. Each guest Worker may also own an upstream Blob timer Worker; these are not OS process IDs.',
    integrityScope: 'The Worker verifies ROM and WASM byte lengths and SHA-256 before CPU instantiation. JavaScript is pinned source verified by the local allowlist server and qualification; this is not a separate browser hash check before each JavaScript module import.',
    available: 'Worker, WebAssembly and secure-context hashing are available. Guest execution is verified only after actual boot/output.', unsupported: 'Required Worker, WebAssembly or secure-context hashing is unavailable; execution is disabled.',
    create: 'Start owned guest', export: 'Download local report', closeAll: 'Close all guests',
    ready: 'Ready for an explicit start. No guest runs automatically.', done: 'Requested operation completed.', closed: 'Guests closed. Reload to open a fresh controller.',
    guest: 'Owned counter', counter: 'Observed guest byte at 0x500', instructions: 'Observed guest instructions',
    inputI: 'I · Increment', inputZ: 'Z · Reset', inputQ: 'Q · Print', pause: 'Pause guest', resume: 'Resume guest', inspect: 'Read guest state', snapshot: 'Capture snapshot', restore: 'Restore snapshot', close: 'Close and discard snapshot',
    noSnapshot: 'No snapshot captured.', saved: 'Snapshot in this page only', receipt: 'Actual last Worker observation', stdout: 'Actual serial output',
    LOADING: 'Loading verified owned assets', RUNNING: 'Guest started; may be waiting in HLT', PAUSED: 'Guest paused by public stop API', FAILED: 'Failed; Worker terminated',
    upstream: 'Pinned upstream v86 prerelease; unchanged vendor code. CPU emulation and the original guest run locally, with no network relay configured. This source prototype is separate from the released Wut launcher.', ownedLicense: 'Original Wut guest license',
  },
  th: {
    title: 'ทดลองรันโปรแกรม x86 ของ Wut', language: 'ภาษา',
    scope: 'รันเฉพาะโปรแกรมตัวนับ 16 บิตที่ Wut เขียนเองบน CPU x86 จำลอง ไม่ใช่ Android, APK, Roblox หรือเกมภายนอก ไม่มีระบบอัปโหลดโค้ดหรืออิมเมจระบบปฏิบัติการ จำกัดสองอินสแตนซ์สำหรับต้นแบบนี้ ไม่เกี่ยวกับจำนวนแท็บ Android',
    memory: 'กำหนดหน่วยความจำ guest 8 MiB, VGA 2 MiB และดิสก์เปล่าที่สร้างขึ้นเอง 1 MiB ต่ออินสแตนซ์ ตัวเลขนี้เป็นขนาดอุปกรณ์จำลอง ไม่ใช่ RAM ของเบราว์เซอร์หรือโปรเซสที่วัดได้ หน้านี้ไม่มีค่า RAM โปรเซส, CPU Usage หรือ FPS เกม',
    snapshotScope: 'พัก guest ก่อนบันทึกหรือคืน snapshot ของ CPU เก็บได้หนึ่ง snapshot ต่ออินสแตนซ์ในหน่วยความจำของหน้านี้เท่านั้น การปิดอินสแตนซ์หรือโหลดหน้าใหม่ทำให้ snapshot หาย ไม่มีการนำเข้าไฟล์ บันทึกถาวร PWA หรือการรับรองออฟไลน์',
    lifecycle: 'I เพิ่มค่าตัวนับวน 0–15, Z รีเซ็ต, Q ให้ guest พิมพ์ค่า โปรแกรมใช้ HLT รอ UART interrupt เบราว์เซอร์หรือ OS อาจพักงานเบื้องหลังได้ แต่ละ guest Worker อาจมี Blob timer Worker ของ upstream อีกตัว ตัวระบุเหล่านี้ไม่ใช่ OS Process ID',
    integrityScope: 'Worker ตรวจขนาดและ SHA-256 ของ ROM และ WASM ก่อนสร้าง CPU ส่วน JavaScript เป็น source ที่ตรึงไว้และตรวจโดย local server กับชุดทดสอบ ไม่ใช่การตรวจแฮชแยกในเบราว์เซอร์ก่อน import JavaScript แต่ละไฟล์',
    available: 'มี Worker, WebAssembly และระบบแฮชใน secure context จะยืนยันการรันหลังบูตและได้รับผลจริงเท่านั้น', unsupported: 'ไม่มี Worker, WebAssembly หรือระบบแฮชที่จำเป็น จึงยังรันไม่ได้',
    create: 'เริ่มโปรแกรมของ Wut', export: 'ดาวน์โหลดรายงานในเครื่อง', closeAll: 'ปิด guest ทั้งหมด',
    ready: 'พร้อมเริ่มเมื่อกดปุ่ม ไม่มี guest ทำงานอัตโนมัติ', done: 'ดำเนินการที่ร้องขอแล้ว', closed: 'ปิด guest แล้ว โหลดหน้าใหม่เพื่อเริ่มตัวควบคุมใหม่',
    guest: 'โปรแกรมตัวนับ', counter: 'ค่าไบต์ guest ที่อ่านจริงจาก 0x500', instructions: 'จำนวนคำสั่ง guest ที่อ่านจริง',
    inputI: 'I · เพิ่มค่า', inputZ: 'Z · รีเซ็ต', inputQ: 'Q · พิมพ์ค่า', pause: 'พัก guest', resume: 'ทำงานต่อ', inspect: 'อ่านสถานะ guest', snapshot: 'เก็บ snapshot', restore: 'คืน snapshot', close: 'ปิดและทิ้ง snapshot',
    noSnapshot: 'ยังไม่มี snapshot', saved: 'Snapshot อยู่ในหน้านี้เท่านั้น', receipt: 'ผลจริงล่าสุดจาก Worker', stdout: 'ข้อความจาก serial จริง',
    LOADING: 'กำลังโหลดไฟล์ของ Wut ที่ตรวจแฮช', RUNNING: 'Guest เริ่มแล้ว อาจกำลังรอใน HLT', PAUSED: 'Guest พักด้วย stop API จริง', FAILED: 'ล้มเหลวและหยุด Worker แล้ว',
    upstream: 'ใช้ v86 prerelease ที่ระบุ commit โดยไม่แก้โค้ด vendor การจำลอง CPU และโปรแกรมทำงานในอุปกรณ์ ไม่มีการตั้งค่า network relay ต้นแบบนี้แยกจาก Wut ที่เผยแพร่แล้ว', ownedLicense: 'ใบอนุญาตโปรแกรมของ Wut',
  },
};
const controller = new OwnedX86Controller(), cards = new Map();
const supported = typeof Worker === 'function' && typeof WebAssembly === 'object' && !!globalThis.crypto?.subtle && typeof globalThis.crypto?.randomUUID === 'function' && isSecureContext;
let language = 'th', closed = false, statusKey = 'ready', lastError = null;
const text = key => words[language][key] || key;
const status = () => { document.querySelector('#status').textContent = lastError || text(statusKey); };
function render() {
  const rows = controller.list(), ids = new Set(rows.map(row => row.id));
  document.documentElement.lang = language;
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = text(node.dataset.i18n);
  document.querySelector('#capability').textContent = text(supported ? 'available' : 'unsupported');
  document.querySelector('#create').disabled = closed || !supported || rows.length >= LIMITS.instances;
  document.querySelector('#close-all').disabled = closed;
  for (const [id, node] of cards) if (!ids.has(id)) { node.remove(); cards.delete(id); }
  for (const [index, row] of rows.entries()) {
    let node = cards.get(row.id);
    if (!node) {
      node = document.createElement('article'); node.className = 'guest'; node.dataset.instance = row.id;
      for (const [tag, className] of [['h2', 'heading'], ['p', 'identity'], ['p', 'state'], ['p', 'counter'], ['p', 'metadata'], ['div', 'controls'], ['p', 'snapshot-info'], ['h3', 'stdout-title'], ['pre', 'stdout']]) { const child = document.createElement(tag); child.className = className; node.append(child); }
      for (const action of ['inputI', 'inputZ', 'inputQ', 'pause', 'resume', 'inspect', 'snapshot', 'restore', 'close']) { const button = document.createElement('button'); button.dataset.action = action; node.querySelector('.controls').append(button); }
      const details = document.createElement('details'), summary = document.createElement('summary'), receipt = document.createElement('pre'); summary.className = 'receipt-label'; receipt.className = 'receipt'; details.append(summary, receipt); node.append(details);
      cards.set(row.id, node); document.querySelector('#guests').append(node);
    }
    node.dataset.state = row.state; node.dataset.busy = String(row.busy);
    node.querySelector('.heading').textContent = text('guest') + ' ' + (index + 1);
    node.querySelector('.identity').textContent = 'Instance: ' + row.id + ' · Worker: ' + (row.workerId || '—');
    node.querySelector('.state').textContent = text(row.state) + (row.error ? ' · ' + row.error : ''); node.querySelector('.state').dataset.failed = String(row.state === 'FAILED');
    node.querySelector('.counter').textContent = text('counter') + ': ' + (row.observation?.counter ?? '—');
    node.querySelector('.metadata').textContent = text('instructions') + ': ' + (row.observation?.instructions ?? '—');
    for (const button of node.querySelectorAll('[data-action]')) {
      const action = button.dataset.action; button.textContent = text(action);
      button.disabled = action === 'close' ? false : row.busy || !row.observation || row.state === 'FAILED' ||
        (action.startsWith('input') && row.state !== 'RUNNING') || (action === 'pause' && row.state !== 'RUNNING') ||
        (['resume', 'snapshot', 'restore'].includes(action) && row.state !== 'PAUSED') || (action === 'restore' && !row.snapshot);
    }
    node.querySelector('.snapshot-info').textContent = row.snapshot ? text('saved') + ': ' + row.snapshot.bytes.toLocaleString('en-US') + ' bytes · SHA-256 ' + row.snapshot.sha256 : text('noSnapshot');
    node.querySelector('.stdout-title').textContent = text('stdout'); node.querySelector('.stdout').textContent = row.observation?.stdout || '';
    node.querySelector('.receipt-label').textContent = text('receipt'); node.querySelector('.receipt').textContent = JSON.stringify(row, null, 2);
  }
  status();
}
async function action(task) { lastError = null; try { await task(); statusKey = 'done'; } catch (error) { lastError = String(error.message || error).slice(0, 160); } render(); }
document.querySelector('#language').addEventListener('change', event => { language = event.target.value === 'en' ? 'en' : 'th'; render(); });
document.querySelector('#create').addEventListener('click', () => { void action(() => controller.create()); });
document.querySelector('#close-all').addEventListener('click', () => { closed = true; controller.closeAll(); statusKey = 'closed'; lastError = null; render(); });
document.querySelector('#guests').addEventListener('click', event => {
  const button = event.target.closest('button[data-action]'); if (!button || button.disabled) return;
  const id = button.closest('.guest').dataset.instance, command = button.dataset.action;
  void action(() => command === 'close' ? controller.close(id) : controller.command(id, command.startsWith('input') ? 'input' : command, command.startsWith('input') ? command.slice(-1) : undefined));
});
document.querySelector('#export').addEventListener('click', () => {
  const report = { schema: 1, scope: 'Original owned x86 counter only; no OS/game/performance qualification', upstream: UPSTREAM_COMMIT, configuration: LIMITS, observed: controller.list() };
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = 'wut-owned-x86-observations.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 0);
});
addEventListener('pagehide', () => { closed = true; controller.closeAll(); });
controller.subscribe(render); render();
export { controller };
