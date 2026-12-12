import { runOwnedProgram } from './session.mjs';
const runButton = document.querySelector('#run'), support = document.querySelector('#support'), runs = document.querySelector('#runs');
const supported = isSecureContext && typeof WebAssembly === 'object' && typeof Worker === 'function' && typeof crypto?.subtle?.digest === 'function';
support.textContent = supported ? 'พร้อมทดลองโมดูลที่ให้มา · API availability checked; execution result appears below.' : 'ขาด API ที่จำเป็นในบริบทนี้ · Required APIs unavailable in this context.';
runButton.disabled = !supported;
runButton.addEventListener('click', async () => {
  const article = document.createElement('article'), heading = document.createElement('h2'), status = document.createElement('p'), pre = document.createElement('pre'), cancel = document.createElement('button');
  const count = runs.children.length + 1;
  heading.textContent = 'งาน / Command ' + count; status.textContent = 'กำลังรัน / Running'; status.setAttribute('role', 'status');
  cancel.type = 'button'; cancel.textContent = 'ยกเลิกงานนี้ / Cancel this command';
  article.append(heading, status, pre, cancel); runs.prepend(article);
  try {
    const session = runOwnedProgram(); article.dataset.instanceId = session.id;
    cancel.addEventListener('click', () => session.cancel());
    const result = await session.promise; article.dataset.status = result.status;
    cancel.disabled = true;
    if (result.status === 'completed') {
      status.textContent = 'จบงาน / Completed · exit ' + result.exitCode;
      pre.textContent = result.stdout + (result.stderr ? '\nstderr: ' + result.stderr : '');
      const detail = document.createElement('p'); detail.textContent = 'WASM linear memory: ' + result.linearMemoryBytes.toLocaleString('en-US') + ' bytes (not total RAM) · Own command: ' + result.elapsedMs.toFixed(2) + ' ms';
      article.append(detail);
    } else {
      status.textContent = result.status === 'cancelled' ? 'ยกเลิกแล้ว / Cancelled' : 'รันไม่สำเร็จ / Failed';
      pre.textContent = result.error ?? '';
    }
  } catch (error) { cancel.disabled = true; article.dataset.status = 'failed'; status.textContent = 'รันไม่สำเร็จ / Failed'; pre.textContent = error instanceof Error ? error.message : 'unknown-error'; }
});
