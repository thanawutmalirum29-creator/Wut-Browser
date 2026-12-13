import { validateUrl } from './model';
import type { CopyKey } from './i18n';

interface LocalTab {
  id: string; url: string; title: string; profileId: string; launcherId: string;
  status?: string; canGoBack?: boolean; canGoForward?: boolean;
}
type Control = Record<string, unknown>;
type HostState = { enabled: boolean; status: string; reason?: string };
type Update = { available: boolean; verified: boolean; version: string; url?: string; reason?: string };
interface Desktop {
  load(): Promise<LocalTab[]>;
  saveCloudTabs(rows: CloudTab[]): Promise<boolean>;
  loadCloudTabs(): Promise<CloudTab[]>;
  create(id: string, url: string, launcherId: string): Promise<LocalTab>;
  bounds(id: string, bounds: { x: number; y: number; width: number; height: number } | null): Promise<void>;
  navigate(id: string, url: string): Promise<void>;
  back(id: string): Promise<void>;
  forward(id: string): Promise<void>;
  reload(id: string): Promise<void>;
  close(id: string): Promise<void>;
  control(id: string, command: Control): Promise<{ ok: boolean; text?: string }>;
  onState(callback: (state: LocalTab) => void): void;
  setHost(enabled: boolean): Promise<HostState>;
  hostStatus(): Promise<HostState>;
  checkUpdates(): Promise<Update>;
  downloadUpdate(): Promise<void>;
}
type RemoteState = { url: string; title: string; host: string };
interface Receiver {
  navigate(url: string): void;
  back(): void;
  forward(): void;
  reload(): void;
  close(): void;
  keyboard(): void;
  info(): RemoteState;
}
declare global {
  interface Window {
    wutDesktop?: Desktop;
    wutTab?: Receiver;
    WutKeyboard: {
      open(target: { live(): boolean; send(command: Control): Promise<boolean | string> }): void;
      hide(): void;
    };
  }
}
export const desktop = window.wutDesktop;
export const supportsLocal = Boolean(desktop) || 'credentialless' in HTMLIFrameElement.prototype;
const network = import.meta.env.BASE_URL + 'network/';
const validHost = (value: unknown): value is string =>
  typeof value === 'string' && (value === 'auto' || /^[a-f0-9]{64}$/.test(value));
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

type Host = { id: string; name: string; cores?: number; sessions?: number; ping?: number;
  freeMiB?: number; status?: string; gpu?: string; capacity?: number; cpuPercent?: number };
interface CloudTab { id: string; target: string; launcherId: string; url: string }
type Address = 'back' | 'forward' | 'reload' | 'keyboard';
type Hooks = {
  text(key: CopyKey): string;
  toast(value: string): void;
  changed(): void;
  alternative(id: string, url: string, host: string): void;
};

async function directory(): Promise<Host[]> {
  const options: RequestInit = { credentials: 'omit', cache: 'no-store', redirect: 'error' };
  const config = await fetch(network + 'network.json', { ...options, signal: AbortSignal.timeout(4000) }).then(r => r.json());
  const origins = [config.gateway, config.backup].filter(Boolean);
  if (!origins.length && !desktop) origins.push(location.origin);
  for (const origin of origins) {
    try {
      const url = new URL(origin);
      if (url.origin !== origin || (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname))) continue;
      const response = await fetch(origin + '/v1/hosts', { ...options, signal: AbortSignal.timeout(4000) });
      if (!response.ok) continue;
      const result = await response.json();
      if (Array.isArray(result.hosts)) return result.hosts.filter((h: Host) => h && validHost(h.id) &&
        h.id !== 'auto' && typeof h.name === 'string').slice(0, 256);
    } catch { /* Try the configured standby. */ }
  }
  return [];
}

export function bindBrowserTabs(picker: HTMLSelectElement, hooks: Hooks) {
  const native = new Map<string, HTMLElement>();
  const cloud = new Map<string, CloudTab>();
  let refreshing = false;
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
  const failed = () => hooks.toast(hooks.text('tabUnavailable'));
  const options = () => {
    if (!supportsLocal) picker.querySelector<HTMLOptionElement>('[value=local]')!.disabled = true;
    if (desktop) picker.querySelector<HTMLOptionElement>('[value=external]')?.remove();
    else if (!supportsLocal) picker.value = 'external';
    picker.addEventListener('focus', refresh);
    picker.addEventListener('change', () => {
      if (validHost(picker.value)) hooks.toast(hooks.text('hostWarning'));
    });
    window.addEventListener('online', refresh);
    void refresh();
    setInterval(() => { if (!document.hidden && document.activeElement !== picker) void refresh(); }, 15000);
  };
  async function refresh() {
    if (refreshing || !navigator.onLine) return;
    refreshing = true;
    try {
      const hosts = await directory();
      const old = picker.value;
      const prior = picker.selectedOptions[0]?.label;
      picker.querySelectorAll('option[data-device]').forEach(o => o.remove());
      for (const h of hosts) {
        const stats = [Number.isFinite(h.ping) && h.ping + ' ms', Number.isFinite(h.cores) && h.cores + ' CPU',
          Number.isFinite(h.cpuPercent) && Math.round(h.cpuPercent!) + '%', h.gpu,
          Number.isFinite(h.freeMiB) && Math.round(h.freeMiB!) + ' MiB',
          Number.isFinite(h.sessions) && h.sessions + '/' + (h.capacity ?? '?') + ' tabs',
          typeof h.status === 'string' && h.status].filter(Boolean);
        const option = new Option([h.name.slice(0, 60), ...stats].join(' · '), h.id);
        option.dataset.device = h.name.slice(0, 60);
        picker.add(option);
      }
      // A vanished explicit selection must never silently route the next tab elsewhere.
      if (validHost(old) && old !== 'auto' && !hosts.some(h => h.id === old)) {
        const offline = new Option((prior?.split(' · ')[0] || old) + ' · Offline', old);
        offline.dataset.device = old;
        offline.disabled = true;
        picker.add(offline);
      }
      picker.value = old;
    } catch { /* Local tabs stay available when discovery is offline. */ }
    finally { refreshing = false; }
  }

  function state(pane: HTMLElement, url: string, title: string, source: string) {
    try { url = validateUrl(url); } catch { return; }
    const label = pane.querySelector<HTMLElement>('strong')!;
    const name = typeof title === 'string' && title ? title.slice(0, 100) : new URL(url).hostname;
    label.textContent = source + ' · ' + name;
    const destination = pane.querySelector('small')!;
    destination.textContent = url; destination.title = url;
    pane.dataset.url = url;
    const external = pane.querySelector<HTMLAnchorElement>('[data-pane-url]');
    if (external) { external.href = url; external.dataset.paneUrl = url; }
    const row = cloud.get(pane.dataset.tabId!);
    if (row && row.url !== url) { row.url = url; save(); }
    hooks.changed();
  }
  function nativeState(data: LocalTab) {
    const pane = native.get(data.id);
    if (!pane) return;
    pane.dataset.profileId = data.profileId;
    pane.dataset.status = data.status ?? '';
    pane.querySelector<HTMLElement>('.pane-label')!.title = data.status ?? '';
    state(pane, data.url, data.title, 'Local');
  }
  // WebContentsView floats above the Web document, including modal dialogs and Wut's keyboard.
  // Keep native surfaces clipped to their own pane and hide inactive views without navigating.
  const lastBounds = new Map<string, string>();
  let queued = false;
  function layout() {
    if (!desktop || queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const area = get('.workspace').getBoundingClientRect();
      const keyboard = document.querySelector('wut-keyboard:not([hidden])')?.getBoundingClientRect();
      const covered = document.hidden || !!document.querySelector('dialog[open]');
      for (const [id, pane] of native) {
        const rect = pane.querySelector('.native-view')!.getBoundingClientRect();
        const x = Math.ceil(Math.max(area.left, rect.left));
        const y = Math.ceil(Math.max(area.top, rect.top, keyboard?.top === 0 ? keyboard.bottom : 0));
        const width = Math.floor(Math.min(area.right, rect.right) - x);
        const height = Math.floor(Math.min(area.bottom, rect.bottom, keyboard?.top || innerHeight) - y);
        const bounds = !covered && width > 0 && height > 0 ? { x, y, width, height } : null;
        const next = JSON.stringify(bounds);
        if (lastBounds.get(id) === next) continue;
        lastBounds.set(id, next);
        void desktop.bounds(id, bounds).catch(() => lastBounds.delete(id));
      }
    });
  }
  const resize = new ResizeObserver(layout);
  if (desktop) {
    desktop.onState(nativeState);
    window.addEventListener('resize', layout);
    document.addEventListener('visibilitychange', layout);
    document.addEventListener('scroll', layout, true);
    new MutationObserver(layout).observe(document.documentElement, {
      attributes: true, childList: true, subtree: true, attributeFilter: ['hidden', 'open', 'above'],
    });
    bindSettings(desktop, hooks);
  }

  let pending = Promise.resolve();
  function save() {
    if (desktop) {
      const rows = [...cloud.values()].map(row => ({ ...row }));
      pending = pending.then(async () => { await desktop.saveCloudTabs(rows); }).catch(failed);
      return;
    }
    try { sessionStorage.setItem('wut.cloud.tabs.v1', JSON.stringify([...cloud.values()])); }
    catch { /* An in-memory session still works. */ }
  }
  async function saved(): Promise<CloudTab[]> {
    try {
      const data = desktop ? await desktop.loadCloudTabs() : JSON.parse(sessionStorage.getItem('wut.cloud.tabs.v1') || '[]');
      const ids = new Set<string>();
      if (Array.isArray(data)) return data.filter(item => {
        if (!item || !uuid.test(item.id) || ids.has(item.id) || !validHost(item.target)
          || typeof item.launcherId !== 'string' || typeof item.url !== 'string' || !item.url.startsWith('https://')) return false;
        try {
          if (validateUrl(item.url) !== item.url) return false;
          ids.add(item.id);
          return true;
        } catch { return false; }
      });
    } catch { /* Leave malformed legacy data untouched. */ }
    return [];
  }

  function attach(pane: HTMLElement, id: string, launcherId: string, url: string, target: string, restored = false) {
    pane.dataset.tabId = id;
    pane.dataset.url = url;
    const head = pane.querySelector('.pane-head')!;
    if (target === 'local' && desktop) {
      pane.dataset.kind = 'desktop';
      const view = document.createElement('div');
      view.className = 'native-view';
      head.after(view);
      native.set(id, pane);
      resize.observe(view);
      if (!restored) void desktop.create(id, url, launcherId).then(data => {
        nativeState(data); lastBounds.delete(id); layout();
      }).catch(failed);
      return;
    }
    const frame = document.createElement('iframe');
    frame.title = pane.querySelector('strong')!.textContent!;
    frame.referrerPolicy = 'no-referrer';
    frame.allow = 'fullscreen; autoplay';
    if (target === 'lab') {
      pane.dataset.kind = 'lab';
      frame.sandbox.add('allow-scripts', 'allow-same-origin');
      frame.src = url;
    } else if (target === 'local') {
      // Credentialless avoids ambient credentials. Opaque sandbox denies script storage.
      // This is limited embed mode, not a persistent browser profile.
      pane.dataset.kind = 'embed';
      frame.setAttribute('credentialless', '');
      frame.sandbox.add('allow-scripts', 'allow-forms');
      frame.src = url;
    } else {
      pane.dataset.kind = 'cloud';
      cloud.set(id, { id, launcherId, target, url });
      if (!restored) save();
      frame.src = network + 'unified.html#' + new URLSearchParams({ host: target, url, id });
      frame.addEventListener('load', () => {
        const win = frame.contentWindow;
        if (!win?.wutTab) { failed(); return; }
        const update = () => {
          const info = win.wutTab?.info();
          if (!cloud.has(id) || !info) return;
          state(pane, info.url, info.title, String(info.host || 'Cloud').slice(0, 60));
        };
        win.addEventListener('wut-location', update);
        win.addEventListener('wut-alternative', event => {
          const { host, url } = (event as CustomEvent).detail ?? {};
          if (!cloud.has(id) || !validHost(host)) return;
          try { hooks.alternative(id, validateUrl(url), host); } catch { failed(); }
        });
        update();
      });
    }
    head.after(frame);
  }

  function command(pane: HTMLElement, action: Address | 'navigate' | 'close', url = '') {
    const id = pane.dataset.tabId!;
    if (pane.dataset.kind === 'desktop' && desktop) {
      if (action === 'close') {
        resize.unobserve(pane.querySelector('.native-view')!);
        native.delete(id); lastBounds.delete(id);
      }
      if (action === 'keyboard') {
        window.WutKeyboard.open({
          live: () => native.has(id) && !!pane.getClientRects().length,
          send: async cmd => {
            const result = await desktop.control(id, cmd);
            return result.text ?? result.ok;
          },
        });
      } else void desktop[action](id, url).catch(failed);
      return;
    }
    const frame = pane.querySelector('iframe')!;
    if (pane.dataset.kind === 'cloud') {
      if (action === 'close') { cloud.delete(id); save(); }
      const receiver = frame.contentWindow?.wutTab;
      if (receiver) void Promise.resolve(receiver[action](url)).catch(failed);
      else if (action === 'reload') frame.src = frame.src;
      else if (action !== 'close') failed();
      return;
    }
    if (action === 'reload') frame.src = frame.src;
    else if (action === 'navigate' && pane.dataset.kind === 'embed') {
      frame.src = url;
      state(pane, url, new URL(url).hostname, 'Local');
    }
  }
  options();
  return { attach, command, layout, nativeState, saved };
}

function bindSettings(bridge: Desktop, hooks: Hooks) {
  document.querySelector<HTMLElement>('#desktop-settings')!.hidden = false;
  document.querySelector<HTMLElement>('#install-panel')!.hidden = true;
  const sharing = document.querySelector<HTMLInputElement>('#share-host')!;
  const status = document.querySelector<HTMLElement>('#host-status')!;
  const render = (state: HostState) => {
    sharing.checked = state.enabled;
    status.textContent = [state.status, state.reason].filter(Boolean).join(' · ');
  };
  let generation = 0;
  const refresh = () => {
    const current = ++generation;
    bridge.hostStatus().then(value => { if (generation === current) render(value); })
      .catch(() => { if (generation === current) status.textContent = 'Unreachable'; });
  };
  refresh();
  setInterval(() => { if (!document.hidden && !sharing.disabled) refresh(); }, 5000);
  sharing.onchange = async () => {
    generation++;
    sharing.disabled = true;
    try { render(await bridge.setHost(sharing.checked)); }
    catch { status.textContent = 'Unreachable'; sharing.checked = !sharing.checked; }
    finally { sharing.disabled = false; }
  };
  const button = document.querySelector<HTMLButtonElement>('#desktop-update')!;
  const result = document.querySelector<HTMLElement>('#desktop-result')!;
  button.onclick = async () => {
    button.disabled = true;
    result.textContent = hooks.text('checkingUpdate');
    try {
      const update = await bridge.checkUpdates();
      result.textContent = update.reason || hooks.text(!update.available ? 'noUpdate' : update.verified ? 'updateReady' : 'updateFailed');
      if (update.available && update.verified) {
        const download = document.createElement('button');
        download.textContent = hooks.text('verifiedDownload') + ' · ' + update.version;
        download.onclick = async () => {
          download.disabled = true;
          try { await bridge.downloadUpdate(); result.textContent = hooks.text('installerReady'); }
          catch { result.textContent = hooks.text('updateFailed'); }
          finally { download.disabled = false; }
        };
        result.append(' ', download);
      }
    } catch { result.textContent = hooks.text('updateFailed'); }
    finally { button.disabled = false; }
  };
}
