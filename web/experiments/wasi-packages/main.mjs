import { OwnedPackageStore } from './store.mjs';
import { downloadPackage, readPackageFile } from './validation.mjs';
import { runInstalled } from './session.mjs';
const $ = selector => document.querySelector(selector), store = new OwnedPackageStore();
let lang = 'th', busy = false, actionController = null, running = null, snapshot = null, generation = 0;
const strings = {
  language: ['ภาษา', 'Language'], title: ['แพ็กเกจเล็ก ๆ ที่ติดตั้งในเครื่อง', 'Small packages, installed locally'],
  scope: ['ติดตั้ง อัปเดต และย้อนกลับโปรแกรม Hello ของ Wut สองรุ่นใน IndexedDB บนอุปกรณ์ แล้วรัน bytes ที่ติดตั้งไว้จริงใน Worker', 'Install, update and roll back two original Wut Hello versions in on-device IndexedDB. Run the actual installed bytes in a dedicated Worker.'],
  limits: ['Prototype แยกจาก Wut รุ่นใช้งานจริง รับเฉพาะสองแพ็กเกจที่มี hash ใน catalog นี้ ไม่รัน APK, Roblox หรือโค้ดที่ดาวน์โหลดมาเอง ไม่มี backend และไม่แยกบัญชีเว็บภายนอก', 'Separate source prototype. Only the two hash-pinned catalog packages are accepted. No APK, Roblox, arbitrary code, backend or independent external website accounts.'],
  library: ['แพ็กเกจที่ติดตั้ง', 'Installed package'], active: ['รุ่นที่เลือกใช้งาน', 'Active version'], previous: ['รุ่นก่อนหน้าที่เก็บไว้', 'Retained previous version'], stored: ['รุ่นที่อยู่ในเครื่อง', 'Stored versions'],
  install1: ['ติดตั้ง / เลือก v1', 'Install / activate v1'], install2: ['ติดตั้ง / อัปเดต v2', 'Install / update v2'], rollback: ['ย้อนกลับรุ่นก่อนหน้า', 'Roll back to previous'],
  importHint: ['ไฟล์ที่นำเข้าประมวลผลในเครื่องเท่านั้น ต้องเป็นแพ็กเกจ .wutpkg.json สองไฟล์ต้นฉบับด้านล่าง', 'Imported files are processed locally. Only the two original .wutpkg.json packages below are supported.'],
  import: ['นำเข้าแพ็กเกจต้นฉบับ', 'Import original package'], cancel: ['ยกเลิกงานที่กำลังทำ', 'Cancel pending action'],
  dataTitle: ['ข้อมูลเฉพาะแพ็กเกจ', 'Package app data'], dataScope: ['โน้ตตัวอย่างแยกตาม Package ID และคงไว้เมื่ออัปเดต/ย้อนกลับ ไม่ใช่ระบบ SaveGame หรือ filesystem ที่ WASM เข้าถึงได้', 'This sample note is namespaced by package ID and retained through updates/rollback. It is not SaveGame support or a filesystem exposed to WASM.'],
  note: ['โน้ต (ไม่เกิน 1,024 UTF-8 bytes)', 'Note (up to 1,024 UTF-8 bytes)'], saveNote: ['บันทึกโน้ตในเครื่อง', 'Save local note'],
  runTitle: ['รันแพ็กเกจที่เลือก', 'Run active package'], run: ['รัน bytes ที่ติดตั้งไว้', 'Run installed bytes'], cancelRun: ['ยกเลิกคำสั่งนี้', 'Cancel this command'],
  runtimeLimits: ['คำสั่งสั้นมีเพียง stdout/stderr/exit และ linear memory 65,536 bytes ซึ่งไม่ใช่ RAM รวม ตั้ง browser Timer 15 วินาทีได้ แต่ OS อาจเลื่อน Timer เมื่อพักแอป', 'This short command has only stdout/stderr/exit and 65,536 bytes of linear memory, not total RAM. A requested 15-second browser Timer can be delayed by OS suspension.'],
  ranVersion: ['รุ่นที่รันจริง:', 'Actually executed version:'], receipt: ['ผลจาก Worker จริง', 'Actual Worker receipt'],
  persistence: ['ยังไม่รวม PWA หรือการเปิดออฟไลน์ ที่เก็บข้อมูลของเบราว์เซอร์อาจถูกล้าง การทดสอบ desktop engine ไม่ใช่ผลบน iPhone/iPad จริง', 'No PWA or offline-launch support is added here. Browser storage can be cleared. Desktop engine testing is not physical iPhone/iPad qualification.'],
  ready: ['พร้อมใช้งาน API ที่จำเป็น', 'Required APIs are available'], unsupported: ['อุปกรณ์นี้ไม่มี API ที่จำเป็น', 'Required APIs are unavailable'], working: ['กำลังดำเนินการ…', 'Working…'], done: ['ดำเนินการสำเร็จ', 'Operation completed'], failed: ['ไม่สำเร็จ: ', 'Failed: '], cancelled: ['ยกเลิกงานที่ยังไม่เสร็จแล้ว', 'Pending operation cancelled'], running: ['กำลังรัน bytes ที่ติดตั้งไว้…', 'Running installed bytes…'],
};
const t = key => strings[key][lang === 'th' ? 0 : 1];
function translate() { document.documentElement.lang = lang; document.querySelectorAll('[data-i18n]').forEach(node => { node.textContent = t(node.dataset.i18n); }); }
function controls() {
  for (const id of ['install-v1', 'install-v2', 'import-file']) $('#' + id).disabled = busy || !supported;
  $('#rollback').disabled = busy || !snapshot?.active.previousVersion;
  for (const id of ['run', 'save-note', 'app-note']) $('#' + id).disabled = busy || !snapshot?.active.version;
  $('#cancel-action').disabled = !actionController; $('#cancel-run').disabled = !running;
}
function status(state, text) { $('#status').dataset.state = state; $('#status').textContent = text; }
async function refresh() {
  const current = ++generation, value = await store.inspect(); if (current !== generation) return;
  snapshot = value; $('#active-version').textContent = value.active.version ?? '—'; $('#previous-version').textContent = value.active.previousVersion ?? '—';
  $('#installed-versions').textContent = value.installedVersions.join(', ') || '—'; $('#app-note').value = value.note; controls();
}
async function action(work) {
  if (busy) return; busy = true; actionController = new AbortController(); controls(); status('working', t('working'));
  const controller = actionController, timeout = setTimeout(() => controller.abort(), 15000);
  try { await work(controller.signal); clearTimeout(timeout); actionController = null; controls(); await refresh(); status('completed', t('done')); }
  catch (error) { status('failed', controller.signal.aborted ? t('cancelled') : t('failed') + String(error.message ?? error).slice(0, 160)); }
  finally { clearTimeout(timeout); actionController = null; busy = false; controls(); }
}
$('#language').onchange = event => { lang = event.target.value === 'en' ? 'en' : 'th'; translate(); $('#support').textContent = t(supported ? 'ready' : 'unsupported'); };
$('#install-v1').onclick = () => action(async signal => store.install(await downloadPackage('1.0.0', { signal }), { signal }));
$('#install-v2').onclick = () => action(async signal => store.install(await downloadPackage('2.0.0', { signal }), { signal }));
$('#rollback').onclick = () => action(signal => store.rollback({ signal }));
$('#import-file').onchange = event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void action(async signal => store.install(await readPackageFile(file), { signal })); };
$('#cancel-action').onclick = () => actionController?.abort();
$('#save-note').onclick = () => { const value = $('#app-note').value; void action(signal => store.writeNote(value, { signal })); };
$('#run').onclick = async () => {
  if (busy) return; busy = true; controls(); status('working', t('running'));
  $('#stdout').textContent = ''; $('#stderr').textContent = ''; $('#run-receipt').textContent = '';
  $('#ran-version').textContent = '—'; $('#exit-code').textContent = '—';
  try {
    const installed = await store.readActive(); running = runInstalled(installed); controls();
    const result = await running.promise; $('#run-receipt').textContent = JSON.stringify(result, null, 2);
    if (result.status === 'completed') { $('#stdout').textContent = result.stdout; $('#stderr').textContent = result.stderr; $('#ran-version').textContent = result.version; $('#exit-code').textContent = String(result.exitCode); status('completed', t('done')); }
    else status('failed', result.status === 'cancelled' ? t('cancelled') : t('failed') + result.error);
  } catch (error) { status('failed', t('failed') + String(error.message ?? error).slice(0, 160)); }
  finally { running = null; busy = false; controls(); }
};
$('#cancel-run').onclick = () => running?.cancel();
const supported = !!(globalThis.indexedDB && globalThis.Worker && globalThis.WebAssembly && globalThis.crypto?.subtle);
translate(); $('#support').textContent = t(supported ? 'ready' : 'unsupported'); controls();
if (supported) refresh().catch(error => { status('failed', t('failed') + String(error.message)); });
window.addEventListener('pagehide', () => { void store.close().catch(() => {}); });
