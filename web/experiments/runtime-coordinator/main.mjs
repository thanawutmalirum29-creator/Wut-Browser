import { RuntimeCoordinator } from './coordinator.mjs';
import { OwnedWasiAdapter } from './wasi-adapter.mjs';
import { OwnedPackageStore } from '../wasi-packages/store.mjs';
import { downloadPackage } from '../wasi-packages/validation.mjs';
import { PACKAGE_ID } from '../wasi-packages/catalog.mjs';
const $ = selector => document.querySelector(selector), store = new OwnedPackageStore(), adapter = new OwnedWasiAdapter();
const coordinator = new RuntimeCoordinator({ adapter });
const supported = !!(globalThis.indexedDB && globalThis.Worker && globalThis.WebAssembly && globalThis.crypto?.subtle && globalThis.crypto?.randomUUID && globalThis.structuredClone && globalThis.AbortController);
let lang = 'th', activeVersion = null, busy = false, installController = null;
const text = {
  language: ['ภาษา', 'Language'], title: ['คิวคำสั่ง Runtime ในเครื่อง', 'Local runtime command queue'],
  scope: ['จัดคิว เตรียม รัน ปิด และกู้คืนคำสั่ง WASM ที่โครงการเป็นเจ้าของ โดยมี Worker จริงแยกต่อคำสั่ง', 'Queue, prepare, run, close and manually recover owned WASM commands, each in a real dedicated Worker.'],
  limits: ['ต้นแบบแยกจาก Wut รุ่นใช้งานจริง รองรับโปรแกรม Hello สั้น ๆ สองรุ่นเท่านั้น ไม่รันเกม, APK, Roblox หรือโค้ดทั่วไป ไม่มี backend และไม่สร้างโปรไฟล์บัญชีเว็บภายนอก', 'Separate source prototype for two short Hello program versions. It does not run games, APKs, Roblox or arbitrary code. No backend or external website account profiles.'],
  library: ['แพ็กเกจต้นฉบับในเครื่อง', 'Original local package'], active: ['รุ่นที่เลือกใช้งาน', 'Active version'], install1: ['ติดตั้ง / เลือก v1', 'Install / activate v1'], install2: ['ติดตั้ง / เลือก v2', 'Install / activate v2'], refresh: ['อ่านสถานะที่เก็บข้อมูลใหม่', 'Refresh stored state'], cancelInstall: ['ยกเลิกการติดตั้งที่ยังไม่เสร็จ', 'Cancel pending install'],
  packageScope: ['ตรวจ hash ของสองแพ็กเกจเดิมและใช้ IndexedDB เดิม ก่อนเริ่มแต่ละคำสั่งจะตรวจรุ่นที่ติดตั้งอีกครั้ง หากเปลี่ยนรุ่นระหว่างรอ คำสั่งนั้นจะรายงานข้อผิดพลาดโดยไม่สลับโค้ดให้เอง', 'Uses the existing two hash-pinned packages and IndexedDB store. Each command rechecks the installed version before preparation. A queued version change fails explicitly instead of silently substituting code.'],
  queueTitle: ['คิวเตรียมคำสั่ง', 'Preparation queue'], queueScope: ['เตรียมพร้อมกันไม่เกิน 2 คำสั่ง รอคิวได้ 8 คำสั่ง และเก็บแถวประวัติชั่วคราวได้ 32 แถว ข้อจำกัดนี้ใช้กับต้นแบบคำสั่งสั้น ไม่ใช่การจำกัดจำนวนแท็บเกมของ Wut', 'Up to two concurrent preparations, eight queued commands and 32 in-memory rows. These are limits of this short-command experiment, not Wut game-tab limits.'],
  queue: ['เพิ่มคำสั่งจากรุ่นที่เลือกเข้าคิว', 'Queue active version'], preparing: ['กำลังเตรียม', 'Preparing'], queued: ['รอคิว', 'Queued'], running: ['รับสัญญาณเริ่มแล้ว รอผล', 'Started, awaiting result'],
  timerScope: ['ใช้ browser Timer 15 วินาทีสำหรับการเตรียมและคำสั่งสั้น OS อาจเลื่อน Timer เมื่อพักแอป จึงไม่ใช่ CPU quota แบบเวลาจริง ไม่ใช้ Timer นี้ฆ่าเกม', 'A requested 15-second browser Timer bounds preparation and these short commands. OS suspension can delay it; this is not a hard CPU quota or a timer for killing games.'],
  instances: ['อินสแตนซ์คำสั่ง', 'Command instances'], stateScope: ['VISIBLE/BACKGROUND ระบุเฉพาะการมองเห็นมุมมองของ Wut ไม่ใช่ OS priority หรือ process isolation ยังไม่รองรับ SUSPENDED และไม่หยุด Worker เมื่อซ่อนมุมมอง คำสั่งสั้นอาจเสร็จก่อนเห็นสถานะ RUNNING', 'VISIBLE/BACKGROUND describe Wut view visibility, not OS priority or process isolation. SUSPENDED is unsupported. Hiding a view does not stop its Worker. Short commands may finish before RUNNING is visible.'],
  events: ['เหตุการณ์ล่าสุดไม่เกิน 256 รายการ', 'Latest 256 lifecycle events'], close: ['ปิดคำสั่งนี้', 'Close this command'], recover: ['ลองเตรียมใหม่ด้วยตนเอง', 'Recover manually'], enqueue: ['นำเข้าคิว', 'Enqueue'], forget: ['นำแถวนี้ออกจากรายการ', 'Remove this row'], hide: ['ซ่อนมุมมอง', 'Hide view'], show: ['แสดงมุมมอง', 'Show view'], attempt: ['รอบที่', 'Attempt'], receipt: ['ผลจาก Worker', 'Worker result'],
  persistence: ['รายการอินสแตนซ์ไม่คงอยู่เมื่อโหลดหน้านี้ใหม่ แพ็กเกจและข้อมูลเดิมไม่ถูกลบ การนำแถวออกไม่ลบข้อมูลแพ็กเกจ linear memory 65,536 bytes ไม่ใช่ RAM รวม ไม่รวม PWA/offline หรือการรับรองบน iPhone/iPad จริง', 'Instance rows do not survive page reload. Installed packages and app data remain; removing a row does not delete package data. 65,536-byte linear memory is not total RAM. This adds no PWA/offline support or physical iPhone/iPad qualification.'],
  ready: ['มี API พื้นฐานที่ต้องใช้', 'Required APIs are present'], unsupported: ['เบราว์เซอร์นี้ไม่มี API ที่ต้องใช้', 'Required APIs are unavailable'], working: ['กำลังอ่านหรือติดตั้งแพ็กเกจ…', 'Reading or installing package…'], done: ['ดำเนินการสำเร็จ', 'Operation completed'], failed: ['ไม่สำเร็จ: ', 'Failed: '],
};
const t = key => text[key][lang === 'th' ? 0 : 1];
function status(state, message) { $('#status').dataset.state = state; $('#status').textContent = message; }
function controls() { for (const id of ['install-v1', 'install-v2', 'refresh']) $('#' + id).disabled = busy || !supported; $('#queue').disabled = busy || !activeVersion; $('#cancel-install').disabled = !installController; }
function command(action) { try { action(); status('completed', t('done')); } catch (error) { status('failed', t('failed') + String(error.message).slice(0, 160)); } }
function button(label, action, disabled = false) { const node = document.createElement('button'); node.textContent = t(label); node.dataset.action = label; node.disabled = disabled; node.onclick = () => command(action); return node; }
function render(snapshot = coordinator.snapshot()) {
  $('#preparing').textContent = String(snapshot.preparing); $('#queued').textContent = String(snapshot.queued); $('#running').textContent = String(snapshot.running);
  const fragment = document.createDocumentFragment();
  for (const instance of snapshot.instances) {
    const row = document.createElement('article'); row.className = 'instance'; row.dataset.instance = instance.id; row.dataset.state = instance.state;
    const title = document.createElement('h3'); title.textContent = instance.spec.version + ' · ' + instance.id;
    const state = document.createElement('p'); state.className = 'state'; state.textContent = instance.state + ' · ' + t('attempt') + ' ' + instance.attempt + (instance.error ? ' · ' + instance.error : '');
    const actions = document.createElement('div'); actions.className = 'controls';
    const terminal = instance.state === 'STOPPED' || instance.state === 'FAILED';
    actions.append(button(instance.visible ? 'hide' : 'show', () => coordinator.setVisible(instance.id, !instance.visible)), button('close', () => coordinator.close(instance.id), terminal));
    if (instance.state === 'CREATED') actions.append(button('enqueue', () => coordinator.enqueue(instance.id)));
    if (instance.state === 'FAILED') actions.append(button('recover', () => coordinator.recover(instance.id)));
    if (terminal) actions.append(button('forget', () => coordinator.forget(instance.id)));
    const view = document.createElement('div'); view.className = 'instance-view'; view.hidden = !instance.visible;
    const output = document.createElement('pre'); output.className = 'stdout'; output.textContent = instance.result?.stdout ?? '';
    const details = document.createElement('details'), summary = document.createElement('summary'), receipt = document.createElement('pre'); summary.textContent = t('receipt'); receipt.className = 'receipt'; receipt.textContent = JSON.stringify({ worker: instance.worker, result: instance.result, reason: instance.reason }, null, 2); details.append(summary, receipt); view.append(output, details);
    row.append(title, state, actions, view); fragment.append(row);
  }
  $('#instances').replaceChildren(fragment); $('#events').textContent = JSON.stringify(snapshot.events, null, 2);
}
async function refresh() { const snapshot = await store.inspect(); activeVersion = snapshot.active.version; $('#active-version').textContent = activeVersion ?? '—'; controls(); }
async function install(version) {
  if (busy) return; busy = true; installController = new AbortController(); const controller = installController, timer = setTimeout(() => controller.abort(), 15000); controls(); status('working', t('working'));
  try { await store.install(await downloadPackage(version, { signal: controller.signal }), { signal: controller.signal }); await refresh(); status('completed', t('done')); }
  catch (error) { status('failed', t('failed') + String(error.message).slice(0, 160)); }
  finally { clearTimeout(timer); installController = null; busy = false; controls(); }
}
$('#language').onchange = event => { lang = event.target.value === 'en' ? 'en' : 'th'; translate(); render(); };
function translate() { document.documentElement.lang = lang; document.querySelectorAll('[data-i18n]').forEach(node => { node.textContent = t(node.dataset.i18n); }); $('#support').textContent = t(supported ? 'ready' : 'unsupported'); }
$('#install-v1').onclick = () => { void install('1.0.0'); }; $('#install-v2').onclick = () => { void install('2.0.0'); };
$('#cancel-install').onclick = () => installController?.abort();
$('#refresh').onclick = async () => { if (busy) return; busy = true; controls(); try { await refresh(); status('completed', t('done')); } catch (error) { status('failed', t('failed') + String(error.message).slice(0, 160)); } finally { busy = false; controls(); } };
$('#queue').onclick = () => command(() => { const id = coordinator.create({ packageId: PACKAGE_ID, version: activeVersion }); coordinator.enqueue(id); });
coordinator.subscribe(render); coordinator.setDocumentVisible(!document.hidden); document.addEventListener('visibilitychange', () => coordinator.setDocumentVisible(!document.hidden));
translate(); render(); controls();
if (supported) { busy = true; controls(); refresh().catch(error => status('failed', t('failed') + String(error.message))).finally(() => { busy = false; controls(); }); }
