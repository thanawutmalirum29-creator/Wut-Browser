/** Launcher metadata only. This database never contains or clears external website sessions. */
export type Language = 'en' | 'th';
export type Theme = 'system' | 'light' | 'dark';
export type PerformanceMode = 'auto' | 'battery' | 'balanced' | 'performance';
export interface LauncherSettings { lang: Language; theme: Theme; performance: PerformanceMode }
export interface LauncherCard {
  id: string; gameId?: string; group?: string; icon?: string; name: string; url: string; pinned: boolean; favorite: boolean;
  order: number; createdAt: number; updatedAt: number;
}
export interface LaunchAttempt {
  id: string; cardId: string | null; name: string; url: string; attemptedAt: number;
  kind: 'launch-attempt'; navigationObserved: false;
}
export interface LauncherState {
  schema: 1; cards: readonly LauncherCard[]; history: readonly LaunchAttempt[]; settings: Readonly<LauncherSettings>;
}
export interface StorageIssue { code: string; message: string; preserved: true }
export type StoreStatus = 'loading' | 'ready' | 'blocked';
export type CardInput = Pick<LauncherCard, 'name' | 'url'> & Partial<Pick<LauncherCard, 'pinned' | 'favorite' | 'group' | 'icon'>>;
export type CardPatch = Partial<Pick<LauncherCard, 'name' | 'url' | 'pinned' | 'favorite' | 'group' | 'icon'>>;
export const DEFAULT_SETTINGS: Readonly<LauncherSettings> = Object.freeze({ lang: 'en', theme: 'system', performance: 'auto' });
export const DATABASE_NAME = 'wut-web-launcher';
export const HISTORY_LIMIT = 2000;
const STORE = 'records';
const CHANNEL = 'wut-web-launcher:committed';
const controls = /[\p{Cc}\p{Cf}]/u;
const identifier = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/;
type Row = { key: string; schema: 1; kind: 'meta' | 'settings' | 'card' | 'history'; value: unknown };

export class LauncherError extends Error {
  readonly preserved = true;
  constructor(readonly code: string, message: string) { super(message); this.name = 'LauncherError'; }
}
function invalid(message: string): never { throw new LauncherError('invalid-input', message); }
function corrupt(message: string): never { throw new LauncherError('corrupt', message + ' Existing data was preserved.'); }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) corrupt('Malformed launcher record.');
  return value as Record<string, unknown>;
}
function only(value: Record<string, unknown>, keys: readonly string[]): void {
  if (Object.keys(value).some(key => !keys.includes(key))) corrupt('Unrecognized launcher fields.');
}
function id(value: unknown): string {
  if (typeof value !== 'string' || !identifier.test(value)) corrupt('Invalid saved identifier.');
  return value;
}
function time(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) corrupt('Invalid saved time or order.');
  return value as number;
}
function name(value: unknown): string {
  if (typeof value !== 'string' || controls.test(value) || !value.trim() || value.trim().length > 120) invalid('Use a name of 1–120 characters without control characters.');
  return value.trim();
}
/** Explicit HTTP(S) URLs only; never silently strip credentials or hidden control characters. */
export function validateUrl(value: string): string {
  if (typeof value !== 'string' || value.length > 4096 || controls.test(value) || value.includes('\\')) invalid('Enter a valid HTTP or HTTPS URL without hidden characters.');
  const input = value.trim();
  if (!/^https?:\/\//i.test(input)) invalid('Only explicit http:// or https:// addresses are allowed.');
  const authority = input.match(/^https?:\/\/([^/?#]*)/i)?.[1] ?? '';
  if (!authority || authority.includes('@')) invalid('Website addresses must not contain credentials.');
  let url: URL;
  try { url = new URL(input); } catch { return invalid('Enter a valid website address.'); }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) invalid('Only HTTP(S) website addresses without credentials are allowed.');
  return url.href;
}
function settings(value: unknown): LauncherSettings {
  const v = object(value); only(v, ['lang', 'theme', 'performance']);
  if (!['en', 'th'].includes(v.lang as string) || !['system', 'light', 'dark'].includes(v.theme as string) ||
      !['auto', 'battery', 'balanced', 'performance'].includes(v.performance as string)) corrupt('Invalid launcher settings.');
  return { lang: v.lang as Language, theme: v.theme as Theme, performance: v.performance as PerformanceMode };
}
function decoration(value: {group?: unknown; icon?: unknown}) {
  const fields: {group?: string; icon?: string} = {};
  for (const key of ['group', 'icon'] as const) {
    const raw = value[key];
    if (raw === undefined) continue;
    if (typeof raw !== 'string' || controls.test(raw) || raw.length > (key === 'group' ? 48 : 12)) invalid('Invalid game label.');
    fields[key] = raw.trim();
  }
  return fields;
}
function card(value: unknown): LauncherCard {
  const v = object(value); only(v, ['id', 'name', 'url', 'pinned', 'favorite', 'order', 'createdAt', 'updatedAt', 'gameId', 'group', 'icon']);
  const result = { id: id(v.id), ...decoration(v), ...(v.gameId === undefined ? {} : { gameId: id(v.gameId) }), name: name(v.name), url: validateUrl(v.url as string), pinned: v.pinned,
    favorite: v.favorite, order: time(v.order), createdAt: time(v.createdAt), updatedAt: time(v.updatedAt) };
  if (typeof result.pinned !== 'boolean' || typeof result.favorite !== 'boolean' || result.updatedAt < result.createdAt ||
      result.name !== v.name || result.url !== v.url) corrupt('Invalid saved card.');
  return result as LauncherCard;
}
function attempt(value: unknown): LaunchAttempt {
  const v = object(value); only(v, ['id', 'cardId', 'name', 'url', 'attemptedAt', 'kind', 'navigationObserved']);
  if (v.kind !== 'launch-attempt' || v.navigationObserved !== false) corrupt('History must describe launch attempts only.');
  const result: LaunchAttempt = { id: id(v.id), cardId: v.cardId === null ? null : id(v.cardId), name: name(v.name), url: validateUrl(v.url as string),
    attemptedAt: time(v.attemptedAt), kind: 'launch-attempt', navigationObserved: false };
  if (result.name !== v.name || result.url !== v.url) corrupt('Invalid saved history entry.');
  return result;
}
function freeze(state: LauncherState): LauncherState {
  return Object.freeze({ schema: 1, settings: Object.freeze({ ...state.settings }),
    cards: Object.freeze(state.cards.map(item => Object.freeze({ ...item }))),
    history: Object.freeze(state.history.map(item => Object.freeze({ ...item }))) });
}
function schema(value: unknown): void {
  if (typeof value === 'number' && value > 1) throw new LauncherError('future-schema', 'This launcher data belongs to a newer version. Existing data was preserved.');
  if (value !== 1) corrupt('Unsupported or malformed launcher schema.');
}
function validateState(value: unknown): LauncherState {
  const v = object(value); schema(v.schema); only(v, ['schema', 'cards', 'history', 'settings']);
  if (!Array.isArray(v.cards) || !Array.isArray(v.history) || v.history.length > HISTORY_LIMIT) corrupt('Invalid launcher collection.');
  const cards = v.cards.map(card), history = v.history.map(attempt);
  if (new Set(cards.map(item => item.id)).size !== cards.length || new Set(cards.map(item => item.order)).size !== cards.length ||
      new Set(history.map(item => item.id)).size !== history.length) corrupt('Duplicate saved identifiers or ordering.');
  return freeze({ schema: 1, cards: cards.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)),
    history: history.sort((a, b) => b.attemptedAt - a.attemptedAt || a.id.localeCompare(b.id)), settings: settings(v.settings) });
}
function parseRows(raw: unknown[]): LauncherState {
  const rows = raw.map(value => { const v = object(value); schema(v.schema); only(v, ['key', 'schema', 'kind', 'value']); return v as unknown as Row; });
  const meta = rows.filter(row => row.key === 'meta'), prefs = rows.filter(row => row.key === 'settings');
  if (meta.length !== 1 || meta[0].kind !== 'meta' || prefs.length !== 1 || prefs[0].kind !== 'settings') corrupt('Launcher header or settings are missing.');
  const header = object(meta[0].value); only(header, ['createdAt']); time(header.createdAt);
  const cards: unknown[] = [], history: unknown[] = [];
  for (const row of rows) {
    if (row.key === 'meta' || row.key === 'settings') continue;
    if (row.kind === 'card' && row.key === `card:${object(row.value).id}`) cards.push(row.value);
    else if (row.kind === 'history' && row.key === `history:${object(row.value).id}`) history.push(row.value);
    else corrupt('Unrecognized launcher record.');
  }
  try { return validateState({ schema: 1, cards, history, settings: prefs[0].value }); }
  catch (problem) {
    if (problem instanceof LauncherError && problem.code === 'invalid-input') corrupt('Invalid values in saved launcher data.');
    throw problem;
  }
}
function row(kind: Row['kind'], value: unknown, key?: string): Row {
  return { key: key ?? kind, schema: 1, kind, value };
}
function issue(error: unknown, fallback = 'unavailable'): StorageIssue {
  return { code: error instanceof LauncherError ? error.code : fallback,
    message: error instanceof Error ? error.message : 'Local launcher storage is unavailable.', preserved: true };
}

export interface LauncherStore {
  readonly state: LauncherState; readonly status: StoreStatus; readonly error: StorageIssue | null; readonly ready: Promise<void>;
  subscribe(listener: () => void): () => void;
  addCard(input: CardInput): Promise<LauncherCard>;
  cloneCard(cardId: string): Promise<LauncherCard>;
  updateCard(id: string, patch: CardPatch): Promise<LauncherCard>;
  removeCard(id: string): Promise<void>;
  moveCard(id: string, direction: 'up' | 'down'): Promise<void>;
  updateSettings(patch: Partial<LauncherSettings>): Promise<void>;
  recordLaunchAttempt(input: Pick<LaunchAttempt, 'cardId' | 'name' | 'url'>): Promise<LaunchAttempt>;
  clearHistory(): Promise<void>; exportData(): Promise<LauncherState>; importData(value: unknown): Promise<void>;
  refresh(): Promise<void>; close(): void;
}

/** Cross-tab writes serialize in IndexedDB. Patch operations read the latest committed row;
 * different fields survive concurrent patches, and the later commit wins for the same field.
 * BroadcastChannel and focus/visibility refresh only update metadata; they never navigate tabs. */
export function createLauncherStore(profile = 'main', initial: Readonly<LauncherSettings> = DEFAULT_SETTINGS): LauncherStore {
  const suffix = profile === 'main' ? '' : ':profile:' + id(profile);
  const seed = settings({ ...initial });
  let state = freeze({ schema: 1, cards: [], history: [], settings: seed });
  let status: StoreStatus = 'loading', error: StorageIssue | null = null, db: IDBDatabase | null = null, closed = false;
  const listeners = new Set<() => void>();
  let channel: BroadcastChannel | null = null;
  try { if (typeof BroadcastChannel === 'function') channel = new BroadcastChannel(CHANNEL + suffix); } catch { /* Focus refresh remains available. */ }
  const notify = () => { for (const listener of listeners) { try { listener(); } catch (problem) { console.error('Launcher observer failed', problem); } } };
  const blocked = (problem: unknown, fallback?: string) => {
    // A closed or invalidated connection never becomes usable again in this instance.
    // In-flight reads/commits may still finish after versionchange or a storage failure.
    if (closed || status === 'blocked') return;
    status = 'blocked'; error = issue(problem, fallback); notify();
  };
  let resolveReady!: () => void;
  const ready = new Promise<void>(resolve => { resolveReady = resolve; });

  type Editor = { put: (value: Row) => void; remove: (key: string) => void };
  async function transaction<T>(write: boolean, edit: (current: LauncherState, editor: Editor) => T): Promise<T> {
    await ready;
    if (closed || !db || status !== 'ready') throw new LauncherError(error?.code ?? 'closed', error?.message ?? 'Local storage is closed.');
    const connection = db;
    return new Promise<T>((resolve, reject) => {
      let tx: IDBTransaction;
      try { tx = write ? connection.transaction(STORE, 'readwrite', { durability: 'strict' }) : connection.transaction(STORE, 'readonly'); }
      catch (problem) { blocked(problem); reject(problem); return; }
      const storage = tx.objectStore(STORE), request = storage.getAll();
      let result!: T, next!: LauncherState, problem: unknown;
      request.onsuccess = () => {
        try {
          const current = parseRows(request.result), records = new Map<string, Row>((request.result as Row[]).map(item => [item.key, item]));
          result = edit(current, {
            put(value) { if (!write) throw new Error('Readonly transaction'); records.set(value.key, value); storage.put(value); },
            remove(key) { if (!write) throw new Error('Readonly transaction'); records.delete(key); storage.delete(key); },
          });
          next = parseRows([...records.values()]);
        } catch (caught) { problem = caught; tx.abort(); }
      };
      tx.oncomplete = () => {
        if (!closed && db === connection && status === 'ready') { state = next; notify(); }
        // Persistence has completed. Optional cross-window notification must never
        // leave a committed mutation unresolved if a subscriber closes this store.
        resolve(result);
        if (write && !closed) {
          try { channel?.postMessage({ kind: 'committed' }); }
          catch { /* Focus/visibility refresh still reads the committed database. */ }
        }
      };
      tx.onabort = () => {
        const caught = problem ?? tx.error ?? new Error('Local storage transaction did not commit.');
        if (!(caught instanceof LauncherError && ['invalid-input', 'not-found'].includes(caught.code))) blocked(caught, 'write-failed');
        reject(caught);
      };
      tx.onerror = () => { /* Default IndexedDB handling aborts atomically; onabort reports it. */ };
    });
  }
  const refresh = async () => { await transaction(false, () => undefined); };
  const refreshQuietly = () => { if (!closed && status === 'ready') void refresh().catch(() => undefined); };
  const onVisibility = () => { if (document.visibilityState === 'visible') refreshQuietly(); };
  channel?.addEventListener('message', refreshQuietly);
  window.addEventListener('focus', refreshQuietly);
  document.addEventListener('visibilitychange', onVisibility);

  try {
    if (!window.indexedDB) throw new LauncherError('unavailable', 'This browser cannot save launcher data with IndexedDB.');
    const opening = indexedDB.open(DATABASE_NAME + suffix, 1);
    let cancelled = false;
    opening.onupgradeneeded = event => {
      if (event.oldVersion !== 0) { opening.transaction?.abort(); return; }
      const storage = opening.result.createObjectStore(STORE, { keyPath: 'key' });
      const now = Date.now();
      storage.add(row('meta', { createdAt: now }));
      storage.add(row('settings', seed));
      storage.add(row('card', { id: 'wolvesville', name: 'Wolvesville', url: 'https://www.wolvesville.com/?play',
        pinned: false, favorite: false, order: 0, createdAt: now, updatedAt: now }, 'card:wolvesville'));
    };
    opening.onblocked = () => { cancelled = true; blocked(new LauncherError('unavailable', 'Another window is holding the launcher database open. Existing data was preserved.')); resolveReady(); };
    opening.onerror = () => {
      const problem = opening.error?.name === 'VersionError'
        ? new LauncherError('future-schema', 'A newer launcher database exists. Existing data was preserved.') : opening.error;
      blocked(problem); resolveReady();
    };
    opening.onsuccess = () => {
      if (closed || cancelled) { opening.result.close(); resolveReady(); return; }
      const connection = opening.result;
      db = connection;
      connection.onversionchange = () => {
        connection.close();
        if (db === connection) { db = null; blocked(new LauncherError('future-schema', 'Another version changed the launcher database. Reload this window; existing data was preserved.')); }
      };
      connection.onclose = () => {
        if (db === connection) { db = null; blocked(new LauncherError('unavailable', 'The browser closed local storage. Existing data was preserved.')); }
      };
      try {
        if (connection.objectStoreNames.length !== 1 || !connection.objectStoreNames.contains(STORE)) corrupt('Unrecognized launcher database structure.');
        const tx = connection.transaction(STORE, 'readonly');
        if (tx.objectStore(STORE).keyPath !== 'key') corrupt('Unrecognized launcher database key structure.');
        const request = tx.objectStore(STORE).getAll();
        let loaded: LauncherState;
        request.onsuccess = () => { try { loaded = parseRows(request.result); } catch (problem) { blocked(problem); tx.abort(); } };
        tx.oncomplete = () => {
          if (!closed && db === connection && status === 'loading') { state = loaded; status = 'ready'; error = null; notify(); }
          resolveReady();
        };
        tx.onabort = () => { if (status !== 'blocked') blocked(tx.error); resolveReady(); };
      } catch (problem) { blocked(problem); resolveReady(); }
    };
  } catch (problem) { blocked(problem); resolveReady(); }

  return {
    get state() { return state; }, get status() { return status; }, get error() { return error; }, ready,
    subscribe(listener) { listeners.add(listener); listener(); return () => listeners.delete(listener); },
    async addCard(input) {
      const cleanName = name(input.name), url = validateUrl(input.url);
      if (input.pinned !== undefined && typeof input.pinned !== 'boolean' || input.favorite !== undefined && typeof input.favorite !== 'boolean') invalid('Invalid card flags.');
      return transaction(true, (current, editor) => {
        const now = Date.now();
        const added: LauncherCard = { id: crypto.randomUUID(), ...decoration(input), name: cleanName, url, pinned: input.pinned ?? false, favorite: input.favorite ?? false,
          order: current.cards.reduce((n, item) => Math.max(n, item.order + 1), 0), createdAt: now, updatedAt: now };
        editor.put(row('card', added, `card:${added.id}`)); return { ...added };
      });
    },
    async cloneCard(cardId) {
      return transaction(true, (current, editor) => {
        const source = current.cards.find(item => item.id === cardId);
        if (!source) throw new LauncherError('not-found', 'Game removed.');
        const now = Date.now();
        const gameId = source.gameId ?? source.id;
        const number = 1 + current.cards.filter(c => (c.gameId ?? c.id) === gameId).length;
        // Only launcher metadata. A new identity can never select another instance's storage.
        const copy: LauncherCard = { id: crypto.randomUUID(), gameId, ...decoration(source),
          name: source.name.slice(0, 96) + ' · ' + number, url: source.url, pinned: source.pinned, favorite: false,
          order: current.cards.reduce((n, item) => Math.max(n, item.order + 1), 0), createdAt: now, updatedAt: now };
        editor.put(row('card', copy, 'card:' + copy.id));
        return { ...copy };
      });
    },
    async updateCard(cardId, patch) {
      const update: CardPatch = decoration(patch);
      if (Object.keys(patch).some(key => !['name', 'url', 'pinned', 'favorite', 'group', 'icon'].includes(key))) invalid('Unknown card change.');
      if (patch.name !== undefined) update.name = name(patch.name);
      if (patch.url !== undefined) update.url = validateUrl(patch.url);
      for (const key of ['pinned', 'favorite'] as const) if (patch[key] !== undefined) {
        if (typeof patch[key] !== 'boolean') invalid('Invalid card flag.'); update[key] = patch[key];
      }
      return transaction(true, (current, editor) => {
        const old = current.cards.find(item => item.id === cardId);
        if (!old) throw new LauncherError('not-found', 'This card was removed in another window.');
        const changed = { ...old, ...update, updatedAt: Math.max(Date.now(), old.updatedAt) };
        editor.put(row('card', changed, `card:${cardId}`)); return changed;
      });
    },
    async removeCard(cardId) { const checkedId = id(cardId); await transaction(true, (_current, editor) => editor.remove(`card:${checkedId}`)); },
    async moveCard(cardId, direction) {
      if (!['up', 'down'].includes(direction)) invalid('Invalid move direction.');
      await transaction(true, (current, editor) => {
        const selected = current.cards.find(item => item.id === cardId);
        if (!selected) throw new LauncherError('not-found', 'This card was removed in another window.');
        const group = current.cards.filter(item => item.pinned === selected.pinned);
        const index = group.findIndex(item => item.id === cardId);
        if (index < 0) throw new LauncherError('not-found', 'This card was removed in another window.');
        const other = group[index + (direction === 'up' ? -1 : 1)];
        if (!other) return;
        editor.put(row('card', { ...selected, order: other.order }, `card:${selected.id}`));
        editor.put(row('card', { ...other, order: selected.order }, `card:${other.id}`));
      });
    },
    async updateSettings(patch) {
      if (Object.keys(patch).some(key => !['lang', 'theme', 'performance'].includes(key))) invalid('Unknown preference.');
      settings({ ...DEFAULT_SETTINGS, ...patch });
      await transaction(true, (current, editor) => editor.put(row('settings', settings({ ...current.settings, ...patch }))));
    },
    async recordLaunchAttempt(input) {
      const entry: LaunchAttempt = { id: crypto.randomUUID(), cardId: input.cardId === null ? null : id(input.cardId), name: name(input.name), url: validateUrl(input.url),
        attemptedAt: Date.now(), kind: 'launch-attempt', navigationObserved: false };
      return transaction(true, (current, editor) => {
        editor.put(row('history', entry, `history:${entry.id}`));
        for (const old of current.history.slice(HISTORY_LIMIT - 1)) editor.remove(`history:${old.id}`);
        return { ...entry };
      });
    },
    async clearHistory() { await transaction(true, (current, editor) => { for (const item of current.history) editor.remove(`history:${item.id}`); }); },
    async exportData() { return transaction(false, current => structuredClone(current)); },
    async importData(value) {
      const imported = validateState(value);
      await transaction(true, (current, editor) => {
        for (const item of current.cards) editor.remove(`card:${item.id}`);
        for (const item of current.history) editor.remove(`history:${item.id}`);
        editor.put(row('settings', imported.settings));
        for (const item of imported.cards) editor.put(row('card', item, `card:${item.id}`));
        for (const item of imported.history) editor.put(row('history', item, `history:${item.id}`));
      });
    },
    refresh,
    close() {
      closed = true; db?.close(); db = null; channel?.close();
      window.removeEventListener('focus', refreshQuietly); document.removeEventListener('visibilitychange', onVisibility);
      status = 'blocked'; error = { code: 'closed', message: 'Local launcher storage is closed.', preserved: true }; listeners.clear();
    },
  };
}
