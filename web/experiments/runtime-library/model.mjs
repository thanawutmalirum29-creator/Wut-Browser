import { PACKAGE_ID, TRUSTED_PACKAGES } from '../wasi-packages/catalog.mjs';
export const RUNTIME_ID = 'wut-owned-wasi-console-v1';
export const LIBRARY_LIMITS = Object.freeze({ records: 128, labelBytes: 128, noteBytes: 1024 });
export const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
const keys = (value, names) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).sort().join(',') === [...names].sort().join(',');
export function identifier(value) { if (!uuid(value)) throw new Error('invalid-instance-identity'); return value; }
export function revision(value) { if (!Number.isSafeInteger(value) || value < 1 || value >= Number.MAX_SAFE_INTEGER) throw new Error('invalid-instance-revision'); return value; }
export function labelValue(value) { if (typeof value !== 'string' || !value.trim() || value.length > LIBRARY_LIMITS.labelBytes || new TextEncoder().encode(value).length > LIBRARY_LIMITS.labelBytes) throw new Error('invalid-instance-label'); return value; }
export function noteValue(value) { if (typeof value !== 'string' || value.length > LIBRARY_LIMITS.noteBytes || new TextEncoder().encode(value).length > LIBRARY_LIMITS.noteBytes) throw new Error('invalid-profile-note'); return value; }
export function versionValue(value) { if (!TRUSTED_PACKAGES.some(entry => entry.version === value)) throw new Error('unsupported-package-version'); return value; }
export function definition(value) {
  if (!keys(value, ['schema', 'instanceId', 'profileId', 'gameId', 'packageId', 'version', 'runtimeId', 'label', 'revision']) || value.schema !== 1 ||
      !uuid(value.instanceId) || !uuid(value.profileId) || value.instanceId === value.profileId || value.gameId !== PACKAGE_ID || value.packageId !== PACKAGE_ID || value.runtimeId !== RUNTIME_ID) throw new Error('invalid-or-unsupported-instance');
  versionValue(value.version); labelValue(value.label); revision(value.revision); return { ...value };
}
export function profileData(value, profileId) {
  if (!keys(value, ['profileId', 'note']) || value.profileId !== profileId || !uuid(profileId)) throw new Error('invalid-profile-data');
  return { profileId, note: noteValue(value.note) };
}
export function newDefinition(version, label) {
  return definition({ schema: 1, instanceId: crypto.randomUUID(), profileId: crypto.randomUUID(), gameId: PACKAGE_ID, packageId: PACKAGE_ID, version: versionValue(version), runtimeId: RUNTIME_ID, label: labelValue(label), revision: 1 });
}
