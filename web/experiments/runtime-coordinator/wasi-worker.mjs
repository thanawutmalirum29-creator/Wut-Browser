import { createConsoleHost, ProgramExit } from '../wasi-preview1/console-host.mjs';
import { validatePackage, CAPABILITIES } from '../wasi-packages/validation.mjs';
let phase = 'new', instance, host, checked, commandId, workerId;
self.onmessage = async ({ data }) => {
  try {
    if (phase === 'new' && data?.type === 'prepare') {
      phase = 'preparing'; commandId = data.id;
      if (typeof commandId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(commandId)) throw new Error('invalid-command-id');
      checked = await validatePackage(data.packageBytes); host = createConsoleHost(); instance = await WebAssembly.instantiate(checked.compiled, host.imports); host.bind(instance.exports.memory);
      if (instance.exports.memory.buffer.byteLength !== 65536) throw new Error('unexpected-module-memory');
      workerId = crypto.randomUUID(); phase = 'prepared';
      self.postMessage({ type: 'prepared', id: commandId, workerId, packageId: checked.id, version: checked.version, packageSha256: checked.packageSha256, moduleSha256: checked.moduleSha256, linearMemoryBytes: 65536, granted: CAPABILITIES });
    } else if (phase === 'prepared' && data?.type === 'start' && data.id === commandId) {
      phase = 'running'; self.postMessage({ type: 'started', id: commandId, workerId, version: checked.version });
      const start = performance.now(); let exitCode = 0;
      try { instance.exports._start(); } catch (error) { if (error instanceof ProgramExit) exitCode = error.code; else throw error; }
      phase = 'completed'; self.postMessage({ type: 'result', id: commandId, status: 'completed', workerId, packageId: checked.id, version: checked.version,
        packageSha256: checked.packageSha256, moduleSha256: checked.moduleSha256, ...host.output(), exitCode, elapsedMs: performance.now() - start,
        linearMemoryBytes: 65536, granted: CAPABILITIES, filesystem: false, network: false });
    } else throw new Error('invalid-worker-phase');
  } catch (error) { phase = 'failed'; self.postMessage({ type: 'result', id: commandId ?? data?.id, status: 'failed', error: String(error?.message ?? 'owned-worker-failed').slice(0, 160) }); }
};
