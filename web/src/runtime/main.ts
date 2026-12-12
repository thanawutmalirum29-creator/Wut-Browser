import './style.css';
import { OwnedOrbitSession, isOrbitSave } from './session';
import type { OrbitFrame, OrbitSave } from './session';
import { createOwnedRenderer } from './renderer';
import type { OwnedRenderer, RendererKind } from './renderer';
import { OwnedLocalSaves, type LocalSaveTarget } from './local-saves';
import { createOwnedPresentationPolicy, readOwnedDeviceHints, type PresentationMode, type PresentationSnapshot } from './adaptive';

const th = new URLSearchParams(location.search).get('lang') === 'th';
const copy = (en: string, thai: string) => th ? thai : en;
document.documentElement.lang = th ? 'th' : 'en';
const root = document.querySelector<HTMLDivElement>('#runtime-app')!;
root.innerHTML = `<div class="top"><div><div class="eyebrow">Wut · Local runtime preview</div><h1>${copy('A little game, on your device','เกมเล็ก ๆ บนอุปกรณ์ของคุณ')}</h1></div><a class="action" href="../">${copy('Back to launcher','กลับ Launcher')}</a></div>
<p class="intro">${copy('Orbit Catch is an owned sample: tap the moving orb. Each live instance uses a separate Worker and WebAssembly instance. Switch views without restarting it.','Orbit Catch เป็นเกมตัวอย่างของ Wut: แตะลูกบอลที่เคลื่อนไหว แต่ละเกมใช้ Worker และ WebAssembly แยกกัน สลับมุมมองโดยไม่เริ่มเกมใหม่')}</p>
<div class="toolbar"><button id="add-game" class="primary">${copy('Open Orbit Catch','เปิด Orbit Catch')}</button><label>${copy('View','มุมมอง')} <select id="layout"><option value="1">1</option><option value="2">2</option><option value="4">4</option></select></label><label>${copy('Presentation','การแสดงผล')} <select id="performance"><option value="auto">${copy('Auto / Adaptive','อัตโนมัติ / Adaptive')}</option><option value="battery">Battery · 15</option><option value="balanced">Balanced · 30</option><option value="performance">Performance · 60</option></select></label><button id="fullscreen">${copy('Full screen','เต็มจอ')}</button><button id="fullscreen-options">${copy('Full-screen options','ตัวเลือกเต็มจอ')}</button><button id="open-local-saves">${copy('Open saved game','เปิดเกมที่บันทึก')}</button><button id="import-save">${copy('Import save as new game','นำเข้าเซฟเป็นเกมใหม่')}</button><label><input id="sound" type="checkbox">${copy('Sound','เสียง')}</label></div>
<p id="runtime-budget-status" class="budget metrics"></p>
<div class="notice">${copy('This prototype runs only Wut’s included sample. It does not run APKs, Roblox, Wolvesville or arbitrary downloaded code. Local game instances do not create separate cookie stores for external websites. The browser or OS may pause or discard the page in the background. Save locally or export before closing. Browser storage can be cleared; keep an external backup.','ต้นแบบนี้รันเฉพาะเกมตัวอย่างของ Wut ยังไม่รัน APK, Roblox, Wolvesville หรือโค้ดที่ดาวน์โหลดมาเอง การแยกเกมภายในไม่ใช่การแยก Cookies ของเว็บภายนอก เบราว์เซอร์หรือระบบอาจพักหรือปิดหน้าเบื้องหลัง ควรบันทึกในเครื่องหรือส่งออกเซฟก่อนปิด เบราว์เซอร์อาจล้างที่เก็บข้อมูล ควรเก็บไฟล์สำรองภายนอกด้วย')}</div>
<p id="global-status" class="status" role="status"></p><div class="strip" role="tablist" aria-label="${copy('Live games','เกมที่เปิดอยู่')}"></div><main class="grid"><p class="empty">${copy('Open the included game to start. No game server is used.','เปิดเกมตัวอย่างเพื่อเริ่ม โดยไม่ใช้เซิร์ฟเวอร์เกม')}</p></main>
<button class="exit-fullscreen">${copy('Exit full screen','ออกจากเต็มจอ')}</button><input id="save-file" type="file" accept="application/json,.json" hidden>
<dialog id="local-saves-dialog"><h2>${copy('Saved Orbit games','เกม Orbit ที่บันทึก')}</h2><p>${copy('Open a paused copy. The saved source and other live games stay unchanged. Manage these files in Launcher → Local files.','เปิดเป็นสำเนาที่พักไว้ ไฟล์ต้นทางและเกมอื่นยังคงเดิม จัดการไฟล์ได้ที่ Launcher → ไฟล์ในเครื่อง')}</p><p id="local-saves-status" role="status"></p><div id="local-saves-list" class="toolbar"></div><button id="close-local-saves">${copy('Close','ปิด')}</button></dialog><dialog id="fullscreen-dialog"><h2>${copy('Choose a full-screen mode','เลือกโหมดเต็มจอ')}</h2><p>${copy('Browser permission and device support determine whether full screen is available.','ขึ้นอยู่กับการอนุญาตของเบราว์เซอร์และการรองรับของอุปกรณ์')}</p><label><input id="remember-fullscreen" type="checkbox">${copy('Remember this choice','จำตัวเลือกนี้')}</label><div class="toolbar"><button data-mode="plain">${copy('Full screen','เต็มจอ')}</button><button data-mode="tabs">${copy('Full screen with tabs','เต็มจอพร้อมแท็บ')}</button><button id="cancel-fullscreen">${copy('Cancel','ยกเลิก')}</button></div></dialog>`;
const grid = root.querySelector<HTMLElement>('.grid')!, strip = root.querySelector<HTMLElement>('.strip')!;
const embedded = new URLSearchParams(location.search).get('embedded') === '1' && window.parent !== window;
if (embedded) {
  root.querySelector<HTMLAnchorElement>('.top a.action')!.addEventListener('click', event => {
    event.preventDefault();
    window.parent.postMessage({ schema: 1, type: 'wut-owned-runtime-return' }, location.origin);
  });
}
async function requestOwnedExport(save: OrbitSave): Promise<void> {
  if (!isOrbitSave(save)) throw new Error('invalid-owned-save');
  if (!embedded) {
    const href = URL.createObjectURL(new Blob([JSON.stringify(save, null, 2) + '\n'], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = href; link.download = 'wut-orbit-save.json';
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 30_000); return;
  }
  // The owned top-level app prepares the download. Some engines treat an iframe
  // Blob download as a frame navigation; this preserves the existing frame CSP.
  await new Promise<void>((resolve, reject) => {
    const requestId = crypto.randomUUID();
    const finish = (error?: Error) => { clearTimeout(timer); window.removeEventListener('message', receive); error ? reject(error) : resolve(); };
    const receive = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== window.parent || event.data?.schema !== 1 ||
          event.data.type !== 'wut-owned-runtime-export-result' || event.data.requestId !== requestId) return;
      finish(event.data.prepared === true ? undefined : new Error('owned-export-not-prepared'));
    };
    const timer = setTimeout(() => finish(new Error('owned-export-response-timeout')), 5_000);
    window.addEventListener('message', receive);
    window.parent.postMessage({ schema: 1, type: 'wut-owned-runtime-export', requestId, save }, location.origin);
  });
}
const globalStatus = root.querySelector<HTMLElement>('#global-status')!;
const layout = root.querySelector<HTMLSelectElement>('#layout')!, performanceSelect = root.querySelector<HTMLSelectElement>('#performance')!;
const budgetStatus = root.querySelector<HTMLElement>('#runtime-budget-status')!;
const presentation = createOwnedPresentationPolicy(readOwnedDeviceHints());
let lastBudgetPaint = -Infinity, lastBudgetTarget: number | null = null;
function renderBudget(state: Readonly<PresentationSnapshot>, now: number, force = false) {
  if (!force && state.target === lastBudgetTarget && now - lastBudgetPaint < 1000) return;
  lastBudgetPaint = now; lastBudgetTarget = state.target;
  const measured = (value: number | null) => value === null ? copy('not measured','ยังไม่ได้วัด') : `${value.toFixed(1)} ms`;
  budgetStatus.textContent = `${copy('Owned sample drawing target','เป้าหมายการวาดเกมตัวอย่าง')}: ${state.target}/s · ${copy('Live instances','เกมที่เปิดอยู่')}: ${state.liveInstances} · ${copy('rAF gap p90','ช่วงห่าง rAF p90')}: ${measured(state.measured.rafGapP90Ms)} · ${copy('Drawing calls p90','เวลาคำสั่งวาด p90')}: ${measured(state.measured.drawDurationP90Ms)}. ${copy('Timing measures this page’s callbacks and synchronous drawing calls, not GPU time or game FPS.','เวลาที่วัดเป็น callback และคำสั่งวาดแบบ synchronous ของหน้านี้ ไม่ใช่เวลา GPU หรือ FPS เกม')}`;
  budgetStatus.dataset.mode = state.mode; budgetStatus.dataset.target = String(state.target);
  budgetStatus.dataset.instances = String(state.liveInstances); budgetStatus.dataset.reason = state.reason;
}
const fileInput = root.querySelector<HTMLInputElement>('#save-file')!;
type Game = { id: string; number: number; session: OwnedOrbitSession; element: HTMLElement; tab: HTMLButtonElement; canvas: HTMLCanvasElement; surface: HTMLElement; cursor: HTMLElement; resize: ResizeObserver; renderer: OwnedRenderer | null; frame: OrbitFrame | null; status: HTMLElement; score: HTMLElement; pointer: { x: number; y: number }; running: boolean; renderProblem: string | null; dirty: boolean; localTarget: LocalSaveTarget | null };
const games: Game[] = [];
const localSaves = new OwnedLocalSaves();
let selected: string | null = null, nextNumber = 1;
let audio: AudioContext | null = null, gamepadPressed = false;
const escapeError = (error: unknown) => error instanceof Error ? error.message : 'operation-failed';
const announce = (en: string, thai: string) => { globalStatus.textContent = copy(en, thai); };
const paintView = () => {
  const count = Number(layout.value), current = Math.max(0, games.findIndex(game => game.id === selected));
  const shown = new Set(games.slice(current, current + count).map(game => game.id));
  if (shown.size < Math.min(count, games.length)) for (const game of games) { shown.add(game.id); if (shown.size >= count) break; }
  const columns = Math.min(count === 1 ? 1 : 2, Math.max(1, shown.size));
  grid.style.setProperty('--columns', String(columns)); grid.style.setProperty('--rows', String(Math.max(1, Math.ceil(shown.size / columns))));
  for (const game of games) { game.dirty = true; game.element.hidden = !shown.has(game.id); game.tab.setAttribute('aria-selected', String(game.id === selected)); }
  grid.querySelector('.empty')?.toggleAttribute('hidden', games.length > 0);
  renderBudget(presentation.choose(performanceSelect.value as PresentationMode, games.length), performance.now(), true);
};
function renderPointer(game: Game) {
  game.cursor.style.left = `${game.pointer.x * 100}%`; game.cursor.style.top = `${game.pointer.y * 100}%`;
}
function render(game: Game) {
  if (!game.frame) return;
  game.score.textContent = `${copy('Caught','จับได้')} ${game.frame.score} · ${copy('Missed','พลาด')} ${game.frame.misses}`;
  game.dirty = true;
  game.status.textContent = game.renderProblem ? `${copy('Renderer unavailable; live game retained','Renderer ไม่พร้อม แต่ยังเก็บเกมเดิม')}: ${game.renderProblem}`
    : `${game.renderer?.kind ?? '—'} · WASM ${game.frame.wasmLinearMemoryBytes.toLocaleString()} ${copy('bytes of linear memory; not total RAM','ไบต์ของ linear memory ไม่ใช่ RAM ทั้งหมด')}`;
}
function replaceRenderer(game: Game, kind: RendererKind) {
  const next = document.createElement('canvas'); next.width = 512; next.height = 512; next.tabIndex = 0;
  next.setAttribute('aria-label', copy(`Orbit Catch ${game.number}; tap orb or use arrow keys and Space`, `Orbit Catch ${game.number}; แตะลูกบอลหรือใช้ปุ่มลูกศรและ Space`));
  let renderer: OwnedRenderer;
  try { renderer = createOwnedRenderer(next, kind, () => { game.renderProblem = 'context-lost'; render(game); }); }
  catch (error) { announce(`Renderer unavailable: ${escapeError(error)}. The current renderer and game remain.`, `Renderer ไม่พร้อม: ${escapeError(error)} ยังคง Renderer และเกมเดิม`); return false; }
  game.renderer?.dispose(); game.canvas.replaceWith(next); game.canvas = next; game.renderer = renderer; game.renderProblem = null;
  const hit = async (x: number, y: number) => {
    try {
      game.frame = await game.session.pointer(x, y); render(game);
      if (game.frame.hit && audio?.state === 'running') {
        const oscillator = audio.createOscillator(), gain = audio.createGain(); oscillator.connect(gain); gain.connect(audio.destination);
        oscillator.frequency.value = 660; gain.gain.setValueAtTime(0.05, audio.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.07);
        oscillator.start(); oscillator.stop(audio.currentTime + 0.08); oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      }
    } catch (error) { game.status.textContent = escapeError(error); }
  };
  next.addEventListener('pointerdown', event => { const rect = next.getBoundingClientRect(); const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)), y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)); game.pointer = { x, y }; renderPointer(game); void hit(x, y); });
  next.addEventListener('keydown', event => {
    const direction: Record<string, [number, number]> = { ArrowLeft: [-0.03, 0], ArrowRight: [0.03, 0], ArrowUp: [0, -0.03], ArrowDown: [0, 0.03] };
    if (direction[event.key]) { event.preventDefault(); const [dx, dy] = direction[event.key]!; game.pointer = { x: Math.max(0, Math.min(1, game.pointer.x + dx)), y: Math.max(0, Math.min(1, game.pointer.y + dy)) }; renderPointer(game); }
    else if (event.code === 'Space' || event.code === 'Enter') { event.preventDefault(); void hit(game.pointer.x, game.pointer.y); }
  });
  renderPointer(game); render(game); return true;
}
async function addGame(save?: OrbitSave) {
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const recommendation = typeof memory === 'number' && memory <= 4 ? 2 : 4;
  if (games.length >= recommendation && !confirm(copy(`This device hint recommends up to ${recommendation} sample instances. More may use additional resources. Open another?`, `ข้อมูลอุปกรณ์แนะนำเกมตัวอย่างไม่เกิน ${recommendation} หน้าต่าง เปิดเพิ่มอาจใช้ทรัพยากรมากขึ้น ต้องการเปิดต่อหรือไม่?`))) return;
  const number = nextNumber++;
  let session: OwnedOrbitSession;
  try { session = new OwnedOrbitSession(save); } catch (error) { announce(escapeError(error), escapeError(error)); return; }
  const element = document.createElement('article'); element.className = 'game'; element.dataset.instance = session.id;
  element.innerHTML = `<header><div><h2>Orbit Catch ${number}</h2><small>${copy('Separate local instance','อินสแตนซ์ภายในแยกกัน')}</small></div><button class="close-game" aria-label="${copy('Close game','ปิดเกม')} ${number}">×</button></header><div class="game-board"><div class="game-surface"><canvas></canvas><span class="pointer-cursor" aria-hidden="true"></span></div></div><footer><strong class="score metrics">—</strong><p class="status"></p><div class="game-tools"><button class="pause-game">${copy('Pause','พัก')}</button><button class="save-local-game">${copy('Save locally','บันทึกในเครื่อง')}</button><button class="save-game">${copy('Export save','ส่งออกเซฟ')}</button><label>${copy('Renderer','Renderer')} <select class="renderer"><option value="canvas2d">Canvas 2D</option><option value="webgl">WebGL</option><option value="webgl2">WebGL 2</option></select></label></div></footer>`;
  const tab = document.createElement('button'); tab.textContent = `Orbit ${number}`; tab.setAttribute('role', 'tab'); tab.dataset.instance = session.id;
  const surface = element.querySelector<HTMLElement>('.game-surface')!;
  const resize = new ResizeObserver(entries => {
    const box = entries[0]?.contentRect; if (!box || box.width <= 0 || box.height <= 0) return;
    const side = Math.floor(Math.min(box.width, box.height)); surface.style.width = `${side}px`; surface.style.height = `${side}px`; game.dirty = true;
  });
  const game: Game = { id: session.id, number, session, element, tab, canvas: element.querySelector('canvas')!, surface, cursor: element.querySelector('.pointer-cursor')!, resize, renderer: null, frame: null, status: element.querySelector('.status')!, score: element.querySelector('.score')!, pointer: { x: 0.5, y: 0.5 }, running: save === undefined, renderProblem: null, dirty: true, localTarget: null };
  games.push(game); grid.append(element); strip.append(tab); selected = game.id; paintView();
  resize.observe(element.querySelector('.game-board')!);
  game.status.textContent = copy('Verifying owned module…','กำลังตรวจไฟล์โมดูลของ Wut…');
  if (save) element.querySelector<HTMLButtonElement>('.pause-game')!.textContent = copy('Resume','เล่นต่อ');
  tab.onclick = () => { selected = game.id; paintView(); render(game); };
  element.querySelector<HTMLButtonElement>('.pause-game')!.onclick = event => { game.running = !game.running; (event.currentTarget as HTMLButtonElement).textContent = game.running ? copy('Pause','พัก') : copy('Resume','เล่นต่อ'); };
  element.querySelector<HTMLButtonElement>('.close-game')!.onclick = () => {
    if (!confirm(copy('Close this live instance? Export a save first if you need it. Saved files and other games are not deleted.', 'ปิดเกมที่กำลังเปิดนี้หรือไม่? ส่งออกเซฟก่อนหากต้องการเก็บไว้ ไฟล์ที่บันทึกและเกมอื่นจะไม่ถูกลบ'))) return;
    game.session.close(); game.resize.disconnect(); game.renderer?.dispose(); game.element.remove(); game.tab.remove(); games.splice(games.indexOf(game), 1); if (selected === game.id) selected = games[0]?.id ?? null; paintView();
  };
  element.querySelector<HTMLSelectElement>('.renderer')!.onchange = event => { const select = event.currentTarget as HTMLSelectElement; if (!replaceRenderer(game, select.value as RendererKind)) select.value = game.renderer?.kind ?? 'canvas2d'; };
  element.querySelector<HTMLButtonElement>('.save-local-game')!.onclick = async event => {
    const button = event.currentTarget as HTMLButtonElement;
    if (button.disabled) return;
    button.disabled = true;
    try {
      const snapshot = await session.snapshot();
      // Preserve an allocated target on a failed write, so retry never overwrites another folder.
      game.localTarget ??= await localSaves.create(`Orbit Catch ${number}`);
      game.localTarget = await localSaves.save(game.localTarget, snapshot);
      announce('Saved in Wut Local files. Browser storage can still be cleared; export a separate backup.', 'บันทึกในไฟล์ของ Wut แล้ว เบราว์เซอร์ยังอาจล้างข้อมูลได้ ควรส่งออกไฟล์สำรองแยกไว้');
    } catch (error) {
      announce(`Local save failed: ${escapeError(error)}. Existing files remain.`, `บันทึกในเครื่องไม่สำเร็จ: ${escapeError(error)} ยังคงไฟล์เดิม`);
    } finally { button.disabled = false; }
  };
  element.querySelector<HTMLButtonElement>('.save-game')!.onclick = async event => {
    const button = event.currentTarget as HTMLButtonElement;
    if (button.disabled) return;
    button.disabled = true;
    try {
      await requestOwnedExport(await session.snapshot());
      announce('Save prepared for download. The browser determines where it is stored.', 'เตรียมเซฟให้ดาวน์โหลดแล้ว เบราว์เซอร์เป็นผู้กำหนดตำแหน่งบันทึก');
    } catch (error) { game.status.textContent = escapeError(error); }
    finally { button.disabled = false; }
  };
  try { game.frame = await session.ready; replaceRenderer(game, 'canvas2d'); render(game); }
  catch (error) { game.status.textContent = `${copy('Could not start','เปิดไม่ได้')}: ${escapeError(error)}`; game.status.classList.add('error'); game.running = false; }
}
const localDialog = root.querySelector<HTMLDialogElement>('#local-saves-dialog')!;
const localList = root.querySelector<HTMLElement>('#local-saves-list')!;
const localStatus = root.querySelector<HTMLElement>('#local-saves-status')!;
let localListGeneration = 0;
const currentLocalDialog = (generation: number) => generation === localListGeneration && localDialog.open;
const invalidateLocalDialog = () => { localListGeneration++; };
localDialog.addEventListener('cancel', invalidateLocalDialog);
localDialog.addEventListener('close', () => { if (!localDialog.open) invalidateLocalDialog(); });
root.querySelector<HTMLButtonElement>('#close-local-saves')!.onclick = () => { invalidateLocalDialog(); localDialog.close(); };
root.querySelector<HTMLButtonElement>('#open-local-saves')!.onclick = async () => {
  const generation = ++localListGeneration;
  localList.replaceChildren(); localStatus.textContent = copy('Reading owned saves…', 'กำลังอ่านเซฟของ Wut…');
  localDialog.showModal();
  try {
    const entries = await localSaves.list();
    if (!currentLocalDialog(generation)) return;
    localStatus.textContent = entries.length ? copy('Choose a saved copy to open.', 'เลือกเซฟเพื่อเปิดเป็นสำเนา') : copy('No saved Orbit games yet.', 'ยังไม่มีเซฟเกม Orbit');
    for (const entry of entries) {
      const button = document.createElement('button');
      button.textContent = `${entry.title} · ${new Intl.DateTimeFormat(th ? 'th' : 'en', { dateStyle: 'short', timeStyle: 'short' }).format(entry.updatedAt)}`;
      button.dataset.savedGame = entry.namespace.gameId;
      button.onclick = async () => {
        if (!currentLocalDialog(generation)) return;
        const controls = [...localList.querySelectorAll<HTMLButtonElement>('button')];
        controls.forEach(control => { control.disabled = true; });
        try {
          const save = await localSaves.read(entry);
          if (!currentLocalDialog(generation)) return;
          localDialog.close(); await addGame(save);
        } catch (error) {
          if (currentLocalDialog(generation)) localStatus.textContent = `${copy('Save not opened', 'ไม่เปิดเซฟ')}: ${escapeError(error)}`;
        } finally {
          if (currentLocalDialog(generation)) controls.forEach(control => { control.disabled = false; });
        }
      };
      localList.append(button);
    }
  } catch (error) { if (currentLocalDialog(generation)) localStatus.textContent = `${copy('Local files unavailable', 'ไฟล์ในเครื่องไม่พร้อม')}: ${escapeError(error)}`; }
};
root.querySelector<HTMLButtonElement>('#add-game')!.onclick = () => { void addGame(); };
layout.onchange = paintView;
performanceSelect.onchange = () => renderBudget(presentation.choose(performanceSelect.value as PresentationMode, games.length), performance.now(), true);
root.querySelector<HTMLButtonElement>('#import-save')!.onclick = () => fileInput.click();
fileInput.onchange = async () => {
  const file = fileInput.files?.[0]; fileInput.value = ''; if (!file) return;
  if (file.size > 16_384) { announce('Save exceeds the 16 KiB sample format limit.', 'เซฟใหญ่เกินขีดจำกัด 16 KiB ของเกมตัวอย่าง'); return; }
  try { const value: unknown = JSON.parse(await file.text()); if (!isOrbitSave(value)) throw new Error('invalid-or-future-save'); await addGame(value); }
  catch (error) { announce(`Save rejected: ${escapeError(error)}. Existing games remain.`, `ไม่รับเซฟ: ${escapeError(error)} เกมเดิมยังอยู่`); }
};
root.querySelector<HTMLInputElement>('#sound')!.onchange = async event => {
  const checkbox = event.currentTarget as HTMLInputElement;
  const enabled = checkbox.checked;
  try {
    if (enabled) { audio ??= new AudioContext(); await audio.resume(); if (audio.state !== 'running') throw new Error('audio-not-running'); }
    else await audio?.suspend();
  } catch { checkbox.checked = false; announce('Audio is unavailable or blocked by this browser.', 'เบราว์เซอร์ไม่รองรับหรือไม่อนุญาตเสียงขณะนี้'); }
};
const fullscreenDialog = root.querySelector<HTMLDialogElement>('#fullscreen-dialog')!;
const fullscreenKey = 'wut-runtime-fullscreen-v1';
let requestedMode: 'plain' | 'tabs' = 'tabs';
function enterFullscreen(mode: 'plain' | 'tabs') {
  requestedMode = mode; fullscreenDialog.close();
  if (!document.documentElement.requestFullscreen) { announce('This browser does not expose document full screen. The current view remains.', 'เบราว์เซอร์นี้ไม่มี API เต็มจอของเอกสาร ยังคงมุมมองเดิม'); return; }
  if (document.fullscreenElement === document.documentElement) { syncFullscreen(); return; }
  void document.documentElement.requestFullscreen().catch(() => announce('Full screen was not granted by this browser.', 'เบราว์เซอร์ไม่อนุญาตให้เข้าเต็มจอ'));
}
root.querySelector<HTMLButtonElement>('#fullscreen')!.onclick = () => {
  let remembered: unknown = null; try { remembered = localStorage.getItem(fullscreenKey); } catch { /* preference unavailable */ }
  if (remembered === 'plain' || remembered === 'tabs') enterFullscreen(remembered); else fullscreenDialog.showModal();
};
fullscreenDialog.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(button => button.onclick = () => {
  const mode = button.dataset.mode as 'plain' | 'tabs';
  try { if (root.querySelector<HTMLInputElement>('#remember-fullscreen')!.checked) localStorage.setItem(fullscreenKey, mode); else localStorage.removeItem(fullscreenKey); } catch { announce('The full-screen preference could not be saved.', 'บันทึกตัวเลือกเต็มจอไม่ได้'); }
  enterFullscreen(mode);
});
root.querySelector<HTMLButtonElement>('#fullscreen-options')!.onclick = () => fullscreenDialog.showModal();
root.querySelector<HTMLButtonElement>('#cancel-fullscreen')!.onclick = () => fullscreenDialog.close();
root.querySelector<HTMLButtonElement>('.exit-fullscreen')!.onclick = () => { if (document.fullscreenElement) void document.exitFullscreen(); };
function syncFullscreen() { document.body.classList.toggle('fullscreen-plain', !!document.fullscreenElement && requestedMode === 'plain'); document.body.classList.toggle('fullscreen-tabs', !!document.fullscreenElement && requestedMode === 'tabs'); paintView(); }
document.addEventListener('fullscreenchange', syncFullscreen);
let lastTick = performance.now(), lastRender = 0, lastNativeFrame: number | null = null;
function frame(now: number) {
  requestAnimationFrame(frame);
  // Sample native callbacks before applying our paint cadence. A throttled paint
  // interval is not a measurement of the browser's animation-frame interval.
  const rafGap = lastNativeFrame === null ? null : now - lastNativeFrame;
  lastNativeFrame = now;
  if (document.hidden || !games.length) return;
  const observe = (drawDuration: number | null) => {
    if (rafGap === null && drawDuration === null) return;
    renderBudget(presentation.observe({ nowMs: now, rafGapMs: rafGap, drawDurationMs: drawDuration, visible: true }), now);
  };
  if (now - lastRender < 1000 / presentation.getTarget()) { observe(null); return; }
  const seconds = Math.min(0.1, Math.max(0, (now - lastTick) / 1000)); lastTick = now; lastRender = now;
  let drawDuration: number | null = null;
  for (const game of games) {
    if (game.dirty && game.frame && game.renderer && !game.element.hidden && !game.renderProblem) {
      const started = performance.now();
      try { game.renderer.draw(game.frame); } catch (error) { game.renderProblem = escapeError(error); game.status.textContent = game.renderProblem; }
      // This is synchronous submission time only. Worker turnaround and GPU
      // execution are not observable through this timer and are not claimed.
      drawDuration = (drawDuration ?? 0) + performance.now() - started;
      game.dirty = false;
    }
    if (game.running && game.session.status === 'ready') void game.session.step(seconds).then(value => { game.frame = value; render(game); }).catch(error => { game.running = false; game.status.textContent = escapeError(error); });
  }
  const game = games.find(item => item.id === selected);
  if (game && game.session.status === 'ready' && document.activeElement === game.canvas && typeof navigator.getGamepads === 'function') {
    const pad = navigator.getGamepads().find(item => item?.connected);
    if (pad) {
      game.pointer.x = Math.max(0, Math.min(1, game.pointer.x + (Math.abs(pad.axes[0] ?? 0) > 0.15 ? pad.axes[0]! * seconds : 0)));
      game.pointer.y = Math.max(0, Math.min(1, game.pointer.y + (Math.abs(pad.axes[1] ?? 0) > 0.15 ? pad.axes[1]! * seconds : 0)));
      renderPointer(game);
      const pressed = pad.buttons[0]?.pressed === true;
      if (pressed && !gamepadPressed) void game.session.pointer(game.pointer.x, game.pointer.y).then(value => { game.frame = value; render(game); }).catch(error => { game.status.textContent = escapeError(error); });
      gamepadPressed = pressed;
    } else gamepadPressed = false;
  }
  observe(drawDuration);
}
document.addEventListener('visibilitychange', () => {
  lastTick = performance.now(); lastNativeFrame = null;
  const state = document.hidden
    ? presentation.observe({ nowMs: lastTick, rafGapMs: null, drawDurationMs: null, visible: false })
    : presentation.reset('page-visible');
  renderBudget(state, lastTick, true);
  if (document.hidden) announce('The page is in the background; browser/OS lifecycle rules apply.', 'หน้าอยู่เบื้องหลังและอยู่ภายใต้ข้อจำกัดของเบราว์เซอร์/ระบบ');
});
renderBudget(presentation.getState(), performance.now(), true);
requestAnimationFrame(frame);
announce('Presentation targets apply only to this included sample. They are not measured game FPS or external-game controls.', 'ค่า Presentation ใช้กับเกมตัวอย่างนี้เท่านั้น ไม่ใช่ FPS ที่วัดได้หรือการควบคุมเกมภายนอก');
