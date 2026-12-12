import { createConsoleHost, ProgramExit } from './console-host.mjs';
import { OWNED_PROGRAM } from './program-manifest.mjs';
let started = false;
const digest = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
self.onmessage = async ({ data }) => {
  if (started) return;
  started = true;
  const id = typeof data?.id === 'string' && /^[0-9a-f-]{36}$/.test(data.id) ? data.id : null;
  if (!id || data?.program !== OWNED_PROGRAM.id) { self.postMessage({ id, status: 'failed', error: 'unsupported-program' }); self.close(); return; }
  try {
    const response = await fetch(new URL('./hello.wasm', import.meta.url), { credentials: 'omit', redirect: 'error' });
    if (!response.ok) throw new Error('owned-program-fetch-failed');
    if (!response.body) throw new Error('owned-program-body-unavailable');
    const reader = response.body.getReader(), bounded = new Uint8Array(OWNED_PROGRAM.bytes);
    let count = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        if (value.length > bounded.length - count) { await reader.cancel(); throw new Error('owned-program-size-exceeded'); }
        bounded.set(value, count); count += value.length;
      }
    } finally { reader.releaseLock(); }
    const bytes = bounded.subarray(0, count);
    if (bytes.byteLength !== OWNED_PROGRAM.bytes || await digest(bytes) !== OWNED_PROGRAM.sha256) throw new Error('owned-program-integrity-failed');
    const module = await WebAssembly.compile(bytes);
    const expected = ['fd_write', 'proc_exit'];
    const imports = WebAssembly.Module.imports(module);
    if (imports.length !== expected.length || !imports.every((item, index) => item.kind === 'function' && item.module === 'wasi_snapshot_preview1' && item.name === expected[index])) throw new Error('unexpected-host-capability');
    const host = createConsoleHost(), instance = await WebAssembly.instantiate(module, host.imports);
    host.bind(instance.exports.memory);
    const startedAt = performance.now(); let exitCode = 0;
    try { instance.exports._start(); }
    catch (error) { if (error instanceof ProgramExit) exitCode = error.code; else throw error; }
    self.postMessage({ id, status: 'completed', program: OWNED_PROGRAM.id, moduleSha256: OWNED_PROGRAM.sha256,
      exitCode, ...host.output(), linearMemoryBytes: instance.exports.memory.buffer.byteLength,
      elapsedMs: performance.now() - startedAt, workerId: crypto.randomUUID(),
      granted: ['stdout', 'stderr', 'exit'], filesystem: false, network: false });
  } catch (error) { self.postMessage({ id, status: 'failed', error: error instanceof Error ? error.message : 'owned-program-failed' }); }
  finally { self.close(); }
};
