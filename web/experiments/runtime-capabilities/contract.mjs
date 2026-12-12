import { SIMD_PROGRAM } from './simd-manifest.mjs';

export const PROBES = Object.freeze(['simd', 'webgpu', 'shared-memory']);
export const DEADLINE_MS = 15000;
export const GPU_INPUTS = Object.freeze(Array.from({ length:16 }, (_, index) => index));
export const GPU_OUTPUTS = Object.freeze([7, 10, 13, 16, 19, 22, 25, 28, 31, 34, 37, 40, 43, 46, 49, 52]);
export const GPU_SHADER = `@group(0) @binding(0) var<storage, read_write> values: array<u32, 16>;
@compute @workgroup_size(4)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x < 16u) { values[id.x] = values[id.x] * 3u + 7u; }
}`;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const same = (a, b) => Array.isArray(a) && a.length === b.length && a.every((value, index) => value === b[index]);
export const expectedShared = challenge => [(challenge + 1) | 0, (challenge ^ 0x5a5a5a5a) | 0, challenge, 1];
export function observedContext() {
  return { secureContext:globalThis.isSecureContext === true, crossOriginIsolated:globalThis.crossOriginIsolated === true,
    workerApi:typeof Worker === 'function', sharedArrayBufferApi:typeof SharedArrayBuffer === 'function', atomicsApi:typeof Atomics === 'object' };
}
export function verifyExecution(kind, details, shared, challenge) {
  if (!details || typeof details !== 'object') throw new Error('invalid-owned-execution-receipt');
  if (kind === 'simd' && (details.moduleSha256 !== SIMD_PROGRAM.sha256 || details.moduleBytes !== SIMD_PROGRAM.bytes || details.importCount !== 0 || details.memoryExported !== false || !same(details.inputs, SIMD_PROGRAM.inputs) || !same(details.outputs, SIMD_PROGRAM.outputs))) throw new Error('simd-result-mismatch');
  if (kind === 'webgpu' && (details.adapterAcquired !== true || details.deviceAcquired !== true || details.validationError !== false || details.deviceLostBeforeCleanup !== false || !same(details.inputs, GPU_INPUTS) || !same(details.outputs, GPU_OUTPUTS) || details.bufferBytes !== 64 || details.dispatchWorkgroups !== 4 || details.destroyedBuffers !== 2 || details.deviceDestroyCalled !== true || (details.isFallbackAdapter !== null && typeof details.isFallbackAdapter !== 'boolean'))) throw new Error('webgpu-result-mismatch');
  if (kind === 'shared-memory') {
    const actual = Array.from(new Int32Array(shared)), expected = expectedShared(challenge);
    if (details.crossOriginIsolated !== true || details.sharedBytes !== 16 || !same(details.observed, expected) || !same(actual, expected)) throw new Error('shared-memory-result-mismatch');
  }
}
