import { definition, noteValue, LIBRARY_LIMITS } from './model.mjs';

export const BACKUP_FORMAT = 'wut-owned-runtime-library';
export const BACKUP_SCHEMA = 1;
export const BACKUP_MAX_BYTES = 1024 * 1024;
const encoder = new TextEncoder();
const exactKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === [...keys].sort().join(',');
const fields = ['schema', 'instanceId', 'profileId', 'gameId', 'packageId', 'version', 'runtimeId', 'label', 'revision'];

/** Only saved Wut definitions and notes; never executable packages or cookies. */
export function backupRows(values) {
  if (!Array.isArray(values) || values.length > LIBRARY_LIMITS.records) throw new Error('backup-record-limit');
  const instances = new Set(), profiles = new Set();
  const rows = values.map(value => {
    if (!exactKeys(value, [...fields, 'note'])) throw new Error('invalid-backup-record');
    const data = Object.fromEntries(fields.map(key => [key, value[key]]));
    const row = definition(data), note = noteValue(value.note);
    if (instances.has(row.instanceId) || profiles.has(row.profileId)) throw new Error('duplicate-backup-identity');
    instances.add(row.instanceId); profiles.add(row.profileId);
    return Object.freeze({ ...row, note });
  });
  rows.sort((a, b) => a.instanceId < b.instanceId ? -1 : a.instanceId > b.instanceId ? 1 : 0);
  return Object.freeze(rows);
}

async function digest(bytes) {
  if (!globalThis.crypto?.subtle) throw new Error('backup-digest-unavailable');
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
function payload(rows) { return { format: BACKUP_FORMAT, schema: BACKUP_SCHEMA, rows }; }

export async function encodeBackup(values) {
  const data = payload(backupRows(values));
  const checksum = await digest(encoder.encode(JSON.stringify(data)));
  const bytes = encoder.encode(JSON.stringify({ ...data, sha256: checksum }, null, 2) + '\n');
  if (bytes.byteLength > BACKUP_MAX_BYTES) throw new Error('backup-byte-limit');
  return { bytes, sha256: checksum, records: data.rows.length };
}

export async function decodeBackup(input) {
  if (!(input instanceof Uint8Array) || input.byteLength < 1 || input.byteLength > BACKUP_MAX_BYTES) throw new Error('backup-byte-limit');
  let raw;
  try { raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(input)); }
  catch { throw new Error('invalid-backup-json'); }
  if (!exactKeys(raw, ['format', 'schema', 'rows', 'sha256']) || raw.format !== BACKUP_FORMAT || raw.schema !== BACKUP_SCHEMA
      || typeof raw.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(raw.sha256)) throw new Error('unsupported-backup-format');
  const rows = backupRows(raw.rows);
  const checksum = await digest(encoder.encode(JSON.stringify(payload(rows))));
  if (checksum !== raw.sha256) throw new Error('backup-checksum-mismatch');
  return Object.freeze({ rows, sha256: checksum, bytes: input.byteLength });
}
