import { DownloadManager } from './manager.mjs';
import { DOWNLOAD_LIMITS, locksAvailable, publicRecord } from './model.mjs';
const copy = {
  th: { title: 'ทดลองดาวน์โหลดไฟล์ของ Wut', language: 'ภาษา', scope: 'ดาวน์โหลดได้เฉพาะสองโปรแกรม Hello ที่ Wut เป็นเจ้าของ เก็บข้อมูลบนอุปกรณ์ ไม่รับ URL ภายนอก APK หรือเกมอื่น', hosting: 'ไฟล์อาจอ่านจากแคชที่ Wut เตรียมไว้หรือจากเว็บไซต์ ความคืบหน้าเป็นไบต์ที่อ่านและบันทึก ไม่ใช่ความเร็วเครือข่าย เว็บไซต์ปัจจุบันยังไม่ผ่านการยืนยัน Resume: ถ้าพักไฟล์ที่ส่งแบบบีบอัด ต้องกดเริ่มใหม่เอง', bounds: 'ขอบเขตทดลอง: เก็บได้ 16 รายการ ต่อหนึ่งหน้าดาวน์โหลดพร้อมกัน 1 งาน และรับเข้าคิวรวมไม่เกิน 4 งาน ข้อจำกัดนี้ไม่เกี่ยวกับจำนวนแท็บ Android', resumeLimit: 'ทำต่อได้เมื่อเซิร์ฟเวอร์ยืนยันช่วงข้อมูลและ ETag เดิม หากตอบไฟล์ใหม่หรือไม่รองรับ จะต้องกดเริ่มใหม่เอง ไม่มีการต่อข้อมูลคนละชุดหรือเริ่มใหม่อัตโนมัติ', inactive: 'เปิดหน้าใหม่แล้วรายการจะหยุดรอ ไม่เริ่มดาวน์โหลดหรือรันเอง ระบบอาจปิดหน้าและล้างพื้นที่จัดเก็บของเว็บได้ ไม่มีการรับประกันเบื้องหลัง', catalog: 'รายการที่ได้รับอนุญาต', version: 'โปรแกรม', create: 'สร้างรายการที่หยุดรอ', refresh: 'อ่านข้อมูลล่าสุด', closeAll: 'ปิดตัวจัดการหน้านี้', installed: 'เวอร์ชันที่ติดตั้งจริง:', stageLimit: 'ดาวน์โหลดครบ ≠ ตรวจสอบผ่าน ≠ ติดตั้งแล้ว ≠ ทดสอบรันแล้ว การรันเป็นคำสั่ง Hello สั้น ๆ ไม่ใช่เกมต่อเนื่อง', empty: 'ยังไม่มีรายการ', events: 'เหตุการณ์ภายในหน้านี้', supported: 'พร้อมใช้ IndexedDB, Fetch และ Web Locks สำหรับงานของ Wut', unsupported: 'อุปกรณ์นี้ไม่มี API ที่จำเป็น ตัวอย่างนี้จึงไม่เริ่มงานหรืออ้างว่าประสานงานข้ามหน้าได้', createDone: 'สร้างรายการที่ยังไม่ดาวน์โหลดแล้ว', done: 'ดำเนินการเสร็จ', failed: 'ทำไม่สำเร็จ: ', working: 'กำลังดำเนินการ', resume: 'ดาวน์โหลด / ทำต่อ', pause: 'พัก', cancel: 'ยกเลิกงานที่ค้าง', restart: 'เริ่มไฟล์ใหม่', validate: 'ตรวจสอบไฟล์', install: 'ติดตั้งไฟล์ที่ตรวจแล้ว', run: 'ทดสอบรันที่ติดตั้ง', delete: 'ลบรายการนี้', confirm: 'ยืนยัน', dismiss: 'ยกเลิก', deleteQuestion: 'ลบเฉพาะรายการดาวน์โหลดและไบต์ที่เก็บของรายการนี้ ไม่ลบโปรแกรมที่ติดตั้งหรือโน้ต', restartQuestion: 'ทิ้งไบต์บางส่วนของรายการนี้ แล้วดาวน์โหลดจากต้นใหม่? โปรแกรมที่ติดตั้งและโน้ตจะยังอยู่', revision: 'การแก้ไข', progress: 'ไบต์ที่บันทึกจริง', receipt: 'หลักฐานการรันครั้งก่อน ไม่ใช่งานที่ยังทำงานอยู่', PAUSED: 'หยุดรอ', QUEUED: 'เข้าคิว', DOWNLOADING: 'กำลังดาวน์โหลด', DOWNLOADED: 'ดาวน์โหลดครบ ยังไม่ตรวจสอบ', VALIDATED: 'ตรวจสอบไฟล์ผ่าน ยังไม่ติดตั้งจากรายการนี้', INSTALLED: 'ติดตั้งแล้ว ยังไม่ทดสอบรันจากรายการนี้', EXECUTION_VERIFIED: 'ทดสอบรันคำสั่งสำเร็จแล้ว', RESTART_REQUIRED: 'ต้องเริ่มไฟล์ใหม่โดยยืนยันเอง', FAILED: 'ไม่สำเร็จ', CANCELLED: 'ยกเลิกแล้ว เก็บไบต์บางส่วนไว้', reopen: 'เปิดตัวจัดการใหม่', closed: 'ปิดตัวจัดการแล้ว กดเปิดตัวจัดการใหม่ได้โดยไม่โหลดหน้าเกมหรือ Lab ใหม่' },
  en: { title: 'Owned download experiment', language: 'Language', scope: 'Only the two original Wut Hello programs are allowed. Data stays on this device. No external URLs, APKs or other games.', hosting: 'Files may be read from the prepared Wut cache or its website. Progress measures bytes read and stored, not network throughput. Resume is not verified on the current hosting: pausing an encoded response requires your explicit restart.', bounds: 'Experimental bounds: 16 saved jobs; one active download and at most four admitted jobs per page. These are unrelated to Android tab admission.', resumeLimit: 'Resume requires matching byte ranges and the same strong ETag. A new full response or unsupported range requires your explicit restart. Different representations are never appended and no restart is automatic.', inactive: 'Reopening keeps jobs inactive, with no automatic fetch or execution. The browser/OS can stop pages and evict site storage; background progress is not guaranteed.', catalog: 'Owned catalog', version: 'Program', create: 'Create inactive job', refresh: 'Read latest data', closeAll: 'Close this manager', installed: 'Actual active installed version:', stageLimit: 'Downloaded ≠ validated ≠ installed ≠ execution verified. Run executes a short Hello command, not a continuous game.', empty: 'No saved jobs', events: 'Events in this page', supported: 'IndexedDB, Fetch and Web Locks are available for the owned experiment.', unsupported: 'Required APIs are unavailable. This experiment cannot start jobs or claim cross-page coordination.', createDone: 'Saved an inactive job; no download started.', done: 'Operation completed', failed: 'Operation failed: ', working: 'Working', resume: 'Download / resume', pause: 'Pause', cancel: 'Cancel pending work', restart: 'Restart file', validate: 'Validate file', install: 'Install validated file', run: 'Run installed command', delete: 'Delete this job', confirm: 'Confirm', dismiss: 'Cancel', deleteQuestion: 'Delete only this download record and its bytes? Installed packages and notes remain.', restartQuestion: 'Discard this job’s partial bytes and download from the beginning? Installed packages and notes remain.', revision: 'Revision', progress: 'Actual durable bytes', receipt: 'Previous execution receipt; not a currently running job', PAUSED: 'Inactive / paused', QUEUED: 'Queued', DOWNLOADING: 'Downloading', DOWNLOADED: 'Downloaded; not yet validated', VALIDATED: 'Validated; not yet installed from this job', INSTALLED: 'Installed; not yet run from this job', EXECUTION_VERIFIED: 'Owned command execution verified', RESTART_REQUIRED: 'Explicit restart required', FAILED: 'Failed', CANCELLED: 'Cancelled; partial bytes retained', reopen: 'Reopen manager', closed: 'Manager closed. Reopen it here without reloading your game or Lab.' },
};
const $ = selector => document.querySelector(selector), cards = new Map();
let manager = new DownloadManager(), closeComplete = false;
let lang = 'th', busy = false, rows = [], pending = null, refreshGeneration = 0, scheduled = false;
const supported = locksAvailable() && !!globalThis.indexedDB && typeof fetch === 'function' && typeof WebAssembly === 'object' && !!crypto.subtle;
const t = key => copy[lang][key] ?? key;
function status(state, message) { $('#status').dataset.state = state; $('#status').textContent = message; }
function controls() {
  const closed = manager.snapshot().closed;
  for (const id of ['create', 'refresh', 'version', 'close-all']) $('#' + id).disabled = !supported || busy || closed;
  $('#reopen-manager').hidden = !closed; $('#reopen-manager').disabled = !supported || busy || !closeComplete;
}
async function refresh() {
  const generation = ++refreshGeneration; if (!supported || manager.snapshot().closed) { controls(); return; }
  const [current, installed] = await Promise.all([manager.list(), manager.inspectInstalled()]); if (generation !== refreshGeneration || manager.snapshot().closed) return;
  rows = current; const snapshot = manager.snapshot();
  for (const [id, card] of cards) if (!rows.some(row => row.id === id)) { card.remove(); cards.delete(id); }
  for (const row of rows) {
    let card = cards.get(row.id); if (!card) { card = makeCard(row.id); cards.set(row.id, card); $('#jobs').append(card); }
    const active = snapshot.entries.find(entry => entry.id === row.id); card.dataset.state = row.state;
    card.querySelector('h2').textContent = 'Hello ' + row.version;
    card.querySelector('.identity').textContent = row.id + ' · ' + t('revision') + ' ' + row.revision;
    card.querySelector('.stage').textContent = t(row.state) + (active ? ' · ' + active.phase : ''); card.querySelector('.reason').textContent = row.reason ?? '';
    card.querySelector('.progress-text').textContent = t('progress') + ': ' + row.bytes.length + ' / ' + row.expectedBytes;
    card.querySelector('progress').max = row.expectedBytes; card.querySelector('progress').value = row.bytes.length;
    card.querySelector('.receipt').textContent = JSON.stringify({ ...publicRecord(row), runningInThisPage: !!active }, null, 2);
    card.querySelector('.stdout').textContent = row.execution?.stdout ?? '';
    for (const button of card.querySelectorAll('[data-action]')) button.disabled = busy || !!active;
    card.querySelector('[data-action=resume]').disabled ||= !['PAUSED', 'FAILED', 'CANCELLED'].includes(row.state) || row.bytes.length >= row.expectedBytes;
    card.querySelector('[data-action=validate]').disabled ||= !['DOWNLOADED', 'VALIDATED', 'INSTALLED', 'EXECUTION_VERIFIED'].includes(row.state);
    card.querySelector('[data-action=install]').disabled ||= row.state !== 'VALIDATED';
    card.querySelector('[data-action=run]').disabled ||= !['INSTALLED', 'EXECUTION_VERIFIED'].includes(row.state);
    card.querySelector('[data-action=pause]').disabled = busy || !active || active.kind !== 'download';
    card.querySelector('[data-action=cancel]').disabled = busy || !active || !['download', 'run'].includes(active.kind);
    for (const button of card.querySelectorAll('[data-action]')) button.textContent = t(button.dataset.action);
    card.querySelector('summary').textContent = t('receipt');
  }
  $('#active-version').textContent = installed.active.version ?? '—'; $('#empty').hidden = rows.length !== 0; $('#events').textContent = JSON.stringify(snapshot, null, 2); controls();
}
function schedule() { if (scheduled) return; scheduled = true; queueMicrotask(() => { scheduled = false; void refresh().catch(error => { if (!manager.snapshot().closed) status('failed', t('failed') + error.message); }); }); }
function makeCard(id) {
  const card = document.createElement('article'); card.className = 'job'; card.dataset.id = id;
  for (const [tag, className] of [['h2', ''], ['p', 'identity'], ['p', 'stage'], ['p', 'reason'], ['p', 'progress-text'], ['progress', '']]) { const node = document.createElement(tag); if (className) node.className = className; card.append(node); }
  const buttons = document.createElement('div'); buttons.className = 'controls';
  for (const name of ['resume', 'pause', 'cancel', 'restart', 'validate', 'install', 'run', 'delete']) {
    const button = document.createElement('button'); button.dataset.action = name; button.textContent = t(name);
    button.onclick = () => {
      const row = rows.find(value => value.id === id); if (!row) return;
      if (name === 'delete' || name === 'restart') { pending = { id, revision: row.revision, action: name }; $('#confirm-text').textContent = t(name + 'Question'); $('#confirm-target').textContent = 'Hello ' + row.version + '\n' + id; $('#confirm-dialog').showModal(); return; }
      void action(() => name === 'resume' ? manager.enqueue(id) : manager[name](id));
    }; buttons.append(button);
  }
  const stdout = document.createElement('pre'); stdout.className = 'stdout'; const details = document.createElement('details'), title = document.createElement('summary'), receipt = document.createElement('pre'); receipt.className = 'receipt'; details.append(title, receipt); card.append(buttons, stdout, details); return card;
}
async function action(work) { if (busy) return; busy = true; controls(); status('working', t('working')); try { await work(); await refresh(); status('completed', t('done')); } catch (error) { status('failed', t('failed') + String(error?.message ?? error).slice(0, 160)); } finally { busy = false; controls(); schedule(); } }
function translate() { document.documentElement.lang = lang; document.querySelectorAll('[data-i18n]').forEach(node => { node.textContent = t(node.dataset.i18n); }); $('#support').textContent = t(supported ? 'supported' : 'unsupported'); schedule(); }
$('#language').onchange = event => { lang = event.target.value === 'en' ? 'en' : 'th'; translate(); };
$('#create').onclick = () => action(() => manager.create($('#version').value)); $('#refresh').onclick = () => action(() => manager.recoverInactive());
$('#close-all').onclick = async () => { if (busy || manager.snapshot().closed) return; busy = true; closeComplete = false; controls(); try { await manager.close(); closeComplete = true; ++refreshGeneration; for (const card of cards.values()) for (const button of card.querySelectorAll('button')) button.disabled = true; $('#events').textContent = JSON.stringify(manager.snapshot(), null, 2); status('closed', t('closed')); } catch (error) { status('failed', t('failed') + error.message); } finally { busy = false; controls(); } };
$('#reopen-manager').onclick = () => {
  // A new manager is admitted only after the old close promise has settled.
  // No iframe, Document, installed package or other runtime is replaced.
  if (busy || !closeComplete || !manager.snapshot().closed) return;
  ++refreshGeneration; pending = null; $('#confirm-dialog').close();
  manager = new DownloadManager(); closeComplete = false; manager.subscribe(schedule);
  void action(() => manager.recoverInactive());
};
$('#confirm').onclick = () => { const value = pending; pending = null; $('#confirm-dialog').close(); if (value) void action(() => value.action === 'delete' ? manager.deleteConfirmed(value.id, value.revision, value.id) : manager.enqueue(value.id, { restart: true, expectedRevision: value.revision })); };
$('#dismiss').onclick = () => { pending = null; $('#confirm-dialog').close(); }; $('#confirm-dialog').addEventListener('cancel', () => { pending = null; });
manager.subscribe(schedule); window.addEventListener('pagehide', () => {
  // Cleanup must not create an unhandled rejection if a pending native IDB open
  // fails after the document leaves. No success is reported from this handler.
  pending = null; ++refreshGeneration; const closing = manager;
  void closing.close().then(() => { if (manager === closing) { closeComplete = true; controls(); } }).catch(() => {});
});
window.addEventListener('pageshow', () => controls());
translate(); controls(); if (supported) void action(() => manager.recoverInactive()); else status('unsupported', t('unsupported'));
