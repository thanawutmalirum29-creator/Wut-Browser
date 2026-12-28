import { initialQuality, type Stream } from './stream-quality';
import { gameButton } from './game-screens';
import { appButton, listApps, type GameTab } from './shared-apps';
import { connectionReport, explanation, type Step } from './direct-diagnostics';
import { diagnosticParameters } from './update-center';
import { scanCamera } from './direct-camera';
import { validateUrl } from './model';
import type { CopyKey } from './i18n';
import type { QualityBridge } from './desktop-quality';

interface LocalTab {
  id: string; url: string; title: string; profileId: string; launcherId: string;
  profileBound?: boolean; status?: string; canGoBack?: boolean; canGoForward?: boolean;
}
type Control = Record<string, unknown>;
type HostState = { receivers?: {id:string;code:string}[]; code?: string; qr?: string; enabled: boolean; status: string; reason?: string };
type Update = { available: boolean; verified: boolean; version: string; url?: string; reason?: string };
type FullscreenState = { window: boolean; website: boolean };
interface Desktop {
  linuxWindowPicker: boolean;
  windowShare(mode: 'sample' | 'linux' | 'stop-linux', language: string): Promise<void>;
  quality: QualityBridge;
  load(): Promise<LocalTab[]>;
  blockAds(enabled?: boolean): Promise<boolean>;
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
  fullscreen(action: 'get' | 'enter' | 'exit' | 'toggle'): Promise<FullscreenState>;
  onFullscreen(callback: (state: FullscreenState) => void): void;
  onGesture(callback: (type: string, x: number, y: number) => void): void;
  onState(callback: (state: LocalTab) => void): void;
  onKeyboard(callback: (id: string, kind: string) => void): void;
  setHost(enabled: boolean): Promise<HostState>;
  inviteHost(): Promise<void>;
  revokeHostDevice(device:string): Promise<void>;
  hostStatus(): Promise<HostState>;
  checkUpdates(): Promise<Update>;
  downloadUpdate(): Promise<void>;
  installUpdate(): Promise<boolean>;
  streamProfile(): Promise<{payload:string; signature:string}>;
}
type RemoteState = { blockChallenge?: boolean; url: string; title: string; host: string; status: string };
interface Receiver extends Stream {
  checkpoint():Promise<unknown>;
  changeChallenge(enabled:boolean):Promise<boolean>;
  roomReady(): boolean;
  roomTap(x:number,y:number): Promise<boolean>;
  gameSize(): {width:number;height:number}|null;
  setGameSize(width:number,height:number): boolean;
  navigate(url: string): void;
  back(): void;
  forward(): void;
  reload(): void;
  close(): void | Promise<unknown>;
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
      readonly useSystem: boolean;
      focusLocal(el: HTMLInputElement): void;
      selectSystem(enabled: boolean): void;
      open(target: { kind: string; live(): boolean; read?(): Promise<unknown>; send(command: Control): Promise<boolean | string> }): void;
      hide(): void;
    };
  }
}
export const desktop = window.wutDesktop;
let blockAds = true;
export async function adPreference(value?: boolean): Promise<boolean> {
  if (desktop) blockAds = await desktop.blockAds(value);
  else {
    if (value !== undefined) localStorage.setItem('wut-ad-filter', value ? 'on' : 'off');
    blockAds = localStorage.getItem('wut-ad-filter') !== 'off';
  }
  return blockAds;
}
export const useScannerSite = location.origin === 'https://wut-browser-web.pages.dev';
export const supportsLocal = Boolean(desktop) || 'credentialless' in HTMLIFrameElement.prototype;
const network = import.meta.env.BASE_URL + 'network/';
const validHost = (value: unknown): value is string =>
  typeof value === 'string' && (value === 'auto' || /^[a-f0-9]{64}$/.test(value));
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

type Host = { gameScreens?: boolean; appShare?: string; updateAllowed?: boolean; updateState?: string; peer?: boolean; persistent?: boolean; id: string; name: string; reason?: string; device?: string; cores?: number; sessions?: number; ping?: number;
  version?: string; swapMiB?: number; freeMiB?: number; totalMiB?: number; status?: string; gpu?: string; unbounded?: boolean; capacity?: number | null; cpuPercent?: number };
interface CloudTab {
  id: string; target: string; launcherId: string; url: string;
  resumeHost?: string; cold?: boolean;
}
type Address = 'back' | 'forward' | 'reload' | 'keyboard';
type Hooks = {
  text(key: CopyKey): string;
  toast(value: string): void;
  changed(): void;
  playApp(tab:GameTab): void;
  playAll(tabs:GameTab[]): void;
  forgetApps(host:string): void;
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
  const sendApp = (value:Record<string,unknown>)=>direct('sharedApp',value);
  const peer = (h:Host)=>({host:h.id,label:h.name,device:h.device!});
  const entry = (h:Host)=>appButton(peer(h), h.appShare!, sendApp, hooks.playApp, hooks.playAll);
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
    paired = [];
    get('#direct-saved').replaceChildren();
    get('#start-games').replaceChildren();
    get('#paired-games').replaceChildren();
    get('#direct-report').hidden = get('.ready-actions').hidden = get('#test-host').hidden = true;
    void refresh();
  }
  let origins: string[] | undefined;
  let discovery: CopyKey = 'findingHosts';
  let available = 0;
  const tabStatus = (h: Host) => hooks.text(h.unbounded || h.sessions! < h.capacity! ? 'directReady' : 'directBusy');
  const showStatus = () => {
    const summary = hooks.text(discovery) + (available ? ' · ' + available : '');
    get('#cloud-status').textContent = summary;
    const selected = paired.find(h => h.id === picker.value);
    get('#cloud-mode').textContent = selected ? selected.name + ' · ' +
      (selected.status === 'Online' ? tabStatus(selected) : hooks.text('directUnavailable')) : summary;
    if (!get('#direct-report').hidden) report.render();
    const choice = picker.selectedOptions[0];
    get('#start-destination').textContent = choice?.dataset.device || choice?.textContent || hooks.text('tabUnavailable');
    get<HTMLButtonElement>('#start-wolves').disabled = !choice || choice.disabled;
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
  let showScanner: (auto?: boolean) => void;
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
      if (file) {
        closeScanner();
        panel.open = true;
        void pair(file);
      }
    };
    const camera = get<HTMLButtonElement>('#direct-camera');
    const video = get<HTMLVideoElement>('#camera-view');
    const retry = get<HTMLButtonElement>('#direct-retry');
    const panel = get<HTMLDetailsElement>('#cloud-play');
    const screen = get<HTMLDialogElement>('#qr-screen');
    const start = get<HTMLButtonElement>('#qr-start');
    const hint = get('#qr-hint');
    const canScan = !desktop && !!navigator.mediaDevices?.getUserMedia;
    function stop() {
      endScan?.();
      endScan = undefined;
      start.hidden = !canScan;
    }
    function closeScanner() {
      stop();
      screen.close();
    }
    function begin() {
      if (!canScan || endScan || !screen.open) return;
      start.hidden = true;
      hint.textContent = '';
      endScan = scanCamera(video, code => {
        closeScanner();
        panel.open = true;
        void pair(undefined, code);
      }, () => {
        stop();
        hint.textContent = explanation({ reason: 'camera' });
      });
    }
    showScanner = (auto = true) => {
      if (running) { panel.open = true; return; }
      window.WutKeyboard.hide();
      stop();
      hint.textContent = canScan ? '' : explanation({ reason: 'camera' });
      screen.showModal();
      if (auto) begin();
    };
    camera.hidden = !canScan;
    camera.onclick = () => showScanner();
    start.onclick = begin;
    get('#qr-back').onclick = closeScanner;
    get('#qr-image').onclick = () => { stop(); image.click(); };
    get('#qr-manual').onclick = () => {
      closeScanner();
      panel.open = get<HTMLDetailsElement>('#manual-pair').open = true;
      get('#direct-code').focus();
    };
    screen.oncancel = stop;
    screen.onclose = () => { if (!screen.open) stop(); };
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
    window.addEventListener('pagehide', stop);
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
      let peerCode = false;
      let failedStep: Step | undefined;
      get('.ready-actions').hidden = get('#test-host').hidden = true;
      const toggle = get('#show-report');
      const detailed = op === 'inspect';
      if (detailed !== !get('#report-body').hidden) toggle.click();
      try {
        const input = id || (file ? await readQR(file) : code);
        if (profile !== hooks.profile()) return;
        peerCode = op === 'pair' && input.startsWith('WUT2.');
        if (peerCode) report.begin(id, true);
        const host = await direct(op, input, step => {
          if (step.state === 'FAIL') failedStep = step;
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
        if (['invalid','qr','worker'].includes(failure.reason ?? '')) report.update({ stage: 'code', state: 'FAIL', reason: failure.reason });
        const pairing = peerCode && failedStep?.stage === 'pair';
        status.textContent = pairing && failedStep?.reason === 'peer' ? explanation(failedStep) : directIssue(failure);
        if (get('#report-body').hidden) toggle.click();
        panel.scrollTop = 0;
        void refresh();
      } finally { running = scan.disabled = connect.disabled = camera.disabled = retry.disabled = false; }
    }
    picker.addEventListener('focus', refresh);
    picker.addEventListener('change', () => {
      remember(paired.some(h => h.id === picker.value) ? picker.value : '');
      void shortcuts();
      showStatus();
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
        hooks.forgetApps(h.id);
        if (remembered === h.id) remember('');
        if (picker.value === h.id) picker.value = supportsLocal ? 'local' : 'external';
        if (lastTest === h.id) { lastTest = ''; get('#direct-report').hidden = get('.ready-actions').hidden = get('#test-host').hidden = true; }
        get('#direct-status').textContent = '';
        await refresh();
      };
      const label = document.createElement('span');
      const online = hosts.some(r => r.id === h.id);
      const ready = online ? tabStatus(h)
        : h.reason ? directIssue({ reason: h.reason }) : hooks.text('networkOffline');
      label.textContent = [h.name.slice(0, 60), ready].join(' · ');
      if (h.device) {
        const details = document.createElement('small');
        details.textContent = [h.peer && 'WUT2', h.device, h.version, h.updateState, online && h.sessions + '/' + (h.unbounded ? '∞' : h.capacity),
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
      row.append(label);
      if (online && h.peer && h.gameScreens && h.device) {
        row.append(gameButton(h.id, h.name, h.device, value => direct('gameScreens', value)));
      }
      if (online && h.peer && h.appShare && h.device) {
        row.append(entry(h));
      }
      row.append(use, test, edit, remove);
      if (online && h.updateAllowed === true && !h.peer) {
        const th = document.documentElement.lang === 'th';
        const update = document.createElement('button');
        update.type = 'button';
        update.textContent = th ? 'อัปเดต Cloud Host' : 'Update Cloud Host';
        update.disabled = h.sessions !== 0 || h.updateState === 'pending';
        if (h.updateState === 'pending') use.disabled = true;
        update.onclick = async () => {
          if (!confirm(th ? 'ตรวจ Stable และรีสตาร์ตเครื่องนี้หากมีอัปเดตที่ตรวจสอบแล้วหรือไม่' :
            'Check Stable and restart this host if a verified update is available?')) return;
          update.disabled = true;
          try { await direct('update', h.id); await refresh(); }
          catch { update.textContent = th ? 'เครื่องไม่ว่าง · ลองอีกครั้ง' : 'Host unavailable · Retry'; update.disabled = false; }
        };
        row.append(update);
      }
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
    get('#host-apps-now').hidden = !paired.some(h => h.id===lastTest && h.appShare && h.status==='Online');
    showStatus();
    void shortcuts();
  }

  // Ask only the selected Android receiver grant for its live catalog. The
  // main launcher, new-tab dialog and pairing panel share the same buttons.
  let listing = 0;
  async function shortcuts() {
    const targets = ['#start-games','#new-games','#paired-games'].map(selector=>document.querySelector<HTMLElement>(selector))
      .filter((el): el is HTMLElement=>!!el);
    const version = ++listing;
    const profile = hooks.profile();
    const rows = paired.filter(h=>h.peer && h.status==='Online' && h.device && h.appShare && !['unsupported','legacy'].includes(h.appShare));
    const current = document.querySelector<HTMLInputElement>('#dialog[open] input[name=target]:checked')?.value ?? picker.value;
    const host = rows.find(h=>h.id===current) ?? (!validHost(current) && rows.length===1 ? rows[0] : undefined);
    for (const target of targets) {
      if (target.dataset.host !== host?.id) {
        target.replaceChildren();
        target.dataset.host = host?.id ?? '';
      }
    }
    const apps = host && !document.hidden && targets.some(t=>t.parentElement?.getClientRects().length)
      ? await listApps(peer(host),sendApp).catch(()=>[]) : [];
    if (version!==listing || profile!==hooks.profile() || document.hidden) return;
    for (const target of targets) {
      const signature = JSON.stringify(apps.map(r=>({tab:r.tab,control:r.control})));
      if (target.dataset.items===signature && target.childElementCount===apps.length) continue;
      target.dataset.items = signature;
      target.replaceChildren(...apps.map(({tab,control})=>{
        const item = document.createElement('button');
        item.type = 'button';
        item.textContent = (tab.fullDisplay ? (document.documentElement.lang==='th'?'เปิดทั้งโทรศัพท์':'Open entire phone')+' · '+(tab.fullMode==='video'?'H.264':'JPEG')+' · '+(control?(document.documentElement.lang==='th'?'อนุญาตควบคุม':'Control allowed'):(document.documentElement.lang==='th'?'ดูอย่างเดียว':'View only')) : tab.name) + (host?.id===current ? '' : ' · '+tab.label);
        item.title = tab.label + ' · ' + tab.device;
        item.onclick = () => { if (profile===hooks.profile()) hooks.playApp(tab); };
        return item;
      }));
    }
  }
  setInterval(()=>{
    if (!document.hidden && document.querySelector('#start-shortcuts:not([hidden]), #dialog[open] #new-games, #cloud-play[open]')) void shortcuts();
  },4000);
  async function scanIfNew() {
    const saved = await direct('saved').catch(()=>[]) as Host[];
    if (!saved.length && !document.hidden && !document.querySelector('dialog[open]')) showScanner(false);
  }

  function state(pane: HTMLElement, url: string, title: string, source: string) {
    try { url = validateUrl(url); } catch { return; }
    const label = pane.querySelector<HTMLElement>('strong')!;
    const name = typeof title === 'string' && title ? title.slice(0, 100) : new URL(url).hostname;
    pane.dataset.caption = name;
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
    pane.dataset.profileBound = String(data.profileBound === true);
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
      pane.dataset.keyboardKind = kind;
      // Native field activation keeps hardware/IME input on that field.
      // The explicit pane button remains the only way to open Wut Keyboard.
      window.WutKeyboard.hide();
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
    const entries = new Map<string,CloudTab>();
    function merge(data:unknown, durable=false) {
      if (!Array.isArray(data)) return;
      for (const row of data) {
        if (!row || !uuid.test(row.id) || !validHost(row.target) ||
            typeof row.launcherId !== 'string' || typeof row.url !== 'string' || !row.url.startsWith('https://')) continue;
        try {
          if (validateUrl(row.url) !== row.url) continue;
          const warm = entries.get(row.id);
          if (durable) {
            if (!validHost(row.resumeHost) || row.resumeHost==='auto' ||
                (row.target!=='auto' && row.target!==row.resumeHost)) continue;
            if (warm && (warm.target !== row.target || warm.launcherId !== row.launcherId)) continue;
            entries.set(row.id,{...row,url:warm?.url ?? row.url,cold:!warm});
          } else if (!warm) entries.set(row.id,{id:row.id,target:row.target,url:row.url,launcherId:row.launcherId});
        } catch { /* Preserve the remaining records. */ }
      }
    }
    try {
      merge(desktop ? await desktop.loadCloudTabs() : JSON.parse(sessionStorage.getItem('wut.cloud.tabs.v1') || '[]'));
    } catch { hooks.toast(hooks.text('storageProblem')); }
    if (!desktop) {
      try { merge(await direct('tabIndex'),true); }
      catch { hooks.toast(hooks.text('tabStorageWarning')); }
    }
    return [...entries.values()];
  }
  async function forgetResume(pane:HTMLElement) {
    const {tabId:id,launcherId:profile,resumeHost:host} = pane.dataset;
    if (!desktop && host && id && profile) {
      try { await direct('forgetTab',{id,host,profile}); }
      catch { hooks.toast(hooks.text('storageProblem')); }
    }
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
      if (pane.dataset.game || pane.dataset.size) {
        // Insert a sized, blank frame first. Fast cached documents can otherwise
        // run their first script before Chromium commits the frame's bounds.
        const [w,h] = (pane.dataset.size || '360x800').split('x');
        frame.width = w; frame.height = h;
        requestAnimationFrame(() => {
          if (!frame.isConnected || frame.hasAttribute('src')) return;
          frame.getBoundingClientRect();
          frame.src = url;
        });
      } else frame.src = url;
    } else {
      pane.dataset.kind = 'cloud';
      cloud.set(id, { id, launcherId, target, url });
      if (!restored || pane.dataset.resumeHost) save();
      frame.src = network + 'unified.html#' + new URLSearchParams({ ...diagnosticParameters(),
        ...(!desktop ? {launcher:launcherId, ...(pane.dataset.resumeHost ? {resumeHost:pane.dataset.resumeHost} : {})} : {}),
        blockAds: blockAds ? '1' : '0', host: target, url, id, ...(pane.dataset.game ? {game:'1'} : {}), ...(pane.dataset.size ? {preset:pane.dataset.size} : {}), toolbar: 'pane', ...(!desktop ? {quality:'1', ...initialQuality(launcherId)} : {}), lang: document.documentElement.lang });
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
        if (desktop) signal.onclick = () => { void win.wutTab?.connection().catch(failed); };
        else win.addEventListener('pointerdown',()=>pane.dispatchEvent(new Event('wut-control',{bubbles:true})),true);
        win.addEventListener('wut-tab-storage-error', () => hooks.toast(hooks.text('tabStorageWarning')));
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
          kind: pane.dataset.keyboardKind || kind,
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
      if (receiver) return Promise.resolve(receiver[action](url)).catch(failed);
      else if (action === 'reload') frame.src = frame.src;
      else if (action === 'close') return forgetResume(pane);
      else failed();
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
  function hostApps(preferred = picker.value) {
    const rows = paired.filter(h => h.status === 'Online' && h.peer && h.device && h.appShare);
    const requested = rows.find(h => h.id === preferred);
    // An explicit game host can disappear from the saved list. Never open
    // the only other available host in its place.
    const pinned = validHost(preferred) && preferred !== 'auto';
    if (!requested && (pinned || !rows.length)) {
      if (pinned) get('#direct-status').textContent = document.documentElement.lang === 'th'
        ? 'โฮสต์ที่เลือกไม่พร้อมแชร์แอป ตรวจการเชื่อมต่อและสิทธิ์ที่โฮสต์'
        : 'The selected host cannot share apps. Check its connection and permissions.';
      get<HTMLDetailsElement>('#cloud-play').open = true;
      void refresh();
      return;
    }
    get<HTMLDetailsElement>('#cloud-play').open = false;
    if (requested || rows.length === 1) { entry(requested ?? rows[0]).click(); return; }
    const dialog = document.createElement('dialog');
    dialog.className = 'room-dialog';
    const title = document.createElement('h2');
    title.textContent = document.documentElement.lang === 'th' ? 'เล่นแอปบนโฮสต์' : 'Play host apps';
    dialog.append(title);
    for (const row of rows) {
      const button = document.createElement('button');
      button.textContent = row.name + ' · ' + row.device;
      button.onclick = () => { dialog.close(); entry(row).click(); };
      dialog.append(button);
    }
    const close = document.createElement('button');
    close.textContent = document.documentElement.lang === 'th' ? 'ปิด' : 'Close';
    close.onclick = () => dialog.close();
    dialog.append(close);
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  }
  return { scan: showScanner!, scanIfNew, shortcuts, sendApp, hostApps, attach, command, layout, nativeState, saved, forgetResume, showStatus, restoreChoice, diagnose, tested: () => lastTest };
}

function bindSettings(bridge: Desktop, hooks: Hooks) {
  const windows = document.querySelector<HTMLElement>('#window-sharing')!;
  windows.hidden = !bridge.windowShare;
  const message = windows.querySelector('output')!;
  const stop = windows.querySelector<HTMLButtonElement>('#stop-linux')!;
  stop.onclick = () => void bridge.windowShare('stop-linux', document.documentElement.lang)
    .catch(() => { message.textContent = hooks.text('windowUnavailable'); });
  for (const mode of ['sample', 'linux'] as const) {
    const open = windows.querySelector<HTMLButtonElement>('#share-' + mode)!;
    open.hidden = mode === 'linux' && !bridge.linuxWindowPicker;
    open.onclick = async () => {
      message.textContent = '';
      open.disabled = true;
      if (mode === 'linux') stop.hidden = false;
      try { await bridge.windowShare(mode, document.documentElement.lang); }
      catch { message.textContent = hooks.text(mode === 'linux' ? 'windowUnsupported' : 'windowUnavailable'); }
      finally {
        open.disabled = false;
        if (mode === 'linux') stop.hidden = true;
      }
    };
  }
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
  buttonInvite.textContent = document.documentElement.lang === 'th' ? 'เปลี่ยน QR และตัดทุกเครื่อง' : 'Replace QR and revoke all';
  buttonInvite.onclick = () => {
    if (confirm(document.documentElement.lang === 'th' ? 'เปลี่ยน QR ตัดทุกเครื่อง และปิดแท็บของผู้รับทั้งหมดใช่ไหม' :
      'Replace the QR, revoke every device and close all guest tabs?')) void bridge.inviteHost().then(() => setTimeout(refresh, 1300));
  };
  const receivers = document.createElement('div');
  panel.append(image, code, buttonInvite, receivers);
  let removing = false;
  let receiverList = '';
  panel.hidden = true;
  status.after(panel);
  const render = (state: HostState) => {
    panel.hidden = state.status !== 'Listening';
    image.hidden = code.hidden = !state.code;
    if (state.code !== code.value) code.value = state.code ?? '';
    if (state.qr && image.src !== state.qr) image.src = state.qr;
    const thai = document.documentElement.lang === 'th';
    const signature = JSON.stringify([state.receivers,thai]);
    if (receiverList !== signature && !removing) {
      receiverList = signature;
      receivers.replaceChildren();
      for (const device of state.receivers ?? []) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = (thai ? 'ลบเครื่องรับ ' : 'Remove receiver ') + device.code + ' · Web ' + device.id.slice(0,16);
        remove.onclick = async () => {
          if (removing || !confirm(thai ? 'ลบเครื่องนี้และเปลี่ยน QR หรือไม่ เครื่องอื่นยังใช้งานได้' :
              'Remove this receiver and rotate the QR? Other paired devices retain access.')) return;
          removing = true;
          remove.disabled = true;
          try { await bridge.revokeHostDevice(device.id); refresh(); }
          catch { status.textContent = thai ? 'ยังยืนยันการลบไม่ได้' : 'Removal unconfirmed'; }
          finally { removing = false; remove.disabled = false; }
        };
        receivers.append(remove);
      }
    }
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
          const th = document.documentElement.lang === 'th';
          try {
            download.textContent = th ? 'กำลังดาวน์โหลด…' : 'Downloading…';
            await bridge.downloadUpdate();
            result.textContent = hooks.text('installerReady');
            const install = document.createElement('button');
            install.textContent = th ? 'เปิดไฟล์ที่ตรวจแล้ว' : 'Open verified update';
            install.onclick = async () => {
              install.disabled = true;
              try { await bridge.installUpdate(); }
              catch { result.textContent = hooks.text('updateFailed'); }
              finally { install.disabled = false; }
            };
            result.append(' ', install);
          }
          catch {
            download.textContent = th ? 'ดาวน์โหลดต่อ' : 'Retry or resume';
            result.textContent = hooks.text('updateFailed');
            result.append(' ', download);
          }
          finally { download.disabled = false; }
        };
        result.append(' ', download);
      }
    } catch { result.textContent = hooks.text('updateFailed'); }
    finally { button.disabled = false; }
  };
}
