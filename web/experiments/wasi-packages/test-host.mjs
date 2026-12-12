import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { PACKAGE_ID, TRUSTED_PACKAGES } from './catalog.mjs';
import { validatePackage, readPackageFile, downloadPackage, noteValue, LIMITS, CAPABILITIES } from './validation.mjs';
import { runInstalled } from './session.mjs';
import { createConsoleHost, ProgramExit } from '../wasi-preview1/console-host.mjs';

const here = dirname(fileURLToPath(import.meta.url)), output = resolve(process.env.WUT_PACKAGE_HOST_EVIDENCE || `${here}/../../../../web-test-tools/wasi-package-host-${Date.now()}`);
await mkdir(output, { recursive: true });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const files = ['catalog.mjs', 'validation.mjs', 'store.mjs', 'session.mjs', 'worker.mjs', 'build-packages.mjs', 'test-host.mjs', '../wasi-preview1/console-host.mjs', ...TRUSTED_PACKAGES.map(entry => 'packages/' + entry.filename)];
const hashes = async () => Object.fromEntries(await Promise.all(files.map(async name => [name, hash(await readFile(resolve(here, name)))])));
const report = { schema: 1, status: 'running', started: new Date().toISOString(), sourceHashes: await hashes(), cases: [], packages: [], scope: 'Actual package validation and owned WASM execution in Node; no IndexedDB or browser persistence claim.' };
let assertions = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
const rejects = async (work, pattern, label) => { await assert.rejects(work, pattern, label); assertions++; };
const throws = (work, pattern, label) => { assert.throws(work, pattern, label); assertions++; };
const test = async (name, work) => { const row = { name, status: 'running' }, first = assertions; report.cases.push(row); await work(); row.status = 'passed'; row.assertions = assertions - first; };
const packages = await Promise.all(TRUSTED_PACKAGES.map(entry => readFile(resolve(here, 'packages', entry.filename))));
try {
  await test('two exact catalog packages really call the restricted host', async () => {
    eq(TRUSTED_PACKAGES.length, 2, 'only two versions trusted');
    for (const [index, entry] of TRUSTED_PACKAGES.entries()) {
      const checked = await validatePackage(packages[index]); eq(checked.packageSha256, hash(packages[index]), 'raw package digest matches trusted catalog');
      eq(checked.moduleSha256, hash(checked.moduleBytes), 'actual decoded module digest'); eq(checked.id, PACKAGE_ID, 'one owned package identity');
      eq(checked.version, entry.version, 'exact version'); eq(checked.rawBytes.byteLength, entry.packageBytes, 'exact envelope byte count');
      eq(checked.moduleBytes.byteLength, entry.moduleBytes, 'exact module byte count');
      const host = createConsoleHost(), instance = await WebAssembly.instantiate(checked.compiled, host.imports); host.bind(instance.exports.memory);
      let exitCode; try { instance.exports._start(); } catch (error) { if (error instanceof ProgramExit) exitCode = error.code; else throw error; }
      eq(exitCode, 0, 'actual proc_exit result'); eq(host.output().stdout, entry.expectedStdout, 'actual fd_write output differs by selected version'); eq(host.output().stderr, '', 'no invented error output');
      eq(new DataView(instance.exports.memory.buffer).getUint32(8, true), new TextEncoder().encode(entry.expectedStdout).length, 'host writes actual byte count to guest memory');
      eq(instance.exports.memory.buffer.byteLength, 65536, 'actual linear memory only'); throws(() => instance.exports.memory.grow(1), RangeError, 'fixed maximum memory refuses growth');
      eq(Object.keys(host.imports.wasi_snapshot_preview1), ['fd_write', 'proc_exit'], 'no file/network host capability');
      report.packages.push({ version: checked.version, packageSha256: checked.packageSha256, moduleSha256: checked.moduleSha256, stdout: host.output().stdout, exitCode });
    }
  });
  await test('malformed, unknown, modified and excessive packages are rejected', async () => {
    const original = JSON.parse(packages[0]);
    const altered = change => { const value = structuredClone(original); change(value); return new TextEncoder().encode(JSON.stringify(value, null, 2) + '\n'); };
    await rejects(() => validatePackage(new TextEncoder().encode('{')), /malformed-package/, 'malformed JSON');
    await rejects(() => validatePackage(Uint8Array.from([0xff])), /malformed-package/, 'invalid UTF-8');
    await rejects(() => validatePackage(new Uint8Array(LIMITS.packageBytes + 1)), /package-size-or-type/, 'oversized raw envelope');
    await rejects(() => validatePackage(new Uint8Array()), /package-size-or-type/, 'empty package');
    await rejects(() => validatePackage('{}'), /package-size-or-type/, 'only bounded owned byte buffers');
    await rejects(() => validatePackage(new Uint8Array(new SharedArrayBuffer(32))), /package-size-or-type/, 'shared mutable input denied');
    await rejects(() => validatePackage(altered(value => { value.id = 'external.game'; })), /unsupported-package/, 'unknown package ID');
    await rejects(() => validatePackage(altered(value => { value.version = '3.0.0'; })), /unsupported-version/, 'unknown version');
    await rejects(() => validatePackage(altered(value => { value.url = 'https://invalid.example/module.wasm'; })), /unsupported-package/, 'no arbitrary program URL');
    await rejects(() => validatePackage(altered(value => { value.capabilities.push('network'); })), /unsupported-capability/, 'ungranted capability denied');
    await rejects(() => validatePackage(altered(value => { value.module.byteLength = 9000; })), /unsupported-module/, 'module size metadata denied');
    await rejects(() => validatePackage(altered(value => { value.module.sha256 = '0'.repeat(64); })), /unsupported-module/, 'unknown module hash denied');
    await rejects(() => validatePackage(altered(value => { value.module.base64 = 'B' + value.module.base64.slice(1); })), /package-integrity-failed/, 'changed program bytes rejected before compile');
    const appended = new Uint8Array(packages[0].length + 1); appended.set(packages[0]); appended[appended.length - 1] = 32;
    await rejects(() => validatePackage(appended), /package-integrity-failed/, 'only exact catalog file bytes accepted');
    await rejects(() => downloadPackage('3.0.0'), /unsupported-version/, 'unknown download denied before network');
  });
  await test('local import and app data boundaries remain explicit', async () => {
    const file = new File([packages[0]], 'hello-1.0.0.wutpkg.json', { type: 'application/json' });
    eq(hash(await readPackageFile(file)), TRUSTED_PACKAGES[0].packageSha256, 'actual File bytes read locally');
    await rejects(() => readPackageFile(new File([packages[0]], 'game.apk')), /unsupported-file-type/, 'APK is not accepted as a package');
    await rejects(() => readPackageFile(new File([new Uint8Array(4097)], 'large.wutpkg.json')), /package-size-or-type/, 'oversized local file denied before reading');
    eq(noteValue('ก'.repeat(341)), 'ก'.repeat(341), 'UTF-8 note within byte budget');
    throws(() => noteValue('ก'.repeat(342)), /app-data-size-exceeded/, 'UTF-8 byte count bounds app data');
    throws(() => noteValue({ note: 'unsupported' }), /app-data-size-exceeded/, 'no arbitrary object data');
    eq(noteValue('x'.repeat(1024)).length, 1024, 'exact byte boundary');
    throws(() => noteValue('x'.repeat(1025)), /app-data-size-exceeded/, 'one byte over boundary');
    throws(() => runInstalled({ id: 'external', version: 'unknown' }), /invalid-installed-package/, 'unknown runnable fails before Worker creation');
    eq(CAPABILITIES, ['stdout', 'stderr', 'exit'], 'declared guest capabilities stay narrow');
  });
  await test('validation owns bytes across asynchronous work', async () => {
    const input = new Uint8Array(packages[0]), pending = validatePackage(input); input.fill(0);
    const checked = await pending; eq(hash(checked.rawBytes), TRUSTED_PACKAGES[0].packageSha256, 'caller mutation cannot change validated bytes');
    check(!checked.rawBytes.every(byte => byte === 0), 'owned copy retained actual package');
  });
  eq(await hashes(), report.sourceHashes, 'source stayed unchanged throughout host checks'); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack || error); }
report.assertions = assertions; report.finished = new Date().toISOString(); await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ status: report.status, assertions, report: resolve(output, 'report.json'), error: report.error }, null, 2));
if (report.status !== 'passed') process.exitCode = 1;
