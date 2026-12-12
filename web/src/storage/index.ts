import { FILE_LIMITS, LOCAL_FILES_DATABASE, LocalFilesError } from './types';
import type { Backend, CleanupResult, DeleteResult, FileMetadata, GameSummary, ImportOptions, LibraryIssue, LibraryOptions, LibraryStatus, LocalLibrary, Namespace, WriteFileInput } from './types';
import { copyBytes, fields, fromBase64, hash, identifier, mediaType, namespaceKey, normalizePath, object, parseNamespaceKey, problem, schema, sha256, timestamp, title, toBase64, uuid } from './codec';
export * from './types';
export { normalizePath, sha256 } from './codec';

const TABLES = ['meta', 'games', 'files', 'blobs', 'bytes'];
type Header = { key: 'header'; schema: 1; backend: Backend; reason: string; libraryId: string; createdAt: number };
type Game = Namespace & { key: string; schema: 1; title: string; generation: string; revision: string; createdAt: number; updatedAt: number };
type SavedFile = FileMetadata & { key: string; schema: 1; namespace: string; generation: string; blobId: string };
type BlobRecord = { key: string; schema: 1; namespace: string; generation: string; sha256: string; size: number; state: 'staged' | 'live' | 'garbage'; owner: string | null; createdAt: number };
type Snapshot = { header: Header; games: Game[]; files: SavedFile[]; blobs: BlobRecord[] };
type Context = Snapshot & { tx: IDBTransaction; put(table: string, value: unknown): void; remove(table: string, key: IDBValidKey): void };
type Prepared = { path: string; mediaType: string; bytes: Uint8Array<ArrayBuffer>; sha256: string };
const cloneMetadata = ({ path, mediaType, size, sha256, revision, updatedAt }: SavedFile): FileMetadata => ({ path, mediaType, size, sha256, revision, updatedAt });
const keyForFile = (key: string, path: string) => JSON.stringify([...JSON.parse(key), path]);
const now = () => Date.now();

function parseSnapshot(raw: { meta: unknown[]; games: unknown[]; files: unknown[]; blobs: unknown[] }): Snapshot {
  try {
    if (raw.meta.length !== 1) problem('corrupt', 'The local-file header is missing or ambiguous.');
    const h = object(raw.meta[0], 'library header'); schema(h.schema); fields(h, ['key', 'schema', 'backend', 'reason', 'libraryId', 'createdAt']);
    if (h.key !== 'header' || !['opfs', 'indexeddb'].includes(h.backend as string) || typeof h.reason !== 'string' || h.reason.length > 500) problem('corrupt', 'Invalid local-file backend header.');
    uuid(h.libraryId); timestamp(h.createdAt);
    const games = raw.games.map(value => {
      const v = object(value, 'game'); schema(v.schema); fields(v, ['key', 'schema', 'profileId', 'gameId', 'title', 'generation', 'revision', 'createdAt', 'updatedAt']);
      if (namespaceKey({ profileId: identifier(v.profileId), gameId: identifier(v.gameId) }) !== v.key || title(v.title) !== v.title) problem('corrupt', 'Invalid saved game identity.');
      uuid(v.generation); uuid(v.revision); if (timestamp(v.updatedAt) < timestamp(v.createdAt)) problem('corrupt', 'Invalid saved game time.');
      return v as unknown as Game;
    });
    const blobs = raw.blobs.map(value => {
      const v = object(value, 'blob'); schema(v.schema); fields(v, ['key', 'schema', 'namespace', 'generation', 'sha256', 'size', 'state', 'owner', 'createdAt']);
      uuid(v.key); parseNamespaceKey(v.namespace); uuid(v.generation); hash(v.sha256); timestamp(v.createdAt);
      if (timestamp(v.size) > FILE_LIMITS.maxFileBytes || !['staged', 'live', 'garbage'].includes(v.state as string)) problem('corrupt', 'Invalid saved blob state.');
      if (v.state === 'staged' || (v.state === 'garbage' && v.owner !== null)) uuid(v.owner);
      else if (v.owner !== null) problem('corrupt', 'Invalid saved blob owner.');
      return v as unknown as BlobRecord;
    });
    const files = raw.files.map(value => {
      const v = object(value, 'file'); schema(v.schema); fields(v, ['key', 'schema', 'namespace', 'generation', 'blobId', 'path', 'mediaType', 'size', 'sha256', 'revision', 'updatedAt']);
      parseNamespaceKey(v.namespace); uuid(v.generation); uuid(v.blobId); uuid(v.revision); hash(v.sha256); timestamp(v.updatedAt);
      if (normalizePath(v.path) !== v.path || mediaType(v.mediaType) !== v.mediaType || v.key !== keyForFile(v.namespace as string, v.path as string) || timestamp(v.size) > FILE_LIMITS.maxFileBytes) problem('corrupt', 'Invalid saved file metadata.');
      const game = games.find(game => game.key === v.namespace), blob = blobs.find(blob => blob.key === v.blobId);
      if (!game || game.generation !== v.generation || !blob || blob.state !== 'live' || blob.namespace !== v.namespace || blob.generation !== v.generation || blob.sha256 !== v.sha256 || blob.size !== v.size) problem('corrupt', 'A committed file has no matching owned blob.');
      return v as unknown as SavedFile;
    });
    for (const blob of blobs) if (blob.state === 'live' && files.filter(file => file.blobId === blob.key).length !== 1) problem('corrupt', 'A live blob is not owned by exactly one committed file.');
    for (const game of games) limits(files.filter(file => file.namespace === game.key));
    return { header: h as unknown as Header, games, files, blobs };
  } catch (error) {
    if (error instanceof LocalFilesError && ['invalid-input', 'invalid-path', 'size-limit'].includes(error.code)) problem('corrupt', 'Invalid committed local-file metadata; existing bytes were preserved.');
    throw error;
  }
}
function limits(files: { size: number }[]): void {
  if (files.length > FILE_LIMITS.maxFiles || files.reduce((sum, file) => sum + file.size, 0) > FILE_LIMITS.maxGameBytes) problem('size-limit', 'This game exceeds the declared local-file count or byte limit.');
}
function gameIn(context: Snapshot, key: string): Game { return context.games.find(game => game.key === key) ?? problem('not-found', 'This local game does not exist.'); }
function summary(context: Snapshot, game: Game): GameSummary {
  const files = context.files.filter(file => file.namespace === game.key);
  const { profileId, gameId, title, generation, revision, createdAt, updatedAt } = game;
  return { profileId, gameId, title, generation, revision, createdAt, updatedAt, fileCount: files.length, bytes: files.reduce((sum, file) => sum + file.size, 0) };
}
function storageIssue(error: unknown): LibraryIssue {
  return { code: error instanceof LocalFilesError ? error.code : error instanceof DOMException && error.name === 'QuotaExceededError' ? 'quota-exceeded' : 'storage-unavailable', message: error instanceof Error ? error.message : 'Local files are unavailable.', preserved: true };
}
async function prepare(input: WriteFileInput): Promise<Prepared> {
  const bytes = copyBytes(input.bytes), expected = hash(input.expectedSha256);
  if (await sha256(bytes) !== expected) problem('digest-mismatch', 'Supplied bytes do not match their expected SHA-256.');
  return { path: normalizePath(input.path), mediaType: mediaType(input.mediaType), bytes, sha256: expected };
}

class FileWorker {
  private readonly worker = new Worker(new URL('./opfs-worker.ts', import.meta.url), { type: 'module' });
  private sequence = 0;
  private pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timeout: ReturnType<typeof setTimeout> }>();
  private stopped = false;
  constructor() {
    this.worker.onmessage = event => {
      const message = event.data, current = this.pending.get(message.id); if (!current) return;
      this.pending.delete(message.id); clearTimeout(current.timeout);
      if (message.ok) current.resolve(message.value);
      else current.reject(new LocalFilesError(message.error?.name === 'QuotaExceededError' ? 'quota-exceeded' : 'storage-unavailable', message.error?.message ?? 'Owned file operation failed.'));
    };
    this.worker.onerror = () => this.close('The owned file worker stopped unexpectedly.');
    this.worker.onmessageerror = () => this.close('The owned file worker returned unreadable data.');
  }
  request<T>(op: string, values: Record<string, unknown> = {}, transfer: Transferable[] = []): Promise<T> {
    if (this.stopped) return Promise.reject(new LocalFilesError('closed', 'The owned file worker is closed.'));
    const id = ++this.sequence;
    return new Promise<T>((resolve, reject) => {
      const timeout = setTimeout(() => this.close('The owned file operation exceeded its 30-second deadline; committed metadata was preserved.'), 30_000);
      this.pending.set(id, { resolve: value => resolve(value as T), reject, timeout });
      try { this.worker.postMessage({ id, op, ...values }, transfer); }
      catch (error) { this.pending.delete(id); clearTimeout(timeout); reject(error); }
    });
  }
  close(message = 'The owned file worker was closed.'): void {
    this.stopped = true; this.worker.terminate();
    for (const value of this.pending.values()) { clearTimeout(value.timeout); value.reject(new LocalFilesError('closed', message)); }
    this.pending.clear();
  }
}

/** Metadata commits are authoritative. OPFS bytes are immutable and never published before verification. */
export function createLocalLibrary(options: LibraryOptions = {}): LocalLibrary {
  const name = options.databaseName ?? LOCAL_FILES_DATABASE;
  if (!/^wut-web-local-files(?:-[A-Za-z0-9_-]{1,96})?$/.test(name)) problem('invalid-input', 'Use an owned local-file database name.');
  if (options.backend !== undefined && !['auto', 'indexeddb'].includes(options.backend)) problem('invalid-input', 'Unknown requested local-file backend.');
  let status: LibraryStatus = 'loading', error: LibraryIssue | null = null, db: IDBDatabase | null = null, header: Header | null = null;
  let worker: FileWorker | null = null, workerMethod: string | null = null;
  const isClosed = () => status === 'closed';
  const isCurrentInitialization = (connection: IDBDatabase) => status === 'loading' && db === connection;
  const stopWorker = () => { worker?.close(); worker = null; workerMethod = null; };
  const listeners = new Set<() => void>();
  let channel: BroadcastChannel | null = null;
  try { if (typeof BroadcastChannel === 'function') channel = new BroadcastChannel(`wut-local-files:${name}`); } catch { /* Explicit refresh remains available. */ }
  const notify = () => { for (const listener of listeners) { try { listener(); } catch (caught) { console.error('Local-file observer failed', caught); } } };
  const blocked = (caught: unknown) => { if (status !== 'closed' && status !== 'blocked') { status = 'blocked'; error = storageIssue(caught); notify(); } };
  let resolveReady!: () => void;
  const ready = new Promise<void>(resolve => { resolveReady = resolve; });
  const requireReady = async () => { await ready; if (status !== 'ready' || !db || !header) problem(error?.code ?? 'closed', error?.message ?? 'This local library is closed.'); };

  async function transaction<T>(write: boolean, namespace: string | null, edit: (context: Context) => T, initializing = false): Promise<T> {
    if (!initializing) await requireReady();
    if (!db || status === 'closed' || status === 'blocked') problem(error?.code ?? 'closed', error?.message ?? 'This local library is closed.');
    const connection = db;
    return new Promise<T>((resolve, reject) => {
      let tx: IDBTransaction;
      try { tx = connection.transaction(TABLES, write ? 'readwrite' : 'readonly', write ? { durability: 'strict' } : undefined); }
      catch (caught) { blocked(caught); reject(caught); return; }
      const raw = { meta: [] as unknown[], games: [] as unknown[], files: [] as unknown[], blobs: [] as unknown[] };
      let remaining = 4, result!: T, failure: unknown;
      for (const table of ['meta', 'games', 'files', 'blobs'] as const) {
        const store = tx.objectStore(table);
        const request = namespace === null || table === 'meta' ? store.getAll() : table === 'games' ? store.get(namespace) : store.index('namespace').getAll(namespace);
        request.onsuccess = () => {
          raw[table] = namespace !== null && table === 'games' ? (request.result ? [request.result] : []) : request.result;
          if (--remaining) return;
          try {
            const context: Context = { ...parseSnapshot(raw), tx,
              put(table, value) { if (!write) throw new Error('Readonly file transaction'); tx.objectStore(table).put(value); },
              remove(table, key) { if (!write) throw new Error('Readonly file transaction'); tx.objectStore(table).delete(key); } };
            result = edit(context);
          } catch (caught) { failure = caught; tx.abort(); }
        };
      }
      tx.oncomplete = () => {
        resolve(result);
        if (write && status === 'ready' && db === connection) { notify(); try { channel?.postMessage({ kind: 'committed' }); } catch { /* Refresh still works. */ } }
      };
      tx.onerror = () => { /* onabort reports the actual failed transaction. */ };
      tx.onabort = () => {
        const caught = failure ?? tx.error ?? new Error('The local-file transaction did not commit.');
        if (!(caught instanceof LocalFilesError && ['invalid-input', 'invalid-path', 'not-found', 'conflict', 'size-limit'].includes(caught.code))) blocked(caught);
        reject(caught);
      };
    });
  }
  const refresh = async () => { await transaction(false, null, () => undefined); notify(); };
  const quietRefresh = () => { if (status === 'ready') void refresh().catch(() => undefined); };
  channel?.addEventListener('message', quietRefresh);
  globalThis.addEventListener('focus', quietRefresh);
  const onVisibility = () => { if (typeof document !== 'undefined' && document.visibilityState === 'visible') quietRefresh(); };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);

  async function probeWorker(): Promise<string> {
    worker ??= new FileWorker();
    const result = await worker.request<{ method: string; worker: boolean }>('probe');
    if (result.worker !== true || !['sync-access-handle', 'writable-stream'].includes(result.method)) problem('storage-unavailable', 'The OPFS worker did not acknowledge its capability.');
    workerMethod = result.method; return result.method;
  }
  void (async () => {
    try {
      let backend: Backend = 'indexeddb', reason = 'IndexedDB was explicitly requested for this new library.';
      if (options.backend !== 'indexeddb') {
        try { await probeWorker(); backend = 'opfs'; reason = 'The dedicated worker opened this origin’s OPFS.'; }
        catch (caught) { stopWorker(); reason = `OPFS was unavailable when this library was created: ${caught instanceof Error ? `${caught.name}: ${caught.message}` : 'unknown error'}`.slice(0, 500); }
      }
      if (isClosed()) return;
      const initial: Header = { key: 'header', schema: 1, backend, reason, libraryId: crypto.randomUUID(), createdAt: now() };
      const connection = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name); let settled = false;
        request.onupgradeneeded = event => {
          if (event.oldVersion !== 0) { request.transaction?.abort(); reject(new LocalFilesError('future-schema', 'An unknown local-file database version was preserved.')); return; }
          for (const table of TABLES) { const store = request.result.createObjectStore(table, { keyPath: 'key' }); if (['files', 'blobs'].includes(table)) store.createIndex('namespace', 'namespace'); }
          request.transaction!.objectStore('meta').put(initial);
        };
        request.onsuccess = () => { if (settled) request.result.close(); else { settled = true; resolve(request.result); } };
        request.onerror = () => { settled = true; reject(request.error ?? new Error('Local-file metadata could not open.')); };
        request.onblocked = () => { settled = true; reject(new LocalFilesError('blocked', 'Another context blocks this library connection; existing data was preserved.')); };
      });
      if (isClosed()) { connection.close(); return; }
      db = connection;
      connection.onversionchange = () => { connection.close(); if (db === connection) { db = null; blocked(new LocalFilesError('future-schema', 'This library was changed by another version; reopen it before continuing.')); } };
      if (connection.version !== 1 || [...connection.objectStoreNames].sort().join(',') !== [...TABLES].sort().join(',')) problem('future-schema', 'An unknown local-file database layout was preserved.');
      const loadedHeader = await transaction(false, null, context => context.header, true);
      if (!isCurrentInitialization(connection)) { stopWorker(); return; }
      if (loadedHeader.backend === 'opfs') { if (!workerMethod) await probeWorker(); }
      else stopWorker();
      // Versionchange or close can invalidate this connection while the real worker probe awaits.
      // Publish neither header nor readiness from a completion belonging to that old connection.
      if (!isCurrentInitialization(connection)) { stopWorker(); return; }
      header = loadedHeader; status = 'ready'; notify();
    } catch (caught) { db?.close(); db = null; stopWorker(); blocked(caught); }
    finally { resolveReady(); }
  })();

  function changedGame(context: Context, game: Game): Game {
    const changed = { ...game, revision: crypto.randomUUID(), updatedAt: Math.max(now(), game.updatedAt) };
    context.put('games', changed); return changed;
  }
  function garbage(context: Context, id: string): void {
    const record = context.blobs.find(blob => blob.key === id) ?? problem('corrupt', 'The retired file has no owned blob.');
    context.put('blobs', { ...record, state: 'garbage' });
  }
  const lockName = (blob: string) => `wut-local-files:${name}:${header!.libraryId}:${blob}`;
  async function withBlobLock<T>(blob: string, action: () => Promise<T>): Promise<T> {
    if (navigator.locks?.request) return navigator.locks.request(lockName(blob), action);
    return action();
  }
  async function cleanup(namespace: string | null = null): Promise<CleanupResult> {
    const candidates = await transaction(false, namespace, context => context.blobs.filter(blob => blob.state === 'garbage'));
    const result: CleanupResult = { removed: 0, active: 0, retained: 0 };
    for (const blob of candidates) {
      const remove = async () => {
        // Never race a live staged writer or reader of this immutable blob.
        if (header!.backend === 'opfs') await worker!.request('remove', { library: header!.libraryId, generation: blob.generation, blob: blob.key });
        await transaction(true, blob.namespace, context => {
          const latest = context.blobs.find(row => row.key === blob.key);
          if (latest?.state !== 'garbage' || latest.generation !== blob.generation) problem('conflict', 'Cleanup ownership changed.');
          context.remove('bytes', blob.key); context.remove('blobs', blob.key);
        });
        result.removed++;
      };
      try {
        if (navigator.locks?.request) await navigator.locks.request(lockName(blob.key), { ifAvailable: true }, async lock => {
          if (!lock) result.active++; else await remove();
        });
        else if (blob.owner !== null) result.retained++; // Without a liveness primitive, preserve uncertain staged bytes.
        else await remove();
      } catch { result.retained++; }
    }
    return result;
  }
  async function remainingGarbage(key: string): Promise<number> { return transaction(false, key, context => context.blobs.filter(blob => blob.state === 'garbage').length); }
  async function recover(): Promise<CleanupResult> {
    const pending = await transaction(false, null, context => context.blobs.filter(blob => blob.state === 'staged'));
    const result: CleanupResult = { removed: 0, active: 0, retained: 0 };
    for (const blob of pending) {
      if (!navigator.locks?.request) { result.retained++; continue; }
      await navigator.locks.request(lockName(blob.key), { ifAvailable: true }, async lock => {
        if (!lock) { result.active++; return; }
        await transaction(true, blob.namespace, context => {
          const latest = context.blobs.find(row => row.key === blob.key);
          if (latest?.state === 'staged' && latest.owner === blob.owner) garbage(context, blob.key);
        });
      });
    }
    const cleaned = await cleanup(); result.removed += cleaned.removed; result.active += cleaned.active; result.retained += cleaned.retained;
    return result;
  }
  async function abortStaged(key: string, ids: string[], owner: string): Promise<void> {
    if (status !== 'ready') return;
    await transaction(true, key, context => { for (const blob of context.blobs) if (ids.includes(blob.key) && blob.state === 'staged' && blob.owner === owner) garbage(context, blob.key); });
    await cleanup(key);
  }
  async function storeFiles(key: string, prepared: Prepared[], edit: (context: Context, files: SavedFile[]) => Game, checks: (context: Context) => void): Promise<GameSummary> {
    await requireReady();
    const owner = crypto.randomUUID(), blobs = prepared.map(() => crypto.randomUUID());
    const lockAll = async (index: number): Promise<GameSummary> => index < blobs.length
      ? withBlobLock(blobs[index], () => lockAll(index + 1)) : operation();
    const operation = async (): Promise<GameSummary> => {
      let generation: string | null = null;
      try {
        generation = await transaction(header!.backend === 'opfs', key, context => {
          checks(context); const game = gameIn(context, key);
          if (header!.backend === 'opfs') prepared.forEach((file, index) => context.put('blobs', {
            key: blobs[index], schema: 1, namespace: key, generation: game.generation, sha256: file.sha256,
            size: file.bytes.length, state: 'staged', owner, createdAt: now(),
          } satisfies BlobRecord));
          return game.generation;
        });
        if (header!.backend === 'opfs') for (let i = 0; i < prepared.length; i++) {
          const bytes = new Uint8Array(prepared[i].bytes);
          await worker!.request('write', { library: header!.libraryId, generation, blob: blobs[i], bytes: bytes.buffer, size: bytes.length, sha256: prepared[i].sha256 }, [bytes.buffer]);
        }
        const result = await transaction(true, key, context => {
          checks(context); const game = gameIn(context, key);
          if (game.generation !== generation) problem('conflict', 'This local game was deleted or replaced while bytes were being prepared.');
          const saved = prepared.map((file, index): SavedFile => {
            if (header!.backend === 'opfs') {
              const staged = context.blobs.find(blob => blob.key === blobs[index]);
              if (!staged || staged.state !== 'staged' || staged.owner !== owner || staged.generation !== generation) problem('conflict', 'This staged write is no longer owned by this operation.');
              context.put('blobs', { ...staged, state: 'live', owner: null });
            } else {
              context.put('blobs', { key: blobs[index], schema: 1, namespace: key, generation: game.generation, sha256: file.sha256, size: file.bytes.length, state: 'live', owner: null, createdAt: now() } satisfies BlobRecord);
              context.put('bytes', { key: blobs[index], bytes: file.bytes.buffer });
            }
            return { key: keyForFile(key, file.path), schema: 1, namespace: key, generation: game.generation, blobId: blobs[index], path: file.path, mediaType: file.mediaType, size: file.bytes.length, sha256: file.sha256, revision: crypto.randomUUID(), updatedAt: now() };
          });
          const changed = edit(context, saved);
          return summary({ ...context, files: context.files.filter(file => file.namespace !== key).concat(saved) }, changed);
        });
        // The authoritative commit has succeeded; optional garbage collection cannot turn it into a failed save.
        void cleanup(key).catch(() => undefined);
        return result;
      } catch (caught) { try { await abortStaged(key, blobs, owner); } catch { /* Keep the staged intent for recovery. */ } throw caught; }
    };
    try { return await lockAll(0); }
    finally { if (status === 'ready') void cleanup(key).catch(() => undefined); }
  }

  const api: LocalLibrary = {
    ready, get status() { return status; }, get error() { return error; },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }, refresh,
    async listGames(profileId) {
      if (profileId !== undefined) identifier(profileId);
      return transaction(false, null, context => context.games.filter(game => profileId === undefined || game.profileId === profileId).map(game => summary(context, game)).sort((a, b) => a.title.localeCompare(b.title) || a.gameId.localeCompare(b.gameId)));
    },
    async createGame(input) {
      const ns = { profileId: input.profileId, gameId: input.gameId ?? crypto.randomUUID() }, key = namespaceKey(ns), gameTitle = title(input.title);
      return transaction(true, key, context => {
        if (context.games.length) problem('conflict', 'This local game already exists.');
        const time = now(), game: Game = { ...ns, key, schema: 1, title: gameTitle, generation: crypto.randomUUID(), revision: crypto.randomUUID(), createdAt: time, updatedAt: time };
        context.put('games', game); return summary(context, game);
      });
    },
    async renameGame(ns, value) { const key = namespaceKey(ns), nextTitle = title(value); return transaction(true, key, context => summary(context, changedGame(context, { ...gameIn(context, key), title: nextTitle }))); },
    async listFiles(ns) { const key = namespaceKey(ns); return transaction(false, key, context => { gameIn(context, key); return context.files.map(cloneMetadata).sort((a, b) => a.path.localeCompare(b.path)); }); },
    async writeFile(ns, input) {
      const key = namespaceKey(ns), file = await prepare(input);
      if (input.expectedRevision !== undefined && input.expectedRevision !== null) uuid(input.expectedRevision);
      const baseline = await transaction(false, key, context => { const game = gameIn(context, key); return { generation: game.generation, previous: context.files.find(row => row.path === file.path)?.revision ?? null }; });
      const expected = input.expectedRevision === undefined ? baseline.previous : input.expectedRevision;
      const check = (context: Context) => {
        const game = gameIn(context, key), previous = context.files.find(row => row.path === file.path);
        if (game.generation !== baseline.generation || (previous?.revision ?? null) !== expected) problem('conflict', 'The file changed since the expected revision.');
        limits(context.files.filter(row => row.path !== file.path).concat({ size: file.bytes.length } as SavedFile));
      };
      let committed!: FileMetadata;
      await storeFiles(key, [file], (context, saved) => {
        const previous = context.files.find(row => row.path === file.path); if (previous) garbage(context, previous.blobId);
        context.put('files', saved[0]); committed = cloneMetadata(saved[0]); return changedGame(context, gameIn(context, key));
      }, check);
      return committed;
    },
    async readFile(ns, value) {
      const key = namespaceKey(ns), path = normalizePath(value);
      const loaded = await transaction(false, key, context => {
        gameIn(context, key);
        const file = context.files.find(row => row.path === path) ?? problem('not-found', 'This local file does not exist.');
        const result: { file: SavedFile; payload?: unknown } = { file };
        if (context.header.backend === 'indexeddb') {
          // Byte payload and authoritative metadata belong to the same read transaction.
          const request = context.tx.objectStore('bytes').get(file.blobId);
          request.onsuccess = () => { result.payload = request.result; };
        }
        return result;
      });
      const file = loaded.file;
      try {
        let bytes: Uint8Array<ArrayBuffer>;
        if (header!.backend === 'opfs') bytes = await withBlobLock(file.blobId, async () => {
          await transaction(false, key, context => {
            const current = context.files.find(row => row.path === path);
            if (!current || current.revision !== file.revision || current.generation !== file.generation)
              problem('conflict', 'The local file changed before its byte read.');
          });
          return new Uint8Array(await worker!.request<ArrayBuffer>('read', { library: header!.libraryId, generation: file.generation, blob: file.blobId, size: file.size, sha256: file.sha256 }));
        });
        else {
          const value = object(loaded.payload, 'file bytes'); fields(value, ['key', 'bytes']);
          if (value.key !== file.blobId || !(value.bytes instanceof ArrayBuffer)) problem('corrupt', 'The committed file bytes are missing.');
          bytes = copyBytes(value.bytes);
        }
        if (bytes.length !== file.size || await sha256(bytes) !== file.sha256) problem('corrupt', 'Committed file bytes fail their exact size or SHA-256 check.');
        return { metadata: cloneMetadata(file), bytes };
      } catch (caught) {
        if (caught instanceof LocalFilesError && ['conflict', 'not-found'].includes(caught.code)) throw caught;
        // Without Web Locks an ordinary concurrent deletion may win; it is not corruption.
        if (status === 'ready') {
          const stillCurrent = await transaction(false, key, context => context.files.some(row => row.path === path && row.revision === file.revision && row.generation === file.generation));
          if (!stillCurrent) problem('conflict', 'The local file changed during its byte read.');
        }
        blocked(caught); throw caught;
      }
    },
    async removeFile(ns, value, expectedRevision) {
      const key = namespaceKey(ns), path = normalizePath(value); if (expectedRevision !== undefined) uuid(expectedRevision);
      await transaction(true, key, context => {
        const game = gameIn(context, key), file = context.files.find(row => row.path === path) ?? problem('not-found', 'This local file does not exist.');
        if (expectedRevision !== undefined && file.revision !== expectedRevision) problem('conflict', 'The file changed before deletion.');
        context.remove('files', file.key); garbage(context, file.blobId); changedGame(context, game);
      });
      await cleanup(key); return { committed: true, removedFiles: 1, cleanupPending: await remainingGarbage(key) };
    },
    async deleteGame(ns, expectedRevision) {
      const key = namespaceKey(ns); if (expectedRevision !== undefined) uuid(expectedRevision);
      const removedFiles = await transaction(true, key, context => {
        const game = gameIn(context, key); if (expectedRevision !== undefined && game.revision !== expectedRevision) problem('conflict', 'The game changed before deletion.');
        for (const file of context.files) context.remove('files', file.key);
        for (const blob of context.blobs) garbage(context, blob.key);
        context.remove('games', key); return context.files.length;
      });
      await cleanup(key); return { committed: true, removedFiles, cleanupPending: await remainingGarbage(key) };
    },
    async exportGame(ns) {
      const key = namespaceKey(ns);
      const baseline = await transaction(false, key, context => ({ game: gameIn(context, key), files: context.files.map(cloneMetadata) }));
      const files = [];
      for (const metadata of baseline.files) { const saved = await api.readFile(ns, metadata.path); if (saved.metadata.revision !== metadata.revision) problem('conflict', 'The local game changed during export.'); files.push({ path: metadata.path, mediaType: metadata.mediaType, size: metadata.size, sha256: metadata.sha256, base64: toBase64(saved.bytes) }); }
      await transaction(false, key, context => { if (gameIn(context, key).revision !== baseline.game.revision) problem('conflict', 'The local game changed during export.'); });
      const archive = new Blob([JSON.stringify({ format: 'wut-local-files', version: 1, title: baseline.game.title, files })], { type: 'application/json' });
      if (archive.size > FILE_LIMITS.maxArchiveBytes) problem('size-limit', 'The exported archive exceeds its declared memory limit.');
      return archive;
    },
    async importGame(ns, archive, importOptions: ImportOptions = {}) {
      const key = namespaceKey(ns);
      if (importOptions.expectedRevision !== undefined) uuid(importOptions.expectedRevision);
      const prepared = await decodeArchive(archive);
      const baseline = await transaction(false, key, context => { const game = gameIn(context, key); return { generation: game.generation, revision: game.revision, files: context.files.length }; });
      if (baseline.files && importOptions.replace !== true) problem('conflict', 'Replacing existing files requires an explicit replace request.');
      const expected = importOptions.expectedRevision === undefined ? baseline.revision : importOptions.expectedRevision;
      const check = (context: Context) => { const game = gameIn(context, key); if (game.generation !== baseline.generation || game.revision !== expected) problem('conflict', 'The local game changed before archive commit.'); };
      return storeFiles(key, prepared.files, (context, saved) => {
        for (const file of context.files) { context.remove('files', file.key); garbage(context, file.blobId); }
        for (const file of saved) context.put('files', file);
        return changedGame(context, { ...gameIn(context, key), title: prepared.title });
      }, check);
    },
    async inspectStorage() {
      const counts = await transaction(false, null, context => ({ stagedWrites: context.blobs.filter(blob => blob.state === 'staged').length, garbageBlobs: context.blobs.filter(blob => blob.state === 'garbage').length }));
      let usage: number | null = null, quota: number | null = null, persisted: boolean | null = null;
      try { const estimate = await navigator.storage?.estimate(); usage = typeof estimate?.usage === 'number' && Number.isFinite(estimate.usage) ? estimate.usage : null; quota = typeof estimate?.quota === 'number' && Number.isFinite(estimate.quota) ? estimate.quota : null; } catch { /* Unavailable is not zero. */ }
      try { persisted = typeof navigator.storage?.persisted === 'function' ? await navigator.storage.persisted() : null; } catch { /* No persistence claim. */ }
      return { backend: header!.backend, backendReason: header!.reason, workerFileMethod: workerMethod, usage, quota, persisted, estimateScope: 'entire-origin', persistenceGuarantee: false, ...counts, webLocksAvailable: typeof navigator.locks?.request === 'function', limits: FILE_LIMITS };
    },
    async requestPersistence() { await requireReady(); try { return typeof navigator.storage?.persist === 'function' ? await navigator.storage.persist() : null; } catch { return null; } },
    recover,
    close() {
      if (status === 'closed') return; status = 'closed'; db?.close(); db = null; worker?.close(); worker = null;
      channel?.close(); channel = null; globalThis.removeEventListener('focus', quietRefresh);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
      notify(); listeners.clear();
    },
  };
  return api;
}

async function decodeArchive(input: Blob | Uint8Array | ArrayBuffer): Promise<{ title: string; files: Prepared[] }> {
  const size = input instanceof Blob ? input.size : input.byteLength;
  if (!Number.isSafeInteger(size) || size > FILE_LIMITS.maxArchiveBytes) problem('size-limit', 'The import archive exceeds its declared byte limit.');
  const bytes = input instanceof Blob ? new Uint8Array(await input.arrayBuffer()) : copyBytes(input, FILE_LIMITS.maxArchiveBytes);
  try {
    const raw = object(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), 'archive');
    fields(raw, ['format', 'version', 'title', 'files']);
    if (raw.format !== 'wut-local-files' || raw.version !== 1 || !Array.isArray(raw.files) || raw.files.length > FILE_LIMITS.maxFiles) problem('invalid-archive', 'Unsupported archive version or collection.');
    const gameTitle = title(raw.title), prepared: Prepared[] = [], paths = new Set<string>();
    let total = 0;
    for (const value of raw.files) {
      const file = object(value, 'archive file'); fields(file, ['path', 'mediaType', 'size', 'sha256', 'base64']);
      const path = normalizePath(file.path), length = timestamp(file.size);
      if (paths.has(path) || path !== file.path || length > FILE_LIMITS.maxFileBytes || (total += length) > FILE_LIMITS.maxGameBytes) problem('invalid-archive', 'Duplicate, noncanonical or oversized archive files.');
      paths.add(path); const bytes = fromBase64(file.base64, length), expected = hash(file.sha256);
      if (await sha256(bytes) !== expected) problem('invalid-archive', 'An archive file fails its SHA-256 check.');
      prepared.push({ path, mediaType: mediaType(file.mediaType), bytes, sha256: expected });
    }
    return { title: gameTitle, files: prepared };
  } catch (caught) {
    if (caught instanceof LocalFilesError && ['size-limit', 'invalid-archive'].includes(caught.code)) throw caught;
    problem('invalid-archive', 'The selected archive is malformed; the existing game was not changed.');
  }
}
