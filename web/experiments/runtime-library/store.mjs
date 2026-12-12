import { definition, profileData, newDefinition, identifier, revision, labelValue, noteValue, LIBRARY_LIMITS } from './model.mjs';
import { withProfileLock } from './locks.mjs';
export const DATABASE_NAME = 'wut-owned-runtime-library-v1';
function transaction(db, mode, work) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['instances', 'profileData'], mode); let result, failure;
    const fail = error => { failure = error instanceof Error ? error : new Error(String(error)); try { tx.abort(); } catch { /* terminal transaction */ } };
    const read = (request, callback) => { request.onsuccess = () => { try { callback(request.result); } catch (error) { fail(error); } }; };
    tx.oncomplete = () => resolve(result); tx.onabort = () => reject(failure ?? new Error('library-transaction-aborted')); tx.onerror = () => {};
    try { work(tx, value => { result = value; }, fail, read); } catch (error) { fail(error); }
  });
}
function current(tx, read, id, callback) {
  read(tx.objectStore('instances').get(id), found => {
    if (!found) throw new Error('instance-not-found'); const row = definition(found);
    read(tx.objectStore('profileData').get(row.profileId), data => callback(row, profileData(data, row.profileId)));
  });
}
function expected(row, expectedRevision) { if (row.revision !== expectedRevision) throw new Error('instance-state-conflict'); }
export class RuntimeLibraryStore {
  #connection = null;
  async #open() {
    if (!globalThis.indexedDB) throw new Error('indexeddb-unavailable');
    if (!this.#connection) this.#connection = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, 1); let settled = false;
      request.onupgradeneeded = () => { const db = request.result, records = db.createObjectStore('instances', { keyPath: 'instanceId' }); records.createIndex('profileId', 'profileId', { unique: true }); db.createObjectStore('profileData', { keyPath: 'profileId' }); };
      request.onsuccess = () => { const db = request.result; if (settled) { db.close(); return; } settled = true; db.onversionchange = () => { db.close(); this.#connection = null; }; resolve(db); };
      request.onerror = () => { settled = true; this.#connection = null; reject(new Error('library-store-unavailable')); };
      request.onblocked = () => { settled = true; this.#connection = null; reject(new Error('library-store-blocked')); };
    });
    return this.#connection;
  }
  async list() {
    const db = await this.#open();
    return transaction(db, 'readonly', (tx, result, fail, read) => {
      let records, data;
      const complete = () => {
        if (!records || !data) return;
        if (records.length > LIBRARY_LIMITS.records || data.length !== records.length) throw new Error('invalid-library-size-or-profile-map');
        const mapped = new Map(data.map(value => { profileData(value, value?.profileId); return [value.profileId, value]; }));
        const profiles = new Set(); result(records.map(value => { const row = definition(value); if (profiles.has(row.profileId)) throw new Error('duplicate-profile-identity'); profiles.add(row.profileId); return { ...row, note: profileData(mapped.get(row.profileId), row.profileId).note }; }));
      };
      read(tx.objectStore('instances').getAll(null, LIBRARY_LIMITS.records + 1), value => { records = value; complete(); });
      read(tx.objectStore('profileData').getAll(null, LIBRARY_LIMITS.records + 1), value => { data = value; complete(); });
    });
  }
  async get(id) { identifier(id); return transaction(await this.#open(), 'readonly', (tx, result, fail, read) => current(tx, read, id, (row, data) => result({ ...row, note: data.note }))); }
  async create(version, label) {
    const row = newDefinition(version, label), db = await this.#open();
    return transaction(db, 'readwrite', (tx, result, fail, read) => read(tx.objectStore('instances').count(), count => {
      if (count >= LIBRARY_LIMITS.records) throw new Error('library-record-limit');
      tx.objectStore('instances').add(row); tx.objectStore('profileData').add({ profileId: row.profileId, note: '' }); result({ ...row, note: '' });
    }));
  }
  async clone(id, expectedRevision) {
    identifier(id); revision(expectedRevision); const db = await this.#open();
    return transaction(db, 'readwrite', (tx, result, fail, read) => read(tx.objectStore('instances').count(), count => {
      if (count >= LIBRARY_LIMITS.records) throw new Error('library-record-limit');
      current(tx, read, id, source => { expected(source, expectedRevision); const row = newDefinition(source.version, source.label); tx.objectStore('instances').add(row); tx.objectStore('profileData').add({ profileId: row.profileId, note: '' }); result({ ...row, note: '' }); });
    }));
  }
  async rename(id, expectedRevision, label) { return this.#edit(id, expectedRevision, { label: labelValue(label) }); }
  async writeNote(id, expectedRevision, note) { return this.#edit(id, expectedRevision, { note: noteValue(note) }); }
  async #edit(id, expectedRevision, patch) {
    identifier(id); revision(expectedRevision); const db = await this.#open();
    return transaction(db, 'readwrite', (tx, result, fail, read) => current(tx, read, id, (row, data) => {
      expected(row, expectedRevision); const updated = definition({ ...row, label: patch.label ?? row.label, revision: row.revision + 1 }), updatedData = { profileId: row.profileId, note: patch.note ?? data.note };
      tx.objectStore('instances').put(updated); if ('note' in patch) tx.objectStore('profileData').put(updatedData); result({ ...updated, note: updatedData.note });
    }));
  }
  async deleteConfirmed(id, expectedRevision, confirmationId) {
    identifier(id); revision(expectedRevision); if (confirmationId !== id) throw new Error('explicit-confirmation-required');
    const observed = await this.get(id);
    return withProfileLock(observed.profileId, async () => {
      const db = await this.#open();
      return transaction(db, 'readwrite', (tx, result, fail, read) => current(tx, read, id, row => {
        expected(row, expectedRevision); if (row.profileId !== observed.profileId) throw new Error('instance-identity-changed');
        tx.objectStore('instances').delete(row.instanceId); tx.objectStore('profileData').delete(row.profileId); result({ instanceId: row.instanceId, profileId: row.profileId, deleted: true });
      }));
    });
  }
  async close() { const connection = this.#connection; this.#connection = null; if (connection) (await connection).close(); }
}
