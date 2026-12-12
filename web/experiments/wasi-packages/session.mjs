// Adapted from the reviewed owned console session: one bounded command per Worker.
import { trustedVersion, LIMITS, CAPABILITIES } from './validation.mjs';
import { PACKAGE_ID } from './catalog.mjs';
export function runInstalled(snapshot, { timeoutMs = LIMITS.commandMs } = {}) {
  const expected = trustedVersion(snapshot?.version);
  if (!expected || snapshot.id !== PACKAGE_ID || snapshot.packageSha256 !== expected.packageSha256 || !(snapshot.rawBytes instanceof Uint8Array) ||
      !(snapshot.rawBytes.buffer instanceof ArrayBuffer) || snapshot.rawBytes.byteLength !== expected.packageBytes) throw new Error('invalid-installed-package');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > LIMITS.commandMs) throw new Error('invalid-command-timeout');
  const id = crypto.randomUUID(), bytes = new Uint8Array(snapshot.rawBytes);
  const worker = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module', name: 'wut-installed-owned-command-' + id });
  let finished = false, timer, finish;
  const promise = new Promise(resolve => {
    finish = value => { if (finished) return; finished = true; clearTimeout(timer); worker.terminate(); resolve({ id, ...value }); };
    timer = setTimeout(() => finish({ status: 'failed', error: 'command-deadline-exceeded' }), timeoutMs);
    worker.onerror = event => { event.preventDefault(); finish({ status: 'failed', error: 'command-worker-error' }); };
    worker.onmessageerror = () => finish({ status: 'failed', error: 'invalid-worker-message' });
    worker.onmessage = ({ data }) => {
      if (data?.id !== id) { finish({ status: 'failed', error: 'unexpected-command-message' }); return; }
      if (data.status === 'failed' && typeof data.error === 'string') { finish({ status: 'failed', error: data.error.slice(0, 160) }); return; }
      if (data.status !== 'completed' || data.packageId !== PACKAGE_ID || data.version !== expected.version || data.packageSha256 !== expected.packageSha256 || data.moduleSha256 !== expected.moduleSha256 ||
          typeof data.stdout !== 'string' || typeof data.stderr !== 'string' || new TextEncoder().encode(data.stdout + data.stderr).length > LIMITS.outputBytes ||
          !Number.isInteger(data.exitCode) || data.exitCode < 0 || data.exitCode > 4294967295 || !Number.isSafeInteger(data.outputBytes) || data.outputBytes < 0 || data.outputBytes > LIMITS.outputBytes ||
          data.linearMemoryBytes !== 65536 || !Number.isFinite(data.elapsedMs) || data.elapsedMs < 0 || typeof data.workerId !== 'string' ||
          JSON.stringify(data.granted) !== JSON.stringify(CAPABILITIES) || data.filesystem !== false || data.network !== false) {
        finish({ status: 'failed', error: 'invalid-worker-result' }); return;
      }
      finish(data);
    };
    worker.postMessage({ id, packageBytes: bytes }, [bytes.buffer]);
  });
  return Object.freeze({ id, promise, cancel() { finish({ status: 'cancelled' }); } });
}
