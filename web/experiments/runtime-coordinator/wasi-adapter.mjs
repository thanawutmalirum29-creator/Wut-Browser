import { OwnedPackageStore } from '../wasi-packages/store.mjs';
import { PACKAGE_ID, TRUSTED_PACKAGES } from '../wasi-packages/catalog.mjs';
import { CAPABILITIES, LIMITS } from '../wasi-packages/validation.mjs';
const cancelled = signal => { if (signal?.aborted) throw new Error('preparation-cancelled'); };
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);

/** Only the two installed owned packages; no arbitrary URL, script or guest. */
export class OwnedWasiAdapter {
  id = 'wut-owned-wasi-console-v1';
  #store = new OwnedPackageStore();
  normalizeSpec(value) {
    if (!value || Object.keys(value).sort().join(',') !== 'packageId,version' || value.packageId !== PACKAGE_ID || !TRUSTED_PACKAGES.some(entry => entry.version === value.version)) throw new Error('unsupported-runtime-spec');
    return Object.freeze({ packageId: PACKAGE_ID, version: value.version });
  }
  async prepare(spec, { signal } = {}) {
    spec = this.normalizeSpec(spec); cancelled(signal);
    const installed = await this.#store.readActive(); cancelled(signal);
    if (installed.version !== spec.version) throw new Error('active-package-changed');
    const expected = TRUSTED_PACKAGES.find(entry => entry.version === spec.version), id = crypto.randomUUID();
    const worker = new Worker(new URL('./wasi-worker.mjs', import.meta.url), { type: 'module', name: 'wut-coordinated-owned-command-' + id });
    let done = false, phase = 'preparing', timer, receipt, readyResolve, readyReject, startedResolve, startedReject, resultResolve;
    const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
    // An initial postMessage exception can reach cleanup before await ready.
    // Observe that rejection immediately; await ready still receives the error.
    void ready.catch(() => {});
    const started = new Promise((resolve, reject) => { startedResolve = resolve; startedReject = reject; });
    // start() may never be called after cancellation; keep its rejection handled.
    void started.catch(() => {});
    const finished = new Promise(resolve => { resultResolve = resolve; });
    const finish = result => {
      if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener('abort', abort);
      worker.terminate(); const error = new Error(result.error ?? 'owned-command-cancelled'); readyReject(error); startedReject(error); resultResolve({ id, ...result });
    };
    const abort = () => finish({ status: 'cancelled', error: 'preparation-cancelled' });
    signal?.addEventListener('abort', abort, { once: true });
    const fail = error => finish({ status: 'failed', error });
    const preparedMatches = value => value.packageId === PACKAGE_ID && value.version === expected.version && value.packageSha256 === expected.packageSha256 && value.moduleSha256 === expected.moduleSha256 && value.linearMemoryBytes === 65536 && uuid(value.workerId) && JSON.stringify(value.granted) === JSON.stringify(CAPABILITIES);
    worker.onerror = event => { event.preventDefault(); fail('owned-worker-crashed-or-blocked'); };
    worker.onmessageerror = () => fail('invalid-worker-message');
    worker.onmessage = ({ data }) => {
      if (done) return;
      if (data?.id !== id) { fail('unexpected-worker-command'); return; }
      if (data.type === 'result' && data.status === 'failed' && typeof data.error === 'string') { fail(data.error.slice(0, 160)); return; }
      if (data.type === 'prepared' && phase === 'preparing' && preparedMatches(data)) { phase = 'prepared'; receipt = Object.freeze({ id, workerId: data.workerId, version: data.version }); readyResolve(); return; }
      if (data.type === 'started' && phase === 'starting' && data.workerId === receipt.workerId && data.version === expected.version) { phase = 'running'; startedResolve(receipt); return; }
      if (data.type === 'result' && phase === 'running' && data.status === 'completed' && preparedMatches(data) && data.workerId === receipt.workerId &&
          typeof data.stdout === 'string' && typeof data.stderr === 'string' && new TextEncoder().encode(data.stdout + data.stderr).length <= LIMITS.outputBytes &&
          Number.isSafeInteger(data.outputBytes) && data.outputBytes >= 0 && data.outputBytes <= LIMITS.outputBytes && Number.isInteger(data.exitCode) && data.exitCode >= 0 && data.exitCode <= 4294967295 &&
          Number.isFinite(data.elapsedMs) && data.elapsedMs >= 0 && data.filesystem === false && data.network === false) { finish(data); return; }
      fail('invalid-worker-phase-or-result');
    };
    timer = setTimeout(() => fail('owned-command-deadline-exceeded'), LIMITS.commandMs);
    try { cancelled(signal); const bytes = new Uint8Array(installed.rawBytes); worker.postMessage({ type: 'prepare', id, packageBytes: bytes }, [bytes.buffer]); await ready; cancelled(signal); }
    catch (error) { finish({ status: 'cancelled', error: error.message }); throw error; }
    return Object.freeze({ finished, start() { if (done || phase !== 'prepared') return Promise.reject(new Error('command-not-prepared')); phase = 'starting'; worker.postMessage({ type: 'start', id }); return started; }, close() { finish({ status: 'cancelled', error: 'explicit-command-close' }); } });
  }
  async close() { await this.#store.close(); }
}
