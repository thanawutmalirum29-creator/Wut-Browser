import { DownloadStore } from './store.mjs';
import { DOWNLOAD_LIMITS, identifier, revision, locksAvailable, packageUrl, publicRecord, resetPatch, responseMetadata, trusted, withJobLock } from './model.mjs';
import { OwnedPackageStore } from '../wasi-packages/store.mjs';
import { validatePackage } from '../wasi-packages/validation.mjs';
import { OwnedWasiAdapter } from '../runtime-coordinator/wasi-adapter.mjs';
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); void promise.catch(() => {}); return { promise, resolve, reject }; };
const code = error => typeof error?.message === 'string' && /^[a-z0-9-]{1,100}$/.test(error.message) ? error.message : 'operation-failed';

/** Only trusted built-in modules use this cooperative same-origin coordinator.
 * A lock covers queued admission, fetch, durable commits and actual cleanup.
 */
export class DownloadManager {
  #store; #packages = new OwnedPackageStore(); #adapter = new OwnedWasiAdapter();
  #entries = new Map(); #queue = []; #running = null; #listeners = new Set(); #events = []; #closed = false; #closing = null; #pending = new Set();
  constructor({ store = new DownloadStore() } = {}) { this.#store = store; }
  #ensure() { if (this.#closed) throw new Error('download-manager-closed'); if (!locksAvailable()) throw new Error('web-locks-unavailable'); }
  #check(entry) { if (this.#closed || this.#entries.get(entry.id) !== entry || entry.controller.signal.aborted) throw new Error(entry.stopReason ?? 'operation-cancelled'); }
  #event(type, entry = null, reason = null) {
    this.#events.push({ type, id: entry?.id ?? null, generation: entry?.generation ?? null, reason, at: performance.now() });
    if (this.#events.length > DOWNLOAD_LIMITS.eventRecords) this.#events.shift();
    for (const listener of this.#listeners) { try { listener(this.snapshot()); } catch { /* UI observers cannot own lifecycle cleanup. */ } }
  }
  snapshot() { return { closed: this.#closed, supported: locksAvailable(), active: this.#running?.id ?? null, entries: [...this.#entries.values()].map(entry => ({ id: entry.id, generation: entry.generation, kind: entry.kind, phase: entry.phase, stopReason: entry.stopReason })), events: this.#events.map(value => ({ ...value })) }; }
  subscribe(listener) { if (typeof listener !== 'function') throw new Error('invalid-observer'); this.#listeners.add(listener); return () => this.#listeners.delete(listener); }
  async #track(task) { this.#pending.add(task); try { return await task; } finally { this.#pending.delete(task); } }
  async list() { this.#ensure(); return this.#track(this.#store.list()); }
  async inspectInstalled() { this.#ensure(); return this.#track(this.#packages.inspect()); }
  async create(version) {
    this.#ensure(); trusted(version); const task = this.#store.create(version); this.#pending.add(task);
    try { const row = await task; if (!this.#closed) this.#event('saved-inactive'); return row; } finally { this.#pending.delete(task); }
  }
  #launch(kind, id, work) {
    this.#ensure(); identifier(id);
    if (this.#entries.has(id)) throw new Error('download-already-admitted');
    if (this.#entries.size >= DOWNLOAD_LIMITS.admittedPerPage) throw new Error('download-queue-limit');
    const entry = { id, kind, generation: crypto.randomUUID(), controller: new AbortController(), admitted: deferred(), gate: deferred(), phase: 'ADMITTING', row: null, stopReason: null, done: null };
    this.#entries.set(id, entry);
    const task = withJobLock(id, async () => {
      this.#check(entry); entry.row = await this.#store.get(id); this.#check(entry);
      entry.phase = kind === 'download' ? 'ADMITTING' : 'WORKING'; this.#event('lock-acquired', entry); this.#check(entry);
      return work(entry);
    });
    entry.done = task.then(value => { entry.admitted.resolve({ id, generation: entry.generation }); return { value, error: null }; }, error => { entry.admitted.reject(error); return { value: null, error: code(error) }; }).then(result => {
      // The native request promise settles after its callback/cleanup, so this
      // notification cannot claim a released lock while a fetch still runs.
      if (this.#entries.get(id) === entry) this.#entries.delete(id);
      this.#queue = this.#queue.filter(value => value !== entry); if (this.#running === entry) this.#running = null;
      this.#event('released', entry, result.error); this.#pump(); return result;
    });
    this.#event('admitting', entry); return entry;
  }
  async #put(entry, patch, cancellable = true) {
    if (cancellable) this.#check(entry);
    entry.row = await this.#store.patch(entry.id, entry.row.revision, patch, { signal: cancellable ? entry.controller.signal : undefined });
    this.#event('durable-progress', entry); return entry.row;
  }
  #pump() {
    if (this.#closed || this.#running) return;
    while (this.#queue.length) {
      const entry = this.#queue.shift();
      if (this.#entries.get(entry.id) !== entry || entry.controller.signal.aborted) { entry.gate.resolve(); continue; }
      this.#running = entry; entry.phase = 'DOWNLOADING'; entry.gate.resolve(); this.#event('slot-granted', entry); break;
    }
  }
  enqueue(id, { restart = false, expectedRevision = null } = {}) {
    if (typeof restart !== 'boolean') return Promise.reject(new Error('invalid-restart-choice'));
    if (restart) revision(expectedRevision);
    const entry = this.#launch('download', id, async entry => {
      let changed = false;
      try {
        if (restart) { if (entry.row.revision !== expectedRevision) throw new Error('download-state-conflict'); await this.#put(entry, resetPatch()); changed = true; }
        const row = entry.row;
        if (!['PAUSED', 'CANCELLED', 'FAILED'].includes(row.state)) throw new Error(row.state === 'RESTART_REQUIRED' ? 'explicit-restart-required' : 'download-not-resumable');
        if (row.bytes.length >= row.expectedBytes) throw new Error('explicit-restart-required');
        if (row.bytes.length && !row.etag) { await this.#put(entry, { state: 'RESTART_REQUIRED', reason: 'strong-etag-required' }); throw new Error('explicit-restart-required'); }
        await this.#put(entry, { state: 'QUEUED', reason: null }); changed = true; this.#check(entry);
        entry.phase = 'QUEUED'; this.#queue.push(entry); this.#event('queued', entry); this.#check(entry); this.#pump();
        entry.admitted.resolve({ id: entry.id, generation: entry.generation });
        await entry.gate.promise; this.#check(entry); return await this.#download(entry);
      } catch (error) {
        if (changed && entry.row && !['DOWNLOADED', 'RESTART_REQUIRED'].includes(entry.row.state)) {
          let reason = entry.stopReason ?? code(error), state;
          if (entry.stopReason) state = entry.stopReason === 'user-cancelled' ? 'CANCELLED' : 'PAUSED';
          else if (error.restartRequired) state = 'RESTART_REQUIRED';
          else if (error instanceof TypeError || reason === 'download-incomplete') { state = 'PAUSED'; reason = 'network-interrupted'; }
          else state = 'FAILED';
          if (entry.row.bytes.length && !entry.row.etag && state === 'PAUSED') { state = 'RESTART_REQUIRED'; reason = 'strong-etag-required'; }
          // Do not re-read and overwrite an unexpected newer CAS writer. If
          // this revision no longer exists, cleanup reports that conflict.
          await this.#put(entry, { state, reason }, false);
        }
        throw error;
      }
    });
    return entry.admitted.promise;
  }
  async #download(entry) {
    let reader, fullyRead = false;
    const controller = entry.controller, timer = setTimeout(() => { entry.stopReason = 'request-deadline'; controller.abort(); }, DOWNLOAD_LIMITS.requestMs);
    try {
      await this.#put(entry, { state: 'DOWNLOADING', reason: null }); this.#check(entry);
      const row = entry.row, url = packageUrl(row.version);
      if (url.origin !== location.origin) throw new Error('cross-origin-download-disallowed');
      const offset = row.bytes.length, headers = offset ? { Range: 'bytes=' + offset + '-', 'If-Range': row.etag } : {};
      this.#event('fetch-started', entry);
      const response = await fetch(url, { method: 'GET', credentials: 'omit', redirect: 'error', mode: 'same-origin', cache: 'no-store', headers, signal: controller.signal });
      this.#check(entry); const metadata = responseMetadata(response, row, url.href);
      await this.#put(entry, { etag: metadata.etag, rangeVerified: metadata.rangeVerified }); this.#check(entry);
      reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read(); this.#check(entry); if (done) { fullyRead = true; break; }
        if (!(value instanceof Uint8Array) || value.length > entry.row.expectedBytes - entry.row.bytes.length) { const error = new Error('download-body-size-exceeded'); error.restartRequired = true; throw error; }
        if (!value.length) continue;
        const bytes = new Uint8Array(entry.row.bytes.length + value.length); bytes.set(entry.row.bytes); bytes.set(value, entry.row.bytes.length);
        await this.#put(entry, { bytes });
      }
      if (entry.row.bytes.length !== entry.row.expectedBytes) throw new Error('download-incomplete');
      return await this.#put(entry, { state: 'DOWNLOADED', reason: null });
    } finally {
      clearTimeout(timer);
      if (!fullyRead) controller.abort();
      if (reader) { try { if (!fullyRead) await reader.cancel(); } catch { /* The native aborted stream can already be errored. */ } finally { reader.releaseLock(); } }
      this.#event('fetch-cleanup-complete', entry);
    }
  }
  async pause(id) { return this.#stop(id, 'user-paused'); }
  async cancel(id) { return this.#stop(id, 'user-cancelled'); }
  async #stop(id, reason) {
    identifier(id); const entry = this.#entries.get(id); if (!entry) return { inactive: true };
    if (!['download', 'run'].includes(entry.kind)) throw new Error('short-operation-finishing');
    entry.stopReason = reason; entry.controller.abort(); entry.gate.resolve(); this.#event('stop-requested', entry, reason); return entry.done;
  }
  async waitForIdle(id) { identifier(id); return this.#entries.get(id)?.done ?? { inactive: true }; }
  async #operation(kind, id, work) {
    const entry = this.#launch(kind, id, work), result = await entry.done;
    if (result.error) throw new Error(result.error); return result.value;
  }
  async validate(id) {
    return this.#operation('validate', id, async entry => {
      if (!['DOWNLOADED', 'VALIDATED', 'INSTALLED', 'EXECUTION_VERIFIED'].includes(entry.row.state)) throw new Error('complete-download-required');
      try {
        const checked = await validatePackage(entry.row.bytes); this.#check(entry); if (checked.version !== entry.row.version) throw new Error('download-version-mismatch');
        return await this.#put(entry, { state: 'VALIDATED', validationSha256: checked.packageSha256, installedRevision: null, execution: null, reason: null });
      } catch (error) {
        if (!entry.controller.signal.aborted) await this.#put(entry, { state: 'FAILED', validationSha256: null, installedRevision: null, execution: null, reason: code(error) }, false);
        throw error;
      }
    });
  }
  async install(id) {
    return this.#operation('install', id, async entry => {
      if (entry.row.state !== 'VALIDATED') throw new Error('explicit-validation-required');
      const installed = await this.#packages.install(entry.row.bytes, { signal: entry.controller.signal });
      // An actual completed package transaction must remain visible even if
      // close was requested just after commit. Finish this metadata write.
      return this.#put(entry, { state: 'INSTALLED', installedRevision: installed.revision, reason: null }, false);
    });
  }
  async run(id) {
    return this.#operation('run', id, async entry => {
      if (!['INSTALLED', 'EXECUTION_VERIFIED'].includes(entry.row.state)) throw new Error('explicit-install-required');
      let handle;
      try {
        handle = await this.#adapter.prepare({ packageId: entry.row.packageId, version: entry.row.version }, { signal: entry.controller.signal }); this.#check(entry);
        const started = await handle.start(); this.#check(entry); const result = await handle.finished; this.#check(entry);
        const expected = trusted(entry.row.version);
        if (result.status !== 'completed' || result.stdout !== expected.expectedStdout || result.exitCode !== 0 || result.packageSha256 !== expected.packageSha256 || result.moduleSha256 !== expected.moduleSha256 || result.workerId !== started.workerId) throw new Error('owned-execution-failed');
        return this.#put(entry, { state: 'EXECUTION_VERIFIED', execution: { jobId: result.id, workerId: result.workerId, stdout: result.stdout, exitCode: result.exitCode, packageSha256: result.packageSha256, moduleSha256: result.moduleSha256 }, reason: null });
      } finally { handle?.close(); if (handle) await handle.finished; }
    });
  }
  async deleteConfirmed(id, revision, confirmation) { this.#ensure(); return this.#track(this.#store.deleteConfirmed(id, revision, confirmation)); }
  async recoverInactive() {
    this.#ensure(); const rows = await this.#track(this.#store.list()); this.#ensure(); const recovered = [];
    for (const row of rows) {
      this.#ensure(); if (!['QUEUED', 'DOWNLOADING'].includes(row.state)) continue;
      try {
        const value = await this.#operation('recover', row.id, async entry => {
          if (!['QUEUED', 'DOWNLOADING'].includes(entry.row.state)) return entry.row;
          return this.#put(entry, { state: 'PAUSED', reason: 'reopened-inactive' });
        }); recovered.push(publicRecord(value));
      } catch (error) { if (error.message !== 'download-in-use') throw error; }
    }
    return recovered;
  }
  close() {
    if (this.#closing) return this.#closing; this.#closed = true;
    const entries = [...this.#entries.values()];
    for (const entry of entries) { entry.stopReason = 'page-closing'; entry.controller.abort(); entry.gate.resolve(); }
    this.#closing = (async () => { await Promise.all(entries.map(entry => entry.done)); await Promise.allSettled([...this.#pending]); await this.#store.close(); await this.#packages.close(); await this.#adapter.close(); this.#event('closed'); this.#listeners.clear(); })();
    return this.#closing;
  }
}
