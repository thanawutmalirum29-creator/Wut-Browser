import { PACKAGE_ID, TRUSTED_PACKAGES } from '../wasi-packages/catalog.mjs';
export const DOWNLOAD_LIMITS = Object.freeze({ records: 16, admittedPerPage: 4, activePerPage: 1, eventRecords: 96, requestMs: 15000 });
export const STATES = Object.freeze(['PAUSED', 'QUEUED', 'DOWNLOADING', 'DOWNLOADED', 'VALIDATED', 'INSTALLED', 'EXECUTION_VERIFIED', 'RESTART_REQUIRED', 'FAILED', 'CANCELLED']);
export const identifier = value => {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)) throw new Error('invalid-download-id');
  return value;
};
export function revision(value) { if (!Number.isSafeInteger(value) || value < 1 || value >= Number.MAX_SAFE_INTEGER) throw new Error('invalid-download-revision'); return value; }
export function trusted(version) { const value = TRUSTED_PACKAGES.find(entry => entry.version === version); if (!value) throw new Error('unsupported-download-version'); return value; }
export function packageUrl(version) { return new URL('../wasi-packages/packages/' + trusted(version).filename, import.meta.url); }
export const strongETag = value => typeof value === 'string' && /^"[\x21\x23-\x7e]{0,128}"$/.test(value) ? value : null;
export const lockName = id => 'wut-owned-download-v1:' + identifier(id);
export const locksAvailable = () => typeof globalThis.navigator?.locks?.request === 'function';
export async function withJobLock(id, work) {
  if (!locksAvailable()) throw new Error('web-locks-unavailable');
  return navigator.locks.request(lockName(id), { mode: 'exclusive', ifAvailable: true }, lock => { if (!lock) throw new Error('download-in-use'); return work(); });
}
export function newRecord(version) {
  const expected = trusted(version);
  return { schema: 1, id: crypto.randomUUID(), packageId: PACKAGE_ID, version, revision: 1, state: 'PAUSED', bytes: new Uint8Array(), etag: null,
    rangeVerified: false, validationSha256: null, installedRevision: null, execution: null, reason: 'created-inactive', expectedBytes: expected.packageBytes, expectedSha256: expected.packageSha256 };
}
export function record(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid-download-record');
  const keys = ['schema', 'id', 'packageId', 'version', 'revision', 'state', 'bytes', 'etag', 'rangeVerified', 'validationSha256', 'installedRevision', 'execution', 'reason', 'expectedBytes', 'expectedSha256'];
  if (Object.keys(value).sort().join(',') !== keys.sort().join(',')) throw new Error('invalid-download-record-fields');
  identifier(value.id); revision(value.revision); const expected = trusted(value.version);
  if (value.schema !== 1 || value.packageId !== PACKAGE_ID || value.expectedBytes !== expected.packageBytes || value.expectedSha256 !== expected.packageSha256 || !STATES.includes(value.state) ||
      !(value.bytes instanceof Uint8Array) || !(value.bytes.buffer instanceof ArrayBuffer) || value.bytes.length > expected.packageBytes ||
      value.etag !== null && strongETag(value.etag) !== value.etag || typeof value.rangeVerified !== 'boolean' ||
      value.reason !== null && (typeof value.reason !== 'string' || !/^[a-z0-9-]{1,100}$/.test(value.reason)) ||
      value.validationSha256 !== null && value.validationSha256 !== expected.packageSha256 ||
      value.installedRevision !== null && (!Number.isSafeInteger(value.installedRevision) || value.installedRevision < 1)) throw new Error('invalid-download-record');
  if (['DOWNLOADED', 'VALIDATED', 'INSTALLED', 'EXECUTION_VERIFIED'].includes(value.state) && value.bytes.length !== expected.packageBytes) throw new Error('incomplete-download-state');
  if (['VALIDATED', 'INSTALLED', 'EXECUTION_VERIFIED'].includes(value.state) && value.validationSha256 !== expected.packageSha256) throw new Error('unvalidated-download-state');
  if (['INSTALLED', 'EXECUTION_VERIFIED'].includes(value.state) && value.installedRevision === null) throw new Error('uninstalled-download-state');
  if (value.execution !== null) {
    const run = value.execution;
    if (!run || Object.keys(run).sort().join(',') !== 'exitCode,jobId,moduleSha256,packageSha256,stdout,workerId' || typeof run.stdout !== 'string' || run.stdout !== expected.expectedStdout || run.exitCode !== 0 || run.moduleSha256 !== expected.moduleSha256 || run.packageSha256 !== expected.packageSha256) throw new Error('invalid-execution-receipt');
    identifier(run.jobId); identifier(run.workerId);
  }
  if (value.state === 'EXECUTION_VERIFIED' && !value.execution) throw new Error('missing-execution-receipt');
  return { ...value, bytes: new Uint8Array(value.bytes), execution: value.execution ? { ...value.execution } : null };
}
export const publicRecord = value => { const result = record(value); return { ...result, bytes: undefined, receivedBytes: result.bytes.length }; };
export function resetPatch() { return { state: 'PAUSED', bytes: new Uint8Array(), etag: null, rangeVerified: false, validationSha256: null, installedRevision: null, execution: null, reason: 'explicit-restart' }; }

/** Full owned files may arrive with a browser-decoded content coding. Their
 * decoded stream is still bounded by the catalog and validated before install.
 * Partial offsets are supported only for identity-encoded, exact single tails.
 * RFC 9110 permits ignoring Range. That is an explicit restart decision here.
 */
export function responseMetadata(response, row, expectedUrl) {
  const offset = row.bytes.length, expected = trusted(row.version), fail = code => { const error = new Error(code); error.restartRequired = offset > 0; throw error; };
  if (response.url !== expectedUrl || response.redirected || response.type !== 'basic') fail('unexpected-download-response');
  const coding = response.headers.get('Content-Encoding')?.trim().toLowerCase() ?? 'identity';
  const encoded = coding !== 'identity';
  if (encoded && (offset > 0 || !['br', 'gzip', 'deflate'].includes(coding))) fail('encoded-representation-unsupported');
  const media = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase(); if (media !== 'application/json') fail('unexpected-download-content-type');
  // A decoded byte count must never become an offset into a compressed wire
  // representation, even when that server happens to return a strong ETag.
  const etag = encoded ? null : strongETag(response.headers.get('ETag'));
  let expectedLength = expected.packageBytes;
  if (offset > 0) {
    if (response.status !== 206) fail(response.status === 200 ? 'range-ignored-restart-required' : 'range-response-rejected');
    if (!row.etag || etag !== row.etag) fail('etag-changed-restart-required');
    const match = /^bytes (0|[1-9][0-9]*)-(0|[1-9][0-9]*)\/(0|[1-9][0-9]*)$/.exec(response.headers.get('Content-Range') ?? '');
    if (!match || Number(match[1]) !== offset || Number(match[2]) !== expected.packageBytes - 1 || Number(match[3]) !== expected.packageBytes) fail('invalid-content-range');
    expectedLength -= offset;
  } else if (response.status !== 200 || response.headers.has('Content-Range')) fail('initial-response-rejected');
  const length = response.headers.get('Content-Length');
  // Encoded Content-Length describes the encoded representation, not the
  // decoded stream Fetch exposes. The manager enforces its exact decoded size.
  if (!encoded && (!length || !/^(0|[1-9][0-9]*)$/.test(length) || Number(length) !== expectedLength)) fail('download-size-header-mismatch');
  if (!response.body) fail('download-body-unavailable');
  return { etag, remaining: expectedLength, rangeVerified: offset > 0 || row.rangeVerified };
}
