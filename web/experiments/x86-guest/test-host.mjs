import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSETS, LIMITS, requestShape, responseShape, validInput, validId } from './contract.mjs';
import { buildGuest } from './build-guest.mjs';

const output = process.env.WUT_X86_HOST_EVIDENCE;
assert(output && resolve(output) === output, 'explicit absolute evidence directory'); await mkdir(output, { recursive: false });
const root = fileURLToPath(new URL('./', import.meta.url)), hashes = {}; let assertions = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); assertions++; };
const rejects = (fn, expected, label) => { assert.throws(fn, expected, label); assertions++; };
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
for (const asset of Object.values(ASSETS)) {
  const bytes = await readFile(join(root, asset.path)); eq([bytes.byteLength, hash(bytes)], [asset.bytes, asset.sha256], 'exact pinned asset ' + asset.path); hashes[asset.path] = hash(bytes);
  if (asset.path.endsWith('.wasm')) { eq(WebAssembly.validate(bytes), true, 'actual native WASM validation ' + asset.path); await WebAssembly.compile(bytes); assertions++; }
}
const guest = buildGuest(), rom = await readFile(join(root, ASSETS.rom.path)); eq(Buffer.from(guest.bytes), rom, 'original guest firmware is byte-reproducible'); eq(guest.codeBytes, 228, 'original fixed program length'); eq([...rom.subarray(0xfff0, 0xfff5)], [0xea, 0, 0, 0, 0xf0], 'real reset far jump');
const id = randomUUID(); eq(validId(id), true, 'actual native UUID accepted');
for (const value of [[id], null, 5, 5n, {}, 'not-a-uuid']) eq(validId(value), false, 'no ID coercion');
for (const value of ['I', 'IZQ', 'I'.repeat(16)]) eq(validInput(value), true, 'bounded owned UART bytes');
for (const value of ['', 'I'.repeat(17), 'A', 'eval()', ['I'], null]) eq(validInput(value), false, 'unsupported UART/program input rejected');
const base = { id, instanceId: randomUUID(), generation: randomUUID(), command: 'boot' };
eq(requestShape(base), base, 'fixed boot envelope');
rejects(() => requestShape({ ...base, command: 'upload' }), /unsupported-command/, 'no arbitrary code command');
rejects(() => requestShape({ ...base, url: 'https://example.invalid' }), /unexpected-request-field/, 'no arbitrary URL field');
rejects(() => requestShape({ ...base, instanceId: [base.instanceId] }), /invalid-request-identity/, 'array identity rejected');
rejects(() => requestShape({ ...base, command: 'restore', snapshot: new ArrayBuffer(0), sha256: 'a'.repeat(64) }), /invalid-snapshot-envelope/, 'empty state rejected');
rejects(() => requestShape({ ...base, command: 'restore', snapshot: new ArrayBuffer(LIMITS.snapshotBytes + 1), sha256: 'a'.repeat(64) }), /invalid-snapshot-envelope/, 'snapshot bound');
const response = { id, instanceId: base.instanceId, generation: base.generation, workerId: randomUUID(), type: 'result', state: 'PAUSED', running: false, counter: 2, instructions: 181, stdout: 'WUT-X86 READY\nCOUNT=2\n', serialLines: 2, backend: 'wasm', wasmSha256: ASSETS.wasm.sha256, romSha256: ASSETS.rom.sha256, guestMemoryConfiguredBytes: LIMITS.guestMemoryBytes, diskConfiguredBytes: LIMITS.blankDiskBytes, networkRelayConfigured: false };
eq(responseShape(response), response, 'contract-shaped observation accepted; not execution evidence');
for (const patch of [{ counter: 16 }, { counter: -1 }, { instructions: NaN }, { running: true }, { stdout: 'x'.repeat(LIMITS.stdoutChars + 1) }]) rejects(() => responseShape({ ...response, ...patch }), /invalid-guest-observation/, 'malformed observation rejected');
for (const patch of [{ backend: 'external' }, { wasmSha256: 'a'.repeat(64) }, { networkRelayConfigured: true }]) rejects(() => responseShape({ ...response, ...patch }), /invalid-runtime-configuration/, 'untrusted configuration rejected');
rejects(() => responseShape({ ...response, workerId: [response.workerId] }), /invalid-response-identity/, 'Worker ID is a string');
rejects(() => responseShape({ ...response, type: 'error', error: 5n, fatal: true }), /invalid-error-envelope/, 'malformed error payload fails closed without stringify');
for (const path of ['contract.mjs', 'build-guest.mjs', 'test-host.mjs']) hashes[path] = hash(await readFile(join(root, path)));
const report = { schema: 1, status: 'passed', assertions, hashes, scope: 'Host contract/bounds, original ROM reproducibility and real native WASM compile checks only. Contract fixtures do not prove browser execution, isolation, lifecycle or fallback CPU execution.' };
await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); console.log(JSON.stringify(report, null, 2));
