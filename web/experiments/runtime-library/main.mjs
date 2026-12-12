import { RuntimeLibraryStore } from './store.mjs';
import { RuntimeLibraryRunner } from './runner.mjs';
import { OwnedPackageStore } from '../wasi-packages/store.mjs';
import { downloadPackage } from '../wasi-packages/validation.mjs';
import { locksAvailable } from './locks.mjs';
const $ = selector => document.querySelector(selector), library = new RuntimeLibraryStore(), packages = new OwnedPackageStore(), runner = new RuntimeLibraryRunner();
const supported = !!(globalThis.indexedDB && globalThis.Worker && globalThis.WebAssembly && globalThis.crypto?.subtle && globalThis.crypto?.randomUUID && globalThis.structuredClone);
let lang = 'th', busy = false, rows = [], pendingDelete = null, installController = null;
const cards = new Map();
const strings = {
  language: ['ภาษา', 'Language'], title: ['คลังอินสแตนซ์ที่บันทึกในเครื่อง', 'Saved local runtime instances'],
  scope: ['บันทึกชื่อ รุ่นแพ็กเกจ และโน้ตแยกตามโปรไฟล์ของ Wut แล้วกดรัน bytes ของโปรแกรม Hello ที่ติดตั้งจริงใน Worker ใหม่', 'Save a label, package version and note in each Wut profile, then explicitly run the installed Hello program bytes in a fresh Worker.'],
  limits: ['พื้นที่ทดลองสองโปรแกรม Hello ของ Wut ไม่รัน APK, Roblox หรือเกมภายนอก โปรไฟล์นี้แยกเฉพาะข้อมูลของ Wut ไม่แยก Cookies/บัญชีเว็บภายนอก', 'An experimental space for two owned Wut Hello programs. No APK, Roblox or external games. These profiles separate Wut data only, not external website cookies or accounts.'],
  packages: ['แพ็กเกจที่ติดตั้ง', 'Installed package'], active: ['รุ่นที่เลือกใช้งานจริง', 'Actual active version'], install1: ['ติดตั้ง / เลือก v1', 'Install / activate v1'], install2: ['ติดตั้ง / เลือก v2', 'Install / activate v2'], cancelInstall: ['ยกเลิกการติดตั้งที่ยังไม่เสร็จ', 'Cancel pending install'],
  versionScope: ['รายการในคลังตรึงรุ่นที่เลือก ถ้ารุ่นที่ติดตั้งหรือ runtime ไม่ตรง จะรายงานข้อผิดพลาดและไม่เปลี่ยนไปใช้โค้ดอื่นเอง', 'Saved definitions pin their version. An incompatible installed version or runtime fails explicitly; code is never silently substituted.'],
  createTitle: ['บันทึกรายการใหม่', 'Save a new definition'], version: ['รุ่นแพ็กเกจ', 'Package version'], label: ['ชื่อรายการ (ไม่เกิน 128 UTF-8 bytes)', 'Label (up to 128 UTF-8 bytes)'], create: ['สร้างรายการและโปรไฟล์ใหม่', 'Create definition and profile'], refresh: ['อ่านข้อมูลที่บันทึกใหม่', 'Refresh saved data'],
  library: ['รายการที่บันทึก', 'Saved instances'], restoreScope: ['หลังโหลดหน้าใหม่หรือเปิดเบราว์เซอร์ใหม่ รายการจะยังไม่ทำงาน กดรันเพื่อสร้าง job/Worker ใหม่ การปิด runtime เก็บรายการและโน้ตไว้ Clone สร้างโปรไฟล์ใหม่พร้อมโน้ตว่าง', 'After reload or browser restart, saved rows are inactive. Run creates a fresh job and Worker. Closing a runtime retains its definition and note. Clone creates a new profile with an empty note.'], empty: ['ยังไม่มีรายการ', 'No saved instances'],
  rename: ['บันทึกชื่อ', 'Save label'], note: ['โน้ตเฉพาะโปรไฟล์ (ไม่เกิน 1,024 UTF-8 bytes)', 'Profile note (up to 1,024 UTF-8 bytes)'], saveNote: ['บันทึกโน้ต', 'Save note'], clone: ['Clone เป็นโปรไฟล์ใหม่', 'Clone to a new profile'], run: ['รันใน Worker ใหม่', 'Run in a fresh Worker'], close: ['ปิด runtime เก็บรายการไว้', 'Close runtime, keep definition'], delete: ['ลบรายการและโน้ตนี้…', 'Delete this definition and note…'],
  inactive: ['ยังไม่ทำงาน', 'Inactive'], locked: ['ถือ profile lock อยู่', 'Profile lock held'], released: ['ไม่ได้ถือ profile lock', 'No profile lock held'], receipt: ['ผล Worker ล่าสุดของหน้านี้', 'Latest Worker result in this page'], events: ['เหตุการณ์ runtime ของหน้านี้', 'Runtime events in this page'],
  deleteTitle: ['ยืนยันลบเฉพาะรายการนี้', 'Confirm scoped deletion'], deleteScope: ['ลบรายการและโน้ตของโปรไฟล์ที่แสดงเท่านั้น ไม่ลบแพ็กเกจ Cookies หรือข้อมูลโปรไฟล์อื่น ถ้า runtime ในหน้าใดกำลังถือ lock ของโปรไฟล์นี้ ระบบจะปฏิเสธการลบ', 'Delete only the displayed definition and its profile note. Packages, cookies and other profiles remain. Deletion is refused while any cooperating page holds this profile lock.'], cancel: ['ยกเลิก', 'Cancel'], confirmDelete: ['ยืนยันลบรายการที่แสดง', 'Delete the displayed definition'],
  ready: ['มี API พื้นฐานสำหรับต้นแบบ', 'Base prototype APIs are present'], unsupported: ['ไม่มี API พื้นฐานที่จำเป็น', 'Required base APIs are unavailable'], locks: ['ตรวจพบ Web Locks; การรันและลบจะตรวจรับ lock จริงอีกครั้ง', 'Web Locks is present; run and deletion still require actual successful lock acquisition.'], noLocks: ['ไม่มี Web Locks จึงปิดการรันและการลบแบบ scoped ข้อมูลรายการและโน้ตยังอ่านหรือแก้ไขได้', 'Web Locks is unavailable. Run and scoped deletion are disabled. Saved definitions and notes can still be read or edited.'],
  working: ['กำลังดำเนินการ…', 'Working…'], done: ['ดำเนินการสำเร็จ', 'Operation completed'], failed: ['ไม่สำเร็จ: ', 'Failed: '],
  footer: ['ข้อมูลอยู่ใน IndexedDB ของ origin นี้และอาจถูกเบราว์เซอร์ล้าง Web Locks เป็นความร่วมมือใน storage bucket เดียวกัน ไม่ใช่ขอบเขตความปลอดภัยต่อโค้ดที่มีสิทธิ์ origin เดียวกัน รายการทดลองสูงสุด 128 รายการไม่ใช่ข้อจำกัดแท็บ Android เปิดแบบออฟไลน์ได้เมื่อ Wut เตรียมไฟล์ที่จำเป็นไว้ครบแล้ว ไม่กู้คืน runtime ที่กำลังรัน และไม่ได้วัด RAM ของเกม', 'Data lives in this origin’s IndexedDB and may be cleared by the browser. Web Locks coordinates cooperating pages in one storage bucket; it is not a security boundary against other code with same-origin access. The 128-definition experimental catalog limit is not an Android tab limit. Offline launch requires Wut to have prepared all necessary files. Live runtimes are not restored and game RAM is not measured.'],
};
const t = key => strings[key][lang === 'th' ? 0 : 1];
function status(state, value) { $('#status').dataset.state = state; $('#status').textContent = value; }
function updateRuntime(snapshot = runner.snapshot()) {
  for (const row of rows) {
    const card = cards.get(row.instanceId), runtime = snapshot.entries.find(value => value.instanceId === row.instanceId); if (!card) continue;
    card.dataset.state = runtime?.state ?? 'INACTIVE'; card.dataset.error = String(!!(runtime?.error || runtime?.job?.error));
    card.querySelector('.runtime-state').textContent = (runtime?.lockHeld ? runtime.job?.state ?? runtime.state : t('inactive')) + ' · ' + t(runtime?.lockHeld ? 'locked' : 'released') + (runtime?.error || runtime?.job?.error ? ' · ' + (runtime.error ?? runtime.job.error) : '');
    card.querySelector('.receipt').textContent = JSON.stringify(runtime ?? { state: 'INACTIVE', jobId: null, worker: null }, null, 2);
    card.querySelector('.stdout').textContent = runtime?.job?.result?.stdout ?? '';
    card.querySelector('[data-action=run]').disabled = busy || !supported || !locksAvailable() || !!runtime?.lockHeld;
    card.querySelector('[data-action=close]').disabled = busy || !runtime?.lockHeld;
    card.querySelector('[data-action=delete]').disabled = busy || !locksAvailable() || !!runtime?.lockHeld;
    for (const action of ['rename', 'saveNote', 'clone']) card.querySelector('[data-action=' + action + ']').disabled = busy || !supported;
  }
  $('#events').textContent = JSON.stringify(snapshot.events, null, 2);
}
function controls() { for (const id of ['install-v1', 'install-v2', 'create', 'refresh', 'new-label', 'new-version']) $('#' + id).disabled = busy || !supported; $('#cancel-install').disabled = !installController; updateRuntime(); }
function button(key, action) { const value = document.createElement('button'); value.dataset.action = key; value.textContent = t(key); value.onclick = action; return value; }
function field(key, name, textarea = false) { const label = document.createElement('label'), title = document.createElement('span'), input = document.createElement(textarea ? 'textarea' : 'input'); title.dataset.i18n = key; title.textContent = t(key); input.className = name; if (textarea) input.rows = 3; label.append(title, input); return label; }
function cardFor(row) {
  const card = document.createElement('article'); card.className = 'instance'; card.dataset.instance = row.instanceId;
  const title = document.createElement('h3'); title.className = 'title'; const identity = document.createElement('p'); identity.className = 'identity';
  const state = document.createElement('p'); state.className = 'runtime-state'; const label = field('label', 'label-input'), note = field('note', 'note-input', true), actions = document.createElement('div'); actions.className = 'controls';
  const current = () => rows.find(value => value.instanceId === row.instanceId);
  actions.append(button('rename', () => action(() => library.rename(row.instanceId, current().revision, card.querySelector('.label-input').value))), button('saveNote', () => action(() => library.writeNote(row.instanceId, current().revision, card.querySelector('.note-input').value))),
    button('clone', () => action(() => library.clone(row.instanceId, current().revision))), button('run', () => action(() => runner.run(row.instanceId, current().revision), false)), button('close', () => action(() => runner.closeRuntime(row.instanceId), false)),
    button('delete', () => { pendingDelete = { ...current() }; $('#delete-target').textContent = pendingDelete.label + '\nInstance: ' + pendingDelete.instanceId + '\nProfile: ' + pendingDelete.profileId; $('#delete-dialog').showModal(); }));
  const output = document.createElement('pre'); output.className = 'stdout'; const details = document.createElement('details'), summary = document.createElement('summary'), receipt = document.createElement('pre'); summary.dataset.i18n = 'receipt'; summary.textContent = t('receipt'); receipt.className = 'receipt'; details.append(summary, receipt);
  card.append(title, identity, state, label, note, actions, output, details); return card;
}
async function refresh() {
  const [saved, installed] = await Promise.all([library.list(), packages.inspect()]); rows = saved;
  for (const [id, card] of cards) if (!rows.some(row => row.instanceId === id)) { card.remove(); cards.delete(id); runner.forgetView(id); }
  for (const row of rows) {
    let card = cards.get(row.instanceId); if (!card) { card = cardFor(row); cards.set(row.instanceId, card); $('#instances').append(card); }
    card.querySelector('.title').textContent = row.label + ' · ' + row.version; card.querySelector('.identity').textContent = 'Instance: ' + row.instanceId + ' · Profile: ' + row.profileId + ' · Runtime: ' + row.runtimeId + ' · Revision: ' + row.revision;
    card.querySelector('.label-input').value = row.label; card.querySelector('.note-input').value = row.note;
  }
  $('#empty').hidden = rows.length !== 0; $('#active-version').textContent = installed.active.version ?? '—'; controls();
}
async function action(work, refreshAfter = true) { if (busy) return; busy = true; controls(); status('working', t('working')); try { await work(); if (refreshAfter) await refresh(); status('completed', t('done')); } catch (error) { status('failed', t('failed') + String(error?.message ?? error).slice(0, 160)); } finally { busy = false; controls(); } }
async function install(version) { if (busy) return; const controller = new AbortController(); installController = controller; const timer = setTimeout(() => controller.abort(), 15000); try { await action(() => downloadPackage(version, { signal: controller.signal }).then(bytes => packages.install(bytes, { signal: controller.signal }))); } finally { clearTimeout(timer); installController = null; controls(); } }
function translate() { document.documentElement.lang = lang; document.querySelectorAll('[data-i18n]').forEach(node => { node.textContent = t(node.dataset.i18n); }); for (const card of cards.values()) card.querySelectorAll('[data-action]').forEach(node => { node.textContent = t(node.dataset.action); }); $('#support').textContent = t(supported ? 'ready' : 'unsupported'); $('#lock-support').textContent = t(locksAvailable() ? 'locks' : 'noLocks'); updateRuntime(); }
$('#language').onchange = event => { lang = event.target.value === 'en' ? 'en' : 'th'; translate(); };
$('#install-v1').onclick = () => { void install('1.0.0'); }; $('#install-v2').onclick = () => { void install('2.0.0'); }; $('#cancel-install').onclick = () => installController?.abort();
$('#create').onclick = () => action(() => library.create($('#new-version').value, $('#new-label').value)); $('#refresh').onclick = () => action(() => Promise.resolve());
$('#cancel-delete').onclick = () => { pendingDelete = null; $('#delete-dialog').close(); };
$('#delete-dialog').addEventListener('cancel', () => { pendingDelete = null; });
$('#confirm-delete').onclick = () => { const target = pendingDelete; pendingDelete = null; $('#delete-dialog').close(); if (target) void action(() => library.deleteConfirmed(target.instanceId, target.revision, target.instanceId)); };
runner.subscribe(updateRuntime); runner.setDocumentVisible(!document.hidden); document.addEventListener('visibilitychange', () => runner.setDocumentVisible(!document.hidden));
translate(); controls(); if (supported) void action(() => Promise.resolve());
