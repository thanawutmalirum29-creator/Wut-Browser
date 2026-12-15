import { connectionReport, explanation, type Step } from './direct-diagnostics';
import { scanCamera } from './direct-camera';
import { validateUrl } from './model';
import type { CopyKey } from './i18n';
import type { QualityBridge } from './desktop-quality';

interface LocalTab {
  id: string; url: string; title: string; profileId: string; launcherId: string;
  status?: string; canGoBack?: boolean; canGoForward?: boolean;
}
type Control = Record<string, unknown>;
type HostOptions = { engine: string; windowed: boolean; autostart: boolean };
type HostState = {
  code?: string; qr?: string; enabled: boolean; status: string; reason?: string; service?: string;
  installed?: string[]; options?: HostOptions; version?: string; canShowWindows?: boolean; canAutostart?: boolean;
};
type Channel = 'stable' | 'preview' | 'previous';
type Update = { tag?: string; notes?: string; available: boolean; verified: boolean; version: string; url?: string; reason?: string };
interface Desktop {
  quality: QualityBridge;
  load(): Promise<LocalTab[]>;
  saveCloudTabs(rows: CloudTab[]): Promise<boolean>;
  loadCloudTabs(): Promise<CloudTab[]>;
  create(id: string, url: string, launcherId: string, instance?: string): Promise<LocalTab>;
  bounds(id: string, bounds: { x: number; y: number; width: number; height: number; clip?: number } | null): Promise<void>;
  navigate(id: string, url: string): Promise<void>;
  back(id: string): Promise<void>;
  forward(id: string): Promise<void>;
  reload(id: string): Promise<void>;
  close(id: string): Promise<void>;
  control(id: string, command: Control): Promise<{ ok: boolean; text?: string; preview?: unknown }>;
  floating(box: { x: number; y: number; index: number } | null): Promise<void>;
  onGesture(callback: (type: string, x: number, y: number) => void): void;
  onState(callback: (state: LocalTab) => void): void;
  onKeyboard(callback: (id: string, kind: string) => void): void;
  setHost(enabled: boolean, options?: HostOptions): Promise<HostState>;
  inviteHost(): Promise<void>;
  hostStatus(): Promise<HostState>;
  checkUpdates(channel: Channel): Promise<Update>;
  downloadUpdate(tag: string): Promise<void>;
}
type RemoteState = { url: string; title: string; host: string; status: string };
interface Receiver {
  navigate(url: string): void;
  back(): void;
  forward(): void;
  reload(): void;
  close(): void;
  keyboard(): void;
  connection(): Promise<void>;
  visible(value: boolean): void;
  info(): RemoteState;
}
declare global {
  interface Window {
    WutDirect(op: string, value: unknown, script: string, progress?: (step: Step) => void): Promise<unknown>;
    wutDesktop?: Desktop;
    wutTab?: Receiver;
    WutKeyboard: {
      open(target: { kind: string; live(): boolean; read?(): Promise<unknown>; send(command: Control): Promise<boolean | string> }): void;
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

type Host = { peer?: boolean; persistent?: boolean; id: string; name: string; reason?: string; device?: string; cores?: number; sessions?: number; ping?: number;
  version?: string; swapMiB?: number; freeMiB?: number; totalMiB?: number; status?: string; gpu?: string; unbounded?: boolean; capacity?: number | null; cpuPercent?: number };
interface CloudTab { id: string; target: string; launcherId: string; url: string }
type Address = 'back' | 'forward' | 'reload' | 'keyboard';
type Hooks = {
  text(key: CopyKey): string;
  toast(value: string): void;
  changed(): void;
  profile(): string;
  alternative(id: string, url: string, host: string): void;
};

const requestOptions: RequestInit = { credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer' };
async function gateways(): Promise<string[]> {
  const response = await fetch(network + 'network.json', { ...requestOptions, signal: AbortSignal.timeout(4000) });
  if (!response.ok) throw Error('Unavailable configuration');
  const config = await response.json();
  const origins: string[] = [config.gateway, config.backup].filter(Boolean);
  if (!origins.length && !desktop && config.sameOrigin === true) origins.push(location.origin);
  return [...new Set(origins)].filter(origin => {
    try {
      const url = new URL(origin);
      const test = (desktop || ['127.0.0.1', 'localhost'].includes(location.hostname)) &&
        url.protocol === 'http:' && url.hostname === '127.0.0.1';
      return url.origin === origin && (url.protocol === 'https:' || test);
    } catch { return false; }
  });
}
async function directory(origins: string[]): Promise<Host[] | null> {
  let reachable = false;
  const hosts = new Map<string, Host>();
  await Promise.all(origins.map(async origin => {
    try {
      const response = await fetch(origin + '/v1/hosts', { ...requestOptions, signal: AbortSignal.timeout(4000) });
      if (!response.ok) return;
      const result = await response.json();
      if (!Array.isArray(result.hosts)) return;
      reachable = true;
      for (const h of result.hosts) {
        if (h && validHost(h.id) && h.id !== 'auto' && typeof h.name === 'string' &&
            h.status === 'Online' && !hosts.has(h.id)) hosts.set(h.id, h);
      }
    } catch { /* A standby may still have the host. */ }
  }));
  return reachable ? [...hosts.values()] : null;
}

export function bindBrowserTabs(picker: HTMLSelectElement, hooks: Hooks) {
  const native = new Map<string, HTMLElement>();
  const cloud = new Map<string, CloudTab>();
  let refreshing = false;
  let lastPoll = -Infinity;
  let refreshAgain = false;
  let paired: Host[] = [];
  const report = connectionReport();
  const direct = (op: string, value?: unknown, progress?: (step: Step) => void) =>
    window.WutDirect(op, value, network + 'direct-worker.js', progress);
  let lastTest = '';
  let running = false;
  let endScan: (() => void) | undefined;
  // Remember an explicit Direct choice only. Never send a URL to a
  // different machine if this host disappears or the user switches profile.
  const preference = () => 'wut.direct.choice.' + hooks.profile();
  let remembered = '';
  function remember(id: string) {
    remembered = id;
    try {
      if (id) localStorage.setItem(preference(), id);
      else localStorage.removeItem(preference());
    } catch { /* keep this tab's selection */ }
  }
  function restoreChoice() {
    try { remembered = localStorage.getItem(preference()) || ''; } catch { remembered = ''; }
    if (!validHost(remembered) || remembered === 'auto') remembered = '';
    lastTest = '';
    get('#direct-report').hidden = get('.ready-actions').hidden = get('#test-host').hidden = true;
    void refresh();
  }
  let origins: string[] | undefined;
  let discovery: CopyKey = 'findingHosts';
  let available = 0;
  const showStatus = () => {
    const summary = hooks.text(discovery) + (available ? ' · ' + available : '');
    get('#cloud-status').textContent = summary;
    const selected = paired.find(h => h.id === picker.value);
    get('#cloud-mode').textContent = selected ? selected.name + ' · ' +
      (selected.status === 'Online' ? hooks.text('directReady') : hooks.text('directUnavailable')) : summary;
    if (!get('#direct-report').hidden) report.render();
    picker.title = hooks.text('compute') + ' · ' + summary;
  };
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
  const failed = () => hooks.toast(hooks.text('tabUnavailable'));
  const directIssue = (error: { status?: number; reason?: string }) => {
    const issues: Record<string, CopyKey> = {
      denied: 'directDenied', wss: 'directWss', invalid: 'directInvalid', expired: 'directExpired',
      rate: 'directRate', storage: 'directSaveError', qr: 'directQRFailed',
      native: 'directNative', peer: 'peerUnavailable'
    };
    if (error.reason && !issues[error.reason]) return explanation(error);
    return hooks.text(error.status === 403 ? 'directDenied' : error.status === 429 ? 'directRate'
      : issues[error.reason ?? ''] ?? 'directError');
  };
  function readQR(file: File) {
    return new Promise<string>((resolve, reject) => {
      const worker = new Worker(new URL('./direct-qr.ts', import.meta.url), { type: 'module' });
      const done = (code?: string) => {
        clearTimeout(timer);
        worker.terminate();
        if (code) resolve(code);
        else reject({ reason: 'qr' });
      };
      const timer = setTimeout(done, 12000);
      worker.onmessage = ({ data }) => done(data);
      worker.onerror = () => done();
      worker.postMessage(file);
    });
  }
  let inspect: (id: string) => void;
  const options = () => {
    if (!supportsLocal) picker.querySelector<HTMLOptionElement>('[value=local]')!.disabled = true;
    if (desktop) picker.querySelector<HTMLOptionElement>('[value=external]')?.remove();
    else if (!supportsLocal) picker.value = 'external';
    const connect = get<HTMLButtonElement>('#direct-connect');
    const scan = get<HTMLButtonElement>('#direct-qr');
    const image = get<HTMLInputElement>('#direct-image');
    scan.onclick = () => image.click();
    image.onchange = () => {
      const file = image.files?.[0];
      image.value = '';
      if (file) void pair(file);
    };
    const camera = get<HTMLButtonElement>('#direct-camera');
    const video = get<HTMLVideoElement>('#camera-view');
    const retry = get<HTMLButtonElement>('#direct-retry');
    const panel = get<HTMLDetailsElement>('#cloud-play');
    function stop() {
      endScan?.();
      endScan = undefined;
      camera.textContent = hooks.text('camera');
    }
    panel.addEventListener('toggle', () => { if (!panel.open) stop(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
    camera.hidden = !!desktop || !navigator.mediaDevices?.getUserMedia;
    camera.onclick = () => {
      if (endScan) return stop();
      window.WutKeyboard.hide();
      get('.ready-actions').hidden = get('#test-host').hidden = true;
      get('#direct-status').textContent = '';
      camera.textContent = hooks.text('stopCamera');
      endScan = scanCamera(video, code => { stop(); void pair(undefined, code); }, () => {
        stop();
        get('#direct-status').textContent = explanation({ reason: 'camera' });
      });
    };
    connect.onclick = () => void pair();
    retry.onclick = () => {
      if (get<HTMLInputElement>('#direct-code').value.trim()) void pair();
      else if (lastTest) void pair(undefined, undefined, 'inspect', lastTest);
      else void pair(undefined, undefined, 'retry');
    };
    inspect = id => void pair(undefined, undefined, 'inspect', id);
    async function pair(file?: File, scanned?: string, op = 'pair', id = '') {
      if (running) return;
      stop();
      const profile = hooks.profile();
      const field = get<HTMLInputElement>('#direct-code');
      const code = scanned || field.value.trim();
      field.value = '';
      window.WutKeyboard.hide();
      running = scan.disabled = connect.disabled = camera.disabled = retry.disabled = true;
      const status = get('#direct-status');
      status.textContent = hooks.text('findingHosts');
      lastTest = id;
      report.begin(id);
      get('.ready-actions').hidden = get('#test-host').hidden = true;
      const toggle = get('#show-report');
      const detailed = op === 'inspect';
      if (detailed !== !get('#report-body').hidden) toggle.click();
      try {
        const host = await direct(op, id || (file ? await readQR(file) : code), step => {
          if (profile === hooks.profile()) report.update(step);
        }) as Host;
        if (profile !== hooks.profile()) return;
        lastTest = host.id;
        report.host(host.id, host.version, host.peer);
        paired = [...paired.filter(h => h.id !== host.id), host];
        display(paired.filter(h => h.status === 'Online'));
        if (op !== 'inspect') {
          picker.value = host.id;
          remember(host.id);
          showStatus();
        }
        get('.ready-actions').hidden = get('#test-host').hidden = false;
        panel.scrollTop = 0;
        status.textContent = host.name;
        void refresh();
      } catch (error) {
        if (profile !== hooks.profile()) return;
        const failure = error as { status?: number; reason?: string };
        if (['invalid','qr','worker','native'].includes(failure.reason ?? '')) report.update({ stage: 'code', state: 'FAIL', reason: failure.reason });
        status.textContent = directIssue(failure);
        if (get('#report-body').hidden) toggle.click();
        panel.scrollTop = 0;
        void refresh();
      } finally { running = scan.disabled = connect.disabled = camera.disabled = retry.disabled = false; }
    }
    picker.addEventListener('focus', refresh);
    picker.addEventListener('change', () => {
      remember(paired.some(h => h.id === picker.value) ? picker.value : '');
      showStatus();
      if (validHost(picker.value)) hooks.toast(hooks.text('hostWarning'));
    });
    window.addEventListener('online', refresh);
    window.addEventListener('offline', () => { display(null); void refresh(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
    get('#cloud-play').addEventListener('toggle', () => { if (get<HTMLDetailsElement>('#cloud-play').open) void refresh(); });
    restoreChoice();
    setInterval(() => {
      // Each private probe opens HTTPS and WSS. Refresh on demand above,
      // and only occasionally while the directory is out of view.
      const interval = get<HTMLDetailsElement>('#cloud-play').open ? 10000 : 30000;
      if (navigator.onLine && !document.hidden && !refreshing && performance.now() - lastPoll >= interval &&
          (origins?.length !== 0 || paired.length) && (document.activeElement !== picker || !available)) void refresh();
    }, 5000);
  };
  async function refresh() {
    if (refreshing) { refreshAgain = true; return; }
    refreshing = true;
    try {
      if (!navigator.onLine) {
        paired = await direct('saved') as Host[];
        return display(null);
      }
      lastPoll = performance.now();
      origins ??= await gateways();
      const [hosts, privateRows] = await Promise.all([directory(origins), direct('list').catch(() => [])]);
      if (refreshAgain) return;
      paired = privateRows as Host[];
      const online = paired.filter(h => h.status === 'Online');
      const publicRows = (hosts ?? []).filter(h => !paired.some(p => p.id === h.id));
      display(navigator.onLine && (hosts || paired.length) ? [...online, ...publicRows] : null);
    } catch { display(null); }
    finally { refreshing = false; if (refreshAgain) { refreshAgain = false; void refresh(); } }
  }
  // Keep editing independent of the periodic directory refresh.
  function rename(h: Host) {
    const parent = get('#direct-saved');
    get('#direct-rename')?.remove();
    const edit = document.createElement('div');
    edit.id = 'direct-rename';
    edit.className = 'cloud-controls';
    const name = document.createElement('input');
    name.setAttribute('aria-label', hooks.text('directName'));
    name.maxLength = 48;
    name.value = h.name.slice(0, 48);
    const save = document.createElement('button');
    save.type = 'button'; save.className = 'primary'; save.textContent = hooks.text('confirm');
    save.onclick = async () => {
      const alias = name.value.trim();
      if (!alias || /[\p{Cc}\p{Cf}]/u.test(alias)) { name.focus(); return; }
      save.disabled = true;
      try {
        await direct('rename', { id: h.id, alias });
        edit.remove();
        get('#direct-status').textContent = alias;
        await refresh();
      } catch { hooks.toast(hooks.text('cloudStorageError')); }
      finally { save.disabled = false; }
    };
    const cancel = document.createElement('button');
    cancel.type = 'button'; cancel.className = 'quiet'; cancel.textContent = hooks.text('cancel');
    cancel.onclick = () => edit.remove();
    edit.append(name, save, cancel);
    parent.before(edit);
    name.focus();
    name.select();
  }
  function display(rows: Host[] | null) {
    const hosts = rows ?? [];
    available = hosts.length;
    get('#direct-saved').replaceChildren(...paired.map(h => {
      const row = document.createElement('div');
      const remove = document.createElement('button');
      remove.type = 'button'; remove.className = 'quiet'; remove.textContent = hooks.text('directForget');
      remove.onclick = async () => {
        try { await direct('forget', h.id); }
        catch { hooks.toast(hooks.text('cloudStorageError')); return; }
        get('#direct-rename')?.remove();
        if (remembered === h.id) remember('');
        if (picker.value === h.id) picker.value = supportsLocal ? 'local' : 'external';
        if (lastTest === h.id) { lastTest = ''; get('#direct-report').hidden = get('.ready-actions').hidden = get('#test-host').hidden = true; }
        get('#direct-status').textContent = '';
        await refresh();
      };
      const label = document.createElement('span');
      const online = hosts.some(r => r.id === h.id);
      const ready = online ? hooks.text(h.unbounded || h.sessions! < h.capacity! ? 'directReady' : 'directBusy')
        : h.reason ? directIssue({ reason: h.reason }) : hooks.text('networkOffline');
      label.textContent = [h.name.slice(0, 60), ready].join(' · ');
      if (h.device) {
        const details = document.createElement('small');
        details.textContent = [h.peer && 'WUT2', h.device, online && h.sessions + '/' + (h.unbounded ? '∞' : h.capacity),
          h.persistent === false && hooks.text('peerTemporary')].filter(Boolean).join(' · ');
        label.append(details);
      }
      const edit = document.createElement('button');
      edit.type = 'button'; edit.className = 'quiet'; edit.textContent = hooks.text('directRename');
      edit.onclick = () => rename(h);
      const test = document.createElement('button');
      test.type = 'button'; test.textContent = hooks.text('checkHost');
      test.onclick = () => inspect(h.id);
      const use = document.createElement('button');
      use.type = 'button'; use.textContent = hooks.text('useHost'); use.disabled = !online;
      use.onclick = () => {
        picker.value = h.id;
        picker.dispatchEvent(new Event('change'));
        get<HTMLDetailsElement>('#cloud-play').open = false;
      };
      row.append(label, use, test, edit, remove);
      return row;
    }));
    discovery = !navigator.onLine ? 'networkOffline' : !paired.length && origins?.length === 0 ? 'gatewayMissing'
      : !rows ? 'gatewayOffline' : !available ? 'noHosts'
      : rows.some(h => h.unbounded || h.sessions! < h.capacity!) ? 'hostsOnline' : 'hostsBusy';
    const old = remembered && paired.some(h => h.id === remembered) ? remembered : picker.value;
    const prior = picker.selectedOptions[0]?.label;
    picker.querySelectorAll('option[data-device]').forEach(o => o.remove());
    for (const h of hosts) {
      const stats = [Number.isFinite(h.ping) && h.ping + ' ms', Number.isFinite(h.cores) && h.cores + ' CPU',
        Number.isFinite(h.cpuPercent) && Math.round(h.cpuPercent!) + '%', h.gpu,
        Number.isFinite(h.freeMiB) && Math.round(h.freeMiB!) + (h.totalMiB ? '/' + h.totalMiB : '') + ' MiB',
        Number.isFinite(h.sessions) && h.sessions + '/' + (h.unbounded ? '∞' : h.capacity ?? '?') + ' tabs',
        typeof h.status === 'string' && h.status].filter(Boolean);
      const option = new Option([h.name.slice(0, 60), ...stats].join(' · '), h.id);
      option.dataset.device = h.name.slice(0, 60);
      picker.add(option);
    }
    // A vanished explicit selection must never silently route the next tab elsewhere.
    if (validHost(old) && old !== 'auto' && !hosts.some(h => h.id === old)) {
      const offline = new Option((paired.find(h => h.id === old)?.name || prior?.split(' · ')[0] || old) + ' · Offline', old);
      offline.dataset.device = old;
      offline.disabled = true;
      picker.add(offline);
    }
    picker.value = old;
    if (lastTest && !running && !endScan) {
      // The active tab can recover before the shell's next directory poll.
      // Only offer play for a saved, independently reverified Direct host.
      get('.ready-actions').hidden = get('#test-host').hidden =
        !paired.some(h => h.id === lastTest && h.status === 'Online') || !hosts.some(h => h.id === lastTest);
    }
    showStatus();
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
      const covered = document.hidden || !!document.querySelector('dialog[open], #cloud-play[open]');
      for (const [id, pane] of native) {
        const rect = pane.querySelector('.native-view')!.getBoundingClientRect();
        const x = Math.ceil(Math.max(area.left, rect.left));
        const y = Math.ceil(Math.max(area.top, rect.top));
        const width = Math.floor(Math.min(area.right, rect.right) - x);
        const height = Math.floor(Math.min(area.bottom, rect.bottom) - y);
        const bounds = !covered && width > 0 && height > 0 ? { x, y, width, height, clip: keyboard?.top } : null;
        const next = JSON.stringify(bounds);
        if (lastBounds.get(id) === next) continue;
        lastBounds.set(id, next);
        void desktop.bounds(id, bounds).catch(() => lastBounds.delete(id));
      }
    });
  }
  const displayFrames = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const frame = entry.target as HTMLIFrameElement;
      if (frame.isConnected) frame.contentWindow?.wutTab?.visible(entry.isIntersecting);
    }
  });
  const resize = new ResizeObserver(layout);
  if (desktop) {
    desktop.onState(nativeState);
    desktop.onKeyboard((id, kind) => {
      const pane = native.get(id);
      if (!pane?.getClientRects().length || document.hidden || document.querySelector('dialog[open]')) return;
      if (!kind) window.WutKeyboard.hide();
      else command(pane, 'keyboard', '', kind);
    });
    window.addEventListener('resize', layout);
    window.addEventListener('wut-keyboard-height', layout);
    document.addEventListener('visibilitychange', layout);
    document.addEventListener('scroll', layout, true);
    new MutationObserver(layout).observe(document.documentElement, {
      attributes: true, childList: true, subtree: true, attributeFilter: ['hidden', 'open'],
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
      if (!restored) void desktop.create(id, url, launcherId, pane.dataset.instance).then(data => {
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
      frame.src = network + 'unified.html#' + new URLSearchParams({ host: target, url, id, toolbar: 'pane', lang: document.documentElement.lang });
      frame.addEventListener('load', () => {
        const win = frame.contentWindow;
        if (!win?.wutTab) { failed(); return; }
        win.document.documentElement.classList.toggle('wut-floating', document.body.classList.contains('floating-tabs'));
        displayFrames.observe(frame);
        const update = () => {
          const info = win.wutTab?.info();
          if (!cloud.has(id) || !info) return;
          const previous = pane.dataset.status;
          pane.dataset.status = info.status;
          if (info.status === 'Online' && previous && ['Recovering', 'Offline', 'Unreachable'].includes(previous) &&
              launcherId === hooks.profile() && (refreshing || paired.some(h => h.status !== 'Online'))) {
            // Re-check the directory. Never infer a grant or switch machines
            // based on a frame. refresh() coalesces simultaneous recoveries.
            void refresh();
          }
          pane.querySelector<HTMLElement>('.pane-label')!.title = info.status;
          state(pane, info.url, info.title, String(info.host || 'Cloud').slice(0, 60));
        };
        const signal = pane.querySelector<HTMLButtonElement>('[data-connection]')!;
        win.addEventListener('wut-details', event => {
          signal.setAttribute('aria-expanded', String((event as CustomEvent).detail === true));
        });
        signal.onclick = () => { void win.wutTab?.connection().catch(failed); };
        win.addEventListener('wut-location', update);
        win.addEventListener('wut-direct-step', event => {
          if (cloud.has(id) && launcherId === hooks.profile() && !pane.hidden) {
            const { machine, step } = (event as CustomEvent).detail;
            report.session(machine, id, step);
          }
        });
        win.addEventListener('wut-keyboard-height', () => {
          if (frame.isConnected && !pane.hidden) window.dispatchEvent(new Event('wut-keyboard-height'));
        });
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

  function command(pane: HTMLElement, action: Address | 'navigate' | 'close', url = '', kind = 'text') {
    const id = pane.dataset.tabId!;
    if (pane.dataset.kind === 'desktop' && desktop) {
      if (action === 'close') {
        resize.unobserve(pane.querySelector('.native-view')!);
        native.delete(id); lastBounds.delete(id);
      }
      if (action === 'keyboard') {
        window.WutKeyboard.open({
          kind,
          live: () => native.has(id) && !!pane.getClientRects().length,
          read: async () => (await desktop.control(id, {op:'preview'})).preview,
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
      if (action === 'close') { displayFrames.unobserve(frame); cloud.delete(id); save(); }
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
  function diagnose() {
    const target = paired.find(h => h.id === picker.value) ?? paired[0];
    if (target) inspect(target.id);
    else report.begin();
  }
  return { attach, command, layout, nativeState, saved, showStatus, restoreChoice, diagnose, tested: () => lastTest };
}

function bindSettings(bridge: Desktop, hooks: Hooks) {
  document.querySelector<HTMLElement>('#desktop-settings')!.hidden = false;
  document.querySelector<HTMLElement>('#install-panel')!.hidden = true;
  const sharing = document.querySelector<HTMLInputElement>('#share-host')!;
  const status = document.querySelector<HTMLElement>('#host-status')!;
  const panel = document.createElement('section');
  const code = document.createElement('textarea');
  code.readOnly = true;
  code.rows = 3;
  code.setAttribute('aria-label', 'Connection Code');
  const image = document.createElement('img');
  image.alt = 'QR';
  image.width = 264;
  const buttonInvite = document.createElement('button');
  buttonInvite.textContent = document.documentElement.lang === 'th' ? 'สร้างรหัสและ QR ใหม่' : 'Generate code and QR';
  buttonInvite.onclick = () => void bridge.inviteHost().then(() => setTimeout(refresh, 1300));
  panel.append(image, code, buttonInvite);
  panel.hidden = true;
  const preferences = document.createElement('div');
  preferences.hidden = true;
  const engine = document.createElement('select');
  const windowed = document.createElement('input');
  const autostart = document.createElement('input');
  windowed.type = autostart.type = 'checkbox';
  const field = (key: CopyKey, input: HTMLSelectElement | HTMLInputElement) => {
    const label = document.createElement('label');
    label.className = input === engine ? 'field' : 'row';
    const title = document.createElement('span');
    title.dataset.i18n = key;
    title.textContent = hooks.text(key);
    if (input === engine) label.append(title, input);
    else label.append(input, title);
    preferences.append(label);
    return label;
  };
  field('hostEngine', engine);
  const showWindows = field('hostWindowed', windowed);
  const startAtLogin = field('hostAutostart', autostart);
  const switchLabel = sharing.closest('label')!;
  switchLabel.before(preferences);
  switchLabel.after(panel);
  const names: Record<string, string> = { chromium: 'Chromium', chrome: 'Google Chrome', edge: 'Microsoft Edge',
    bundled: 'Wut Chromium', managed: 'Chromium (WUT_CHROMIUM)' };
  let choices = '', dirty = false;
  preferences.onchange = () => { dirty = true; };
  const render = (state: HostState) => {
    if (state.version) for (const el of document.querySelectorAll('[data-desktop-version]')) {
      el.textContent = 'Desktop · ' + state.version;
    }
    if (state.options && state.installed) {
      preferences.hidden = false;
      const available = JSON.stringify(state.installed);
      if (available !== choices) {
        const selected = engine.value;
        choices = available;
        engine.replaceChildren(new Option('Auto', 'auto'), ...state.installed.map(id => new Option(names[id], id)));
        if (state.installed.includes(selected)) engine.value = selected;
      }
      showWindows.hidden = !state.canShowWindows;
      startAtLogin.hidden = !state.canAutostart;
      if (!dirty || state.enabled) {
        engine.value = state.installed.includes(state.options.engine) ? state.options.engine : 'auto';
        windowed.checked = !!state.canShowWindows && state.options.windowed;
        autostart.checked = !!state.canAutostart && state.options.autostart;
        dirty = false;
      }
      engine.disabled = windowed.disabled = autostart.disabled = state.enabled;
    }
    panel.hidden = state.status !== 'Listening';
    image.hidden = code.hidden = !state.code;
    if (state.code !== code.value) code.value = state.code ?? '';
    if (state.qr && image.src !== state.qr) image.src = state.qr;
    sharing.checked = state.enabled;
    status.textContent = [state.status, state.service, state.reason].filter(Boolean).join(' · ');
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
    try {
      const options = sharing.checked && !preferences.hidden
        ? { engine: engine.value, windowed: windowed.checked, autostart: autostart.checked } : undefined;
      render(await bridge.setHost(sharing.checked, options));
    }
    catch { status.textContent = 'Unreachable'; sharing.checked = !sharing.checked; }
    finally { sharing.disabled = false; }
  };
  const button = document.querySelector<HTMLButtonElement>('#desktop-update')!;
  const result = document.querySelector<HTMLElement>('#desktop-result')!;
  const channel = document.createElement('select');
  const tr = (en: string, th: string) => document.documentElement.lang === 'th' ? th : en;
  channel.setAttribute('aria-label', tr('Desktop update channel', 'ช่องทางอัปเดต Desktop'));
  for (const [value, label] of [['stable', 'Stable'], ['preview', 'Preview'],
    ['previous', tr('Earlier Stable', 'Stable รุ่นก่อนหน้า')]]) {
    channel.add(new Option(label, value));
  }
  button.before(channel);
  channel.onchange = () => { result.replaceChildren(); };
  button.onclick = async () => {
    button.disabled = channel.disabled = true;
    result.textContent = hooks.text('checkingUpdate');
    try {
      const selected = channel.value as Channel;
      const update = await bridge.checkUpdates(selected);
      const tag = update.tag;
      if (!update.available) {
        result.textContent = selected === 'previous' ? tr('No earlier Stable found.', 'ไม่พบ Stable รุ่นก่อนหน้า') : hooks.text('noUpdate');
      } else if (!update.verified || !tag) {
        result.textContent = hooks.text('updateFailed');
      } else {
        result.textContent = tag;
        if (update.notes) {
          const notes = document.createElement('details');
          const summary = document.createElement('summary');
          summary.textContent = tr('Release notes', 'รายละเอียดการเปลี่ยนแปลง');
          notes.append(summary, update.notes);
          result.append(notes);
        }
        const download = document.createElement('button');
        if (selected === 'previous') {
          const label = document.createElement('label');
          const acknowledge = document.createElement('input');
          acknowledge.type = 'checkbox';
          label.append(acknowledge, tr('Download only. Back up profiles before installing. An older version may not read current sessions or paired devices.',
            'ดาวน์โหลดเท่านั้น สำรองโปรไฟล์ก่อนติดตั้ง รุ่นเก่าอาจอ่านเซสชันหรือเครื่องที่จับคู่ไว้ไม่ได้'));
          result.append(label);
          download.disabled = true;
          acknowledge.onchange = () => { download.disabled = !acknowledge.checked; };
        }
        download.textContent = hooks.text('verifiedDownload') + ' · ' + tag;
        download.onclick = async () => {
          button.disabled = channel.disabled = true;
          result.textContent = hooks.text('checkingUpdate');
          try { await bridge.downloadUpdate(tag); result.textContent = hooks.text('installerReady'); }
          catch { result.textContent = hooks.text('updateFailed'); }
          finally { button.disabled = channel.disabled = false; }
        };
        result.append(' ', download);
      }
    } catch { result.textContent = hooks.text('updateFailed'); }
    finally { button.disabled = channel.disabled = false; }
  };
}
