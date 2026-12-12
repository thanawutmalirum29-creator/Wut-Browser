import { FILE_LIMITS, OPFS_DIRECTORY } from './types';
import { HASH, UUID, sha256 } from './codec';

type SyncHandle = { write(data: Uint8Array, options: { at: number }): number; truncate(size: number): void; flush(): void; close(): void };
type SyncFile = FileSystemFileHandle & { createSyncAccessHandle?: () => Promise<SyncHandle> };
type Request = { id: number; op: 'probe' | 'write' | 'read' | 'remove'; library?: string; generation?: string; blob?: string; bytes?: ArrayBuffer; size?: number; sha256?: string };
const worker = globalThis as unknown as { onmessage: ((event: MessageEvent<Request>) => void) | null; postMessage(message: unknown, transfer?: Transferable[]): void };
let root: FileSystemDirectoryHandle | null = null;
let method: 'sync-access-handle' | 'writable-stream' | null = null;
async function probe() {
  if (!navigator.storage?.getDirectory) throw new Error('OPFS is unavailable in this worker.');
  root = await navigator.storage.getDirectory();
  const prototype = globalThis.FileSystemFileHandle?.prototype as SyncFile | undefined;
  method = typeof prototype?.createSyncAccessHandle === 'function' ? 'sync-access-handle'
    : typeof prototype?.createWritable === 'function' ? 'writable-stream' : null;
  if (!method) throw new Error('This worker cannot write OPFS files.');
  return { method, worker: true };
}
async function directory(request: Request, create: boolean) {
  if (!root || !method) await probe();
  for (const value of [request.library, request.generation, request.blob]) if (typeof value !== 'string' || !UUID.test(value)) throw new Error('Invalid owned OPFS identifier.');
  let dir = await root!.getDirectoryHandle(OPFS_DIRECTORY, { create });
  dir = await dir.getDirectoryHandle(request.library!, { create });
  return dir.getDirectoryHandle(request.generation!, { create });
}
async function verified(file: FileSystemFileHandle, size: number, expected: string) {
  const saved = await file.getFile();
  if (saved.size !== size || saved.size > FILE_LIMITS.maxFileBytes) throw new Error('OPFS byte count differs from committed metadata.');
  const bytes = new Uint8Array(await saved.arrayBuffer());
  if (await sha256(bytes) !== expected) throw new Error('OPFS content digest differs from committed metadata.');
  return bytes;
}
async function execute(request: Request): Promise<unknown> {
  if (request.op === 'probe') return probe();
  if (request.op === 'remove') {
    try { const dir = await directory(request, false); await dir.removeEntry(request.blob!); }
    catch (error) { if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error; }
    return { removed: true };
  }
  if (!Number.isSafeInteger(request.size) || request.size! < 0 || request.size! > FILE_LIMITS.maxFileBytes || !HASH.test(request.sha256 ?? '')) throw new Error('Invalid byte descriptor.');
  if (request.op === 'read') return (await verified(await (await directory(request, false)).getFileHandle(request.blob!), request.size!, request.sha256!)).buffer;
  if (request.op !== 'write' || !(request.bytes instanceof ArrayBuffer) || request.bytes.byteLength !== request.size) throw new Error('Invalid worker operation.');
  const bytes = new Uint8Array(request.bytes);
  if (await sha256(bytes) !== request.sha256) throw new Error('Supplied bytes do not match their authorized digest.');
  const dir = await directory(request, true);
  try { await dir.getFileHandle(request.blob!); throw new Error('An immutable owned blob already exists.'); }
  catch (error) { if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error; }
  const file = await dir.getFileHandle(request.blob!, { create: true }) as SyncFile;
  if (method === 'sync-access-handle') {
    const handle = await file.createSyncAccessHandle!();
    try {
      let offset = 0;
      while (offset < bytes.length) { const count = handle.write(bytes.subarray(offset), { at: offset }); if (count <= 0) throw new Error('OPFS write made no progress.'); offset += count; }
      handle.truncate(bytes.length); handle.flush();
    } finally { handle.close(); }
  } else {
    const stream = await file.createWritable();
    try { await stream.write(bytes); await stream.close(); }
    catch (error) { try { await stream.abort(); } catch { /* Original failure is authoritative. */ } throw error; }
  }
  await verified(file, request.size!, request.sha256!);
  return { written: true, size: bytes.length, sha256: request.sha256, method };
}
worker.onmessage = event => {
  const request = event.data;
  void execute(request).then(value => worker.postMessage({ id: request.id, ok: true, value }, value instanceof ArrayBuffer ? [value] : []),
    error => worker.postMessage({ id: request.id, ok: false, error: { name: error instanceof Error ? error.name : 'Error', message: error instanceof Error ? error.message : 'OPFS operation failed.' } }));
};
