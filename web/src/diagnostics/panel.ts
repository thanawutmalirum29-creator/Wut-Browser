import './style.css';
import { APP_VERSION } from '../pwa';
import { observeInstallContext, readInstallContext } from '../install-context';
import { runOwnedCapabilityChecks } from './capabilities';
import { readSavedProbe, readStoragePolicy, removeSavedProbe, requestPersistence, writeSavedProbe } from './storage-probe';

type Language = 'en' | 'th';
const words = {
  en: {
    title: 'Check this window', intro: 'Run small checks on this device when you choose. No game accounts, launcher records, other files or browser history are read. No telemetry or automatic report upload.',
    return: 'Return to Wut', language: 'Diagnostic language', context: 'Current window', browser: 'Browser tab', app: 'App context observed', fullscreen: 'Fullscreen is not proof of installation', unknown: 'Context unavailable',
    unknownInstall: 'Installation elsewhere is unknown. An app-like window, API availability and offline readiness are different observations.',
    run: 'Run capability checks', write: 'Write owned test marker', read: 'Read saved test marker', remove: 'Remove only test marker', persist: 'Ask browser for persistent storage', download: 'Download local report',
    storage: 'Storage check', storageText: 'The write action keeps a small diagnostic marker in its own IndexedDB record and, where writing is supported, its own OPFS file. Reload or close and reopen Wut, then choose Read. This does not access game saves or prove other apps’ storage isolation.',
    persistenceText: 'Persistent storage is a browser decision for this origin, not extra disk space or a backup. Data can still be cleared by you or the OS. A declined request is recorded honestly.',
    scope: 'API exposure does not prove a usable workload. Checks use an empty WASM module, a same-origin Worker echo and tiny disposable WebGL contexts. A strict page policy may block WASM. WebGPU, SIMD, WASI, real input, games and physical Safari/iOS installation are not certified here.',
    ready: 'No checks have run. The context above is observed without requesting installation or storage permissions.', running: 'Checking owned data…', complete: 'Check recorded locally. Review the result before sharing it.', failed: 'This operation failed or was blocked. Its generic error is recorded; existing data is not reset.',
    pending: 'Awaiting the browser’s storage decision. Check its permission UI, or run the capability check later to read the current state. Wut has not assumed approval or denial.',
    results: 'Local diagnostic report', resultHint: 'The report contains only capability results, approximate origin quota, current viewport/context, bounded lifecycle events and this test marker’s readback status. It omits marker contents, full user-agent, file names outside its reserved directory, and account data.',
    lifecycle: 'Browser and OS suspension can stop JavaScript. These events describe what this document observed; they do not guarantee background execution or preservation of live game state.',
    restart: 'To test reopening: write the marker, close Wut yourself, reopen it from the same icon or browser profile, and read it. Do not clear site data between those steps. Record a failed or missing readback as it is.',
  },
  th: {
    title: 'ตรวจหน้าต่างนี้', intro: 'คุณเลือกสั่งตรวจขนาดเล็กบนอุปกรณ์นี้ได้เอง ไม่อ่านบัญชีเกม รายการ Launcher ไฟล์อื่น หรือประวัติเบราว์เซอร์ ไม่มี telemetry และไม่ส่งรายงานอัตโนมัติ',
    return: 'กลับไปที่ Wut', language: 'ภาษาหน้าตรวจ', context: 'บริบทหน้าต่างปัจจุบัน', browser: 'แท็บเบราว์เซอร์', app: 'ตรวจพบบริบทแบบแอป', fullscreen: 'เต็มจอไม่ใช่หลักฐานการติดตั้ง', unknown: 'ไม่ทราบบริบท',
    unknownInstall: 'ไม่ทราบว่าติดตั้งอีกชุดไว้ที่อื่นหรือไม่ บริบทหน้าต่าง ความพร้อมของ API และความพร้อมออฟไลน์เป็นคนละเรื่อง',
    run: 'ตรวจความสามารถ', write: 'เขียนข้อมูลทดสอบของ Wut', read: 'อ่านข้อมูลทดสอบที่บันทึก', remove: 'ลบเฉพาะข้อมูลทดสอบ', persist: 'ขอให้เบราว์เซอร์เก็บข้อมูลแบบถาวร', download: 'ดาวน์โหลดรายงานในเครื่อง',
    storage: 'ตรวจที่เก็บข้อมูล', storageText: 'ปุ่มเขียนเก็บ marker ขนาดเล็กในรายการ IndexedDB ของหน้าตรวจ และไฟล์ OPFS ของหน้าตรวจเมื่อรองรับการเขียน หลังโหลดใหม่หรือปิดและเปิด Wut อีกครั้งให้กดอ่าน ไม่เข้าถึงเซฟเกมและไม่ใช้ยืนยันการแยกข้อมูลของแอปอื่น',
    persistenceText: 'การเก็บแบบถาวรเป็นการตัดสินใจของเบราว์เซอร์สำหรับ origin นี้ ไม่ใช่พื้นที่ดิสก์เพิ่มหรือข้อมูลสำรอง คุณหรือระบบยังล้างข้อมูลได้ หากคำขอไม่ได้รับอนุญาตจะแสดงตามจริง',
    scope: 'การพบ API ไม่ได้ยืนยันว่า workload ใช้งานได้ การตรวจใช้ WASM ว่าง Worker ของ Wut และ WebGL context ขนาดเล็ก นโยบายความปลอดภัยของหน้าอาจบล็อก WASM หน้านี้ไม่รับรอง WebGPU, SIMD, WASI, อุปกรณ์อินพุตจริง เกม หรือการติดตั้ง Safari/iOS บนอุปกรณ์จริง',
    ready: 'ยังไม่ได้สั่งตรวจ บริบทด้านบนอ่านได้โดยไม่ขอติดตั้งหรือขอสิทธิ์เก็บข้อมูล', running: 'กำลังตรวจข้อมูลทดสอบของ Wut…', complete: 'บันทึกผลในหน้าต่างนี้แล้ว โปรดอ่านผลก่อนเลือกแชร์', failed: 'การทำงานนี้ล้มเหลวหรือถูกบล็อก บันทึกเฉพาะชนิดข้อผิดพลาดและไม่รีเซ็ตข้อมูลเดิม',
    pending: 'ยังรอคำตอบเรื่องที่เก็บข้อมูลจากเบราว์เซอร์ โปรดตรวจหน้าขอสิทธิ์ของเบราว์เซอร์ หรือสั่งตรวจความสามารถภายหลังเพื่ออ่านสถานะปัจจุบัน Wut ไม่สรุปว่าอนุญาตหรือปฏิเสธ',
    results: 'รายงานตรวจในเครื่อง', resultHint: 'รายงานมีผลความสามารถ โควตา origin โดยประมาณ viewport/บริบท เหตุการณ์ lifecycle จำนวนจำกัด และสถานะอ่าน marker ทดสอบ ไม่รวมเนื้อหา marker, user-agent เต็ม ชื่อไฟล์นอกโฟลเดอร์ทดสอบ หรือข้อมูลบัญชี',
    lifecycle: 'เบราว์เซอร์หรือระบบอาจพัก JavaScript เหตุการณ์นี้บอกเฉพาะสิ่งที่เอกสารสังเกตได้ ไม่รับประกันการทำงานเบื้องหลังหรือคงสถานะเกมในหน่วยความจำ',
    restart: 'วิธีตรวจการเปิดใหม่: เขียนข้อมูลทดสอบ ปิด Wut เอง เปิดจากไอคอนหรือโปรไฟล์เบราว์เซอร์เดิม แล้วกดอ่าน อย่าล้างข้อมูลเว็บไซต์ระหว่างขั้นตอน หากข้อมูลหายหรืออ่านไม่ได้ให้เก็บผลนั้นตามจริง',
  },
} as const;
type Word = keyof typeof words.en;
export interface DiagnosticController { setLanguage(language: Language): void; dispose(): void }

function layout(root: HTMLElement) {
  const probe = root.querySelector<HTMLElement>('[data-safe-area]')!;
  const style = getComputedStyle(probe);
  const viewport = window.visualViewport;
  return { layoutViewport: { width: innerWidth, height: innerHeight },
    visualViewport: viewport ? { width: Math.round(viewport.width), height: Math.round(viewport.height), scale: viewport.scale } : null,
    orientation: matchMedia('(orientation: landscape)').matches ? 'landscape' : 'portrait',
    safeAreaPx: { top: parseFloat(style.paddingTop), right: parseFloat(style.paddingRight), bottom: parseFloat(style.paddingBottom), left: parseFloat(style.paddingLeft) },
    diagnosticHorizontalOverflow: root.scrollWidth > root.clientWidth,
    scope: 'Current CSS pixels and browser-reported insets; not a physical-device identity or installed-Safari certification' };
}

export function mountDiagnostics(root: HTMLElement, options: { language: Language; onClose?: () => void }): DiagnosticController {
  let language = options.language, busy = false, disposed = false, hasReport = false;
  const t = (key: Word) => words[language][key];
  const text = (key: Word, tag = 'p', extra = '') => `<${tag} data-diag-i18n="${key}" ${extra}></${tag}>`;
  root.classList.add('diagnostics');
  root.innerHTML = `<div class="diag-heading">${text('title', 'h2')}<div class="row"><button type="button" data-diag-action="return" data-diag-i18n="return"></button><label><span data-diag-i18n="language"></span><select data-diag-language><option value="th">ไทย</option><option value="en">English</option></select></label></div></div>${text('intro')}<section class="diag-section">${text('context', 'h3')}<p data-diag-context role="status"></p>${text('unknownInstall', 'p', 'class="hint"')}<p data-diag-layout class="hint"></p></section><section class="diag-section"><button type="button" data-diag-action="run" data-diag-i18n="run"></button>${text('scope', 'p', 'class="hint"')}</section><section class="diag-section">${text('storage', 'h3')}${text('storageText')}${text('restart', 'p', 'class="hint"')}<div class="row"><button type="button" data-diag-action="write" data-diag-i18n="write"></button><button type="button" data-diag-action="read" data-diag-i18n="read"></button><button type="button" data-diag-action="remove" data-diag-i18n="remove"></button></div>${text('persistenceText', 'p', 'class="hint"')}<button type="button" data-diag-action="persist" data-diag-i18n="persist"></button></section><p data-diag-status role="status"></p><section class="diag-section">${text('results', 'h3')}${text('resultHint', 'p', 'class="hint"')}<button type="button" data-diag-action="download" data-diag-i18n="download" disabled></button><pre data-diag-report tabindex="0" aria-label="Local diagnostic JSON" hidden></pre>${text('lifecycle', 'p', 'class="hint"')}</section><span data-safe-area aria-hidden="true"></span>`;
  const lifecycle: Record<string, unknown>[] = [];
  const operations: Record<string, unknown>[] = [];
  let status: Word = 'ready';
  const report = () => ({ schema: 1, appVersion: APP_VERSION, reportCreatedAt: new Date().toISOString(),
    context: readInstallContext(), layout: layout(root), operations, lifecycle: [...lifecycle],
    privacy: { automaticUpload: false, gameAccountsRead: false, launcherRecordsRead: false, fullUserAgentCollected: false,
      clipboardRead: false, filesOutsideProbeNamespaceRead: false },
    limits: { physicalSafariOrIOSVerified: false, installationElsewhere: 'unknown', externalGameCompatibility: 'not_tested', liveStateAcrossProcessRestartGuaranteed: false } });
  function refresh() {
    if (disposed) return;
    const context = readInstallContext();
    root.querySelector('[data-diag-context]')!.textContent = t(context.runningAsApp ? 'app' : context.fullscreenElement || context.displayMode === 'fullscreen' ? 'fullscreen' : context.displayMode === 'browser' ? 'browser' : 'unknown');
    root.querySelector('[data-diag-layout]')!.textContent = `${innerWidth} × ${innerHeight} CSS px · ${matchMedia('(orientation: landscape)').matches ? 'landscape' : 'portrait'}`;
    root.querySelector('[data-diag-status]')!.textContent = t(status);
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-diag-action]')) {
      const action = button.dataset.diagAction;
      button.disabled = busy && action !== 'return' || action === 'download' && !hasReport || action === 'persist' && typeof navigator.storage?.persist !== 'function';
    }
    const output = root.querySelector<HTMLElement>('[data-diag-report]')!;
    output.hidden = !hasReport;
    if (hasReport) output.textContent = JSON.stringify(report(), null, 2);
  }
  function setLanguage(next: Language) {
    language = next; root.lang = language;
    root.querySelectorAll<HTMLElement>('[data-diag-i18n]').forEach(element => { element.textContent = t(element.dataset.diagI18n as Word); });
    root.querySelector<HTMLSelectElement>('[data-diag-language]')!.value = language;
    refresh();
  }
  async function perform(name: string, task: () => Promise<unknown>) {
    if (busy) return;
    busy = true; status = 'running'; refresh();
    const startedAt = new Date().toISOString();
    try {
      const result = await task();
      operations.push({ operation: name, startedAt, finishedAt: new Date().toISOString(), result });
      status = result && typeof result === 'object' && 'status' in result && result.status === 'pending_browser_decision' ? 'pending' : 'complete';
    } catch (problem) {
      operations.push({ operation: name, startedAt, finishedAt: new Date().toISOString(), result: { status: 'blocked_or_failed',
        errorName: problem instanceof Error && /^[A-Za-z]+Error$/.test(problem.name) ? problem.name : 'OperationError' } });
      status = 'failed';
    } finally {
      if (operations.length > 12) operations.splice(0, operations.length - 12);
      hasReport = true; busy = false; refresh();
    }
  }
  function click(event: Event) {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-diag-action]');
    if (!button || !root.contains(button) || button.disabled) return;
    switch (button.dataset.diagAction) {
      case 'return': options.onClose?.(); break;
      case 'run': void perform('owned-capabilities-and-storage-policy', async () => ({ capabilities: await runOwnedCapabilityChecks(), storagePolicy: await readStoragePolicy() })); break;
      case 'write': void perform('write-owned-probe', writeSavedProbe); break;
      case 'read': void perform('read-owned-probe', readSavedProbe); break;
      case 'remove': void perform('remove-owned-probe', removeSavedProbe); break;
      case 'persist': void perform('explicit-persistent-storage-request', requestPersistence); break;
      case 'download': {
        const url = URL.createObjectURL(new Blob([JSON.stringify(report(), null, 2) + '\n'], { type: 'application/json' }));
        const link = document.createElement('a'); link.href = url; link.download = 'wut-pwa-diagnostic.json'; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1_000); break;
      }
    }
  }
  const languageControl = root.querySelector<HTMLSelectElement>('[data-diag-language]')!;
  const changeLanguage = () => setLanguage(languageControl.value === 'en' ? 'en' : 'th');
  const observed = (event: Event) => {
    lifecycle.push({ event: event.type, observedAt: new Date().toISOString(), visibility: document.visibilityState,
      ...(event instanceof PageTransitionEvent ? { restoredFromPageCache: event.persisted } : {}) });
    if (lifecycle.length > 20) lifecycle.shift();
    refresh();
  };
  root.addEventListener('click', click); languageControl.addEventListener('change', changeLanguage);
  window.addEventListener('resize', refresh); window.visualViewport?.addEventListener('resize', refresh);
  window.addEventListener('pageshow', observed); window.addEventListener('pagehide', observed); document.addEventListener('visibilitychange', observed);
  const stopContext = observeInstallContext(refresh);
  setLanguage(language);
  return { setLanguage, dispose() {
    disposed = true; stopContext(); root.removeEventListener('click', click); languageControl.removeEventListener('change', changeLanguage);
    window.removeEventListener('resize', refresh); window.visualViewport?.removeEventListener('resize', refresh);
    window.removeEventListener('pageshow', observed); window.removeEventListener('pagehide', observed); document.removeEventListener('visibilitychange', observed);
  } };
}
