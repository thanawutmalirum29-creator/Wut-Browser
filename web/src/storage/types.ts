/** Owned local files only. These identifiers are not browser cookie profiles. */
export interface Namespace { profileId: string; gameId: string }
export type Backend = 'opfs' | 'indexeddb';
export type LibraryStatus = 'loading' | 'ready' | 'blocked' | 'closed';
export interface LibraryIssue { code: string; message: string; preserved: true }
export interface GameSummary extends Namespace {
  title: string; generation: string; revision: string; createdAt: number; updatedAt: number;
  fileCount: number; bytes: number;
}
export interface FileMetadata {
  path: string; mediaType: string; size: number; sha256: string; revision: string; updatedAt: number;
}
export interface WriteFileInput {
  path: string; bytes: Uint8Array | ArrayBuffer; expectedSha256: string; mediaType?: string;
  /** Supply null for create-only, or a previously read revision for an explicit overwrite. */
  expectedRevision?: string | null;
}
export interface StorageInspection {
  backend: Backend; backendReason: string; workerFileMethod: string | null;
  usage: number | null; quota: number | null; persisted: boolean | null;
  estimateScope: 'entire-origin'; persistenceGuarantee: false;
  stagedWrites: number; garbageBlobs: number; webLocksAvailable: boolean;
  limits: typeof FILE_LIMITS;
}
export interface CleanupResult { removed: number; active: number; retained: number }
export interface DeleteResult { committed: true; removedFiles: number; cleanupPending: number }
export interface ImportOptions { replace?: boolean; expectedRevision?: string }
export interface LibraryOptions {
  /** A separate owned library, useful for an explicitly separate account or disposable tests. */
  databaseName?: string;
  /** Honored only when creating an empty library; existing backend identity is never changed. */
  backend?: 'auto' | 'indexeddb';
}
export interface LocalLibrary {
  readonly ready: Promise<void>; readonly status: LibraryStatus; readonly error: LibraryIssue | null;
  subscribe(listener: () => void): () => void; refresh(): Promise<void>;
  listGames(profileId?: string): Promise<GameSummary[]>;
  createGame(input: { profileId: string; gameId?: string; title: string }): Promise<GameSummary>;
  renameGame(namespace: Namespace, title: string): Promise<GameSummary>;
  listFiles(namespace: Namespace): Promise<FileMetadata[]>;
  writeFile(namespace: Namespace, input: WriteFileInput): Promise<FileMetadata>;
  readFile(namespace: Namespace, path: string): Promise<{ metadata: FileMetadata; bytes: Uint8Array }>;
  removeFile(namespace: Namespace, path: string, expectedRevision?: string): Promise<DeleteResult>;
  deleteGame(namespace: Namespace, expectedRevision?: string): Promise<DeleteResult>;
  exportGame(namespace: Namespace): Promise<Blob>;
  importGame(namespace: Namespace, archive: Blob | Uint8Array | ArrayBuffer, options?: ImportOptions): Promise<GameSummary>;
  inspectStorage(): Promise<StorageInspection>; requestPersistence(): Promise<boolean | null>;
  recover(): Promise<CleanupResult>; close(): void;
}

/** Explicit memory-safety limits for this in-memory archive format, not quota promises. */
export const FILE_LIMITS = Object.freeze({
  maxFileBytes: 32 * 1024 * 1024,
  maxGameBytes: 128 * 1024 * 1024,
  maxArchiveBytes: 180 * 1024 * 1024,
  maxFiles: 1024,
  maxPathBytes: 1024,
});
export const LOCAL_FILES_DATABASE = 'wut-web-local-files';
export const OPFS_DIRECTORY = 'wut-local-files-v1';

export class LocalFilesError extends Error {
  readonly preserved = true;
  constructor(readonly code: string, message: string) { super(message); this.name = 'LocalFilesError'; }
}
