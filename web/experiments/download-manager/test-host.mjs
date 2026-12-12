import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { newRecord, record, responseMetadata, strongETag, trusted, DOWNLOAD_LIMITS } from './model.mjs';
import { validatePackage } from '../wasi-packages/validation.mjs';
const root = dirname(fileURLToPath(import.meta.url)), output = process.env.WUT_DOWNLOAD_HOST_EVIDENCE;
let assertions = 0; const eq = (a, b, name) => { assert.deepEqual(a, b, name); assertions++; }, rejects = (fn, pattern, name) => { assert.throws(fn, pattern, name); assertions++; };
const url = 'https://owned.example.test/experiments/wasi-packages/packages/hello-1.0.0.wutpkg.json';
const row = newRecord('1.0.0'), etag = '"same-owned-representation"';
const response = (status = 200, headers = {}, patch = {}) => ({ url, type: 'basic', redirected: false, status, headers: new Headers({ 'Content-Type': 'application/json', 'Content-Length': '647', ETag: etag, ...headers }), body: {}, ...patch });
eq([DOWNLOAD_LIMITS.records, DOWNLOAD_LIMITS.admittedPerPage, DOWNLOAD_LIMITS.activePerPage], [16, 4, 1], 'documented actual experimental admission bounds');
eq([row.state, row.bytes.length, row.validationSha256, row.installedRevision, row.execution], ['PAUSED', 0, null, null, null], 'created job proves none of the later stages');
rejects(() => newRecord('roblox.apk'), /unsupported-download-version/, 'no arbitrary package or URL');
for (const value of [['one'], 'W/"weak"', 'unquoted', '"has space"', '"a\\b\n"', 7, null]) eq(strongETag(value), null, 'invalid or weak tag never resumes');
eq(strongETag('""'), '""', 'valid empty strong tag is retained');
eq(responseMetadata(response(), row, url), { etag, remaining: 647, rangeVerified: false }, 'full initial body does not imply range support');
eq(responseMetadata(response(200, { ETag: 'W/"weak"' }), row, url).etag, null, 'weak tag can download fully but cannot enable resume');
const partial = record({ ...row, bytes: new Uint8Array(128), etag });
eq(responseMetadata(response(206, { 'Content-Length': '519', 'Content-Range': 'bytes 128-646/647' }), partial, url), { etag, remaining: 519, rangeVerified: true }, 'exact matching single-tail response');
const wrong = [
  [response(200), 'range-ignored-restart-required'],
  [response(416), 'range-response-rejected'],
  [response(206, { ETag: '"changed"', 'Content-Length': '519', 'Content-Range': 'bytes 128-646/647' }), 'etag-changed-restart-required'],
  [response(206, { 'Content-Length': '519', 'Content-Range': 'bytes 127-646/647' }), 'invalid-content-range'],
  [response(206, { 'Content-Length': '519', 'Content-Range': 'bytes 128-646/*' }), 'invalid-content-range'],
  [response(206, { 'Content-Length': '519', 'Content-Range': 'bytes 128-999999999999999999/647' }), 'invalid-content-range'],
  [response(206, { 'Content-Length': '519', 'Content-Range': 'bytes 128-646/648' }), 'invalid-content-range'],
  [response(206, { 'Content-Length': '520', 'Content-Range': 'bytes 128-646/647' }), 'download-size-header-mismatch'],
  [response(206, { 'Content-Encoding': 'gzip', 'Content-Length': '519', 'Content-Range': 'bytes 128-646/647' }), 'encoded-representation-unsupported'],
];
for (const [input, reason] of wrong) { let observed; try { responseMetadata(input, partial, url); } catch (error) { observed = { reason: error.message, restart: error.restartRequired }; } eq(observed, { reason, restart: true }, 'never append incompatible bytes: ' + reason); }
rejects(() => responseMetadata(response(200, {}, { url: 'https://external.example/' }), row, url), /unexpected-download-response/, 'fixed exact same-origin URL');
rejects(() => responseMetadata(response(200, {}, { redirected: true }), row, url), /unexpected-download-response/, 'redirect rejected');
rejects(() => responseMetadata(response(200, { 'Content-Length': '1e3' }), row, url), /download-size-header-mismatch/, 'header must be an exact bounded integer');
rejects(() => record({ ...row, state: 'DOWNLOADED' }), /incomplete-download-state/, 'transport state cannot claim missing bytes');
rejects(() => record({ ...row, bytes: new Uint8Array(647), state: 'VALIDATED' }), /unvalidated-download-state/, 'full bytes do not imply hash validation');
rejects(() => record({ ...row, id: [row.id] }), /invalid-download-id/, 'UUID array coercion rejected');
rejects(() => record({ ...row, bytes: new Uint8Array(648) }), /invalid-download-record/, 'durable byte cap enforced');
const ownedCopy = record(partial); partial.bytes[0] = 200; eq(ownedCopy.bytes[0], 0, 'readout owns mutable bytes');
for (const version of ['1.0.0', '2.0.0']) {
  const expected = trusted(version), bytes = new Uint8Array(await readFile(join(root, '../wasi-packages/packages/' + expected.filename))), checked = await validatePackage(bytes);
  eq([bytes.length, checked.packageSha256, checked.version], [expected.packageBytes, expected.packageSha256, version], 'actual parent-owned package validation and compilation');
}
const result = { schema: 1, status: 'passed', assertions, scope: 'Host contract inputs and actual existing package validation/compilation. Response-shape fixtures do not claim browser HTTP, IndexedDB, cancellation or game execution.', hashes: {} };
for (const file of ['model.mjs', 'test-host.mjs', '../wasi-packages/catalog.mjs', '../wasi-packages/validation.mjs']) result.hashes[file] = createHash('sha256').update(await readFile(join(root, file))).digest('hex');
if (output) { await mkdir(resolve(output), { recursive: true }); await writeFile(join(resolve(output), 'report.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' }); }
console.log(JSON.stringify(result, null, 2));
