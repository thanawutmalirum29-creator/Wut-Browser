import './style.css';
import { bindQuality, parseQuality, presetOptions, presets, qualityFields, resolveQuality, type LocalQuality } from '../local-performance';
import { OwnedOrbitSession, isOrbitSave } from './session';
import type { OrbitFrame, OrbitSave } from './session';
import { createOwnedRenderer } from './renderer';
import type { OwnedRenderer, RendererKind } from './renderer';
import { OwnedLocalSaves, type LocalSaveTarget } from './local-saves';
import { createOwnedPresentationPolicy, readOwnedDeviceHints, type PresentationSnapshot } from './adaptive';

const th = new URLSearchParams(location.search).get('lang') === 'th';
const copy = (en: string, thai: string) => th ? thai : en;
document.documentElement.lang = th ? 'th' : 'en';
const root = document.querySelector<HTMLDivElement>('#runtime-app')!;
const icon = (path: string) => `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${path}"/></svg>`;
const action = (name: string, path: string, label: string, extra = '') =>
  `<button ${name} title="${label}" aria-label="${label}" ${extra}>${icon(path)}<span>${label}</span></button>`;
const closeIcon = 'M6 6l12 12M18 6 6 18';
const back = copy('Back to launcher', 'กลับหน้าเริ่มต้น');
const info = copy('How to play and game details', 'วิธีเล่นและข้อมูลเกม');
const sound = copy('Sound', 'เสียง');
const quality = copy('Presentation', 'การแสดงผล');
const exit = copy('Exit full screen','ออกจากเต็มจอ');

root.innerHTML = `
  <div class="controls">
    <header class="top">
      <a class="action" href="../" title="${back}" aria-label="${back}">${icon('M20 12H4m7-7-7 7 7 7')}</a>
      <div class="title">Orbit Catch</div>
      <div class="command-slot"></div>
      <div class="view-tools">
        <label class="layout" title="${copy('View','มุมมอง')}">${icon('M3 3h18v18H3ZM12 3v18M3 12h18')}
          <select id="layout" aria-label="${copy('View','มุมมอง')}"><option value="1">1</option><option value="2">2</option><option value="4">4</option></select>
        </label>
        ${action('id="fullscreen"', 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', copy('Full screen','เต็มจอ'))}
        ${action('id="fullscreen-options"', 'M3 7h8m4 0h6M3 17h5m4 0h9M15 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M12 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0', copy('Full-screen options','ตัวเลือกเต็มจอ'), 'aria-haspopup="dialog"')}
      </div>
    </header>
    <div class="deck">
      <div class="strip" role="tablist" aria-label="${copy('Live games','เกมที่เปิดอยู่')}"></div>
      <label class="sound" title="${sound}">
        <input id="sound" type="checkbox" aria-label="${sound}">
        ${icon('M3 9h4l5-4v14l-5-4H3Z M16 9q3 3 0 6 M19 6q6 6 0 12')}
      </label>
      <label class="quality" title="${quality}">
        ${icon('M3 18a10 10 0 1 1 18 0M12 15l5-6M4 18h16')}
        <select id="performance" aria-label="${quality}">
          ${presetOptions(copy)}
        </select>
      </label>
      <button id="about-game" aria-label="${info}" title="${info}" aria-haspopup="dialog">
        <span id="runtime-budget-status" class="budget metrics"><span class="sr-only"></span></span>
        ${icon('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6M12 7h.01')}
      </button>
    </div>
    ${action('class="exit-fullscreen"', 'M3 9h6V3M21 9h-6V3M3 15h6v6M21 15h-6v6', exit)}
  </div>
  <main class="grid">
    <section class="empty">
      <div class="intro">
        <div class="orbit-art" aria-hidden="true"><i></i></div>
        <div class="eyebrow">WUT · ${copy('Local game', 'เกมในเครื่อง')}</div>
        <h1>Orbit Catch</h1>
        <p>${copy('Tap the moving orb. On a keyboard, aim with the arrows and press Space.', 'แตะลูกบอลที่กำลังเคลื่อนที่ หรือใช้ปุ่มลูกศรเล็งแล้วกด Space')}</p>
        <div class="commands">
          ${action('id="add-game" class="primary"', 'M12 5v14M5 12h14', copy('Open Orbit Catch','เปิด Orbit Catch'))}
          ${action('id="open-local-saves"', 'M3 7V5h7l2 2h9v3M3 7v12h16l3-9H6l-3 9', copy('Open saved game','เปิดเกมที่บันทึก'), 'aria-haspopup="dialog"')}
          ${action('id="import-save"', 'M12 15V3m-5 5 5-5 5 5M4 14v6h16v-6', copy('Import save','นำเข้าเซฟ'))}
        </div>
      </div>
    </section>
  </main>
  <p id="global-status" class="toast" role="status"></p>
  <input id="save-file" type="file" accept="application/json,.json" hidden>
  <dialog id="about-dialog" aria-labelledby="about-title">
    <h2 id="about-title">${info}</h2>
    <p>${copy('Tap the orb, or focus the board and use the arrow keys and Space. Each tab keeps its game when you switch views. Pause stops movement. You can still aim and tap.', 'แตะลูกบอล หรือเลือกสนามแล้วใช้ปุ่มลูกศรกับ Space สลับแท็บได้โดยเกมเดิมยังเปิดอยู่ ปุ่มพักหยุดการเคลื่อนที่แต่ยังเล็งและแตะได้')}</p>
    <p>${copy('Only the included Wut sample runs here. Each game has its own Worker and WebAssembly instance. External site cookies are shared. APKs and external game code are unsupported.', 'เล่นได้เฉพาะเกมตัวอย่างของ Wut แต่ละเกมใช้ Worker และ WebAssembly แยกกัน คุกกี้ของเว็บภายนอกยังใช้ร่วมกัน ไม่รองรับ APK หรือโค้ดเกมอื่น')}</p>
    <p class="notice">${copy('Save before leaving. Your browser or OS may suspend the page or clear local files. Export a separate backup.', 'บันทึกก่อนออกจากเกม เบราว์เซอร์หรือระบบอาจพักหน้าเกมหรือล้างข้อมูลในเครื่อง ควรส่งออกเซฟสำรองไว้ด้วย')}</p>
    <h3>${copy('Local performance','ประสิทธิภาพในเครื่อง')}</h3>
    <div class="quality-fields">
      <label>${copy('Apply to','ใช้กับ')}<select id="local-scope">
        <option value="all">${copy('Default','ค่าเริ่มต้น')}</option>
        <option value="tab">${copy('Selected game','เกมที่เลือก')}</option>
      </select></label>
      ${qualityFields(copy)}
      <button type="button" id="local-inherit">${copy('Use default','ใช้ค่าเริ่มต้น')}</button>
    </div>
    <p>${copy('Orbit draws at most 512 × 512. Limits apply before drawing. Hidden games keep running without drawing. GPU time, RAM and thermal status are unavailable.','Orbit วาดสูงสุด 512 × 512 พิกเซล จำกัดขนาดก่อนวาด เกมที่ซ่อนอยู่ทำงานต่อโดยหยุดวาด ไม่รองรับการอ่านเวลา GPU, RAM และความร้อน')}</p>
    <p id="budget-detail" class="metrics"></p><div id="game-detail" class="metrics"></div>
    <form method="dialog"><button>${copy('Close','ปิด')}</button></form>
  </dialog>
  <dialog id="confirm-dialog" aria-labelledby="confirm-title" aria-describedby="confirm-message">
    <h2 id="confirm-title"></h2><p id="confirm-message"></p>
    <form method="dialog"><button value="cancel" autofocus>${copy('Cancel','ยกเลิก')}</button><button value="accept"></button></form>
  </dialog>
  <dialog id="local-saves-dialog" aria-labelledby="saves-title">
    <h2 id="saves-title">${copy('Saved Orbit games','เกม Orbit ที่บันทึก')}</h2>
    <p>${copy('Open a paused copy. The saved source and other live games stay unchanged. Manage these files in Launcher → Local files.', 'เปิดเป็นสำเนาที่พักไว้ ไฟล์ต้นทางและเกมอื่นยังคงเดิม จัดการไฟล์ได้ที่หน้าเริ่มต้น → ไฟล์เกม')}</p>
    <p id="local-saves-status" role="status"></p><div id="local-saves-list"></div><button id="close-local-saves">${copy('Close','ปิด')}</button>
  </dialog>
  <dialog id="fullscreen-dialog" aria-labelledby="fullscreen-title">
    <h2 id="fullscreen-title">${copy('Choose a full-screen mode','เลือกโหมดเต็มจอ')}</h2>
    <p>${copy('Full screen depends on browser permission and device support.', 'ขึ้นอยู่กับการอนุญาตของเบราว์เซอร์และการรองรับของอุปกรณ์')}</p>
    <label><input id="remember-fullscreen" type="checkbox">${copy('Remember this choice','จำตัวเลือกนี้')}</label>
    <div class="toolbar">
      <button data-mode="plain">${copy('Full screen','เต็มจอ')}</button>
      <button data-mode="tabs" class="primary">${copy('Full screen with tabs','เต็มจอพร้อมแท็บ')}</button>
      <button id="cancel-fullscreen">${copy('Cancel','ยกเลิก')}</button>
    </div>
  </dialog>`;

const confirmation = root.querySelector<HTMLDialogElement>('#confirm-dialog')!;
function ask(title: string, message: string, accept: string, danger = false): Promise<boolean> {
  if (confirmation.open) return Promise.resolve(false);
  confirmation.querySelector('h2')!.textContent = title;
  confirmation.querySelector('p')!.textContent = message;
  const button = confirmation.querySelector<HTMLButtonElement>('[value=accept]')!;
  button.textContent = accept;
  button.className = danger ? 'danger' : 'primary';
  confirmation.returnValue = '';
  return new Promise(resolve => {
    confirmation.addEventListener('close', () => resolve(confirmation.returnValue === 'accept'), { once: true });
    confirmation.showModal();
  });
}

const commands = root.querySelector<HTMLElement>('.commands')!;
const about = root.querySelector<HTMLDialogElement>('#about-dialog')!;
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
  const value = currentQuality();
  const limit = resolveQuality(value, state.autoTarget);
  const target = limit.fps || '∞';
  document.body.classList.toggle('less-effects', limit.reduceEffects);
  if (about.open) updateDetails();
  const measured = (value: number | null) => value === null ? copy('not measured','ยังไม่ได้วัด') : `${value.toFixed(1)} ms`;
  const details = `${copy('Owned sample drawing target','เป้าหมายการวาดเกมตัวอย่าง')}: ${target}/s · ${copy('Live instances','เกมที่เปิดอยู่')}: ${state.liveInstances} · ${copy('rAF gap p90','ช่วงห่าง rAF p90')}: ${measured(state.measured.rafGapP90Ms)} · ${copy('Drawing calls p90','เวลาคำสั่งวาด p90')}: ${measured(state.measured.drawDurationP90Ms)}. ${copy('Timing measures this page’s callbacks and synchronous drawing calls, not GPU time or game FPS.','เวลาที่วัดเป็น callback และคำสั่งวาดแบบ synchronous ของหน้านี้ ไม่ใช่เวลา GPU หรือ FPS เกม')}`;
  budgetStatus.firstElementChild!.textContent = details;
  if (about.open) about.querySelector('#budget-detail')!.textContent = details;
  budgetStatus.dataset.mode = value.preset; budgetStatus.dataset.target = String(target);
  budgetStatus.dataset.instances = String(state.liveInstances); budgetStatus.dataset.reason = state.reason;
}
const fileInput = root.querySelector<HTMLInputElement>('#save-file')!;
type Game = {
  quality?: LocalQuality; nextDraw: number; draws: number; measuredSince: number; observedFps?: number;
  id: string; number: number; session: OwnedOrbitSession; element: HTMLElement; tab: HTMLButtonElement; canvas: HTMLCanvasElement; surface: HTMLElement; cursor: HTMLElement; resize: ResizeObserver; renderer: OwnedRenderer | null; frame: OrbitFrame | null; status: HTMLElement; score: HTMLElement; pointer: { x: number; y: number }; running: boolean; renderProblem: string | null; dirty: boolean; localTarget: LocalSaveTarget | null };
const games: Game[] = [];
const localSaves = new OwnedLocalSaves();
let selected: string | null = null, nextNumber = 1;
let audio: AudioContext | null = null, gamepadPressed = false;
const escapeError = (error: unknown) => error instanceof Error ? error.message : 'operation-failed';
let toastTimer: ReturnType<typeof setTimeout> | undefined;
const announce = (en: string, thai: string) => {
  clearTimeout(toastTimer);
  globalStatus.textContent = copy(en, thai);
  globalStatus.classList.add('shown');
  toastTimer = setTimeout(() => globalStatus.classList.remove('shown'), 5000);
};
const defaultsKey = 'wut.orbit.quality.v1';
let defaults = presets.auto;
try { defaults = parseQuality(JSON.parse(localStorage.getItem(defaultsKey) ?? 'null')) ?? defaults; }
catch { /* Private or unavailable storage keeps in-memory settings. */ }
const scope = about.querySelector<HTMLSelectElement>('#local-scope')!;
const inherit = about.querySelector<HTMLButtonElement>('#local-inherit')!;
function selectedGame() { return games.find(game => game.id === selected); }
function currentQuality() { return selectedGame()?.quality ?? defaults; }
const showQuality = bindQuality(about, performanceSelect, value => {
  const game = selectedGame();
  if (scope.value === 'tab' && game) game.quality = value;
  else {
    defaults = value;
    try { localStorage.setItem(defaultsKey, JSON.stringify(value)); }
    catch { announce('This preference lasts until exit.', 'ใช้ค่านี้ได้จนกว่าจะออกเท่านั้น'); }
  }
  if (value.preset === 'custom' && !about.open) about.showModal();
  applyQuality();
});
inherit.onclick = () => {
  const game = selectedGame();
  if (game) delete game.quality;
  scope.value = 'all';
  applyQuality();
};
scope.onchange = () => {
  showQuality(scope.value === 'tab' ? currentQuality() : defaults);
  inherit.hidden = !selectedGame()?.quality;
};
function applyQuality() {
  const now = performance.now();
  const game = selectedGame();
  scope.disabled = !game;
  if (!game) scope.value = 'all';
  inherit.hidden = !game?.quality;
  showQuality(scope.value === 'tab' ? currentQuality() : defaults);
  // Collect native timing even under manual settings. Only Auto fields use these observations.
  const state = presentation.choose('auto', games.length);
  for (const item of games) {
    item.dirty = true;
    item.nextDraw = 0;
    item.measuredSince = now;
    item.draws = 0;
    item.observedFps = undefined;
  }
  renderBudget(state, now, true);
}
function updateDetails() {
  about.querySelector('#game-detail')!.replaceChildren(...games.map(game => {
    const row = document.createElement('p');
    const target = resolveQuality(game.quality ?? defaults, presentation.getTarget());
    const rate = game.element.hidden ? copy('hidden','ซ่อน') : game.observedFps == null
      ? copy('measuring','กำลังวัด') : game.observedFps.toFixed(1) + copy(' draws/s',' ครั้ง/วินาที');
    const requested = `${target.size ? target.size + 'p' : copy('Native', 'ดั้งเดิม')} · ${target.fps || '∞'} FPS`;
    row.textContent = `Orbit ${game.number} · ${copy('Requested', 'ค่าที่ขอ')} ${requested} · ${copy('Buffer', 'บัฟเฟอร์')} ${game.canvas.width} × ${game.canvas.height} · ${rate} · ${game.status.textContent}`;
    return row;
  }));
}
root.querySelector<HTMLButtonElement>('#about-game')!.onclick = () => {
  about.querySelector('#budget-detail')!.textContent = budgetStatus.textContent;
  updateDetails();
  about.showModal();
};
about.addEventListener('close', () => {
  scope.value = selectedGame()?.quality ? 'tab' : 'all';
  showQuality(currentQuality());
});
strip.addEventListener('keydown', event => {
  const index = games.findIndex(game => game.tab === event.target);
  if (index < 0) return;
  const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: games.length - 1 };
  if (!Object.hasOwn(next, event.key)) return;
  event.preventDefault();
  const tab = games[(next[event.key as keyof typeof next] + games.length) % games.length].tab;
  tab.click();
  tab.focus();
});
const paintView = () => {
  const count = Number(layout.value), current = Math.max(0, games.findIndex(game => game.id === selected));
  const shown = new Set(games.slice(current, current + count).map(game => game.id));
  if (shown.size < Math.min(count, games.length)) for (const game of games) { shown.add(game.id); if (shown.size >= count) break; }
  const columns = Math.min(count === 1 ? 1 : 2, Math.max(1, shown.size));
  grid.style.setProperty('--columns', String(columns)); grid.style.setProperty('--rows', String(Math.max(1, Math.ceil(shown.size / columns))));
  grid.dataset.panes = String(shown.size);
  const slot = root.querySelector(games.length ? '.command-slot' : '.intro')!;
  if (commands.parentElement !== slot) slot.append(commands);
  for (const game of games) {
    game.dirty = true;
    game.element.hidden = !shown.has(game.id);
    const active = game.id === selected;
    game.tab.setAttribute('aria-selected', String(active));
    game.tab.tabIndex = active ? 0 : -1;
    game.element.classList.toggle('selected', active);
    if (active) game.tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  grid.querySelector('.empty')?.toggleAttribute('hidden', games.length > 0);
  scope.value = selectedGame()?.quality ? 'tab' : 'all';
  applyQuality();
};
function renderPointer(game: Game) {
  game.cursor.style.left = `${game.pointer.x * 100}%`; game.cursor.style.top = `${game.pointer.y * 100}%`;
}
function render(game: Game) {
  if (!game.frame) return;
  const score = `${copy('Caught','จับได้')} ${game.frame.score} · ${copy('Missed','พลาด')} ${game.frame.misses}`;
  if (game.score.textContent !== score) {
    game.score.textContent = score;
    game.score.title = score;
  }
  game.dirty = true;
  const status = game.renderProblem ? `${copy('Renderer unavailable; live game retained','Renderer ไม่พร้อม แต่ยังเก็บเกมเดิม')}: ${game.renderProblem}`
    : `${game.renderer?.kind ?? '—'} · WASM ${game.frame.wasmLinearMemoryBytes.toLocaleString()} ${copy('bytes of linear memory; not total RAM','ไบต์ของ linear memory ไม่ใช่ RAM ทั้งหมด')}`;
  if (game.status.textContent !== status) game.status.textContent = status;
  game.status.classList.toggle('error', !!game.renderProblem);
  game.element.removeAttribute('aria-busy');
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
    } catch (error) { announce(escapeError(error), escapeError(error)); }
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
  if (games.length >= recommendation && !await ask(copy('Open another game?', 'เปิดเกมเพิ่มไหม'),
    copy(`This device hint recommends up to ${recommendation} sample instances. More may use additional resources.`,
         `อุปกรณ์นี้แนะนำให้เปิดไม่เกิน ${recommendation} เกม การเปิดเพิ่มอาจใช้ทรัพยากรมากขึ้น`),
    copy('Open another', 'เปิดเพิ่ม'))) return;
  const number = nextNumber++;
  let session: OwnedOrbitSession;
  try { session = new OwnedOrbitSession(save); } catch (error) { announce(escapeError(error), escapeError(error)); return; }
  const element = document.createElement('article'); element.className = 'game'; element.dataset.instance = session.id;
  element.id = `game-${number}`;
  element.setAttribute('aria-busy', 'true');
  element.setAttribute('aria-labelledby', `title-${number}`);
  element.innerHTML = `
    <header>
      <div class="summary"><h2 id="title-${number}"><span>Orbit </span>${number}</h2><strong class="score metrics">—</strong></div>
      <div class="game-tools">
        <button class="pause-game"></button>
        ${action('class="save-local-game"', 'M4 3h12l5 5v13H3V3ZM8 3v6h8V3M8 21v-7h8v7', copy('Save locally','บันทึกในเครื่อง'))}
        ${action('class="save-game"', 'M12 3v12m-5-5 5 5 5-5M4 14v6h16v-6', copy('Export save','ส่งออกเซฟ'))}
        <label class="render-pick" title="${copy('Renderer', 'ตัวแสดงภาพ')}">
          ${icon('M12 3 2 8l10 5 10-5ZM2 12l10 5 10-5M2 16l10 5 10-5')}
          <select class="renderer" aria-label="${copy('Renderer', 'ตัวแสดงภาพ')}"><option value="canvas2d">Canvas 2D</option><option value="webgl">WebGL</option><option value="webgl2">WebGL 2</option></select>
        </label>
        ${action('class="close-game"', closeIcon, copy('Close game','ปิดเกม') + ' ' + number, 'aria-haspopup="dialog"')}
      </div>
    </header>
    <div class="game-board">
      <div class="game-surface"><canvas></canvas><span class="pointer-cursor" aria-hidden="true"></span></div>
      <p class="status"></p>
    </div>`;
  const tab = document.createElement('button'); tab.textContent = `Orbit ${number}`; tab.setAttribute('role', 'tab'); tab.dataset.instance = session.id;
  tab.setAttribute('aria-controls', element.id);
  const surface = element.querySelector<HTMLElement>('.game-surface')!;
  const resize = new ResizeObserver(entries => {
    const box = entries[0]?.contentRect; if (!box || box.width <= 0 || box.height <= 0) return;
    const side = Math.floor(Math.min(box.width, box.height)); surface.style.width = `${side}px`; surface.style.height = `${side}px`; game.dirty = true;
  });
  const game: Game = { nextDraw: 0, draws: 0, measuredSince: performance.now(), id: session.id, number, session, element, tab, canvas: element.querySelector('canvas')!, surface, cursor: element.querySelector('.pointer-cursor')!, resize, renderer: null, frame: null, status: element.querySelector('.status')!, score: element.querySelector('.score')!, pointer: { x: 0.5, y: 0.5 }, running: save === undefined, renderProblem: null, dirty: true, localTarget: null };
  games.push(game); grid.append(element); strip.append(tab); selected = game.id; paintView();
  resize.observe(element.querySelector('.game-board')!);
  game.status.textContent = copy('Verifying owned module…','กำลังตรวจไฟล์โมดูลของ Wut…');
  const pause = element.querySelector<HTMLButtonElement>('.pause-game')!;
  function syncPause() {
    pause.textContent = game.running ? copy('Pause','พัก') : copy('Resume','เล่นต่อ');
    pause.title = pause.textContent;
    pause.setAttribute('aria-label', pause.textContent);
    element.classList.toggle('paused', !game.running);
  }
  syncPause();
  tab.onclick = () => { selected = game.id; paintView(); render(game); };
  pause.onclick = () => { game.running = !game.running; syncPause(); };
  element.querySelector<HTMLButtonElement>('.close-game')!.onclick = async () => {
    if (!await ask(`Orbit Catch ${number}`, copy('Close this live instance? Export a save first if you need it. Saved files and other games are not deleted.',
          'ปิดเกมนี้ไหม หากต้องการเก็บความคืบหน้าให้ส่งออกเซฟก่อน ไฟล์ที่บันทึกและเกมอื่นจะยังอยู่'),
          copy('Close game', 'ปิดเกม'), true)) return;
    game.session.close(); game.resize.disconnect(); game.renderer?.dispose(); game.element.remove(); game.tab.remove(); games.splice(games.indexOf(game), 1); if (selected === game.id) selected = games[0]?.id ?? null; paintView();
    (games.find(item => item.id === selected)?.tab ?? root.querySelector<HTMLButtonElement>('#add-game'))?.focus();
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
    } catch (error) { announce(`Export failed: ${escapeError(error)}`, `ส่งออกไม่ได้: ${escapeError(error)}`); }
    finally { button.disabled = false; }
  };
  try { game.frame = await session.ready; replaceRenderer(game, 'canvas2d'); render(game); }
  catch (error) { game.status.textContent = `${copy('Could not start','เปิดไม่ได้')}: ${escapeError(error)}`; game.status.classList.add('error'); game.running = false; element.removeAttribute('aria-busy'); pause.disabled = true; }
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
let lastTick = performance.now(), lastNativeFrame: number | null = null;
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
  // The WASM clock and gamepad always advance at native callback cadence.
  // Never put simulation or input behind the rendering limit (even at 1 FPS).
  const seconds = Math.min(0.1, Math.max(0, (now - lastTick) / 1000)); lastTick = now;
  let drawDuration: number | null = null;
  for (const game of games) {
    if (game.running && game.session.status === 'ready') void game.session.step(seconds).then(value => {
      game.frame = value; game.dirty = true;
    }).catch(error => { game.running = false; announce(escapeError(error), escapeError(error)); });
    if (game.element.hidden || !game.renderer || !game.frame || game.renderProblem) continue;
    const limit = resolveQuality(game.quality ?? defaults, presentation.getTarget());
    const side = Math.min(512, limit.size || 512);
    if (game.canvas.width !== side || game.canvas.height !== side) {
      // Both Canvas2D and WebGL use this real drawing buffer. The square CSS
      // surface and normalized hit coordinates stay fixed, including on rotation.
      game.canvas.width = game.canvas.height = side;
      game.dirty = true;
    }
    if (now - game.measuredSince >= 1000) {
      game.observedFps = 1000 * game.draws / (now - game.measuredSince);
      game.draws = 0; game.measuredSince = now;
    }
    if (!game.dirty || now < game.nextDraw) continue;
    const started = performance.now();
    try {
      game.renderer.draw(game.frame);
      game.draws++;
      // Preserve the fractional interval, but never burst after a stalled frame.
      const interval = limit.fps ? 1000 / limit.fps : 0;
      game.nextDraw = (now - game.nextDraw >= interval ? now : game.nextDraw) + interval;
    } catch (error) {
      game.renderProblem = escapeError(error); game.status.textContent = game.renderProblem; game.status.classList.add('error');
    }
    drawDuration = (drawDuration ?? 0) + performance.now() - started;
    game.dirty = false;
  }
  const game = games.find(item => item.id === selected);
  if (game && game.session.status === 'ready' && document.activeElement === game.canvas && typeof navigator.getGamepads === 'function') {
    const pad = navigator.getGamepads().find(item => item?.connected);
    if (pad) {
      game.pointer.x = Math.max(0, Math.min(1, game.pointer.x + (Math.abs(pad.axes[0] ?? 0) > 0.15 ? pad.axes[0]! * seconds : 0)));
      game.pointer.y = Math.max(0, Math.min(1, game.pointer.y + (Math.abs(pad.axes[1] ?? 0) > 0.15 ? pad.axes[1]! * seconds : 0)));
      renderPointer(game);
      const pressed = pad.buttons[0]?.pressed === true;
      if (pressed && !gamepadPressed) void game.session.pointer(game.pointer.x, game.pointer.y).then(value => { game.frame = value; render(game); }).catch(error => { announce(escapeError(error), escapeError(error)); });
      gamepadPressed = pressed;
    } else gamepadPressed = false;
  }
  observe(drawDuration);
}
document.addEventListener('visibilitychange', () => {
  lastTick = performance.now(); lastNativeFrame = null;
  if (!document.hidden) applyQuality();
  const state = document.hidden
    ? presentation.observe({ nowMs: lastTick, rafGapMs: null, drawDurationMs: null, visible: false })
    : presentation.reset('page-visible');
  renderBudget(state, lastTick, true);
  if (document.hidden) announce('The page is in the background; browser/OS lifecycle rules apply.', 'หน้าอยู่เบื้องหลังและอยู่ภายใต้ข้อจำกัดของเบราว์เซอร์/ระบบ');
});
applyQuality();
requestAnimationFrame(frame);
