import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { SIMD_PROGRAM } from './simd-manifest.mjs';
import { GPU_INPUTS, GPU_OUTPUTS, expectedShared, verifyExecution } from './contract.mjs';
import { staticHeaders, CSP, ASSETS } from './serve.mjs';

let assertions = 0;
const equal = (a, b, label) => { assert.deepEqual(a, b, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
const bytes = await readFile(new URL('./simd.wasm', import.meta.url));
equal(bytes.length, 69, 'fixed tiny owned module byte bound');
equal(createHash('sha256').update(bytes).digest('hex'), SIMD_PROGRAM.sha256, 'pinned actual owned bytes');
check(WebAssembly.validate(bytes), 'actual Node WASM validation');
const module = new WebAssembly.Module(bytes), instance = new WebAssembly.Instance(module);
equal(WebAssembly.Module.imports(module), [], 'no imported filesystem/network or host calls');
equal(WebAssembly.Module.exports(module), [{ name:'plusThree', kind:'function' }], 'single owned function; no memory/table');
equal([instance.exports.plusThree(7), instance.exports.plusThree(-5), instance.exports.plusThree(2147483647)], [10,-2,-2147483646], 'actual SIMD instruction execution including signed overflow');
for (const value of [-2147483648, -3, 0, 1, 2147483646]) equal(instance.exports.plusThree(value), (value + 3) | 0, 'actual additional boundary input ' + value);
equal(GPU_INPUTS.map(value => value * 3 + 7), GPU_OUTPUTS, 'fixed expected GPU readback oracle, not a GPU execution result');
equal(expectedShared(123), [124, 1515870753, 123, 1], 'fixed expected Atomics challenge oracle');
for (const value of [0, 7, 0x3fffffff]) {
  const shared = new SharedArrayBuffer(16), view = new Int32Array(shared); Atomics.store(view, 0, value); Atomics.store(view, 1, value ^ 0x5a5a5a5a); Atomics.store(view, 2, Atomics.add(view, 0, 1)); Atomics.store(view, 3, 1);
  equal(Array.from(view), expectedShared(value), 'actual host Atomics; browser sharing tested separately');
}
verifyExecution('simd', { moduleSha256:SIMD_PROGRAM.sha256, moduleBytes:bytes.length, inputs:[7,-5,2147483647], outputs:[10,-2,-2147483646], importCount:0, memoryExported:false }); assertions++;
assert.throws(() => verifyExecution('simd', { moduleSha256:SIMD_PROGRAM.sha256, moduleBytes:bytes.length, inputs:[7,-5,2147483647], outputs:[10,-2,0], importCount:0, memoryExported:false }), /simd-result-mismatch/); assertions++;
// Contract-only deliberately invalid receipts; these are not fabricated GPU execution results.
const invalidGpu = { adapterAcquired:true, deviceAcquired:true, inputs:GPU_INPUTS, outputs:GPU_OUTPUTS, bufferBytes:64, dispatchWorkgroups:4, destroyedBuffers:2, deviceDestroyCalled:true, isFallbackAdapter:null, validationError:false, deviceLostBeforeCleanup:false };
assert.throws(() => verifyExecution('webgpu', { ...invalidGpu, validationError:true }), /webgpu-result-mismatch/); assertions++;
assert.throws(() => verifyExecution('webgpu', { ...invalidGpu, deviceLostBeforeCleanup:true }), /webgpu-result-mismatch/); assertions++;
equal(staticHeaders(false, 'index.html')['Cross-Origin-Opener-Policy'], undefined, 'normal origin does not request isolation');
equal(staticHeaders(false, 'index.html')['Cross-Origin-Embedder-Policy'], undefined, 'normal origin does not set COEP');
equal(staticHeaders(true, 'index.html')['Cross-Origin-Opener-Policy'], 'same-origin', 'isolated development context uses real COOP');
equal(staticHeaders(true, 'index.html')['Cross-Origin-Embedder-Policy'], 'require-corp', 'isolated development context uses real COEP');
check(CSP.includes("worker-src 'self'") && CSP.includes("object-src 'none'") && !CSP.includes("'unsafe-inline'") && !CSP.includes("'unsafe-eval'"), 'strict owned static CSP without general eval or inline scripts');
equal(ASSETS.length, 8, 'only explicit bundled static assets served');
console.log(JSON.stringify({ status:'passed', assertions, scope:'Actual Node SIMD and Atomics plus bounded source contract checks; no browser/GPU/physical device qualification.', moduleSha256:SIMD_PROGRAM.sha256, outputs:SIMD_PROGRAM.outputs }));
