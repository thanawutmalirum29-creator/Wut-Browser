import { createConsoleHost, ProgramExit } from '../wasi-preview1/console-host.mjs';
import { validatePackage, CAPABILITIES } from './validation.mjs';
let started = false;
self.onmessage = async ({ data }) => {
  if (started) return; started = true;
  const id = typeof data?.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(data.id) ? data.id : null;
  try {
    if (!id) throw new Error('invalid-command-id');
    // The program arrives from the installed IDB snapshot. Never fetch a
    // replacement module or accept a program URL from the caller.
    const checked = await validatePackage(data.packageBytes);
    const host = createConsoleHost(), instance = await WebAssembly.instantiate(checked.compiled, host.imports);
    host.bind(instance.exports.memory);
    if (instance.exports.memory.buffer.byteLength !== 65536) throw new Error('unexpected-module-memory');
    const start = performance.now(); let exitCode = 0;
    try { instance.exports._start(); } catch (error) { if (error instanceof ProgramExit) exitCode = error.code; else throw error; }
    self.postMessage({ id, status: 'completed', packageId: checked.id, version: checked.version, packageSha256: checked.packageSha256,
      moduleSha256: checked.moduleSha256, ...host.output(), exitCode, elapsedMs: performance.now() - start,
      linearMemoryBytes: instance.exports.memory.buffer.byteLength, workerId: crypto.randomUUID(), granted: CAPABILITIES,
      filesystem: false, network: false });
  } catch (error) { self.postMessage({ id, status: 'failed', error: error instanceof Error ? error.message.slice(0, 160) : 'owned-command-failed' }); }
  finally { self.close(); }
};
