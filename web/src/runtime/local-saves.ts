import { createLocalLibrary, sha256, type LocalLibrary, type Namespace } from '../storage';
import { isOrbitSave, type OrbitSave } from './session';

const PROFILE = 'local-owner';
const SAVE_PATH = 'saves/orbit-v1.json';
const SAVE_LIMIT = 16_384;

export interface LocalSaveTarget { namespace: Namespace; revision: string | null }
export interface SavedOrbit { namespace: Namespace; title: string; revision: string; updatedAt: number }

/** Explicit saves of the bundled game only; file contents are never executed. */
export class OwnedLocalSaves {
  #library: LocalLibrary | null = null;
  #closed = false;
  async #ready(): Promise<LocalLibrary> {
    if (this.#closed) throw new Error('local-saves-closed');
    this.#library ??= createLocalLibrary();
    await this.#library.ready;
    if (this.#library.status !== 'ready') throw new Error(this.#library.error?.code ?? 'local-files-unavailable');
    return this.#library;
  }
  async create(title: string): Promise<LocalSaveTarget> {
    const library = await this.#ready();
    const game = await library.createGame({ profileId: PROFILE, title });
    return { namespace: { profileId: game.profileId, gameId: game.gameId }, revision: null };
  }
  async save(target: LocalSaveTarget, value: OrbitSave): Promise<LocalSaveTarget> {
    if (!isOrbitSave(value)) throw new Error('invalid-or-future-save');
    const bytes = new TextEncoder().encode(JSON.stringify(value) + '\n');
    if (bytes.length > SAVE_LIMIT) throw new Error('owned-save-size-limit');
    const library = await this.#ready();
    const file = await library.writeFile(target.namespace, { path: SAVE_PATH, bytes,
      mediaType: 'application/json', expectedSha256: await sha256(bytes), expectedRevision: target.revision });
    return { namespace: { ...target.namespace }, revision: file.revision };
  }
  async list(): Promise<SavedOrbit[]> {
    const library = await this.#ready();
    const games = await library.listGames(PROFILE), entries: SavedOrbit[] = [];
    for (const game of games) {
      const namespace = { profileId: game.profileId, gameId: game.gameId };
      try {
        const file = (await library.listFiles(namespace)).find(file => file.path === SAVE_PATH);
        if (file && file.size <= SAVE_LIMIT && file.mediaType === 'application/json')
          entries.push({ namespace, title: game.title, revision: file.revision, updatedAt: file.updatedAt });
      } catch (error) {
        // An ordinary concurrent deletion should not turn into an empty-library claim.
        if (error && typeof error === 'object' && 'code' in error && error.code === 'not-found') continue;
        throw error;
      }
    }
    return entries.sort((a, b) => b.updatedAt - a.updatedAt);
  }
  async read(entry: SavedOrbit): Promise<OrbitSave> {
    const library = await this.#ready();
    const { bytes, metadata } = await library.readFile(entry.namespace, SAVE_PATH);
    if (metadata.revision !== entry.revision) throw new Error('saved-game-changed-refresh-list');
    if (bytes.length > SAVE_LIMIT) throw new Error('owned-save-size-limit');
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!isOrbitSave(value)) throw new Error('invalid-or-future-save');
    // Fresh bounded numeric values only; no paths, URLs, scripts or host imports.
    return { schema: 1, runtime: 'wut-orbit-v1', x: value.x, y: value.y, vx: value.vx, vy: value.vy,
      score: value.score, misses: value.misses, elapsedSeconds: value.elapsedSeconds };
  }
  close(): void { this.#closed = true; this.#library?.close(); this.#library = null; }
}
