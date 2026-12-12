import { RuntimeLibraryStore } from '../runtime-library/store.mjs';
import { encodeBackup, decodeBackup, BACKUP_MAX_BYTES } from '../runtime-library/backup-format.mjs';
import { locksAvailable } from '../runtime-library/locks.mjs';

const $ = selector => document.querySelector(selector);
export const store = new RuntimeLibraryStore();
const text = {
  title: ['สำรองคลัง Runtime ของ Wut', 'Wut runtime library backup'], language: ['ภาษา', 'Language'],
  scope: ['ต้นแบบแยก: สำรองเฉพาะรายการ ชื่อ รุ่นแพ็กเกจ และโน้ตของโปรไฟล์ใน Local Runtime Lab บนอุปกรณ์นี้', 'Isolated prototype: back up only Local Runtime Lab definitions, labels, package versions and profile notes on this device.'],
  privacy: ['ไฟล์ JSON อ่านเป็นข้อความได้และมีโน้ตของคุณ ไม่มีการอัปโหลดอัตโนมัติ เก็บไฟล์ไว้ในที่ที่คุณเชื่อถือ SHA-256 ใช้ตรวจข้อมูลเสียหาย ไม่ใช่ลายเซ็นหรือการเข้ารหัส', 'The readable JSON file contains your notes. It is never uploaded automatically. Store it somewhere you trust. SHA-256 detects corruption; it is not a signature or encryption.'],
  library: ['เปิดคลัง Runtime ที่บันทึกไว้', 'Open the saved runtime library'],
  exportTitle: ['ส่งออกข้อมูลที่บันทึก', 'Export saved data'], export: ['เตรียมไฟล์สำรองจากข้อมูลปัจจุบัน', 'Prepare a backup of current saved data'], download: ['ดาวน์โหลดไฟล์สำรอง', 'Download backup file'],
  importTitle: ['ตรวจและนำเข้าข้อมูล', 'Inspect and restore data'], choose: ['เลือกไฟล์สำรอง JSON (ไม่เกิน 1 MiB)', 'Choose a backup JSON file (up to 1 MiB)'],
  mergePolicy: ['เพิ่มเฉพาะรายการที่ยังไม่มี รายการเดิมที่ตรงกันทุกค่าจะคงเดิม หากชื่อ โน้ต รุ่น หรือข้อมูลอื่นของรายการเดิมต่างกัน จะปฏิเสธทั้งชุดโดยไม่เขียนทับ ต้องไม่มี runtime ถือ lock ของโปรไฟล์ที่จะนำเข้า', 'Only missing records are added. Identical existing records stay unchanged. Any conflicting existing label, note, version or other data rejects the entire restore without overwriting. Imported profiles must not be locked by a live runtime.'],
  restore: ['ยืนยันเพิ่มรายการที่ยังไม่มีจากไฟล์นี้', 'Restore missing records from this inspected file'],
  savedTitle: ['รายการในอุปกรณ์นี้', 'Saved on this device'], refresh: ['อ่านรายการปัจจุบันใหม่', 'Refresh saved records'],
  limitsTitle: ['ขอบเขตและข้อจำกัด', 'Scope and limits'],
  limits: ['ไม่สำรอง Cookies บัญชีเว็บภายนอก ไฟล์แพ็กเกจ สถานะเกมสด หรือ heap ของ Worker ไม่ติดตั้งหรือรันโปรแกรมหลังนำเข้า และไม่แทนไฟล์สำรอง Launcher/VFS/Orbit เดิม ข้อมูลที่อยู่ในเบราว์เซอร์อาจถูกระบบล้างได้ มีได้สูงสุด 128 รายการต่อคลัง การตรวจและนำเข้าเกิดในเครื่องทั้งหมด', 'This does not back up cookies, external accounts, executable packages, live game state or Worker heaps. Restore never installs or starts a program and does not replace existing Launcher/VFS/Orbit backups. Browser data can be evicted. The library is limited to 128 saved definitions. Inspection and restore run entirely on this device.'],
  ready: ['พร้อมตรวจและสำรองข้อมูล', 'Ready to inspect and back up data'], busy: ['กำลังดำเนินการ…', 'Working…'], empty: ['ยังไม่มีรายการ', 'No saved records'],
  unsupported: ['ไม่มี IndexedDB หรือ Crypto ที่จำเป็น', 'Required IndexedDB or Crypto API is unavailable'], noLocks: ['ไม่มี Web Locks จึงนำเข้าไม่ได้ แต่ยังส่งออกข้อมูลได้', 'Web Locks is unavailable. Export works; restore is disabled.'],
  prepared: ['เตรียมไฟล์แล้ว จำนวนรายการ: ', 'Backup ready. Records: '], inspected: ['ตรวจไฟล์แล้ว จำนวนรายการ: ', 'File inspected. Records: '],
  checksum: ['SHA-256 ของข้อมูล', 'Data SHA-256'],
  restored: ['นำเข้าสำเร็จ เพิ่ม/คงเดิม/รวม: ', 'Restore committed. Added/unchanged/total: '], failure: ['ทำรายการไม่สำเร็จ: ', 'Operation failed: '],
};
const errors = {
  'backup-existing-record-conflict': ['ข้อมูลเดิมไม่ตรงกับไฟล์สำรอง ทั้งชุดถูกปฏิเสธและไม่มีการเขียนทับ', 'Existing data differs from this backup. The entire restore was rejected without overwriting.'],
  'backup-existing-profile-conflict': ['โปรไฟล์นี้อยู่ในรายการอื่นแล้ว จึงไม่เพิ่มข้อมูลทั้งชุด', 'A profile already belongs to another record. No records were added.'],
  'profile-in-use': ['โปรไฟล์กำลังถูกใช้งาน ปิด runtime ที่ใช้โปรไฟล์นี้ก่อนนำเข้าอีกครั้ง', 'A profile is in use. Close its runtime before restoring again.'],
  'backup-byte-limit': ['ไฟล์ว่างหรือใหญ่กว่า 1 MiB', 'The file is empty or larger than 1 MiB.'],
  'backup-checksum-mismatch': ['ข้อมูลในไฟล์ไม่ตรงกับ checksum กรุณาใช้ไฟล์สำรองที่สมบูรณ์', 'File data does not match its checksum. Use an intact backup.'],
  'library-record-limit': ['จำนวนรายการรวมจะเกินขอบเขตคลัง 128 รายการ จึงไม่เพิ่มข้อมูล', 'The result would exceed 128 saved definitions. No records were added.'],
  'library-transaction-aborted': ['การเขียนถูกยกเลิกและไม่มีการนำเข้าเพียงบางรายการ ลองใหม่เมื่อพื้นที่จัดเก็บพร้อม', 'The transaction was aborted without a partial restore. Try again when storage is available.'],
};
let language = 'th', busy = false, disposed = false, generation = 0, lifecycle = 0, pending = null, downloadUrl = null, exported = null;
let status = { key: 'ready', value: '' };
const t = key => text[key][language === 'en' ? 1 : 0];
const supported = !!globalThis.indexedDB && !!globalThis.crypto?.subtle;
function renderStatus() { $('#status').textContent = t(status.key) + (status.key === 'failure' ? errors[status.value]?.[language === 'en' ? 1 : 0] ?? status.value : status.value); }
function setStatus(key, value = '') { status = { key, value: String(value) }; renderStatus(); }
function controls() {
  $('#export').disabled = busy || !supported;
  $('#refresh').disabled = busy || !supported;
  $('#file').disabled = busy || !supported;
  $('#restore').disabled = busy || !pending || !supported || !locksAvailable();
}
function translate() {
  document.documentElement.lang = language;
  document.querySelectorAll('[data-i18n]').forEach(node => { node.textContent = t(node.dataset.i18n); });
  if (pending) $('#review').textContent = t('inspected') + pending.rows.length + ' · ' + pending.bytes + ' bytes · ' + t('checksum') + ' ' + pending.sha256;
  if (exported) $('#export-detail').textContent = t('prepared') + exported.records + ' · ' + exported.bytes + ' bytes · ' + t('checksum') + ' ' + exported.sha256;
  const empty = $('#saved [data-empty]'); if (empty) empty.textContent = t('empty');
  renderStatus(); controls();
}
function clearDownload() { if (downloadUrl) URL.revokeObjectURL(downloadUrl); downloadUrl = null; $('#download').removeAttribute('href'); $('#download').hidden = true; }
async function refresh() {
  const scope = lifecycle, rows = await store.list(); if (disposed || scope !== lifecycle) return;
  $('#saved').replaceChildren();
  if (!rows.length) { const li = document.createElement('li'); li.dataset.empty = ''; li.textContent = t('empty'); $('#saved').append(li); }
  for (const row of rows) {
    const li = document.createElement('li'); li.dataset.instance = row.instanceId;
    li.textContent = row.label + ' · ' + row.version + ' · ' + row.instanceId + ' · ' + row.profileId + ' · rev ' + row.revision;
    $('#saved').append(li);
  }
}
async function run(action) {
  if (busy || disposed || !supported) return;
  const scope = lifecycle, alive = () => !disposed && scope === lifecycle;
  busy = true; controls(); setStatus('busy');
  try { const message = await action(alive); if (alive()) setStatus(...(message ?? ['ready'])); }
  catch (error) { if (alive()) setStatus('failure', String(error?.message ?? error).slice(0, 160)); }
  finally { if (alive()) { busy = false; controls(); } }
}
$('#language').addEventListener('change', () => { language = $('#language').value === 'en' ? 'en' : 'th'; translate(); });
$('#refresh').addEventListener('click', () => { void run(refresh); });
$('#export').addEventListener('click', () => { void run(async alive => {
  const backup = await encodeBackup(await store.list()); if (!alive()) return;
  clearDownload(); downloadUrl = URL.createObjectURL(new Blob([backup.bytes], { type: 'application/json' }));
  $('#download').href = downloadUrl; $('#download').hidden = false;
  exported = { records: backup.records, bytes: backup.bytes.byteLength, sha256: backup.sha256 }; translate();
  return ['prepared', backup.records];
}); });
$('#file').addEventListener('change', () => {
  const token = ++generation, file = $('#file').files?.[0]; pending = null; $('#review').textContent = ''; controls();
  if (!file) return;
  void run(async alive => {
    if (file.size < 1 || file.size > BACKUP_MAX_BYTES) throw new Error('backup-byte-limit');
    const decoded = await decodeBackup(new Uint8Array(await file.arrayBuffer()));
    if (!alive() || token !== generation) return;
    pending = decoded;
    $('#review').textContent = t('inspected') + decoded.rows.length + ' · ' + decoded.bytes + ' bytes · ' + t('checksum') + ' ' + decoded.sha256;
    return locksAvailable() ? ['inspected', decoded.rows.length] : ['noLocks'];
  });
});
$('#restore').addEventListener('click', () => { void run(async alive => {
  const chosen = pending; if (!chosen || !locksAvailable()) throw new Error('inspected-backup-and-web-locks-required');
  const result = await store.restoreMissing(chosen.rows, 'restore-missing-owned-records');
  if (!alive()) return;
  pending = null; ++generation; $('#file').value = ''; $('#review').textContent = ''; clearDownload(); exported = null; $('#export-detail').textContent = '';
  await refresh(); return ['restored', result.inserted + '/' + result.unchanged + '/' + result.total];
}); });
addEventListener('pagehide', () => {
  disposed = true; ++lifecycle; ++generation; pending = null; clearDownload(); exported = null;
  // An in-flight open can fail after navigation. Its originating operation has
  // its own error path; cleanup must not create a second unhandled rejection.
  // No successful close or write is reported from this disposed page.
  void store.close().catch(() => {});
});
addEventListener('pageshow', event => {
  // History navigation can restore a native file selection even when this is
  // a fresh document, not a BFCache restore. The new document has not inspected
  // that file. Always clear the selection and require a fresh explicit choice.
  ++generation; pending = null; $('#file').value = ''; $('#review').textContent = '';
  if (!event.persisted) { controls(); return; }
  disposed = false; ++lifecycle; busy = false; $('#export-detail').textContent = ''; controls();
  if (supported) void run(refresh);
});
translate();
if (supported) void run(refresh); else setStatus('unsupported');
