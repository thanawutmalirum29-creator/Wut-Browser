import './style.css';
import { createLocalLibrary, FILE_LIMITS, LocalFilesError, normalizePath, sha256 } from '../storage';
import type { DeleteResult, FileMetadata, GameSummary, Namespace, StorageInspection } from '../storage';
import { libraryCopy } from './copy';
import type { LibraryLanguage, LibraryWord } from './copy';

/** A file namespace, never a browser cookie/profile boundary. */
export const LOCAL_LIBRARY_OWNER = 'local-owner';
export interface LocalLibraryController {
  readonly element: HTMLElement;
  readonly ready: Promise<void>;
  show(): void;
  hide(): void;
  detach(): void;
  attach(host?: HTMLElement): void;
  setLanguage(language: LibraryLanguage): void;
  /** Only for final application teardown. Navigation must use hide/detach instead. */
  dispose(): void;
}
type Candidate = { file: File; bytes: Uint8Array<ArrayBuffer>; sha256: string };
const namespace = (game: GameSummary): Namespace => ({ profileId: LOCAL_LIBRARY_OWNER, gameId: game.gameId });
const node = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag); if (text !== undefined) element.textContent = text; return element;
};

/** Appends one owned view. It never replaces the host or touches existing live panes. */
export function mountLocalLibrary(host: HTMLElement, options: { language: LibraryLanguage; onClose?: () => void }): LocalLibraryController {
  const library = createLocalLibrary();
  const root = node('section'); root.className = 'local-library'; root.dataset.localLibrary = '';
  let language = options.language, disposed = false, busy = false, selectionLoading = false, selected: string | null = null;
  let games: GameSummary[] = [], files: FileMetadata[] = [], candidate: Candidate | null = null, archive: File | null = null;
  let fileToken = 0, refreshToken = 0, hashing = false, gameSignature = '', fileSignature = '', renameDirty = false;
  let status: { key: LibraryWord; detail?: string; error?: boolean } = { key: 'loading' };
  let inspection: StorageInspection | null = null, inspectionPending: Promise<StorageInspection> | null = null;
  let persistence: 'initial' | 'pending' | 'granted' | 'declined' | 'unavailable' = 'initial';
  let persistPromise: Promise<boolean | null> | null = null;
  let persistenceObservationExpired = false;
  let confirmation: ((accepted: boolean) => void) | null = null;
  let lastHost = host;
  const t = (key: LibraryWord) => libraryCopy[language][key];
  const label = (key: LibraryWord, tag = 'span', attrs = '') => `<${tag} data-lf-copy="${key}" ${attrs}></${tag}>`;
  root.innerHTML = `<div class="lf-heading">${label('title', 'h2')}<button type="button" data-lf-action="close" data-lf-copy="close"></button></div>
    ${label('intro', 'p')}${label('boundary', 'p', 'class="lf-hint"')}
    <p data-lf-status role="status" aria-live="polite"></p><p data-lf-state role="status"></p>
    <fieldset data-lf-controls><div class="lf-toolbar"><button type="button" data-lf-action="refresh" data-lf-copy="refresh"></button></div>
      <form data-lf-form="create" class="lf-create"><label>${label('newName')}<input data-lf-new-name required maxlength="120" autocomplete="off"></label><button type="submit" data-lf-copy="create"></button></form>
      <div class="lf-columns"><section class="lf-panel lf-folders">${label('games', 'h3')}<ul data-lf-games></ul><p data-lf-empty-games></p></section>
      <section class="lf-panel lf-selected"><p data-lf-select-hint></p><div data-lf-game hidden>
        <h3 data-lf-game-title tabindex="-1"></h3><p data-lf-game-summary></p><details><summary data-lf-copy="revision"></summary><code data-lf-game-revision></code></details>
        <form data-lf-form="rename" class="lf-row"><label>${label('name')}<input data-lf-name required maxlength="120" autocomplete="off"></label><button type="submit" data-lf-copy="rename"></button></form>
        ${label('files', 'h4')}<div data-lf-files></div><p data-lf-empty-files></p>
        <form data-lf-form="store" class="lf-block"><label>${label('file')}<input type="file" data-lf-file></label><p data-lf-file-info class="lf-hint"></p>
          <label>${label('path')}<input data-lf-path required autocomplete="off" spellcheck="false" maxlength="1024"></label>${label('pathHint', 'p', 'class="lf-hint"')}
          <label>${label('expectedHash')}<input data-lf-hash autocomplete="off" spellcheck="false" maxlength="64" inputmode="text"></label>${label('hashHint', 'p', 'class="lf-hint"')}
          <p>${label('computedHash')}: <code data-lf-computed-hash>—</code></p><button type="submit" data-lf-store data-lf-copy="store" disabled></button>
        </form>
        <section class="lf-block">${label('backup', 'h4')}${label('backupHint', 'p', 'class="lf-hint"')}<button type="button" data-lf-action="export" data-lf-copy="export"></button>
          <form data-lf-form="import"><label>${label('archive')}<input type="file" data-lf-archive accept="application/json,.json"></label>${label('archiveHint', 'p', 'class="lf-hint"')}<button type="submit" data-lf-import data-lf-copy="import" disabled></button></form>
        </section>
        <section class="lf-block"><button type="button" class="lf-danger" data-lf-action="delete-game" data-lf-copy="deleteGame"></button>${label('cleanupMeaning', 'p', 'class="lf-hint"')}</section>
      </div></section></div>
      <section class="lf-panel lf-storage">${label('storage', 'h3')}${label('originHint', 'p', 'class="lf-hint"')}<dl data-lf-storage></dl>
        <button type="button" data-lf-action="persist" data-lf-copy="persist"></button><p data-lf-persistence role="status"></p>
        <button type="button" data-lf-action="recover" data-lf-copy="recover"></button>${label('recoverHint', 'p', 'class="lf-hint"')}
      </section>
    </fieldset>
    <dialog data-lf-dialog aria-labelledby="lf-confirm-title" aria-describedby="lf-confirm-body"><h3 id="lf-confirm-title"></h3><p id="lf-confirm-body"></p><pre data-lf-confirm-details></pre><div class="lf-row"><button type="button" data-lf-cancel data-lf-copy="cancel"></button><button type="button" class="lf-danger" data-lf-confirm data-lf-copy="confirm"></button></div></dialog>`;
  host.append(root);
  const q = <T extends HTMLElement = HTMLElement>(selector: string): T => root.querySelector<T>(selector)!;
  const dialog = q<HTMLDialogElement>('[data-lf-dialog]');
  const current = () => games.find(game => game.gameId === selected) ?? null;
  const failure = (code: string, message: string): never => { throw new LocalFilesError(code, message); };
  const setStatus = (key: LibraryWord, detail?: string, error = false) => { status = { key, detail, error }; renderState(); };
  function renderState() {
    if (disposed) return;
    root.dataset.state = library.status; root.dataset.busy = String(busy); root.dataset.selectedGame = selected ?? '';
    q<HTMLFieldSetElement>('[data-lf-controls]').disabled = library.status !== 'ready' || busy || selectionLoading;
    q('[data-lf-status]').textContent = `${t(status.key)}${status.detail ? ` ${status.detail}` : ''}`;
    q('[data-lf-status]').classList.toggle('lf-error', !!status.error);
    q('[data-lf-status]').dataset.result = status.error ? 'error' : status.key;
    q('[data-lf-state]').textContent = library.status === 'blocked' ? `${t('blocked')} ${library.error?.code ?? ''}` : library.status === 'loading' ? t('loading') : '';
    q<HTMLButtonElement>('[data-lf-store]').disabled = !candidate || hashing || !current();
    q<HTMLButtonElement>('[data-lf-import]').disabled = !archive || !current();
    q<HTMLButtonElement>('[data-lf-action="persist"]').disabled = !!persistPromise || typeof navigator.storage?.persist !== 'function';
    const persistKey: LibraryWord | null = persistence === 'pending' ? persistenceObservationExpired ? 'pendingLong' : 'pending' : persistence === 'granted' ? 'persistGranted' : persistence === 'declined' ? 'persistDeclined' : persistence === 'unavailable' || typeof navigator.storage?.persist !== 'function' ? 'persistUnavailable' : null;
    q('[data-lf-persistence]').textContent = persistKey ? t(persistKey) : '';
    q('[data-lf-persistence]').dataset.result = persistence;
    q('[data-lf-persistence]').dataset.observation = persistenceObservationExpired ? 'five-second-window-ended' : 'current';
  }
  function renderStorage() {
    const output = q('[data-lf-storage]'); output.replaceChildren();
    const value = (number: number | null | undefined) => typeof number === 'number' ? `${number.toLocaleString(language)} ${t('bytes')}` : t('unavailable');
    const rows: [LibraryWord, string][] = [
      ['backend', inspection ? inspection.backend === 'opfs' ? 'OPFS' : 'IndexedDB' : t('unavailable')],
      ['usage', value(inspection?.usage)], ['quota', value(inspection?.quota)],
      ['persisted', inspection?.persisted === true ? t('yes') : inspection?.persisted === false ? t('no') : t('unavailable')],
      ['staged', inspection ? String(inspection.stagedWrites) : t('unavailable')], ['garbage', inspection ? String(inspection.garbageBlobs) : t('unavailable')],
    ];
    for (const [key, value] of rows) { const row = node('div'); row.dataset.lfMetric = key; row.append(node('dt', t(key)), node('dd', value)); output.append(row); }
  }
  function renderContents(force = false) {
    if (disposed) return;
    const nextGames = JSON.stringify([language, selected, games]);
    if (force || gameSignature !== nextGames) {
      gameSignature = nextGames; const list = q('[data-lf-games]');
      const focused = (document.activeElement as HTMLElement | null)?.dataset.lfGameId;
      const existing = new Map([...list.querySelectorAll<HTMLLIElement>('li')].map(item => [item.querySelector('button')!.dataset.lfGameId, item]));
      // A refresh can finish between native pointerdown and pointerup. Retain
      // each folder's button so the browser can deliver that one click.
      for (const [index, game] of games.entries()) {
        let item = existing.get(game.gameId);
        if (!item) {
          item = node('li'); const button = node('button'); button.type = 'button'; button.dataset.lfGameId = game.gameId;
          item.append(button, node('small'));
        }
        existing.delete(game.gameId);
        const button = item.querySelector('button')!;
        if (button.textContent !== game.title) {
          // WebKit also retains the pressed Text node as a native click target.
          const label = button.firstChild;
          if (label?.nodeType === Node.TEXT_NODE) label.nodeValue = game.title;
          else button.textContent = game.title;
        }
        button.setAttribute('aria-pressed', String(game.gameId === selected));
        item.querySelector('small')!.textContent = `${game.fileCount} ${t('count')} · ${game.bytes.toLocaleString(language)} ${t('bytes')}`;
        if (list.children[index] !== item) list.insertBefore(item, list.children[index] ?? null);
        if (focused === game.gameId && document.activeElement !== button) button.focus({ preventScroll: true });
      }
      for (const item of existing.values()) item.remove();
    }
    q('[data-lf-empty-games]').textContent = games.length ? '' : t('noGames');
    const game = current(); q('[data-lf-game]').hidden = !game; q('[data-lf-select-hint]').textContent = game ? '' : t('select');
    if (game) {
      q('[data-lf-game-title]').textContent = game.title; q('[data-lf-game-revision]').textContent = game.revision;
      q('[data-lf-game-summary]').textContent = `${files.length} ${t('count')} · ${files.reduce((total, file) => total + file.size, 0).toLocaleString(language)} ${t('bytes')}`;
      if (!renameDirty) q<HTMLInputElement>('[data-lf-name]').value = game.title;
      const nextFiles = JSON.stringify([language, selected, files]);
      if (force || fileSignature !== nextFiles) {
        fileSignature = nextFiles; const list = q('[data-lf-files]'); list.replaceChildren();
        for (const file of files) {
          const item = node('article'); item.className = 'lf-file'; item.dataset.lfFilePath = file.path; item.dataset.revision = file.revision;
          item.append(node('h5', file.path), node('p', `${file.size.toLocaleString(language)} ${t('bytes')} · ${file.mediaType}`), node('code', file.sha256));
          const actions = node('div'); actions.className = 'lf-row';
          for (const action of ['download', 'remove'] as const) { const button = node('button', t(action)); button.type = 'button'; button.dataset.lfFileAction = action; button.dataset.path = file.path; actions.append(button); }
          item.append(actions); list.append(item);
        }
      }
      q('[data-lf-empty-files]').textContent = files.length ? '' : t('noFiles');
    }
    renderStorage(); renderState();
  }
  async function readInspection() {
    if (library.status !== 'ready' || inspectionPending) return;
    const pending = library.inspectStorage(); inspectionPending = pending;
    // Native quota/persistence observations may be pending. They never block file controls.
    void pending.then(value => { if (!disposed) { inspection = value; renderStorage(); } }, () => undefined).finally(() => { if (inspectionPending === pending) inspectionPending = null; });
  }
  async function refresh() {
    const token = ++refreshToken;
    if (library.status !== 'ready') { renderState(); return; }
    try {
      const nextGames = await library.listGames(LOCAL_LIBRARY_OWNER);
      if (disposed || token !== refreshToken) return;
      const nextSelected = selected && nextGames.some(game => game.gameId === selected) ? selected : null;
      const nextGame = nextGames.find(game => game.gameId === nextSelected);
      const nextFiles = nextGame ? await library.listFiles(namespace(nextGame)) : [];
      if (disposed || token !== refreshToken) return;
      // Actions must capture exactly the revision currently rendered. A background
      // read cannot publish newer metadata while its corresponding file UI awaits.
      const selectionRemoved = selected !== nextSelected;
      games = nextGames; selected = nextSelected; files = nextFiles;
      if (selectionRemoved) clearInputs();
      selectionLoading = false; renderContents(); void readInspection();
    } catch (error) { if (!disposed && token === refreshToken) { selectionLoading = false; showError(error); } }
  }
  function showError(error: unknown) {
    const code = error instanceof LocalFilesError ? error.code : error instanceof DOMException ? error.name : 'operation-failed';
    setStatus(code === 'conflict' ? 'conflict' : 'failed', code, true);
  }
  async function run(task: () => Promise<LibraryWord | null>) {
    if (busy || selectionLoading || disposed || library.status !== 'ready') return;
    busy = true; setStatus('working');
    try { const success = await task(); if (success) setStatus(success); }
    catch (error) { showError(error); }
    finally { busy = false; await refresh(); renderState(); }
  }
  function confirm(title: LibraryWord, body: LibraryWord, details: string): Promise<boolean> {
    q('#lf-confirm-title').textContent = t(title); q('#lf-confirm-body').textContent = t(body); q('[data-lf-confirm-details]').textContent = details;
    return new Promise(resolve => { confirmation = resolve; dialog.showModal(); q<HTMLButtonElement>('[data-lf-cancel]').focus(); });
  }
  function answer(accepted: boolean) { const resolve = confirmation; confirmation = null; if (dialog.open) dialog.close(); resolve?.(accepted); }
  const cancelDialog = (event: Event) => { event.preventDefault(); answer(false); };
  dialog.addEventListener('cancel', cancelDialog);
  q('[data-lf-cancel]').addEventListener('click', () => answer(false)); q('[data-lf-confirm]').addEventListener('click', () => answer(true));
  function clearInputs() {
    fileToken++; candidate = null; archive = null; hashing = false; renameDirty = false;
    for (const selector of ['[data-lf-file]', '[data-lf-path]', '[data-lf-hash]', '[data-lf-archive]']) q<HTMLInputElement>(selector).value = '';
    q('[data-lf-computed-hash]').textContent = '—'; q('[data-lf-file-info]').textContent = '';
  }
  function download(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob), link = node('a'); link.href = url; link.download = filename; link.hidden = true; root.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
  function deleted(result: DeleteResult) {
    setStatus('deleted', result.cleanupPending ? `${t('cleanupPending')}: ${result.cleanupPending}.` : t('cleanupDone'));
  }
  async function chooseFile() {
    const token = ++fileToken; candidate = null; hashing = false; const input = q<HTMLInputElement>('[data-lf-file]'), chosen = input.files;
    q('[data-lf-computed-hash]').textContent = '—'; q('[data-lf-file-info]').textContent = '';
    if (!chosen || chosen.length !== 1) { renderState(); return; }
    const file = chosen[0];
    if (file.size > FILE_LIMITS.maxFileBytes) { setStatus('tooLarge', undefined, true); renderState(); return; }
    if (!q<HTMLInputElement>('[data-lf-path]').value) q<HTMLInputElement>('[data-lf-path]').value = file.name;
    hashing = true; q('[data-lf-file-info]').textContent = t('reading'); renderState();
    try {
      const bytes = new Uint8Array(await file.arrayBuffer()), digest = await sha256(bytes);
      if (disposed || token !== fileToken) return;
      if (bytes.length !== file.size) failure('size-mismatch', 'Selected bytes changed.');
      candidate = { file, bytes, sha256: digest }; q('[data-lf-computed-hash]').textContent = digest;
      q('[data-lf-file-info]').textContent = `${t('selectedFile')}: ${file.name} · ${file.size.toLocaleString(language)} ${t('bytes')}`;
    } catch (error) { if (token === fileToken) showError(error); }
    finally { if (token === fileToken) { hashing = false; renderState(); } }
  }
  async function persistenceRequest() {
    if (persistPromise || library.status !== 'ready') return;
    persistence = 'pending'; persistenceObservationExpired = false; renderState();
    const pending = library.requestPersistence(); persistPromise = pending; renderState();
    // One request stays in flight across the observation deadline. It is never replayed.
    const timer = setTimeout(() => { if (!disposed && persistPromise === pending) { persistenceObservationExpired = true; renderState(); } }, 5_000);
    try { const granted = await pending; persistence = granted === true ? 'granted' : granted === false ? 'declined' : 'unavailable'; }
    catch { persistence = 'unavailable'; }
    finally { clearTimeout(timer); if (persistPromise === pending) persistPromise = null; if (!disposed) { renderState(); void readInspection(); } }
  }
  root.addEventListener('change', event => {
    const target = event.target as HTMLElement;
    if (target.matches('[data-lf-file]')) void chooseFile();
    if (target.matches('[data-lf-archive]')) {
      const chosen = (target as HTMLInputElement).files; archive = chosen?.length === 1 ? chosen[0] : null;
      if (archive && archive.size > FILE_LIMITS.maxArchiveBytes) { archive = null; setStatus('tooLarge', undefined, true); }
      renderState();
    }
  });
  q('[data-lf-name]').addEventListener('input', () => { renameDirty = true; });
  root.addEventListener('submit', event => {
    const form = (event.target as HTMLElement).closest<HTMLFormElement>('[data-lf-form]'); if (!form) return; event.preventDefault();
    const game = current(), displayedFiles = [...files];
    if (form.dataset.lfForm === 'create') void run(async () => { const game = await library.createGame({ profileId: LOCAL_LIBRARY_OWNER, title: q<HTMLInputElement>('[data-lf-new-name]').value }); selected = game.gameId; clearInputs(); q<HTMLInputElement>('[data-lf-new-name]').value = ''; return 'created'; });
    else if (game && form.dataset.lfForm === 'rename') void run(async () => { await library.renameGame(namespace(game), q<HTMLInputElement>('[data-lf-name]').value); renameDirty = false; return 'renamed'; });
    else if (game && form.dataset.lfForm === 'store') {
      const chosen = candidate, pathInput = q<HTMLInputElement>('[data-lf-path]').value, trusted = q<HTMLInputElement>('[data-lf-hash]').value.trim();
      void run(async () => {
        if (!chosen) { setStatus('chooseFirst', undefined, true); return null; }
        let path: string; try { path = normalizePath(pathInput); } catch { setStatus('invalidPath', undefined, true); return null; }
        if (trusted && (!/^[a-fA-F0-9]{64}$/.test(trusted) || trusted.toLowerCase() !== chosen.sha256)) { setStatus('hashMismatch', undefined, true); return null; }
        const previous = displayedFiles.find(file => file.path === path);
        const remaining = displayedFiles.filter(file => file.path !== path);
        if (remaining.length + 1 > FILE_LIMITS.maxFiles || remaining.reduce((total, file) => total + file.size, chosen.bytes.length) > FILE_LIMITS.maxGameBytes) { setStatus('gameLimit', undefined, true); return null; }
        if (previous && !await confirm('overwriteTitle', 'overwriteBody', `${game.title}\n${path}\n${t('fileRevision')}: ${previous.revision}`)) return 'cancelled';
        const mime = /^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/.test(chosen.file.type) ? chosen.file.type.toLowerCase() : 'application/octet-stream';
        await library.writeFile(namespace(game), { path, bytes: chosen.bytes, expectedSha256: chosen.sha256, mediaType: mime, expectedRevision: previous?.revision ?? null });
        clearInputs(); return 'stored';
      });
    } else if (game && form.dataset.lfForm === 'import') {
      const chosen = archive;
      void run(async () => {
        if (!chosen) { setStatus('archiveFirst', undefined, true); return null; }
        if (!await confirm('importTitle', 'importBody', `${game.title}\n${chosen.name} · ${chosen.size.toLocaleString(language)} ${t('bytes')}\n${t('revision')}: ${game.revision}`)) return 'cancelled';
        await library.importGame(namespace(game), chosen, { replace: true, expectedRevision: game.revision }); clearInputs(); return 'imported';
      });
    }
  });
  root.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button'); if (!button || !root.contains(button) || button.disabled) return;
    if (button.dataset.lfAction === 'close') { hide(); options.onClose?.(); return; }
    if (busy || selectionLoading || library.status !== 'ready') return;
    if (button.dataset.lfGameId) { selected = button.dataset.lfGameId; selectionLoading = true; files = []; clearInputs(); renderState(); void refresh(); return; }
    const game = current(), file = files.find(file => file.path === button.dataset.path);
    if (game && file && button.dataset.lfFileAction) {
      if (button.dataset.lfFileAction === 'download') void run(async () => { const result = await library.readFile(namespace(game), file.path); if (result.metadata.revision !== file.revision) failure('conflict', 'Displayed file changed before download.'); download(new Blob([result.bytes as BlobPart], { type: 'application/octet-stream' }), file.path.split('/').at(-1)!); return 'downloaded'; });
      else void run(async () => { if (!await confirm('removeTitle', 'removeBody', `${game.title}\n${file.path}\n${t('fileRevision')}: ${file.revision}`)) return 'cancelled'; deleted(await library.removeFile(namespace(game), file.path, file.revision)); return null; });
      return;
    }
    switch (button.dataset.lfAction) {
      case 'refresh': void run(async () => { await library.refresh(); return 'ready'; }); break;
      case 'persist': void persistenceRequest(); break;
      case 'recover': void run(async () => { const result = await library.recover(); setStatus('recovered', `${t('removed')}: ${result.removed}; ${t('active')}: ${result.active}; ${t('retained')}: ${result.retained}.`); return null; }); break;
      case 'export': if (game) void run(async () => { const blob = await library.exportGame(namespace(game)); const latest = (await library.listGames(LOCAL_LIBRARY_OWNER)).find(item => item.gameId === game.gameId); if (latest?.revision !== game.revision) failure('conflict', 'Displayed game changed during backup.'); download(blob, `wut-game-${game.gameId}.json`); return 'downloaded'; }); break;
      case 'delete-game': if (game) void run(async () => { if (!await confirm('deleteTitle', 'deleteBody', `${game.title}\n${game.fileCount} ${t('count')}\n${t('revision')}: ${game.revision}`)) return 'cancelled'; deleted(await library.deleteGame(namespace(game), game.revision)); selected = null; clearInputs(); return null; }); break;
    }
  });
  function setLanguage(next: LibraryLanguage) {
    if (root.lang === next) return;
    language = next; root.lang = next;
    root.querySelectorAll<HTMLElement>('[data-lf-copy]').forEach(element => { element.textContent = t(element.dataset.lfCopy as LibraryWord); });
    renderContents(true);
  }
  function hide() { answer(false); root.hidden = true; }
  const unsubscribe = library.subscribe(() => { renderState(); void refresh(); });
  const ready = library.ready.then(async () => { if (disposed) return; if (library.status === 'ready') { setStatus('ready'); await refresh(); } else renderState(); });
  setLanguage(language);
  return {
    element: root, ready, setLanguage,
    show() { if (!disposed) { if (!root.isConnected) lastHost.append(root); root.hidden = false; void refresh(); } },
    hide,
    detach() { hide(); root.remove(); },
    attach(nextHost = lastHost) { if (!disposed) { lastHost = nextHost; nextHost.append(root); root.hidden = false; void refresh(); } },
    dispose() { if (disposed) return; answer(false); disposed = true; fileToken++; refreshToken++; unsubscribe(); library.close(); root.remove(); },
  };
}
