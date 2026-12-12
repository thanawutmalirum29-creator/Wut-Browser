import { PACKAGE_ID, TRUSTED_PACKAGES } from './catalog.mjs';
import { validatePackage, noteValue, trustedVersion } from './validation.mjs';
export const DATABASE_NAME = 'wut-owned-wasi-packages-preview1';
const error = code => new Error(code);
const cancelled = signal => { if (signal?.aborted) throw error('operation-cancelled'); };
const bytesEqual = (a, b) => a instanceof Uint8Array && b instanceof Uint8Array && a.length === b.length && a.every((value, index) => value === b[index]);
function state(value) {
  if (!value) return { id: PACKAGE_ID, version: null, previousVersion: null, revision: 0 };
  if (value.id !== PACKAGE_ID || !trustedVersion(value.version) || value.previousVersion !== null && (!trustedVersion(value.previousVersion) || value.previousVersion === value.version) ||
      !Number.isSafeInteger(value.revision) || value.revision < 1 || value.revision >= Number.MAX_SAFE_INTEGER) throw error('invalid-package-state');
  return { id: PACKAGE_ID, version: value.version, previousVersion: value.previousVersion, revision: value.revision };
}
function transaction(db, stores, mode, work, signal) {
  cancelled(signal);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode); let result, failure;
    const cleanup = () => signal?.removeEventListener('abort', abort);
    const fail = code => { failure = error(code); try { tx.abort(); } catch { /* already terminal */ } };
    const abort = () => fail('operation-cancelled'); signal?.addEventListener('abort', abort, { once: true });
    tx.oncomplete = () => { cleanup(); resolve(result); };
    tx.onabort = () => { cleanup(); reject(failure ?? error('transaction-aborted')); };
    tx.onerror = () => { /* The real abort event resolves failure after rollback. */ };
    const read = (request, callback) => { request.onsuccess = () => { try { callback(request.result); } catch (cause) { fail(cause instanceof Error ? cause.message : 'invalid-package-state'); } }; };
    try { work(tx, value => { result = value; }, fail, read); } catch (cause) { fail(cause instanceof Error ? cause.message : 'transaction-failed'); }
    if (signal?.aborted) abort();
  });
}
export class OwnedPackageStore {
  #connection = null;
  async #open() {
    if (!globalThis.indexedDB) throw error('indexeddb-unavailable');
    if (!this.#connection) this.#connection = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, 1); let settled = false;
      request.onupgradeneeded = () => { const db = request.result; db.createObjectStore('packages', { keyPath: ['id', 'version'] }); db.createObjectStore('active', { keyPath: 'id' }); db.createObjectStore('appData', { keyPath: ['id', 'key'] }); };
      request.onsuccess = () => { const db = request.result; if (settled) { db.close(); return; } settled = true; db.onversionchange = () => { db.close(); this.#connection = null; }; resolve(db); };
      request.onerror = () => { settled = true; this.#connection = null; reject(error('package-store-unavailable')); };
      request.onblocked = () => { settled = true; this.#connection = null; reject(error('package-store-blocked')); };
    });
    return this.#connection;
  }
  async inspect() {
    const db = await this.#open();
    return transaction(db, ['active', 'packages', 'appData'], 'readonly', (tx, result, fail, read) => {
      const value = { active: null, installedVersions: [], note: '' }; result(value);
      read(tx.objectStore('active').get(PACKAGE_ID), found => { value.active = state(found); });
      for (const entry of TRUSTED_PACKAGES) read(tx.objectStore('packages').get([PACKAGE_ID, entry.version]), found => { if (found) value.installedVersions.push(entry.version); });
      read(tx.objectStore('appData').get([PACKAGE_ID, 'note']), found => { if (found) { if (found.id !== PACKAGE_ID || found.key !== 'note') throw error('invalid-app-data'); value.note = noteValue(found.value); } });
    });
  }
  async #readVersion(version) {
    if (!trustedVersion(version)) throw error('unsupported-version');
    const db = await this.#open();
    const record = await transaction(db, ['packages'], 'readonly', (tx, result, fail, read) => read(tx.objectStore('packages').get([PACKAGE_ID, version]), result));
    if (!record || record.id !== PACKAGE_ID || record.version !== version) throw error('package-not-installed');
    const checked = await validatePackage(record.rawBytes);
    if (checked.version !== version) throw error('stored-package-mismatch');
    return checked;
  }
  async readActive() {
    const before = await this.inspect(); if (!before.active.version) throw error('package-not-installed');
    return { ...(await this.#readVersion(before.active.version)), revision: before.active.revision };
  }
  async install(input, { signal } = {}) {
    cancelled(signal);
    const [initial, checked] = await Promise.all([this.inspect(), validatePackage(input)]);
    const before = initial.active; cancelled(signal);
    const db = await this.#open();
    return transaction(db, ['packages', 'active'], 'readwrite', (tx, result, fail, read) => {
      read(tx.objectStore('active').get(PACKAGE_ID), found => {
        const current = state(found); if (current.revision !== before.revision) { fail('package-state-conflict'); return; }
        const next = { id: PACKAGE_ID, version: checked.version, previousVersion: current.version === checked.version ? current.previousVersion : current.version, revision: current.revision + 1 };
        tx.objectStore('packages').put({ id: PACKAGE_ID, version: checked.version, rawBytes: checked.rawBytes, packageSha256: checked.packageSha256 });
        tx.objectStore('active').put(next); result(next);
      });
    }, signal);
  }
  async rollback({ signal } = {}) {
    cancelled(signal); const before = (await this.inspect()).active;
    if (!before.previousVersion) throw error('no-previous-package');
    const checked = await this.#readVersion(before.previousVersion); cancelled(signal);
    const db = await this.#open();
    return transaction(db, ['packages', 'active'], 'readwrite', (tx, result, fail, read) => {
      read(tx.objectStore('active').get(PACKAGE_ID), found => {
        const current = state(found); if (current.revision !== before.revision) { fail('package-state-conflict'); return; }
        read(tx.objectStore('packages').get([PACKAGE_ID, checked.version]), stored => {
          if (!stored || !bytesEqual(stored.rawBytes, checked.rawBytes)) { fail('stored-package-changed'); return; }
          const next = { id: PACKAGE_ID, version: checked.version, previousVersion: current.version, revision: current.revision + 1 };
          tx.objectStore('active').put(next); result(next);
        });
      });
    }, signal);
  }
  async writeNote(value, { signal } = {}) {
    cancelled(signal); const text = noteValue(value), db = await this.#open();
    return transaction(db, ['active', 'appData'], 'readwrite', (tx, result, fail, read) => {
      read(tx.objectStore('active').get(PACKAGE_ID), found => {
        if (!state(found).version) { fail('package-not-installed'); return; }
        tx.objectStore('appData').put({ id: PACKAGE_ID, key: 'note', value: text }); result(text);
      });
    }, signal);
  }
  async close() { const connection = this.#connection; this.#connection = null; if (connection) (await connection).close(); }
}
