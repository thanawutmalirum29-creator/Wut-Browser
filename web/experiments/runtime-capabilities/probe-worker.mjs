import { SIMD_PROGRAM } from './simd-manifest.mjs';
import { PROBES, UUID, GPU_INPUTS, GPU_OUTPUTS, GPU_SHADER, expectedShared } from './contract.mjs';

// This Worker accepts one allowlisted probe only. It is never a general guest runner.
const workerId = crypto.randomUUID(); let used = false;
const failed = (reason, details = null) => ({ status:'failed', supported:null, executionVerified:false, reason, details });
async function simd(supported) {
  if (typeof WebAssembly !== 'object' || typeof WebAssembly.validate !== 'function') return { status:'unavailable', supported:false, executionVerified:false, reason:'webassembly-api-unavailable', details:null };
  const response = await fetch(new URL('./simd.wasm', import.meta.url), { cache:'no-store', credentials:'omit', redirect:'error' });
  if (!response.ok) return failed('owned-simd-fetch-failed');
  const reader = response.body?.getReader(); if (!reader) return failed('owned-simd-stream-unavailable');
  const chunks = []; let length = 0;
  try { while (true) { const next = await reader.read(); if (next.done) break; length += next.value.byteLength; if (length > SIMD_PROGRAM.bytes) { await reader.cancel(); return failed('owned-simd-byte-bound'); } chunks.push(next.value); } } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length); let offset = 0; for (const part of chunks) { bytes.set(part, offset); offset += part.length; }
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
  if (length !== SIMD_PROGRAM.bytes || hash !== SIMD_PROGRAM.sha256) return failed('owned-simd-integrity-mismatch');
  if (!WebAssembly.validate(bytes)) return { status:'unavailable', supported:false, executionVerified:false, reason:'owned-simd-validation-unavailable', details:{ moduleSha256:hash, moduleBytes:length } };
  supported('owned-simd-validation-accepted');
  const module = await WebAssembly.compile(bytes), instance = await WebAssembly.instantiate(module);
  const outputs = SIMD_PROGRAM.inputs.map(value => instance.exports.plusThree(value));
  if (outputs.some((value, index) => value !== SIMD_PROGRAM.outputs[index])) return failed('simd-output-mismatch');
  return { status:'execution-verified', supported:true, executionVerified:true, reason:null, details:{ moduleSha256:hash, moduleBytes:length,
    importCount:WebAssembly.Module.imports(module).length, memoryExported:'memory' in instance.exports, inputs:[...SIMD_PROGRAM.inputs], outputs } };
}
async function webgpu(supported) {
  const details = { apiPresent:typeof navigator.gpu?.requestAdapter === 'function', adapterAcquired:false, deviceAcquired:false,
    isFallbackAdapter:null, inputs:null, outputs:null, bufferBytes:64, dispatchWorkgroups:4, destroyedBuffers:0, deviceDestroyCalled:false, validationError:false, deviceLostBeforeCleanup:false };
  if (!details.apiPresent) return { status:'unavailable', supported:false, executionVerified:false, reason:'webgpu-worker-api-unavailable', details };
  supported('webgpu-api-present');
  let device, storage, readback, scope = false, cleanup = false, errorName = null, operationFailed = false;
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return { status:'null-adapter', supported:true, executionVerified:false, reason:'webgpu-adapter-not-granted', details };
    details.adapterAcquired = true;
    // Do not read or export vendor, architecture, device, description or other identifying strings.
    if (typeof adapter.info?.isFallbackAdapter === 'boolean') details.isFallbackAdapter = adapter.info.isFallbackAdapter;
    device = await adapter.requestDevice(); details.deviceAcquired = true;
    void device.lost.then(() => { if (!cleanup) details.deviceLostBeforeCleanup = true; }, () => { if (!cleanup) details.deviceLostBeforeCleanup = true; });
    device.addEventListener('uncapturederror', event => { details.validationError = true; event.preventDefault(); });
    device.pushErrorScope('validation'); scope = true;
    const shader = device.createShaderModule({ code:GPU_SHADER });
    const pipeline = await device.createComputePipelineAsync({ layout:'auto', compute:{ module:shader, entryPoint:'main' } });
    storage = device.createBuffer({ size:64, usage:GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
    readback = device.createBuffer({ size:64, usage:GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    device.queue.writeBuffer(storage, 0, Uint32Array.from(GPU_INPUTS)); details.inputs = [...GPU_INPUTS];
    const bind = device.createBindGroup({ layout:pipeline.getBindGroupLayout(0), entries:[{ binding:0, resource:{ buffer:storage } }] });
    const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass(); pass.setPipeline(pipeline); pass.setBindGroup(0, bind); pass.dispatchWorkgroups(4); pass.end();
    encoder.copyBufferToBuffer(storage, 0, readback, 0, 64); device.queue.submit([encoder.finish()]);
    await readback.mapAsync(GPUMapMode.READ, 0, 64);
    details.outputs = Array.from(new Uint32Array(readback.getMappedRange(0, 64).slice(0))); readback.unmap();
    const validation = await device.popErrorScope(); scope = false; if (validation) details.validationError = true;
    if (details.deviceLostBeforeCleanup || details.validationError || details.outputs.some((value, index) => value !== GPU_OUTPUTS[index])) operationFailed = true;
  } catch (error) { operationFailed = true; errorName = ['TypeError', 'OperationError', 'InvalidStateError', 'NotSupportedError', 'GPUValidationError', 'GPUPipelineError'].includes(error?.name) ? error.name : 'Error'; }
  finally {
    if (scope && device) await device.popErrorScope().then(error => { if (error) details.validationError = true; }, () => { operationFailed = true; });
    cleanup = true;
    if (readback) { try { readback.unmap(); } catch {} readback.destroy(); details.destroyedBuffers++; }
    if (storage) { storage.destroy(); details.destroyedBuffers++; }
    if (device) { device.destroy(); details.deviceDestroyCalled = true; }
  }
  return operationFailed || details.validationError ? { ...failed('webgpu-execution-failed', { ...details, errorName }), supported:true }
    : { status:'execution-verified', supported:true, executionVerified:true, reason:null, details };
}
function sharedMemory(buffer, supported) {
  if (globalThis.crossOriginIsolated !== true || typeof SharedArrayBuffer !== 'function' || typeof Atomics !== 'object') return { status:'unavailable', supported:false, executionVerified:false, reason:'worker-shared-memory-unavailable', details:{ crossOriginIsolated:globalThis.crossOriginIsolated === true } };
  if (!(buffer instanceof SharedArrayBuffer) || buffer.byteLength !== 16) return failed('invalid-owned-shared-buffer');
  supported('isolated-shared-memory-api-present');
  const values = new Int32Array(buffer), challenge = Atomics.load(values, 0);
  Atomics.store(values, 1, challenge ^ 0x5a5a5a5a); Atomics.store(values, 2, Atomics.add(values, 0, 1)); Atomics.store(values, 3, 1);
  const observed = Array.from(values); if (observed.some((value, index) => value !== expectedShared(challenge)[index])) return failed('owned-atomics-mismatch');
  return { status:'execution-verified', supported:true, executionVerified:true, reason:null, details:{ crossOriginIsolated:true, sharedBytes:buffer.byteLength, observed } };
}
self.addEventListener('message', event => {
  const request = event.data;
  if (used || !request || request.schema !== 1 || request.type !== 'run' || !PROBES.includes(request.kind) || typeof request.jobId !== 'string' || !UUID.test(request.jobId)) return;
  used = true;
  const post = value => self.postMessage({ schema:1, jobId:request.jobId, kind:request.kind, workerId, ...value });
  const supported = reason => post({ type:'supported', reason });
  const work = request.kind === 'simd' ? simd(supported) : request.kind === 'webgpu' ? webgpu(supported) : Promise.resolve(sharedMemory(request.shared, supported));
  void work.then(result => post({ type:'result', result }), error => post({ type:'result', result:failed('owned-probe-error', { errorName:['TypeError','DataCloneError','CompileError','LinkError','RuntimeError'].includes(error?.name) ? error.name : 'Error' }) }));
});
