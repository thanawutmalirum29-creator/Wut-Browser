export const PROBE_DATABASE = 'wut-pwa-diagnostics-v1';
export const PROBE_DIRECTORY = 'wut-pwa-diagnostics';
const STORE = 'probes', KEY = 'checkpoint', FILE = 'checkpoint.json';
interface Probe { kind: 'wut-owned-probe-v1'; marker: string; createdAt: string }
type Outcome = { status: string; errorName?: string };
const errorName = (problem: unknown) => problem instanceof Error && /^[A-Za-z]+Error$/.test(problem.name) ? problem.name : 'OperationError';
const failure = (problem: unknown): Outcome => ({ status: 'blocked_or_failed', errorName: errorName(problem) });
function invalid(): never { throw new DOMException('Unexpected owned probe format; left untouched', 'DataError'); }
function valid(value: unknown): value is Probe {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<Probe>;
  return row.kind === 'wut-owned-probe-v1' && typeof row.marker === 'string' && /^[a-f0-9-]{36}$/.test(row.marker)
    && typeof row.createdAt === 'string' && Number.isFinite(Date.parse(row.createdAt));
}
function open(create: boolean): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) { reject(new DOMException('Unavailable', 'NotSupportedError')); return; }
    let absent = false, settled = false;
    const request = indexedDB.open(PROBE_DATABASE, 1);
    const timer = setTimeout(() => { settled = true; reject(new DOMException('Owned probe blocked', 'TimeoutError')); }, 5_000);
    request.onupgradeneeded = () => {
      if (!create) { absent = true; request.transaction!.abort(); }
      else request.result.createObjectStore(STORE);
    };
    request.onerror = () => { clearTimeout(timer); if (!settled) { settled = true; if (absent) resolve(null); else reject(request.error); } };
    request.onblocked = () => { clearTimeout(timer); if (!settled) { settled = true; reject(new DOMException('Owned probe blocked', 'InvalidStateError')); } };
    request.onsuccess = () => {
      clearTimeout(timer);
      if (settled) { request.result.close(); return; }
      settled = true;
      if (request.result.version !== 1 || !request.result.objectStoreNames.contains(STORE)) {
        request.result.close(); reject(new DOMException('Unexpected owned probe schema', 'DataError')); return;
      }
      resolve(request.result);
    };
  });
}
async function record(mode: 'read' | 'write' | 'remove', value?: Probe): Promise<Probe | null> {
  const db = await open(mode === 'write');
  if (!db) return null;
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode === 'read' ? 'readonly' : 'readwrite');
      const object = transaction.objectStore(STORE);
      const request = object.get(KEY);
      let result: Probe | null = null, formatError = false;
      request.onsuccess = () => {
        if (request.result !== undefined && !valid(request.result)) { formatError = true; transaction.abort(); return; }
        result = request.result ?? null;
        if (mode === 'write') { object.put(value, KEY); result = value!; }
        else if (mode === 'remove') { object.delete(KEY); result = null; }
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = transaction.onerror = () => reject(formatError ? new DOMException('Unexpected owned probe format', 'DataError') : transaction.error ?? new DOMException('Owned probe failed', 'AbortError'));
    });
  } finally { db.close(); }
}
async function directory(create: boolean): Promise<FileSystemDirectoryHandle | null> {
  if (typeof navigator.storage?.getDirectory !== 'function') return null;
  try { return await (await navigator.storage.getDirectory()).getDirectoryHandle(PROBE_DIRECTORY, { create }); }
  catch (problem) { if (problem instanceof DOMException && problem.name === 'NotFoundError' && !create) return null; throw problem; }
}
async function opfsRead(): Promise<{ supported: boolean; value: Probe | null }> {
  const supported = typeof navigator.storage?.getDirectory === 'function';
  const dir = await directory(false);
  if (!dir) return { supported, value: null };
  try {
    const file = await (await dir.getFileHandle(FILE)).getFile();
    if (file.size > 1_024) invalid();
    const value: unknown = JSON.parse(await file.text());
    if (!valid(value)) invalid();
    return { supported, value };
  } catch (problem) { if (problem instanceof DOMException && problem.name === 'NotFoundError') return { supported, value: null }; throw problem; }
}
async function opfsWrite(value: Probe): Promise<Outcome> {
  if (typeof navigator.storage?.getDirectory !== 'function') return { status: 'unavailable' };
  // Do not create an empty checkpoint on implementations that expose OPFS reads
  // but require a worker-only writer. This small probe does not emulate one.
  if (typeof FileSystemFileHandle === 'undefined' || typeof FileSystemFileHandle.prototype.createWritable !== 'function') return { status: 'write_api_unavailable' };
  await opfsRead(); // Refuse to overwrite an unrecognized existing diagnostic checkpoint.
  const dir = (await directory(true))!;
  const file = await dir.getFileHandle(FILE, { create: true });
  if (typeof file.createWritable !== 'function') return { status: 'write_api_unavailable' };
  const writer = await file.createWritable();
  try { await writer.write(JSON.stringify(value)); await writer.close(); }
  catch (problem) { await writer.abort().catch(() => undefined); throw problem; }
  return { status: 'written' };
}

/** Read only these two reserved checkpoints. Never inspect launcher records or other files. */
export async function readSavedProbe(): Promise<Record<string, unknown>> {
  let indexed: Probe | null = null, opfs: Probe | null = null;
  let indexedStatus: Outcome, opfsStatus: Outcome;
  try { indexed = await record('read'); indexedStatus = { status: indexed ? 'present' : 'absent' }; }
  catch (problem) { indexedStatus = failure(problem); }
  try { const found = await opfsRead(); opfs = found.value; opfsStatus = { status: found.supported ? opfs ? 'present' : 'absent' : 'unavailable' }; }
  catch (problem) { opfsStatus = failure(problem); }
  return { database: PROBE_DATABASE, opfsDirectory: PROBE_DIRECTORY, indexedDB: indexedStatus, opfs: opfsStatus,
    markersMatch: indexed && opfs ? indexed.marker === opfs.marker : null,
    createdAt: indexed?.createdAt ?? null, scope: 'Owned diagnostic checkpoints only; no external-game/session isolation or persistence guarantee' };
}
export async function writeSavedProbe(): Promise<Record<string, unknown>> {
  const probe: Probe = { kind: 'wut-owned-probe-v1', marker: crypto.randomUUID(), createdAt: new Date().toISOString() };
  await record('write', probe);
  let opfs: Outcome;
  try { opfs = await opfsWrite(probe); } catch (problem) { opfs = failure(problem); }
  const observed = await record('read');
  if (observed?.marker !== probe.marker) throw new DOMException('Owned IDB readback mismatch', 'DataError');
  return { indexedDB: { status: 'write_read_passed' }, opfsWrite: opfs, readback: await readSavedProbe(),
    nextStep: 'Close/reopen or reload, then explicitly read the saved marker. This write alone is not restart proof.' };
}
export async function removeSavedProbe(): Promise<Record<string, unknown>> {
  await opfsRead(); // Leave an unrecognized file untouched, including on explicit cleanup.
  await record('remove');
  let opfs: Outcome = { status: 'absent_or_unavailable' };
  const dir = await directory(false);
  if (dir) {
    // No recursive deletion: unrelated entries, even inside the reserved directory, survive.
    try { await dir.removeEntry(FILE); opfs = { status: 'checkpoint_removed' }; }
    catch (problem) { if (!(problem instanceof DOMException && problem.name === 'NotFoundError')) throw problem; }
  }
  return { indexedDB: { status: 'checkpoint_removed_or_absent' }, opfs, readback: await readSavedProbe(),
    scope: 'Removed only the exact diagnostic IDB key and OPFS checkpoint file; no database, origin, cache, cookie or game cleanup' };
}
export async function readStoragePolicy(): Promise<Record<string, unknown>> {
  const result: Record<string, unknown> = { estimateScope: 'Browser-reported approximate origin usage/quota, rounded to MiB; not free disk space or guaranteed capacity' };
  try {
    const estimate = await navigator.storage?.estimate?.();
    result.estimate = estimate ? { usageMiB: typeof estimate.usage === 'number' ? Math.round(estimate.usage / 1_048_576) : null,
      quotaMiB: typeof estimate.quota === 'number' ? Math.round(estimate.quota / 1_048_576) : null } : { status: 'unavailable' };
  } catch (problem) { result.estimate = failure(problem); }
  try { result.persisted = typeof navigator.storage?.persisted === 'function' ? await navigator.storage.persisted() : null; }
  catch (problem) { result.persisted = failure(problem); }
  result.persistRequestAvailable = typeof navigator.storage?.persist === 'function';
  return result;
}
let pendingPersistence: Promise<boolean> | null = null;
export async function requestPersistence(): Promise<Record<string, unknown>> {
  if (typeof navigator.storage?.persist !== 'function') return { status: 'unavailable' };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const reusedPendingRequest = pendingPersistence !== null;
    if (!pendingPersistence) {
      const request = navigator.storage.persist();
      pendingPersistence = request;
      void request.then(() => { if (pendingPersistence === request) pendingPersistence = null; },
        () => { if (pendingPersistence === request) pendingPersistence = null; });
    }
    const decision = await Promise.race([
      pendingPersistence.then(granted => ({ granted })),
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 5_000); }),
    ]);
    if (decision === null) return { status: 'pending_browser_decision', observationWindowMs: 5_000, reusedPendingRequest,
      scope: 'The browser has not answered. Check its permission UI or run the read-only capability check later. No approval, denial or automatic retry is inferred.' };
    return { status: decision.granted ? 'granted' : 'not_granted', observed: await readStoragePolicy(),
      scope: 'Browser decision for this origin; users and the OS can still clear data. No install or future retention guarantee.' };
  }
  catch (problem) { return failure(problem); }
  finally { if (timer !== undefined) clearTimeout(timer); }
}
