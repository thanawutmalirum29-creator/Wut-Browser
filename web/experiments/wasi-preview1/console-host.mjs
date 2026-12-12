/** A bounded Preview 1 console adapter, not a complete WASI implementation. */
export const ERRNO = Object.freeze({ SUCCESS: 0, BADF: 8, FAULT: 21, INVAL: 28, NOSPC: 51 });
export class ProgramExit extends Error {
  constructor(code) { super('owned-program-exit'); this.code = code >>> 0; }
}

export function createConsoleHost({ maxOutputBytes = 4096, maxIovecs = 16 } = {}) {
  if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 1 || maxOutputBytes > 65536 ||
      !Number.isSafeInteger(maxIovecs) || maxIovecs < 1 || maxIovecs > 128) throw new TypeError('invalid-console-limits');
  let memory, byteCount = 0;
  const chunks = [];
  const asU32 = value => Number.isInteger(value) && value >= -2147483648 && value <= 4294967295 ? value >>> 0 : null;
  const inside = (offset, length, size) => offset !== null && length !== null && offset <= size && length <= size - offset;
  function fd_write(fd, iovsPtr, iovsLength, writtenPtr) {
    if (fd !== 1 && fd !== 2) return ERRNO.BADF;
    if (!memory) return ERRNO.FAULT;
    const buffer = memory.buffer, view = new DataView(buffer), size = buffer.byteLength;
    const table = asU32(iovsPtr), count = asU32(iovsLength), written = asU32(writtenPtr);
    if (count === null || count > maxIovecs) return ERRNO.INVAL;
    if (!inside(table, count * 8, size) || !inside(written, 4, size)) return ERRNO.FAULT;
    let total = 0;
    const ranges = [];
    // Validate every span and capacity before reading output or mutating guest memory.
    for (let i = 0; i < count; i++) {
      const pointer = view.getUint32(table + i * 8, true), length = view.getUint32(table + i * 8 + 4, true);
      if (!inside(pointer, length, size)) return ERRNO.FAULT;
      if (length > maxOutputBytes - byteCount - total) return ERRNO.NOSPC;
      total += length; ranges.push([pointer, length]);
    }
    const bytes = new Uint8Array(total); let cursor = 0;
    for (const [pointer, length] of ranges) { bytes.set(new Uint8Array(buffer, pointer, length), cursor); cursor += length; }
    view.setUint32(written, total, true);
    if (bytes.byteLength) chunks.push({ fd, bytes });
    byteCount += total;
    return ERRNO.SUCCESS;
  }
  return Object.freeze({
    imports: Object.freeze({ wasi_snapshot_preview1: Object.freeze({
      fd_write,
      proc_exit(code) { throw new ProgramExit(code); },
    }) }),
    bind(value) {
      if (memory) throw new Error('console-memory-already-bound');
      if (!(value instanceof WebAssembly.Memory) || !(value.buffer instanceof ArrayBuffer)) throw new TypeError('unshared-wasm-memory-required');
      memory = value;
    },
    output() {
      const read = fd => {
        const parts = chunks.filter(chunk => chunk.fd === fd), bytes = new Uint8Array(parts.reduce((sum, chunk) => sum + chunk.bytes.length, 0));
        let cursor = 0; for (const chunk of parts) { bytes.set(chunk.bytes, cursor); cursor += chunk.bytes.length; }
        return new TextDecoder().decode(bytes);
      };
      return { stdout: read(1), stderr: read(2), outputBytes: byteCount };
    },
  });
}
