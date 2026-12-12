export const INSTANCE_STATES = Object.freeze(['CREATED', 'QUEUED', 'PREPARING', 'RUNNING_VISIBLE', 'RUNNING_BACKGROUND', 'SUSPENDED', 'STOPPED', 'FAILED', 'RECOVERING']);
const running = state => state === 'RUNNING_VISIBLE' || state === 'RUNNING_BACKGROUND';
const limits = (value, min, max, name) => { if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error('invalid-' + name); return value; };
const copy = value => value == null ? value : structuredClone(value);

/** Generic in-memory coordinator. Adapters own capability checks and real work. */
export class RuntimeCoordinator {
  #adapter; #records = new Map(); #queue = []; #preparing = 0; #listeners = new Set(); #scheduled = false; #disposed = false; #documentVisible = true; #events = []; #sequence = 0; #cleanupResults = new WeakMap(); #cleanupFailures = [];
  constructor({ adapter, maxPreparing = 2, maxQueued = 8, maxInstances = 32, prepareTimeoutMs = 15000 } = {}) {
    if (!adapter || typeof adapter.normalizeSpec !== 'function' || typeof adapter.prepare !== 'function') throw new Error('invalid-runtime-adapter');
    this.#adapter = adapter;
    this.limits = Object.freeze({ maxPreparing: limits(maxPreparing, 1, 4, 'preparation-limit'), maxQueued: limits(maxQueued, 1, 32, 'queue-limit'), maxInstances: limits(maxInstances, 1, 64, 'instance-limit'), prepareTimeoutMs: limits(prepareTimeoutMs, 1, 15000, 'preparation-timeout') });
    this.capabilities = Object.freeze({ runtime: String(adapter.id), suspend: false, externalWebsites: false, processIsolation: false });
  }
  #live() { if (this.#disposed) throw new Error('coordinator-closed'); }
  #record(id) { const record = this.#records.get(id); if (!record) throw new Error('unknown-instance'); return record; }
  #notify() { const snapshot = this.snapshot(); for (const listener of this.#listeners) { try { listener(snapshot); } catch { /* UI observers cannot fail a running instance. */ } } }
  #change(record, state, reason = null) {
    const from = record.state; record.state = state; record.reason = reason;
    this.#events.push(Object.freeze({ sequence: ++this.#sequence, id: record.id, attempt: record.attempt, generation: record.generation, from, state, reason, atMs: performance.now() }));
    if (this.#events.length > 256) this.#events.shift(); this.#notify();
  }
  #current(record, generation) { return !this.#disposed && this.#records.get(record.id) === record && record.generation === generation && record.state !== 'STOPPED' && record.state !== 'FAILED'; }
  #closeHandle(record, generation, handle) {
    if (handle == null) return null;
    const object = typeof handle === 'object' || typeof handle === 'function';
    if (object && this.#cleanupResults.has(handle)) return this.#cleanupResults.get(handle).error;
    const result = { error: null };
    try {
      const close = handle.close; if (typeof close !== 'function') return null;
      if (object) this.#cleanupResults.set(handle, result);
      close.call(handle);
    } catch (error) {
      result.error = String(error?.message ?? 'runtime-cleanup-failed').slice(0, 160);
      if (object) this.#cleanupResults.set(handle, result);
      this.#cleanupFailures.push({ id: record.id, generation, error: result.error, atMs: performance.now() });
      if (this.#cleanupFailures.length > 64) this.#cleanupFailures.shift();
      // Unsupported/malformed adapters cannot make an unconfirmed cleanup look
      // like a successful stop. Never overwrite a newer active generation.
      if (record.generation === generation || record.state === 'STOPPED' || record.state === 'FAILED') {
        record.cleanupError = result.error;
        if (record.state === 'STOPPED') { record.error = 'runtime-cleanup-unconfirmed'; this.#change(record, 'FAILED', record.error); }
      }
      this.#notify();
    }
    return result.error;
  }
  #admit() { this.#live(); if (this.#queue.length >= this.limits.maxQueued) throw new Error('preparation-queue-full'); }
  create(spec) {
    this.#live(); if (this.#records.size >= this.limits.maxInstances) throw new Error('instance-list-full');
    const normalized = Object.freeze({ ...this.#adapter.normalizeSpec(spec) }), id = crypto.randomUUID();
    const record = { id, spec: normalized, state: null, generation: 0, attempt: 0, visible: true, reason: null, error: null, cleanupError: null, result: null, worker: null, controller: null, handle: null };
    this.#records.set(id, record); this.#change(record, 'CREATED'); return id;
  }
  enqueue(id) { const record = this.#record(id); if (record.state !== 'CREATED') throw new Error('instance-not-created'); this.#admit(); this.#queueRecord(record); return this.get(id); }
  #queueRecord(record) { record.generation++; record.attempt++; record.error = null; record.result = null; record.worker = null; this.#queue.push({ id: record.id, generation: record.generation }); this.#change(record, 'QUEUED'); this.#schedule(); }
  recover(id) {
    const record = this.#record(id); if (record.state !== 'FAILED') throw new Error('instance-not-failed'); if (record.cleanupError) throw new Error('previous-cleanup-unconfirmed'); this.#admit();
    this.#change(record, 'RECOVERING', 'explicit-user-recovery'); this.#queueRecord(record); return this.get(id);
  }
  close(id) {
    const record = this.#record(id); if (record.state === 'STOPPED') return this.get(id);
    record.generation++; this.#queue = this.#queue.filter(item => item.id !== id);
    record.controller?.abort(); this.#closeHandle(record, record.generation, record.handle); record.handle = null;
    if (record.cleanupError) { record.error = 'runtime-cleanup-unconfirmed'; this.#change(record, 'FAILED', record.error); this.#schedule(); return this.get(id); }
    this.#change(record, 'STOPPED', 'explicit-user-close'); this.#schedule(); return this.get(id);
  }
  forget(id) { const record = this.#record(id); if (record.state !== 'STOPPED' && record.state !== 'FAILED') throw new Error('instance-still-active'); if (record.cleanupError) throw new Error('previous-cleanup-unconfirmed'); this.#records.delete(id); this.#notify(); }
  setVisible(id, value) { const record = this.#record(id); if (typeof value !== 'boolean') throw new Error('invalid-visibility'); record.visible = value; if (running(record.state)) this.#change(record, value && this.#documentVisible ? 'RUNNING_VISIBLE' : 'RUNNING_BACKGROUND', 'view-visibility'); else this.#notify(); }
  setDocumentVisible(value) { if (typeof value !== 'boolean') throw new Error('invalid-visibility'); this.#documentVisible = value; for (const record of this.#records.values()) if (running(record.state)) this.#change(record, value && record.visible ? 'RUNNING_VISIBLE' : 'RUNNING_BACKGROUND', 'document-visibility'); }
  suspend(id) { this.#record(id); throw new Error('runtime-suspension-unsupported'); }
  subscribe(listener) { if (typeof listener !== 'function') throw new Error('invalid-observer'); this.#listeners.add(listener); return () => this.#listeners.delete(listener); }
  get(id) { const { controller, handle, ...value } = this.#record(id); return Object.freeze(copy(value)); }
  snapshot() { return Object.freeze({ disposed: this.#disposed, limits: this.limits, preparing: this.#preparing, queued: this.#queue.length, running: [...this.#records.values()].filter(record => running(record.state)).length, instances: [...this.#records.keys()].map(id => this.get(id)), events: this.#events.map(value => ({ ...value })), cleanupFailures: this.#cleanupFailures.map(value => ({ ...value })) }); }
  #schedule() { if (this.#scheduled || this.#disposed) return; this.#scheduled = true; queueMicrotask(() => { this.#scheduled = false; this.#pump(); }); }
  #pump() {
    while (!this.#disposed && this.#preparing < this.limits.maxPreparing && this.#queue.length) {
      const item = this.#queue.shift(), record = this.#records.get(item.id);
      if (!record || record.generation !== item.generation || record.state !== 'QUEUED') continue;
      void this.#prepare(record, item.generation);
    }
  }
  async #prepare(record, generation) {
    this.#preparing++; const controller = new AbortController(); record.controller = controller; this.#change(record, 'PREPARING');
    let timer, handle = null, accepted = false, expired = false;
    const interrupted = new Promise((resolve, reject) => {
      controller.signal.addEventListener('abort', () => reject(new Error(expired ? 'preparation-deadline-exceeded' : 'preparation-cancelled')), { once: true });
      timer = setTimeout(() => { expired = true; controller.abort(); }, this.limits.prepareTimeoutMs);
    });
    const preparation = Promise.resolve().then(() => this.#adapter.prepare(record.spec, { signal: controller.signal }));
    // An adapter that delivers a handle after cancellation cannot resurrect an
    // old generation or leave that late handle alive.
    void preparation.then(value => { if (!accepted && (!this.#current(record, generation) || controller.signal.aborted)) this.#closeHandle(record, generation, value); }, () => {});
    try {
      handle = await Promise.race([preparation, interrupted]); accepted = true;
      if (!this.#current(record, generation) || controller.signal.aborted) { this.#closeHandle(record, generation, handle); return; }
      if (!handle || typeof handle.start !== 'function' || typeof handle.close !== 'function' || !handle.finished?.then) throw new Error('invalid-prepared-handle');
      record.handle = handle;
      const started = await Promise.race([handle.start(), interrupted]);
      if (!this.#current(record, generation) || controller.signal.aborted) { this.#closeHandle(record, generation, handle); return; }
      record.worker = copy(started); this.#change(record, record.visible && this.#documentVisible ? 'RUNNING_VISIBLE' : 'RUNNING_BACKGROUND', 'actual-worker-started');
      void handle.finished.then(result => {
        if (!this.#current(record, generation)) return;
        record.handle = null; record.result = copy(result);
        if (result?.status === 'completed') this.#change(record, 'STOPPED', 'command-completed');
        else if (result?.status === 'cancelled') this.#change(record, 'STOPPED', 'command-cancelled');
        else this.#fail(record, generation, result?.error ?? 'runtime-command-failed');
      }, error => this.#fail(record, generation, error?.message ?? 'runtime-result-failed'));
    } catch (error) { this.#closeHandle(record, generation, handle); this.#fail(record, generation, error?.message ?? 'runtime-preparation-failed'); }
    finally { clearTimeout(timer); if (record.controller === controller) record.controller = null; this.#preparing--; this.#notify(); this.#schedule(); }
  }
  #fail(record, generation, code) { if (!this.#current(record, generation)) return; this.#closeHandle(record, generation, record.handle); record.handle = null; record.error = String(code).slice(0, 160); this.#change(record, 'FAILED', record.error); }
  dispose() { if (this.#disposed) return; for (const id of this.#records.keys()) this.close(id); this.#disposed = true; this.#listeners.clear(); }
}
