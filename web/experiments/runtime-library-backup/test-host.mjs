import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeBackup, decodeBackup, backupRows, BACKUP_MAX_BYTES } from '../runtime-library/backup-format.mjs';

const root = dirname(fileURLToPath(import.meta.url)), out = resolve(process.env.WUT_LIBRARY_BACKUP_HOST_EVIDENCE || join(root, 'test-results-host'));
await mkdir(dirname(out), { recursive: true });
await mkdir(out, { recursive: false }); // Never overwrite any previous failed or passed attempt.
const hash = bytes => createHash('sha256').update(bytes).digest('hex'), encoder = new TextEncoder();
const sources = ['test-host.mjs', '../runtime-library/backup-format.mjs', '../runtime-library/model.mjs', '../wasi-packages/catalog.mjs'];
const hashes = Object.fromEntries(await Promise.all(sources.map(async name => [name, hash(await readFile(join(root, name)))])));
let assertions = 0;
const eq = (actual, expected, label) => { assert.deepEqual(actual, expected, label); assertions++; };
const rejects = async (action, code, label) => { await assert.rejects(action, error => error.message === code, label); assertions++; };
const uuid = value => '00000000-0000-4000-8000-' + value.toString(16).padStart(12, '0');
const row = number => ({ schema: 1, instanceId: uuid(number * 2), profileId: uuid(number * 2 + 1), gameId: 'wut.owned.hello', packageId: 'wut.owned.hello', version: number % 2 ? '1.0.0' : '2.0.0', runtimeId: 'wut-owned-wasi-console-v1', label: 'Owned ' + number, revision: number, note: 'โน้ต ' + number });
// Independent serializer deliberately bypasses encodeBackup's validation so
// decoder schema gates are exercised even with a correctly recomputed SHA.
const inputWithRecomputedChecksum = rows => {
  const data = { format: 'wut-owned-runtime-library', schema: 1, rows };
  return encoder.encode(JSON.stringify({ ...data, sha256: hash(Buffer.from(JSON.stringify(data))) }));
};
const report = { schema: 1, status: 'running', started: new Date().toISOString(), hashes, cases: [], scope: 'Pure owned backup JSON trust-boundary qualification. No browser, storage durability, signing/authenticity, encryption or external game claim.' };
try {
  const empty = await encodeBackup([]); eq((await decodeBackup(empty.bytes)).rows, [], 'empty valid library roundtrip');
  const original = [row(2), { ...row(1), label: 'ไทย <script> as text', note: 'Saved <img src=x>\nภาษาไทย 🎮' }];
  const encoded = await encodeBackup(original), decoded = await decodeBackup(encoded.bytes), raw = JSON.parse(new TextDecoder().decode(encoded.bytes));
  eq(decoded.rows, [...original].reverse(), 'both package versions and Unicode/text preserved with canonical identity order');
  const independent = { format: 'wut-owned-runtime-library', schema: 1, rows: decoded.rows };
  eq(raw.sha256, hash(Buffer.from(JSON.stringify(independent))), 'checksum independently computed with native Node SHA-256');
  eq(Object.keys(raw).sort(), ['format', 'rows', 'schema', 'sha256'], 'no packages, cookies or executable fields exported');
  eq(Buffer.from((await encodeBackup([...original].reverse())).bytes), Buffer.from(encoded.bytes), 'export is deterministic across input row order');
  eq(original[0].instanceId, row(2).instanceId, 'canonicalization does not reorder caller array');
  const snapshot = backupRows(original); original[0].note = 'caller later changed'; eq(snapshot[1].note, row(2).note, 'accepted strings are copied before asynchronous use');
  report.cases.push({ name: 'canonical-unicode-roundtrip', records: decoded.rows.length, bytes: encoded.bytes.length, sha256: encoded.sha256 });

  const maxRecords = Array.from({ length: 128 }, (_, index) => row(index + 1)), maxEncoded = await encodeBackup(maxRecords);
  eq((await decodeBackup(maxEncoded.bytes)).rows.length, 128, 'exact 128-record boundary accepted');
  await rejects(() => encodeBackup([...maxRecords, row(129)]), 'backup-record-limit', '129 records rejected before export');
  await rejects(() => decodeBackup(inputWithRecomputedChecksum([...maxRecords, row(129)])), 'backup-record-limit', 'valid recomputed checksum cannot authorize 129 imported records');
  await rejects(() => encodeBackup(null), 'backup-record-limit', 'non-array records rejected');
  await rejects(() => decodeBackup(inputWithRecomputedChecksum(null)), 'backup-record-limit', 'valid recomputed checksum cannot authorize non-array imported records');
  await rejects(() => decodeBackup(inputWithRecomputedChecksum([null])), 'invalid-backup-record', 'valid recomputed checksum cannot authorize a malformed imported row');
  const padded = new Uint8Array(BACKUP_MAX_BYTES); padded.fill(0x20); padded.set(encoded.bytes);
  eq((await decodeBackup(padded)).rows, decoded.rows, 'exact one-MiB valid JSON input accepted');
  for (const [name, input] of [['empty', new Uint8Array()], ['oversize', new Uint8Array(BACKUP_MAX_BYTES + 1)], ['string', '{}'], ['plain-array', [123, 125]]]) await rejects(() => decodeBackup(input), 'backup-byte-limit', name + ' input rejected at byte boundary');
  await rejects(() => decodeBackup(new Uint8Array([0xc3, 0x28])), 'invalid-backup-json', 'invalid UTF-8 cannot be silently repaired');
  await rejects(() => decodeBackup(encoder.encode('{')), 'invalid-backup-json', 'truncated JSON rejected');
  report.cases.push({ name: 'record-and-byte-boundaries', records: 128, acceptedBytes: padded.length, overLimitBytes: padded.length + 1 });

  for (const [name, mutate] of [
    ['format', value => { value.format = 'unrelated-data'; }], ['schema', value => { value.schema = 2; }],
    ['extra-top-level', value => { value.cookies = 'not-importable'; }], ['missing-checksum', value => { delete value.sha256; }],
    ['checksum-shape', value => { value.sha256 = 'x'.repeat(64); }], ['array-envelope', () => []],
  ]) {
    const value = structuredClone(raw), changed = mutate(value) ?? value;
    await rejects(() => decodeBackup(encoder.encode(JSON.stringify(changed))), 'unsupported-backup-format', name + ' envelope rejected');
  }
  const tampered = structuredClone(raw); tampered.rows[0].note += ' tampered';
  await rejects(() => decodeBackup(encoder.encode(JSON.stringify(tampered))), 'backup-checksum-mismatch', 'unrecomputed checksum rejects changed note');
  eq((await decodeBackup(inputWithRecomputedChecksum(tampered.rows))).rows, tampered.rows, 'recomputed checksum accepts otherwise valid changed data: checksum is not authenticity');
  for (const [name, change, code] of [
    ['extra-cookie-field', value => { value.cookie = 'not-an-external-profile'; }, 'invalid-backup-record'],
    ['missing-note', value => { delete value.note; }, 'invalid-backup-record'],
    ['equal-identities', value => { value.profileId = value.instanceId; }, 'invalid-or-unsupported-instance'],
    ['invalid-instance', value => { value.instanceId = 'not-a-uuid'; }, 'invalid-or-unsupported-instance'],
    ['unsupported-game', value => { value.gameId = 'roblox'; }, 'invalid-or-unsupported-instance'],
    ['unsupported-runtime', value => { value.runtimeId = 'android'; }, 'invalid-or-unsupported-instance'],
    ['unsupported-version', value => { value.version = '3.0.0'; }, 'unsupported-package-version'],
    ['revision-zero', value => { value.revision = 0; }, 'invalid-instance-revision'],
    ['revision-fraction', value => { value.revision = 1.5; }, 'invalid-instance-revision'],
    ['revision-overflow', value => { value.revision = Number.MAX_SAFE_INTEGER; }, 'invalid-instance-revision'],
    ['empty-label', value => { value.label = '   '; }, 'invalid-instance-label'],
    ['utf8-label-overflow', value => { value.label = 'ก'.repeat(43); }, 'invalid-instance-label'],
    ['ascii-label-overflow', value => { value.label = 'a'.repeat(129); }, 'invalid-instance-label'],
    ['utf8-note-overflow', value => { value.note = 'ก'.repeat(342); }, 'invalid-profile-note'],
    ['ascii-note-overflow', value => { value.note = 'a'.repeat(1025); }, 'invalid-profile-note'],
  ]) {
    const value = row(1); change(value);
    await rejects(() => encodeBackup([value]), code, name + ' record rejected by exporter');
    await rejects(() => decodeBackup(inputWithRecomputedChecksum([value])), code, name + ' record rejected by decoder despite recomputed checksum');
  }
  const limitRow = { ...row(1), label: 'ก'.repeat(42) + 'ab', note: 'ก'.repeat(341) + 'a', revision: Number.MAX_SAFE_INTEGER - 1 };
  eq((await decodeBackup((await encodeBackup([limitRow])).bytes)).rows, [limitRow], 'exact UTF-8 128-byte label/1024-byte note and last safe revision accepted');
  await rejects(() => encodeBackup([row(1), row(1)]), 'duplicate-backup-identity', 'duplicate instance rejected');
  await rejects(() => decodeBackup(inputWithRecomputedChecksum([row(1), row(1)])), 'duplicate-backup-identity', 'valid recomputed checksum cannot authorize duplicate imported instances');
  await rejects(() => encodeBackup([row(1), { ...row(2), profileId: row(1).profileId }]), 'duplicate-backup-identity', 'different instances cannot share a Wut profile');
  await rejects(() => decodeBackup(inputWithRecomputedChecksum([row(1), { ...row(2), profileId: row(1).profileId }])), 'duplicate-backup-identity', 'valid recomputed checksum cannot authorize duplicate imported profiles');
  report.cases.push({ name: 'strict-schema-identity-note-and-integrity-rejection', noEncryptionOrAuthenticityClaim: true });
  for (const [name, expected] of Object.entries(hashes)) eq(hash(await readFile(join(root, name))), expected, 'source unchanged: ' + name);
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack ?? error); }
finally {
  report.assertions = assertions; report.finished = new Date().toISOString(); await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(report.status.toUpperCase() + ': ' + assertions + ' assertions; ' + join(out, 'report.json')); if (report.status !== 'passed') process.exitCode = 1;
}
