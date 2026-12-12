import { record, newRecord, identifier, revision, withJobLock, DOWNLOAD_LIMITS } from './model.mjs';
export const DATABASE_NAME = 'wut-owned-download-manager-v1';
const cancelled = signal => { if (signal?.aborted) throw new Error('operation-cancelled'); };
function transaction(db, mode, work, signal) {
  cancelled(signal);
  return new Promise((resolve, reject) => {
    const tx = db.transaction('jobs', mode); let result, failure;
    const cleanup = () => signal?.removeEventListener('abort', abort);
    const fail = cause => { failure = cause instanceof Error ? cause : new Error(String(cause)); try { tx.abort(); } catch { /* already terminal */ } };
    const abort = () => fail(new Error('operation-cancelled'));
    const read = (request, callback) => { request.onsuccess = () => { try { callback(request.result); } catch (error) { fail(error); } }; };
    signal?.addEventListener('abort', abort, { once: true });
    tx.oncomplete = () => { cleanup(); resolve(result); }; tx.onabort = () => { cleanup(); reject(failure ?? new Error('download-transaction-aborted')); }; tx.onerror = () => {};
    try { work(tx.objectStore('jobs'), value => { result = value; }, read); } catch (error) { fail(error); }
    if (signal?.aborted) abort();
  });
}
export class DownloadStore {
  #connection = null;
  async #open() {
    if (!globalThis.indexedDB) throw new Error('indexeddb-unavailable');
    if (!this.#connection) this.#connection = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, 1); let settled = false;
      request.onupgradeneeded = () => request.result.createObjectStore('jobs', { keyPath: 'id' });
      request.onsuccess = () => { const db = request.result; if (settled) { db.close(); return; } settled = true; db.onversionchange = () => { db.close(); this.#connection = null; }; resolve(db); };
      request.onerror = () => { settled = true; this.#connection = null; reject(new Error('download-store-unavailable')); };
      request.onblocked = () => { settled = true; this.#connection = null; reject(new Error('download-store-blocked')); };
    });
    return this.#connection;
  }
  async list() { return transaction(await this.#open(), 'readonly', (store, result, read) => read(store.getAll(null, DOWNLOAD_LIMITS.records + 1), values => { if (values.length > DOWNLOAD_LIMITS.records) throw new Error('invalid-download-count'); result(values.map(record)); })); }
  async get(id) { identifier(id); return transaction(await this.#open(), 'readonly', (store, result, read) => read(store.get(id), value => { if (!value) throw new Error('download-not-found'); result(record(value)); })); }
  async create(version) {
    const row = newRecord(version);
    return transaction(await this.#open(), 'readwrite', (store, result, read) => read(store.count(), count => { if (count >= DOWNLOAD_LIMITS.records) throw new Error('download-record-limit'); store.add(row); result(record(row)); }));
  }
  async patch(id, expectedRevision, patch, { signal } = {}) {
    identifier(id); revision(expectedRevision); cancelled(signal);
    if (!patch || Object.keys(patch).some(key => !['state', 'bytes', 'etag', 'rangeVerified', 'validationSha256', 'installedRevision', 'execution', 'reason'].includes(key))) throw new Error('invalid-download-patch');
    // Own mutable byte inputs before the asynchronous database open/transaction.
    const owned = { ...patch, ...(patch.bytes instanceof Uint8Array ? { bytes: new Uint8Array(patch.bytes) } : {}), ...(patch.execution && typeof patch.execution === 'object' ? { execution: { ...patch.execution } } : {}) };
    return transaction(await this.#open(), 'readwrite', (store, result, read) => read(store.get(id), value => {
      if (!value) throw new Error('download-not-found'); const before = record(value);
      if (before.revision !== expectedRevision) throw new Error('download-state-conflict');
      const next = record({ ...before, ...owned, revision: before.revision + 1 }); store.put(next); result(record(next));
    }), signal);
  }
  async deleteConfirmed(id, expectedRevision, confirmation) {
    identifier(id); revision(expectedRevision); if (confirmation !== id) throw new Error('explicit-confirmation-required');
    return withJobLock(id, async () => transaction(await this.#open(), 'readwrite', (store, result, read) => read(store.get(id), value => {
      if (!value) throw new Error('download-not-found'); const row = record(value); if (row.revision !== expectedRevision) throw new Error('download-state-conflict'); store.delete(id); result({ id, deleted: true });
    })));
  }
  async close() { const connection = this.#connection; this.#connection = null; if (connection) (await connection).close(); }
}
