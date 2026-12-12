import { observeInstallContext, readInstallContext, type InstallContext } from './install-context';

declare const __APP_VERSION__: string;
export const APP_VERSION = __APP_VERSION__;
export interface PwaState {
  supported: boolean; offline: boolean; offlineReady: boolean; context: InstallContext; installationReported: boolean;
  installAvailable: boolean; updateAvailable: boolean; activating: boolean; error: string | null;
}
type InstallEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
const INSTALL_TIMEOUT_MS = 30_000;
const ACTIVATE_TIMEOUT_MS = 20_000;
const INSTALL_TIMEOUT_MESSAGE = 'The offline shell download did not finish within 30 seconds. It may continue in the background; try checking again.';
export interface PwaController {
  readonly state: Readonly<PwaState>; readonly ready: Promise<void>;
  subscribe(listener: () => void): () => void;
  checkForUpdate(): Promise<void>; activateUpdate(): Promise<boolean>; requestInstall(): Promise<boolean>; close(): void;
}
export function createPwaController(): PwaController {
  let state: PwaState = { supported: 'serviceWorker' in navigator && window.isSecureContext,
    offline: !navigator.onLine, offlineReady: false,
    context: readInstallContext(), installationReported: false,
    installAvailable: false, updateAvailable: false, activating: false, error: null };
  const listeners = new Set<() => void>();
  let registration: ServiceWorkerRegistration | null = null, deferredInstall: InstallEvent | null = null, closed = false;
  let checking: Promise<void> | null = null, activating: Promise<boolean> | null = null;
  let operationError: string | null = null, offlineError: string | null = null, verification = 0;
  const watched = new WeakSet<ServiceWorker>();
  const removers: (() => void)[] = [];
  const publish = (change: Partial<PwaState>) => {
    if (closed) return;
    state = { ...state, ...change };
    for (const listener of listeners) { try { listener(); } catch (problem) { console.error('PWA observer failed', problem); } }
  };
  function listen(target: EventTarget, name: string, callback: EventListener) {
    target.addEventListener(name, callback); removers.push(() => target.removeEventListener(name, callback));
  }
  const explain = (problem: unknown, fallback: string) => problem instanceof Error ? problem.message : fallback;
  const reportOperation = (problem: string | null) => { operationError = problem; publish({ error: operationError ?? offlineError }); };
  function beforeDeadline<T>(work: Promise<T>, deadline: number, failure: string): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(failure)), Math.max(0, deadline - Date.now()));
      work.then(value => { clearTimeout(timer); resolve(value); }, problem => { clearTimeout(timer); reject(problem); });
    });
  }
  function waitForWorker(worker: ServiceWorker, target: 'installed' | 'activated', deadline: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const finished = (problem?: Error) => {
        clearTimeout(timer); worker.removeEventListener('statechange', changed);
        if (problem) reject(problem); else resolve();
      };
      const changed = () => {
        if (worker.state === 'redundant') finished(new Error(target === 'installed' ? 'The offline shell could not finish installing. Try checking again.' : 'The requested update became unavailable before activation. Try checking again.'));
        else if (worker.state === 'activated' || target === 'installed' && ['installed', 'activating'].includes(worker.state)) finished();
      };
      const timer = setTimeout(() => finished(new Error(target === 'installed' ? INSTALL_TIMEOUT_MESSAGE : 'Update activation did not complete within 20 seconds.')), Math.max(0, deadline - Date.now()));
      worker.addEventListener('statechange', changed); changed();
    });
  }
  const message = (worker: ServiceWorker, type: string): Promise<Record<string, unknown>> => new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => { channel.port1.close(); reject(new Error('The offline shell did not acknowledge readiness.')); }, 10_000);
    channel.port1.onmessage = event => { clearTimeout(timer); channel.port1.close(); resolve(event.data); };
    try { worker.postMessage({ type }, [channel.port2]); }
    catch (problem) { clearTimeout(timer); channel.port1.close(); reject(problem); }
  });
  async function verifyOffline() {
    const observedVersion = ++verification, active = registration?.active;
    if (!active) { publish({ offlineReady: false }); return; }
    try {
      const observed = await message(active, 'WUT_SHELL_STATUS');
      if (observed.type !== 'WUT_SHELL_STATUS' || observed.ready !== true) throw new Error('The complete offline app shell is not cached.');
      if (verification !== observedVersion || registration?.active !== active) return;
      offlineError = null; publish({ offlineReady: true, error: operationError });
    } catch (problem) {
      if (verification !== observedVersion || registration?.active !== active) return;
      offlineError = explain(problem, 'Offline readiness could not be verified.');
      publish({ offlineReady: false, error: operationError ?? offlineError });
    }
  }
  function watch(worker: ServiceWorker | null) {
    if (!worker || watched.has(worker)) return;
    watched.add(worker);
    let installed = ['installed', 'activating', 'activated'].includes(worker.state);
    const changed = () => {
      publish({ updateAvailable: !!registration?.waiting });
      if (['installed', 'activating', 'activated'].includes(worker.state)) installed = true;
      if (worker.state === 'redundant' && !installed) reportOperation('The offline shell could not finish installing. Try checking again.');
      if (worker.state === 'activated') void verifyOffline();
    };
    listen(worker, 'statechange', changed);
    changed();
  }
  listen(window, 'online', () => { publish({ offline: false }); void verifyOffline(); });
  listen(window, 'offline', () => { publish({ offline: true }); void verifyOffline(); });
  removers.push(observeInstallContext(context => publish({ context })));
  listen(window, 'beforeinstallprompt', event => {
    const candidate = event as Partial<InstallEvent>;
    if (typeof candidate.prompt !== 'function' || typeof candidate.userChoice?.then !== 'function') return;
    event.preventDefault(); deferredInstall = event as InstallEvent; publish({ installAvailable: true });
  });
  listen(window, 'appinstalled', () => {
    deferredInstall = null;
    publish({ context: readInstallContext(), installationReported: true, installAvailable: false });
  });
  const ready = (async () => {
    if (!state.supported) return;
    if (import.meta.env.DEV) { publish({ error: 'Offline installation is available in the production build.' }); return; }
    try {
      const deadline = Date.now() + INSTALL_TIMEOUT_MS;
      const url = new URL(`${import.meta.env.BASE_URL}sw.js`, location.origin);
      registration = await beforeDeadline(navigator.serviceWorker.register(url, { scope: import.meta.env.BASE_URL, updateViaCache: 'none' }), deadline, INSTALL_TIMEOUT_MESSAGE);
      if (closed) return;
      listen(registration, 'updatefound', () => watch(registration?.installing ?? null));
      watch(registration.installing); watch(registration.waiting); watch(registration.active);
      publish({ updateAvailable: !!registration.waiting });
      // A controller change updates availability only. It never reloads this or another tab.
      listen(navigator.serviceWorker, 'controllerchange', () => { publish({ updateAvailable: !!registration?.waiting }); void verifyOffline(); });
      await verifyOffline();
      const installing = registration.installing;
      if (installing) await waitForWorker(installing, 'installed', deadline);
      if (!registration.active) {
        const firstWorker = registration.waiting ?? installing;
        if (!firstWorker) throw new Error('The offline shell could not be installed. Try checking again.');
        await waitForWorker(firstWorker, 'activated', Date.now() + ACTIVATE_TIMEOUT_MS);
      }
      await verifyOffline();
    } catch (problem) { reportOperation(explain(problem, 'The offline app shell could not be registered.')); }
  })();
  return {
    get state() { return Object.freeze({ ...state }); }, ready,
    subscribe(listener) { listeners.add(listener); listener(); return () => listeners.delete(listener); },
    async checkForUpdate() {
      if (checking) return checking;
      const work = (async () => {
        await ready;
        const current = registration;
        if (closed || !current) throw new Error(state.error ?? 'Service workers are unavailable.');
        const deadline = Date.now() + INSTALL_TIMEOUT_MS;
        let candidate = current.installing;
        // Some engines resolve update() before installation; others may clear a failed
        // installer first. Retain the actual worker observed by updatefound in both cases.
        const found = () => { if (current.installing) candidate = current.installing; };
        current.addEventListener('updatefound', found);
        reportOperation(null);
        try {
          await beforeDeadline(current.update(), deadline, INSTALL_TIMEOUT_MESSAGE);
          candidate ??= current.installing;
          while (candidate) {
            const observed = candidate;
            await waitForWorker(observed, 'installed', deadline);
            if (candidate === observed) break;
          }
          publish({ updateAvailable: !!current.waiting }); reportOperation(null);
        } catch (problem) { reportOperation(explain(problem, 'Update check failed.')); throw problem; }
        finally { current.removeEventListener('updatefound', found); }
      })();
      checking = work;
      try { await work; } finally { if (checking === work) checking = null; }
    },
    async activateUpdate() {
      if (activating) return activating;
      const work = (async () => {
        await ready;
        const waiting = registration?.waiting;
        if (closed || !waiting) return false;
        publish({ activating: true }); reportOperation(null);
        try {
          // Only this explicit call requests activation. Neither controllerchange nor
          // a successful download activates a worker or reloads any open document.
          waiting.postMessage({ type: 'WUT_ACTIVATE_UPDATE' });
          await waitForWorker(waiting, 'activated', Date.now() + ACTIVATE_TIMEOUT_MS);
          publish({ updateAvailable: !!registration?.waiting }); await verifyOffline(); return true;
        } catch (problem) { reportOperation(explain(problem, 'Update activation failed.')); throw problem; }
        finally { publish({ activating: false }); }
      })();
      activating = work;
      try { return await work; } finally { if (activating === work) activating = null; }
    },
    async requestInstall() {
      const event = deferredInstall;
      if (!event) return false;
      deferredInstall = null; publish({ installAvailable: false });
      try { await event.prompt(); return (await event.userChoice).outcome === 'accepted'; }
      catch (problem) { publish({ error: problem instanceof Error ? problem.message : 'Installation prompt was unavailable.' }); return false; }
    },
    close() { closed = true; removers.forEach(remove => remove()); listeners.clear(); deferredInstall = null; },
  };
}
