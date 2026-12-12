/* Wut-owned Orbit sample. This worker loads one pinned arithmetic module only.
 * It is not a general executable loader, WASI implementation or Android emulator.
 */
const EXPECTED_SHA256 = 'aba2ac162bff4e37eb6ac38218e7bab97fe1661a2ff41081a85611a01a1d7209';
let exports = null;
let state = null;
let initialized = false;
const finite = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const validSave = value => value && value.schema === 1 && value.runtime === 'wut-orbit-v1'
  && finite(value.x, 0.06, 0.94) && finite(value.y, 0.06, 0.94)
  && finite(value.vx, -0.8, 0.8) && finite(value.vy, -0.8, 0.8)
  && Number.isSafeInteger(value.score) && value.score >= 0 && value.score <= 1_000_000
  && Number.isSafeInteger(value.misses) && value.misses >= 0 && value.misses <= 1_000_000
  && finite(value.elapsedSeconds, 0, 31_536_000);
const fresh = () => ({ schema: 1, runtime: 'wut-orbit-v1', x: 0.33, y: 0.47, vx: 0.19, vy: 0.13, score: 0, misses: 0, elapsedSeconds: 0 });
const snapshot = () => ({ ...state, wasmLinearMemoryBytes: exports.memory.buffer.byteLength });
async function start(save) {
  if (initialized) throw new Error('already-initialized');
  initialized = true;
  if (save !== undefined && !validSave(save)) throw new Error('invalid-or-future-save');
  const url = new URL('./orbit-core.wasm', self.location.href);
  const response = await fetch(url, { redirect: 'error', credentials: 'omit' });
  if (!response.ok || response.url !== url.href) throw new Error('owned-module-unavailable');
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== 143) throw new Error('owned-module-size-mismatch');
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x => x.toString(16).padStart(2, '0')).join('');
  if (digest !== EXPECTED_SHA256) throw new Error('owned-module-integrity-failed');
  const module = await WebAssembly.compile(bytes);
  if (WebAssembly.Module.imports(module).length !== 0) throw new Error('unexpected-module-imports');
  exports = new WebAssembly.Instance(module, {}).exports;
  if (!(exports.memory instanceof WebAssembly.Memory) || exports.memory.buffer.byteLength !== 65_536
    || ['advance', 'hits', 'increment'].some(name => typeof exports[name] !== 'function')) throw new Error('owned-module-interface-mismatch');
  state = save === undefined ? fresh() : { ...save };
  return { ...snapshot(), moduleSha256: digest, hostImports: 0 };
}
function step(seconds) {
  if (!finite(seconds, 0, 0.1)) throw new Error('invalid-time-step');
  for (const [axis, velocity] of [['x', 'vx'], ['y', 'vy']]) {
    const next = exports.advance(state[axis], state[velocity], seconds);
    if (next < 0.06) { state[axis] = 0.12 - next; state[velocity] = Math.abs(state[velocity]); }
    else if (next > 0.94) { state[axis] = 1.88 - next; state[velocity] = -Math.abs(state[velocity]); }
    else state[axis] = next;
  }
  state.elapsedSeconds = Math.min(31_536_000, exports.advance(state.elapsedSeconds, 1, seconds));
  return snapshot();
}
function point(x, y) {
  if (!finite(x, 0, 1) || !finite(y, 0, 1)) throw new Error('invalid-pointer-position');
  const hit = exports.hits(state.x, state.y, x, y, 0.06) === 1;
  const counter = hit ? 'score' : 'misses';
  state[counter] = Math.min(1_000_000, exports.increment(state[counter]));
  if (hit) { state.vx *= -1; state.vy *= -1; }
  return { ...snapshot(), hit };
}
// Serial promise chain makes init/step/input/save ordering explicit, without timers.
// The presenter chooses when to step. No hidden worker loop or game-network traffic.
let work = Promise.resolve();
self.onmessage = event => {
  const request = event.data;
  if (!request || !Number.isSafeInteger(request.id) || request.id < 1 || typeof request.type !== 'string') return;
  work = work.then(async () => {
    try {
      let result;
      if (request.type === 'init') result = await start(request.save);
      else if (!state || !exports) throw new Error('runtime-not-ready');
      else if (request.type === 'step') result = step(request.seconds);
      else if (request.type === 'pointer') result = point(request.x, request.y);
      else if (request.type === 'snapshot') result = snapshot();
      else if (request.type === 'reset') { state = fresh(); result = snapshot(); }
      else throw new Error('unknown-runtime-operation');
      self.postMessage({ id: request.id, ok: true, result });
    } catch (error) {
      self.postMessage({ id: request.id, ok: false, code: error instanceof Error ? error.message.slice(0, 160) : 'runtime-failed' });
    }
  });
};
