export interface CapabilitySnapshot {
  schema: 1;
  secureContext: boolean;
  crossOriginIsolated: boolean;
  apiExposed: Record<string, boolean>;
  wasmSimd: 'not_probed';
  wasiRuntime: 'not_bundled';
  scope: string;
}
export interface CapabilityCheck { status: 'passed' | 'unavailable' | 'blocked_or_failed'; evidence: string; errorName?: string }

/** Presence only. Do not treat this snapshot as a graphics, game, permission or device test. */
export function readCapabilitySnapshot(): CapabilitySnapshot {
  return {
    schema: 1, secureContext: window.isSecureContext, crossOriginIsolated: window.crossOriginIsolated,
    apiExposed: {
      serviceWorker: 'serviceWorker' in navigator, indexedDB: 'indexedDB' in window,
      storageEstimate: typeof navigator.storage?.estimate === 'function',
      storagePersisted: typeof navigator.storage?.persisted === 'function',
      storagePersist: typeof navigator.storage?.persist === 'function',
      opfsDirectory: typeof navigator.storage?.getDirectory === 'function',
      webAssembly: typeof WebAssembly !== 'undefined', worker: typeof Worker !== 'undefined',
      webGPU: 'gpu' in navigator, webGL: typeof WebGLRenderingContext !== 'undefined',
      webGL2: typeof WebGL2RenderingContext !== 'undefined', sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
      webAudio: typeof AudioContext !== 'undefined' || 'webkitAudioContext' in window,
      gamepad: typeof navigator.getGamepads === 'function', pointerEvents: typeof PointerEvent !== 'undefined',
      touchCapability: navigator.maxTouchPoints > 0, visualViewport: typeof window.visualViewport !== 'undefined' && window.visualViewport !== null,
      fullscreen: document.fullscreenEnabled === true,
    },
    wasmSimd: 'not_probed', wasiRuntime: 'not_bundled',
    scope: 'API exposure only; not a successful workload, physical input, graphics benchmark, permission or physical Safari/iOS installation result',
  };
}

function failed(problem: unknown, evidence: string): CapabilityCheck {
  // Export only a generic built-in error name, never exception text, paths or account data.
  const name = problem instanceof Error && /^[A-Za-z]+Error$/.test(problem.name) ? problem.name : 'OperationError';
  return { status: 'blocked_or_failed', evidence, errorName: name };
}
function graphics(kind: 'webgl' | 'webgl2'): CapabilityCheck {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
  try {
    const context = kind === 'webgl2' ? canvas.getContext('webgl2') : canvas.getContext('webgl');
    if (!context) return { status: 'unavailable', evidence: 'The browser did not provide an owned 1×1 canvas context' };
    context.getExtension('WEBGL_lose_context')?.loseContext();
    return { status: 'passed', evidence: 'Owned 1×1 context created and released; no renderer identity, game or performance measurement' };
  } catch (problem) { return failed(problem, 'Owned canvas context request was blocked or failed'); }
}
async function workerEcho(): Promise<CapabilityCheck> {
  if (typeof Worker === 'undefined') return { status: 'unavailable', evidence: 'Worker API is not exposed' };
  let worker: Worker | undefined;
  try {
    worker = new Worker(new URL('./capability-worker.ts', import.meta.url), { type: 'module' });
    const challenge = crypto.randomUUID();
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new DOMException('Owned worker deadline', 'TimeoutError')), 3_000);
      worker!.onmessage = event => {
        clearTimeout(timer);
        if (event.data?.type === 'wut-owned-capability-echo' && event.data.challenge === challenge) resolve();
        else reject(new Error('Unexpected owned worker response'));
      };
      worker!.onerror = () => { clearTimeout(timer); reject(new Error('Owned worker failed')); };
      worker!.postMessage({ type: 'wut-owned-capability-ping', challenge });
    });
    return { status: 'passed', evidence: 'A bundled same-origin Worker returned the fresh owned challenge and was terminated' };
  } catch (problem) { return failed(problem, 'Owned Worker could not complete its bounded echo'); }
  finally { worker?.terminate(); }
}

/** Call only after an explicit owner action. No external programs, sites or device prompts. */
export async function runOwnedCapabilityChecks(): Promise<{ snapshot: CapabilitySnapshot; checks: Record<string, CapabilityCheck> }> {
  const snapshot = readCapabilitySnapshot();
  let wasm: CapabilityCheck;
  if (!snapshot.apiExposed.webAssembly) wasm = { status: 'unavailable', evidence: 'WebAssembly API is not exposed' };
  else {
    try {
      await WebAssembly.instantiate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
      wasm = { status: 'passed', evidence: 'An owned empty WASM module instantiated; no game, SIMD or WASI workload tested' };
    } catch (problem) { wasm = failed(problem, 'API exists but the owned module was blocked or failed; the page CSP may prohibit WASM compilation'); }
  }
  return { snapshot, checks: { wasm, worker: await workerEcho(), webgl: graphics('webgl'), webgl2: graphics('webgl2') } };
}
