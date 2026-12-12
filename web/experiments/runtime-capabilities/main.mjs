import { CapabilityRunner } from './runner.mjs';
import { observedContext } from './contract.mjs';

const runner = new CapabilityRunner(); let language = 'th';
const text = {
  th:{ language:'ภาษา', title:'ตรวจความสามารถด้วยคำสั่งจริงในเครื่อง', intro:'เลือกตรวจทีละรายการ แต่ละปุ่มรันโปรแกรมตัวอย่างขนาดเล็กที่ Wut เป็นเจ้าของใน Worker เฉพาะ ไม่เริ่มตรวจเองและไม่ส่งรายงานออกจากเครื่อง',
    limits:'นี่เป็นต้นแบบตรวจความสามารถ API ไม่ใช่ตัวรัน APK/Roblox หรือการยืนยันว่าเกมใดทำงานได้ ไม่มีตัวเลข RAM, FPS, GPU usage หรือข้อมูลระบุตัวการ์ดจอ',
    context:'สิ่งที่ API ของหน้านี้เปิดเผย', isolation:'SharedArrayBuffer ต้องมี secure context และ cross-origin isolation ที่เบราว์เซอร์อนุญาตจริง ต้นแบบนี้ไม่เปลี่ยน headers ของเว็บหลักหรือหน้าล็อกอิน',
    simdDescription:'รันฟังก์ชัน SIMD ของ WASM ที่ตรวจ hash แล้วด้วยอินพุต 3 ค่า และตรวจผลจริง รวมกรณี integer overflow ไม่มี memory หรือ imports',
    gpuDescription:'ขอ adapter ตามค่าปกติแล้วคำนวณเลข u32 จำนวน 16 ค่า อ่านผลกลับมาตรวจ ถ้าไม่ได้ adapter จะแสดงตามจริง ค่า fallback ที่มีให้ตรวจไม่ได้พิสูจน์ว่าเป็น GPU กายภาพ',
    sharedDescription:'ส่งพื้นที่ shared ขนาด 16 bytes ไปยัง Worker ให้ทำ Atomics challenge แล้วอ่านค่าเดียวกันกลับจากหน้าเว็บ ไม่ปลอมสถานะ isolation',
    run:'เริ่มตรวจรายการนี้', cancel:'ยกเลิกคำสั่งที่กำลังทำ', download:'ดาวน์โหลดรายงานในเครื่อง', timer:'ขอหยุดรอหลัง 15 วินาทีด้วย browser timer ซึ่งอาจล่าช้าเมื่อระบบพักหน้า ไม่ใช่ CPU quota การยกเลิก terminate เฉพาะ Worker ของคำสั่งนี้; การคืนหน่วยความจำ GPU กายภาพวัดไม่ได้',
    privacy:'รายงานมีเฉพาะบริบท API และผลคำสั่งของ Wut ไม่มี Cookies บัญชีเกม vendor/รุ่น GPU หรือระบบอัปโหลด เมื่อซ่อนหน้าให้ยกเลิก probe ที่กำลังทำ ไม่เริ่มใหม่เอง',
    scope:'ต้นแบบแยกจาก Production · ผล desktop automation ใช้แทนการทดสอบ Safari บน iPhone/iPad จริงไม่ได้ · ไม่ทดสอบ performance หรือความเข้ากันได้ของเกม',
    idle:'ยังไม่ได้เรียกตรวจ', running:'กำลังเตรียม Worker จริง', supported:'API/คำสั่งที่ตรวจรองรับแล้ว แต่ยังไม่ได้ยืนยันผลการรัน', 'execution-verified':'รันและตรวจผลจริงสำเร็จ', unavailable:'ความสามารถที่จำเป็นใช้ไม่ได้ในบริบทนี้', 'null-adapter':'มี API แต่เบราว์เซอร์ไม่ให้ adapter', failed:'คำสั่งล้มเหลว — ดูเหตุผลจริงในรายงาน', cancelled:'ยกเลิกแล้ว — ไม่ถือว่า execution ผ่าน', ready:'รอการกดเริ่มจากผู้ใช้', active:'กำลังตรวจหนึ่งรายการ', error:'เปิดคำสั่งไม่ได้' },
  en:{ language:'Language', title:'Execute small local capability checks', intro:'Start one check at a time. Each button runs a small original Wut program in a dedicated Worker. No automatic probing or report upload.',
    limits:'This is an API capability prototype, not an APK/Roblox runtime or a game compatibility result. It does not report RAM, FPS, GPU usage or identifying adapter strings.',
    context:'API observations from this document', isolation:'SharedArrayBuffer requires an actually permitted secure, cross-origin isolated context. This experiment does not change production or login-page headers.',
    simdDescription:'Execute a hash-pinned SIMD WASM function with three inputs and check actual outputs, including integer overflow. No memory or imports.',
    gpuDescription:'Request an adapter with defaults, compute 16 u32 values, then read and verify the results. A null adapter is reported honestly. An optional fallback flag does not prove physical GPU hardware.',
    sharedDescription:'Share a 16-byte buffer with a dedicated Worker, perform an Atomics challenge and read the same memory from the page. No simulated isolation state.',
    run:'Run this check', cancel:'Cancel active check', download:'Download local report', timer:'A browser timer requests a stop after 15 seconds; OS suspension can delay it. This is not a CPU quota. Cancellation terminates this probe Worker; physical GPU memory release is not measured.',
    privacy:'Reports contain only Wut API observations and probe results, without cookies, game accounts, GPU vendor/model or upload. Hiding the document cancels its active probe without restarting it.',
    scope:'Separate experiment, excluded from Production · Desktop automation is not physical iPhone/iPad Safari qualification · No performance or game-compatibility claim',
    idle:'Not run', running:'Preparing an actual Worker', supported:'API/instruction support observed; execution not yet verified', 'execution-verified':'Actual execution and output verified', unavailable:'Required capability unavailable in this context', 'null-adapter':'API available; no adapter granted', failed:'Execution failed — see the actual reason', cancelled:'Cancelled — no execution-pass claim', ready:'Waiting for an explicit user action', active:'One check is active', error:'Cannot start check' }
};
const ui = selector => document.querySelector(selector);
function render() {
  const words = text[language], snapshot = runner.snapshot(); document.documentElement.lang = language;
  document.querySelectorAll('[data-i18n]').forEach(node => { node.textContent = words[node.dataset.i18n]; });
  ui('#context').textContent = JSON.stringify(observedContext(), null, 2);
  document.querySelectorAll('.probe').forEach(node => { const result = snapshot.results.find(value => value.kind === node.dataset.kind), state = result?.status ?? 'idle'; node.dataset.state = state; node.querySelector('.state').textContent = words[state]; node.querySelector('.receipt').textContent = result ? JSON.stringify(result, null, 2) : '—'; });
  document.querySelectorAll('.run').forEach(button => { button.disabled = snapshot.closed || snapshot.activeJobId !== null; });
  ui('#cancel').disabled = snapshot.activeJobId === null; ui('#download').disabled = snapshot.activeJobId !== null || snapshot.results.length === 0;
  ui('#status').textContent = words[snapshot.activeJobId ? 'active' : 'ready']; ui('#status').dataset.state = snapshot.activeJobId ? 'running' : 'idle';
}
runner.subscribe(render);
document.querySelectorAll('.run').forEach(button => button.addEventListener('click', () => { try { runner.start(button.dataset.kind); } catch (error) { ui('#status').textContent = text[language].error + ': ' + error.message; } }));
ui('#cancel').addEventListener('click', () => { const id = runner.snapshot().activeJobId; if (id) runner.cancel(id); });
ui('#language').addEventListener('change', event => { language = event.target.value === 'en' ? 'en' : 'th'; render(); });
ui('#download').addEventListener('click', () => {
  const report = { schema:1, scope:'Owned bounded API checks only; not hardware performance, game compatibility, external session isolation or physical iOS qualification.', physicalDeviceTest:'not_tested', results:runner.snapshot().results };
  const blob = new Blob([JSON.stringify(report, null, 2) + '\n'], { type:'application/json' }), url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = 'wut-owned-capability-report.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 0);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { const id = runner.snapshot().activeJobId; if (id) runner.cancel(id, 'document-hidden'); } });
addEventListener('pagehide', () => { const id = runner.snapshot().activeJobId; if (id) runner.cancel(id, 'page-exit'); });
render();
