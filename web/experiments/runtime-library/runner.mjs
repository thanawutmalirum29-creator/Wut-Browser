import { RuntimeCoordinator } from '../runtime-coordinator/coordinator.mjs';
import { OwnedWasiAdapter } from '../runtime-coordinator/wasi-adapter.mjs';
import { RuntimeLibraryStore } from './store.mjs';
import { identifier, revision, uuid } from './model.mjs';
import { withProfileLock, locksAvailable } from './locks.mjs';
const copy = value => structuredClone(value);
export class RuntimeLibraryRunner {
  #store = new RuntimeLibraryStore(); #adapter = new OwnedWasiAdapter(); #coordinator; #entries = new Map(); #preparations = new Map(); #handles = new Map(); #listeners = new Set(); #events = []; #sequence = 0; #closed = false;
  constructor() {
    const adapter = this.#adapter;
    this.#coordinator = new RuntimeCoordinator({ adapter: {
      id: adapter.id,
      normalizeSpec(value) {
        if (!value || Object.keys(value).sort().join(',') !== 'jobToken,packageId,version' || !uuid(value.jobToken)) throw new Error('invalid-library-job');
        return { ...adapter.normalizeSpec({ packageId: value.packageId, version: value.version }), jobToken: value.jobToken };
      },
      prepare: (spec, options) => {
        // Internal bookkeeping only: the token is never passed to the guest or
        // original adapter. It associates actual preparation/cleanup with a lock.
        const pending = adapter.prepare({ packageId: spec.packageId, version: spec.version }, options).then(handle => { this.#handles.set(spec.jobToken, handle); return handle; });
        this.#preparations.set(spec.jobToken, pending); return pending;
      },
    } });
    this.#coordinator.subscribe(snapshot => {
      for (const entry of this.#entries.values()) {
        if (!entry.lockHeld || !entry.jobId) continue;
        const job = snapshot.instances.find(value => value.id === entry.jobId); if (!job) continue;
        entry.job = job;
        if (job.state === 'STOPPED' || job.state === 'FAILED') entry.terminal?.(job);
      }
      this.#notify();
    });
  }
  #event(entry, type) { this.#events.push({ sequence: ++this.#sequence, instanceId: entry.instanceId, profileId: entry.profileId, jobToken: entry.jobToken, jobId: entry.jobId, type, atMs: performance.now() }); if (this.#events.length > 256) this.#events.shift(); this.#notify(); }
  #notify() { const value = this.snapshot(); for (const listener of this.#listeners) { try { listener(value); } catch { /* observers cannot release a live lock */ } } }
  #public(entry) { const { terminal, done, jobLive, ...value } = entry; return copy(value); }
  subscribe(listener) { if (typeof listener !== 'function') throw new Error('invalid-observer'); this.#listeners.add(listener); return () => this.#listeners.delete(listener); }
  snapshot() { return { locksSupported: locksAvailable(), entries: [...this.#entries.values()].map(value => this.#public(value)), events: this.#events.map(value => ({ ...value })) }; }
  async run(id, expectedRevision) {
    if (this.#closed) throw new Error('library-runner-closed'); identifier(id); revision(expectedRevision);
    if (!locksAvailable()) throw new Error('web-locks-unavailable');
    const observed = await this.#store.get(id);
    if (this.#closed) throw new Error('library-runner-closed');
    if (this.#entries.get(id)?.lockHeld) throw new Error('profile-in-use');
    let accept, reject; const admitted = new Promise((resolve, fail) => { accept = resolve; reject = fail; });
    let entry;
    const operation = withProfileLock(observed.profileId, async () => {
      if (this.#closed) throw new Error('library-runner-closed');
      // The lookup before acquiring the lock was only to learn the lock name.
      // Reread inside the actual lock before admitting executable work.
      const current = await this.#store.get(id);
      if (this.#closed) throw new Error('library-runner-closed');
      if (current.revision !== expectedRevision) throw new Error('instance-state-conflict');
      if (current.profileId !== observed.profileId) throw new Error('instance-identity-changed');
      entry = { instanceId: current.instanceId, profileId: current.profileId, jobToken: crypto.randomUUID(), jobId: null, jobLive: false, cancelRequested: false, lockHeld: true, state: 'ADMITTING', job: null, error: null, terminal: null, done };
      this.#entries.set(id, entry); this.#event(entry, 'lock-acquired');
      const terminal = new Promise(resolve => { entry.terminal = resolve; });
      try {
        if (this.#closed || entry.cancelRequested) throw new Error('runtime-admission-cancelled');
        entry.jobId = this.#coordinator.create({ packageId: current.packageId, version: current.version, jobToken: entry.jobToken });
        entry.jobLive = true;
        if (this.#closed || entry.cancelRequested) throw new Error('runtime-admission-cancelled');
        this.#coordinator.enqueue(entry.jobId);
        if (this.#closed || entry.cancelRequested) throw new Error('runtime-admission-cancelled');
        entry.state = 'ACTIVE'; this.#event(entry, 'job-admitted');
        if (this.#closed || entry.cancelRequested) throw new Error('runtime-admission-cancelled');
        accept(this.#public(entry));
      } catch (error) {
        if (entry.jobLive) { this.#coordinator.close(entry.jobId); entry.jobLive = false; this.#coordinator.forget(entry.jobId); }
        throw error;
      }
      const final = await terminal; entry.state = 'CLOSING'; this.#event(entry, 'awaiting-actual-cleanup');
      // Let a preparation already scheduled by the coordinator enter its wrapper.
      // A queued cancellation schedules no preparation. A started/cancelled one
      // is awaited through the real adapter's settled prepare and finished promise.
      await Promise.resolve();
      await this.#preparations.get(entry.jobToken)?.catch(() => {});
      const handle = this.#handles.get(entry.jobToken); if (handle) await handle.finished;
      entry.job = final;
      if (final.cleanupError) {
        entry.error = 'runtime-cleanup-unconfirmed'; entry.state = 'CLEANUP_UNCONFIRMED'; this.#event(entry, 'cleanup-unconfirmed');
        // Do not unlock an unconfirmed runtime merely because a timer elapsed.
        // Only the trusted built-in adapter is supported; this is fail-closed.
        await new Promise(() => {});
      }
      this.#preparations.delete(entry.jobToken); this.#handles.delete(entry.jobToken); entry.jobLive = false; this.#coordinator.forget(entry.jobId); this.#event(entry, 'actual-cleanup-complete');
    });
    // Observe every operation immediately: an early lock/read failure also has
    // to reject admission rather than become an unhandled background promise.
    const done = operation.then(() => {
      if (entry) { entry.lockHeld = false; entry.state = 'INACTIVE'; entry.terminal = null; this.#event(entry, 'lock-released'); }
      return entry ? this.#public(entry) : null;
    }, error => {
      reject(error);
      if (entry) { entry.lockHeld = false; entry.state = 'INACTIVE'; entry.error = String(error?.message ?? error).slice(0, 160); entry.terminal = null; this.#event(entry, 'operation-failed-and-lock-released'); }
      return entry ? this.#public(entry) : null;
    });
    // The native lock callback is asynchronous, so this released-operation
    // promise is assigned before a callback can expose a live entry to observers.
    return admitted;
  }
  async closeRuntime(id) { identifier(id); const entry = this.#entries.get(id); if (!entry?.lockHeld) return entry ? this.#public(entry) : null; entry.cancelRequested = true; if (entry.jobLive) this.#coordinator.close(entry.jobId); await entry.done; return this.#public(entry); }
  forgetView(id) { const entry = this.#entries.get(id); if (entry?.lockHeld) throw new Error('profile-in-use'); this.#entries.delete(id); this.#notify(); }
  setDocumentVisible(visible) { this.#coordinator.setDocumentVisible(visible); }
  async close() { if (this.#closed) return; this.#closed = true; await Promise.all([...this.#entries.keys()].map(id => this.closeRuntime(id))); this.#coordinator.dispose(); await this.#adapter.close(); await this.#store.close(); this.#listeners.clear(); }
}
