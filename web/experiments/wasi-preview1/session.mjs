/** One bounded command per dedicated Worker. Does not affect game Workers. */
export function runOwnedProgram(program = 'hello', { timeoutMs = 15000 } = {}) {
  if (program !== 'hello') throw new Error('unsupported-program');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 15000) throw new Error('invalid-command-timeout');
  const id = crypto.randomUUID(), worker = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module', name: 'wut-owned-wasi-' + id });
  let done = false, timer, finish;
  const promise = new Promise(resolve => {
    finish = value => { if (done) return; done = true; clearTimeout(timer); worker.terminate(); resolve({ id, ...value }); };
    timer = setTimeout(() => finish({ status: 'failed', error: 'command-deadline-exceeded' }), timeoutMs);
    worker.onerror = event => { event.preventDefault(); finish({ status: 'failed', error: 'command-worker-error' }); };
    worker.onmessageerror = () => finish({ status: 'failed', error: 'invalid-worker-message' });
    worker.onmessage = ({ data }) => {
      if (data?.id !== id) { finish({ status: 'failed', error: 'unexpected-instance-message' }); return; }
      if (data.status === 'failed' && typeof data.error === 'string') { finish({ status: 'failed', error: data.error.slice(0, 160) }); return; }
      if (data.status !== 'completed' || data.program !== 'hello' || typeof data.stdout !== 'string' || typeof data.stderr !== 'string' ||
          data.stdout.length + data.stderr.length > 4096 || !Number.isInteger(data.exitCode) || data.exitCode < 0 || data.exitCode > 4294967295 ||
          data.linearMemoryBytes !== 65536 || !Number.isFinite(data.elapsedMs) || data.elapsedMs < 0 ||
          typeof data.workerId !== 'string' || typeof data.moduleSha256 !== 'string' || data.filesystem !== false || data.network !== false) {
        finish({ status: 'failed', error: 'invalid-worker-result' }); return;
      }
      finish(data);
    };
    worker.postMessage({ id, program });
  });
  return Object.freeze({ id, promise, cancel() { finish({ status: 'cancelled' }); } });
}
