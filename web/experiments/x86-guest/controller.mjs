import { LIMITS, validInput, responseShape, sha256 } from './contract.mjs';

export class OwnedX86Controller {
  #records = new Map(); #listeners = new Set(); #closed = false;
  subscribe(listener) { this.#listeners.add(listener); return () => this.#listeners.delete(listener); }
  #publish() { for (const listener of this.#listeners) { try { listener(this.list()); } catch { /* observers do not own lifecycle */ } } }
  #current(record) { return !this.#closed && this.#records.get(record.id) === record; }
  list() { return [...this.#records.values()].map(row => ({ id: row.id, generation: row.generation, workerId: row.workerId,
    state: row.state, busy: !!row.pending, error: row.error, observation: row.observation ? structuredClone(row.observation) : null,
    snapshot: row.saved ? { bytes: row.saved.bytes.byteLength, sha256: row.saved.sha256, counter: row.saved.counter } : null })); }
  #terminate(record) { if (!record.terminated && record.worker) { record.terminated = true; record.worker.terminate(); } }
  #rejectPending(record, error) { const pending = record.pending; if (pending) { record.pending = null; clearTimeout(pending.timer); pending.reject(error); } }
  #fail(record, error) {
    if (!this.#current(record)) return;
    record.state = 'FAILED'; record.error = String(error?.message || error).slice(0, 160);
    this.#rejectPending(record, new Error(record.error)); this.#terminate(record); this.#publish();
  }
  async #message(record, event) {
    if (!this.#current(record) || record.terminated || !event.isTrusted) return;
    const raw = event.data, pending = record.pending;
    if (!pending || raw?.id !== pending.id || raw?.instanceId !== record.id || raw?.generation !== record.generation) return;
    try {
      const result = responseShape(raw);
      if (record.workerId && result.workerId !== record.workerId) throw new Error('worker-identity-changed');
      if (result.type === 'error') throw new Error(result.error);
      if ((pending.command === 'snapshot') !== (result.snapshot instanceof ArrayBuffer)) throw new Error('unexpected-snapshot-response');
      if (result.snapshot && await sha256(result.snapshot) !== result.snapshotSha256) throw new Error('snapshot-transfer-integrity');
      if (!this.#current(record) || record.pending !== pending || record.terminated) return;
      record.workerId = result.workerId; record.state = result.state; record.error = null;
      if (result.snapshot) record.saved = { bytes: result.snapshot, sha256: result.snapshotSha256, counter: result.counter };
      const { snapshot, ...observation } = result; record.observation = observation;
      record.pending = null; clearTimeout(pending.timer); pending.resolve(structuredClone(observation)); this.#publish();
    } catch (error) { this.#fail(record, error); }
  }
  #request(record, command, fields = {}, transfer = []) {
    if (!this.#current(record) || record.terminated) return Promise.reject(new Error('guest-closed'));
    if (record.pending) return Promise.reject(new Error('guest-operation-pending'));
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.#fail(record, new Error('guest-operation-deadline')), LIMITS.deadlineMs);
      const pending = { id, command, resolve, reject, timer }; record.pending = pending; this.#publish();
      if (!this.#current(record) || record.pending !== pending || record.terminated) return;
      try { record.worker.postMessage({ id, instanceId: record.id, generation: record.generation, command, ...fields }, transfer); }
      catch (error) { this.#fail(record, error); }
    });
  }
  async create() {
    if (this.#closed) throw new Error('controller-closed');
    if (this.#records.size >= LIMITS.instances) throw new Error('experimental-two-instance-bound');
    const record = { id: crypto.randomUUID(), generation: crypto.randomUUID(), workerId: null,
      state: 'LOADING', error: null, worker: null, pending: null, terminated: false, observation: null, saved: null };
    this.#records.set(record.id, record); this.#publish();
    if (!this.#current(record)) throw new Error('guest-closed-before-worker');
    try {
      record.worker = new Worker(new URL('./guest-worker.mjs', import.meta.url), { type: 'module', name: 'wut-owned-x86' });
      record.worker.addEventListener('message', event => { void this.#message(record, event); });
      record.worker.addEventListener('error', () => this.#fail(record, new Error('native-guest-worker-error')));
      record.worker.addEventListener('messageerror', () => this.#fail(record, new Error('native-guest-message-error')));
      await this.#request(record, 'boot'); return record.id;
    } catch (error) { this.#fail(record, error); throw error; }
  }
  async command(id, command, input) {
    const row = this.#records.get(id); if (!row || row.state === 'FAILED') throw new Error('guest-unavailable');
    if (!['input', 'pause', 'resume', 'inspect', 'snapshot', 'restore'].includes(command)) throw new Error('unsupported-command');
    if (command === 'input' && (!validInput(input) || row.state !== 'RUNNING')) throw new Error('invalid-input-or-paused');
    if (['snapshot', 'restore'].includes(command) && row.state !== 'PAUSED') throw new Error('pause-before-snapshot-operation');
    if (command === 'restore') {
      if (!row.saved) throw new Error('no-saved-snapshot');
      const snapshot = row.saved.bytes.slice(0);
      return this.#request(row, command, { snapshot, sha256: row.saved.sha256 }, [snapshot]);
    }
    return this.#request(row, command, command === 'input' ? { input } : {});
  }
  close(id) {
    const row = this.#records.get(id); if (!row) return false;
    this.#records.delete(id); this.#rejectPending(row, new Error('guest-closed')); this.#terminate(row);
    row.saved = null; row.observation = null; this.#publish(); return true;
  }
  closeAll() { this.#closed = true; for (const id of [...this.#records.keys()]) this.close(id); this.#listeners.clear(); }
}
