import { overlayBounds, watchViewport } from './overlay-bounds';
import { desktop } from './browser-tabs';

interface Tabs {
  panes(): Map<string, HTMLElement>;
  current(): string;
  select(id: string): void;
  failed(): void;
}

const positionKey = 'wut.floating.position.v1';
const unit = (n: number) => Math.max(0, Math.min(n, 1));

/** Own a single control, outside the panes. Moving it never sends a tab command. */
export function floatingTabs(trigger: HTMLButtonElement, tabs: Tabs) {
  const ball = document.createElement('button');
  ball.id = 'tab-ball';
  ball.type = 'button';
  ball.hidden = true;
  document.body.append(ball);
  let active = false, native = false, split = false;
  let windowFullscreen = false;
  let x = .04, y = .04;
  let drag: { sx: number; sy: number; x: number; y: number; moved: boolean; time: number } | undefined;
  try {
    const saved = JSON.parse(localStorage.getItem(positionKey) ?? 'null');
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      x = unit(saved.x); y = unit(saved.y);
    }
  } catch { /* The control also works with storage disabled. */ }

  let left = 0, top = 0, maxX = 0, maxY = 0, ready = false;
  function draw() {
    if (!active) return;
    const index = Number(tabs.panes().get(tabs.current())?.dataset.sessionNumber) || 1;
    const point = { x: Math.round(left + x * maxX), y: Math.round(top + y * maxY), index };
    const local = desktop && tabs.panes().get(tabs.current())?.dataset.kind === 'desktop';
    ball.hidden = !!local || !ready;
    if (local && desktop) {
      native = true;
      void desktop.floating(point).catch(exit);
    } else {
      if (native) void desktop?.floating(null);
      native = false;
      ball.textContent = String(index);
      ball.style.left = point.x + 'px';
      ball.style.top = point.y + 'px';
      window.dispatchEvent(new Event('wut-tab-position'));
    }
  }
  function resize() {
    if (!active) return;
    const bounds = overlayBounds(tabs.panes().values());
    left = bounds.left;
    top = bounds.top;
    maxX = Math.max(0, bounds.right - left - 44);
    maxY = Math.max(0, bounds.bottom - top - 44);
    draw();
  }
  function exit(leaveWindow = true) {
    const restore = active && split;
    active = ready = native = false;
    drag = undefined;
    document.body.classList.remove('floating-tabs', 'dragging-tabs');
    for (const pane of tabs.panes().values()) {
      if (pane.dataset.kind === 'cloud') pane.querySelector('iframe')?.contentDocument?.documentElement.classList.remove('wut-floating');
    }
    ball.hidden = true;
    window.dispatchEvent(new Event('wut-tab-position'));
    if (restore) tabs.select('');
    void desktop?.floating(null);
    if (desktop) {
      if (leaveWindow) void desktop.fullscreen('exit').catch(() => tabs.failed());
    } else if (document.fullscreenElement === document.documentElement) void document.exitFullscreen();
  }
  function next() {
    const ids = [...tabs.panes().keys()];
    if (ids.length < 2) return;
    tabs.select(ids[(ids.indexOf(tabs.current()) + 1) % ids.length]);
    resize();
  }
  function gesture(type: string, sx: number, sy: number) {
    if (!active) return;
    if (type === 'down') {
      drag = { sx, sy, x, y, moved: false, time: performance.now() };
      return;
    }
    if (!drag) return;
    if (type === 'cancel') { drag = undefined; return; }
    const dx = sx - drag.sx, dy = sy - drag.sy;
    if (Math.hypot(dx, dy) > 7) drag.moved = true;
    if (drag.moved) {
      x = unit(drag.x + dx / Math.max(1, maxX));
      y = unit(drag.y + dy / Math.max(1, maxY));
      draw();
    }
    if (type !== 'up') return;
    if (drag.moved) {
      try { localStorage.setItem(positionKey, JSON.stringify({ x, y })); } catch { /* Session only. */ }
    } else if (performance.now() - drag.time > 550) exit();
    else next();
    drag = undefined;
  }
  desktop?.onGesture(gesture);
  desktop?.onFullscreen(state => {
    windowFullscreen = state.window;
    if (active && !windowFullscreen) exit(false);
  });
  for (const type of ['down', 'move', 'up', 'cancel']) {
    ball.addEventListener('pointer' + type, event => {
      const e = event as PointerEvent;
      if (!e.isPrimary || type === 'down' && e.button !== 0) return;
      if (type === 'down') {
        document.body.classList.add('dragging-tabs');
        ball.setPointerCapture(e.pointerId);
      } else if (type === 'cancel' || type === 'up') {
        document.body.classList.remove('dragging-tabs');
      }
      e.preventDefault();
      // Some WebKit contexts report (0, 0) for every screen coordinate,
      // turning a drag into a tap. The DOM button lives in viewport space.
      gesture(type, e.clientX, e.clientY);
    });
  }
  ball.onlostpointercapture = () => {
    document.body.classList.remove('dragging-tabs');
    drag = undefined;
  };
  ball.oncontextmenu = e => e.preventDefault();
  ball.onclick = e => { if (!e.detail && active) next(); };
  trigger.onclick = async () => {
    if (active || !tabs.panes().size) return;
    try {
      if (desktop) {
        windowFullscreen = (await desktop.fullscreen('enter')).window;
        if (!windowFullscreen) return;
      } else {
        if (document.fullscreenEnabled && !document.fullscreenElement) {
          await document.documentElement.requestFullscreen().catch(() => {});
        }
      }
      active = true;
      split = !tabs.current();
      document.body.classList.add('floating-tabs');
      for (const pane of tabs.panes().values()) {
        if (pane.dataset.kind === 'cloud') pane.querySelector('iframe')?.contentDocument?.documentElement.classList.add('wut-floating');
      }
      tabs.select(tabs.current() || tabs.panes().keys().next().value!);
      // Let Chromium commit the new hit-test regions of cross-origin frames
      // before exposing a draggable target on top of them.
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      if (!active || desktop && !windowFullscreen || !tabs.panes().size) return;
      ready = true;
      resize();
    } catch { exit(); tabs.failed(); }
  };
  document.addEventListener('fullscreenchange', () => {
    if (!desktop && active && !document.fullscreenElement) exit();
  });
  watchViewport(resize);
  window.addEventListener('keydown', event => { if (active && event.key === 'Escape') exit(); });
  return {
    exit: () => exit(),
    label(text: string) {
      trigger.title = text;
      trigger.setAttribute('aria-label', text);
      ball.setAttribute('aria-label', text);
      trigger.disabled = false;
    },
    update() {
      trigger.hidden = !tabs.panes().size;
      if (active && !tabs.panes().has(tabs.current())) exit();
    }
  };
}
