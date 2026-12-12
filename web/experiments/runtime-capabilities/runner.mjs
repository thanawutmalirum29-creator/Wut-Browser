import { PROBES, DEADLINE_MS, UUID, observedContext, verifyExecution } from './contract.mjs';

const terminal = new Set(['execution-verified', 'unavailable', 'null-adapter', 'failed']);
export class CapabilityRunner {
  #active = null; #closed = false; #records = new Map(); #listeners = new Set();
  subscribe(listener) { if (typeof listener !== 'function') throw new Error('invalid-listener'); this.#listeners.add(listener); return () => this.#listeners.delete(listener); }
  #notify() { const value = this.snapshot(); for (const listener of [...this.#listeners]) { try { listener(value); } catch {} } }
  snapshot() { return { schema:1, closed:this.#closed, activeJobId:this.#active?.record.jobId ?? null, results:structuredClone([...this.#records.values()]) }; }
  start(kind) {
    if (this.#closed) throw new Error('runner-closed');
    if (!PROBES.includes(kind)) throw new Error('unsupported-owned-probe');
    if (this.#active) throw new Error('probe-already-running');
    const record = { schema:1, kind, jobId:crypto.randomUUID(), workerId:null, status:'running', supported:null, executionVerified:false,
      context:observedContext(), details:null, reason:null, workerTerminated:false, startedAt:new Date().toISOString(), finishedAt:null };
    let resolveDone; const done = new Promise(resolve => { resolveDone = resolve; });
    const entry = { record, resolveDone, done, settled:false, worker:null, terminated:false, timer:null, shared:null, challenge:null, message:null, error:null };
    this.#records.set(kind, record); this.#active = entry;
    const fail = reason => this.#finish(entry, { status:'failed', supported:record.supported, executionVerified:false, reason, details:null });
    entry.timer = setTimeout(() => fail('requested-browser-deadline-exceeded'), DEADLINE_MS);
    // A subscriber may explicitly cancel or close during this synchronous notice.
    this.#notify(); if (entry.settled || this.#closed) return { jobId:record.jobId, done };
    if (!record.context.secureContext || !record.context.workerApi) {
      this.#finish(entry, { status:'unavailable', supported:false, executionVerified:false, reason:'secure-worker-context-unavailable', details:null }); return { jobId:record.jobId, done };
    }
    if (kind === 'shared-memory' && (!record.context.crossOriginIsolated || !record.context.sharedArrayBufferApi || !record.context.atomicsApi)) {
      this.#finish(entry, { status:'unavailable', supported:false, executionVerified:false, reason:'isolated-shared-memory-context-required', details:null }); return { jobId:record.jobId, done };
    }
    try {
      if (kind === 'shared-memory') {
        entry.shared = new SharedArrayBuffer(16); entry.challenge = crypto.getRandomValues(new Int32Array(1))[0] & 0x3fffffff;
        Atomics.store(new Int32Array(entry.shared), 0, entry.challenge);
      }
      entry.worker = new Worker(new URL('./probe-worker.mjs', import.meta.url), { type:'module', name:'wut-owned-capability-probe' });
      entry.message = event => {
        if (entry.settled || this.#active !== entry || !event.isTrusted || event.target !== entry.worker) return;
        const value = event.data;
        let size;
        try { size = JSON.stringify(value)?.length ?? 0; } catch { fail('invalid-owned-worker-message'); return; }
        if (!value || value.schema !== 1 || typeof value.jobId !== 'string' || value.jobId !== record.jobId || value.kind !== kind || typeof value.workerId !== 'string' || !UUID.test(value.workerId) || size > 8192) { fail('invalid-owned-worker-message'); return; }
        if (record.workerId && value.workerId !== record.workerId) { fail('worker-identity-changed'); return; }
        record.workerId = value.workerId;
        if (value.type === 'supported') { record.status = 'supported'; record.supported = true; record.reason = typeof value.reason === 'string' ? value.reason.slice(0, 80) : null; this.#notify(); return; }
        const result = value.result;
        if (value.type !== 'result' || !result || !terminal.has(result.status) || (result.supported !== null && typeof result.supported !== 'boolean') || typeof result.executionVerified !== 'boolean' || (result.reason !== null && (typeof result.reason !== 'string' || result.reason.length > 80))) { fail('invalid-owned-worker-result'); return; }
        if ((result.status === 'execution-verified') !== result.executionVerified || (result.executionVerified && result.supported !== true)) { fail('inconsistent-owned-worker-result'); return; }
        try { if (result.executionVerified) verifyExecution(kind, result.details, entry.shared, entry.challenge); }
        catch { fail('owned-result-verification-failed'); return; }
        this.#finish(entry, { status:result.status, supported:result.supported ?? record.supported, executionVerified:result.executionVerified, reason:result.reason, details:structuredClone(result.details) });
      };
      entry.error = event => { event.preventDefault(); fail('owned-worker-error'); };
      entry.worker.addEventListener('message', entry.message); entry.worker.addEventListener('error', entry.error);
      entry.worker.addEventListener('messageerror', entry.error);
      entry.worker.postMessage({ schema:1, type:'run', jobId:record.jobId, kind, ...(entry.shared ? { shared:entry.shared } : {}) });
    } catch (error) { this.#finish(entry, { status:'failed', supported:record.supported, executionVerified:false, reason:'owned-worker-start-failed', details:{ errorName:['DataCloneError', 'SecurityError', 'TypeError', 'NotSupportedError'].includes(error?.name) ? error.name : 'Error' } }); }
    return { jobId:record.jobId, done };
  }
  #finish(entry, result) {
    if (entry.settled) return; entry.settled = true; clearTimeout(entry.timer);
    if (entry.worker) {
      entry.worker.removeEventListener('message', entry.message); entry.worker.removeEventListener('error', entry.error); entry.worker.removeEventListener('messageerror', entry.error);
      if (!entry.terminated) { entry.terminated = true; entry.worker.terminate(); entry.record.workerTerminated = true; }
    }
    Object.assign(entry.record, result, { finishedAt:new Date().toISOString() });
    entry.shared = null;
    const completed = structuredClone(entry.record);
    if (this.#active === entry) this.#active = null;
    entry.resolveDone(completed); this.#notify();
  }
  cancel(jobId, reason = 'explicit-user-cancel') {
    const entry = this.#active; if (!entry || entry.record.jobId !== jobId) return false;
    this.#finish(entry, { status:'cancelled', supported:entry.record.supported, executionVerified:false,
      reason:['explicit-user-cancel', 'document-hidden', 'page-exit', 'runner-close'].includes(reason) ? reason : 'explicit-user-cancel',
      details:{ ownedWorkerTerminationRequested:true, physicalGpuResourceReleaseMeasured:false } }); return true;
  }
  close() { if (this.#closed) return; this.#closed = true; if (this.#active) this.cancel(this.#active.record.jobId, 'runner-close'); this.#listeners.clear(); }
}
