import { readOwnedMarkers, writeOwnedMarkers, resetOwnedMarkers, capabilities } from './storage.js';
const copy = {
  en: { title: 'Session storage lab', language: 'Language', intro: 'Compare synthetic data between windows you open. Nothing is written until you choose Write. No game account, external website or downloaded program is used.',
    boundary: 'A Wut tab ID does not create an independent browser cookie store. Same-origin windows normally share these durable stores. sessionStorage is a separate observation. Cookie scope follows hostname/path rules and ignores ports.',
    instructions: 'Write in each window, then Read in all windows. Compare the five durable marker hashes and each tab’s session marker hash. Open another window with the link below; it uses noopener. Writes across the five stores are not one atomic transaction; a failed write may leave a partial result.',
    write: 'Write synthetic markers', read: 'Read saved markers', reset: 'Reset only this lab', export: 'Export local observation', open: 'Open another lab window', return: 'Return to Wut',
    manualTitle: 'Installed Safari / iOS: not tested', manual: 'For an owner-run comparison, open this exact lab URL in each installed instance. Write in one instance, read in the others, export each report, close and reopen them, then read again before writing. Record the actual result. Installation, a different icon, or a new tab ID is not evidence of isolated website accounts.',
    limits: 'Exports contain synthetic marker hashes, current context and API availability only. No full user agent, account, external-cookie data or automatic upload. Browser eviction and process death can lose data. This lab does not guarantee sessionStorage or live documents across restart.',
    idle: 'Ready. No storage probe has run.', running: 'Checking owned synthetic data…', passed: 'Observation complete. Review the actual values below.', failed: 'The operation failed or existing owned data was unknown. No reset fallback was attempted. A write can be partial.', confirm: 'Remove only this lab’s exact synthetic keys, cache entry and worker registration? Other data will be preserved.' },
  th: { title: 'ห้องทดลองการเก็บข้อมูลเซสชัน', language: 'ภาษา', intro: 'เปรียบเทียบข้อมูลจำลองระหว่างหน้าต่างที่คุณเปิด จะไม่เขียนข้อมูลจนกว่าคุณกดเขียน ไม่ใช้บัญชีเกม เว็บไซต์ภายนอก หรือโปรแกรมที่ดาวน์โหลด',
    boundary: 'รหัสแท็บของ Wut ไม่ได้สร้างคลังคุกกี้เบราว์เซอร์แยก หน้าต่าง origin เดียวกันมักใช้ข้อมูลถาวรร่วมกัน ส่วน sessionStorage ต้องสังเกตแยก คุกกี้ใช้ขอบเขตชื่อโฮสต์และพาธ โดยไม่แยกตามพอร์ต',
    instructions: 'กดเขียนในแต่ละหน้าต่าง แล้วกดอ่านในทุกหน้าต่าง เปรียบเทียบแฮชข้อมูลถาวรทั้งห้าและแฮชเซสชันของแต่ละแท็บ ลิงก์เปิดหน้าต่างใหม่ใช้ noopener การเขียนทั้งห้าส่วนไม่ได้เป็นธุรกรรมเดียว หากล้มเหลวอาจเขียนได้เพียงบางส่วน',
    write: 'เขียนข้อมูลจำลอง', read: 'อ่านข้อมูลที่เก็บไว้', reset: 'ล้างเฉพาะห้องทดลองนี้', export: 'ส่งออกผลสังเกตในเครื่อง', open: 'เปิดหน้าต่างทดลองอีกบาน', return: 'กลับไปที่ Wut',
    manualTitle: 'Safari / iOS แบบติดตั้ง: ยังไม่ได้ทดสอบ', manual: 'หากเจ้าของต้องการทดสอบ ให้เปิด URL ห้องทดลองเดียวกันในแต่ละแอปที่ติดตั้ง เขียนในหนึ่งแอป อ่านในแอปอื่น ส่งออกผลแต่ละชุด ปิดและเปิดใหม่แล้วอ่านก่อนเขียน บันทึกสิ่งที่เกิดขึ้นจริง การติดตั้ง ไอคอนต่างกัน หรือรหัสแท็บใหม่ ไม่ได้พิสูจน์ว่าบัญชีเว็บไซต์แยกกัน',
    limits: 'ไฟล์ส่งออกมีเพียงแฮชข้อมูลจำลอง บริบทหน้าต่าง และความพร้อมของ API ไม่มี user agent เต็ม บัญชี ข้อมูลคุกกี้ภายนอก หรือการอัปโหลดอัตโนมัติ เบราว์เซอร์อาจล้างข้อมูลหรือหยุดโปรเซส ห้องทดลองไม่รับประกัน sessionStorage หรือเอกสารเดิมหลังเปิดใหม่',
    idle: 'พร้อม ยังไม่ได้อ่านหรือเขียนข้อมูล', running: 'กำลังตรวจข้อมูลจำลองของห้องทดลอง…', passed: 'ตรวจเสร็จแล้ว โปรดอ่านค่าจริงด้านล่าง', failed: 'ดำเนินการไม่สำเร็จหรือพบข้อมูลรูปแบบที่ไม่รู้จัก ไม่ได้รีเซ็ตแทน การเขียนอาจสำเร็จเพียงบางส่วน', confirm: 'ลบเฉพาะคีย์จำลอง รายการแคช และทะเบียน worker ของห้องทดลองนี้หรือไม่? ข้อมูลอื่นจะคงอยู่' }
};
const language = document.querySelector('#language'), status = document.querySelector('#status'), output = document.querySelector('#report');
let current = null, busy = false, state = 'idle', lang = 'en';
function render() { document.documentElement.lang = lang; for (const node of document.querySelectorAll('[data-copy]')) node.textContent = copy[lang][node.dataset.copy]; status.textContent = copy[lang][state]; }
language.addEventListener('change', () => { lang = language.value; render(); });
output.textContent = JSON.stringify({ capabilities: capabilities(), storageProbe: 'not_run', physicalInstalledSafariTest: 'not_tested' }, null, 2); render();
document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]'); if (!button || busy) return;
  const action = button.dataset.action;
  if (action === 'export') {
    if (!current) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(current, null, 2) + '\n'], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'wut-session-lab-observation.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); return;
  }
  if (action === 'reset' && !confirm(copy[lang].confirm)) return;
  busy = true; state = 'running'; for (const control of document.querySelectorAll('[data-action]')) control.disabled = true; render();
  try { current = await ({ write: writeOwnedMarkers, read: readOwnedMarkers, reset: resetOwnedMarkers }[action])(); output.textContent = JSON.stringify(current, null, 2); state = 'passed'; }
  catch (error) { current = null; output.textContent = JSON.stringify({ status: 'failed', reason: error instanceof Error ? error.message : 'unknown', partialMutationPossible: action === 'write' || action === 'reset' }, null, 2); state = 'failed'; }
  finally { busy = false; for (const control of document.querySelectorAll('[data-action]')) control.disabled = control.dataset.action === 'export' && !current; output.dataset.completed = String(Number(output.dataset.completed ?? 0) + 1); output.dataset.state = state; render(); }
});
