export const UPSTREAM_COMMIT = '3d290f2fcdde31e41a70374fc87fc6ba19bc6849';
export const LIMITS = Object.freeze({ instances: 2, deadlineMs: 15000, stdoutChars: 4096, inputChars: 16,
  snapshotBytes: 16 * 1024 * 1024, guestMemoryBytes: 8 * 1024 * 1024,
  vgaMemoryBytes: 2 * 1024 * 1024, blankDiskBytes: 1024 * 1024 });
export const ASSETS = Object.freeze({
  rom: Object.freeze({ path: 'owned-counter.rom', bytes: 65536, sha256: '87d07d6a60b52727f051faa131a9e8bebe6c5d78385fcb95d03d8b89a12accff' }),
  wasm: Object.freeze({ path: 'vendor/v86.wasm', bytes: 1994187, sha256: '89743e8a7cceb91f8a702b0bd84b975711e7feacff7803f577cde3cb4087502a' }),
  fallback: Object.freeze({ path: 'vendor/v86-fallback.wasm', bytes: 2026913, sha256: 'bf0ad6785498c743803117ac2d2f780d1d193afe98627e353cc91a9ac736bfd2' }),
  library: Object.freeze({ path: 'vendor/libv86.mjs', bytes: 360167, sha256: '65891be1bf55be4f6d77e29e0aedd3c661c723916063620b14432d321cbba1c9' }),
});
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const validId = value => typeof value === 'string' && UUID.test(value);
export const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const validInput = value => typeof value === 'string' && value.length > 0 && value.length <= LIMITS.inputChars && /^[IZQ]+$/.test(value);
export async function sha256(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
export function requestShape(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !validId(value.id) || !validId(value.instanceId) || !validId(value.generation)) throw new Error('invalid-request-identity');
  const allowed = ['boot', 'input', 'pause', 'resume', 'inspect', 'snapshot', 'restore'];
  if (!allowed.includes(value.command)) throw new Error('unsupported-command');
  const keys = ['id', 'instanceId', 'generation', 'command'];
  if (value.command === 'input') { keys.push('input'); if (!validInput(value.input)) throw new Error('invalid-owned-input'); }
  if (value.command === 'restore') {
    keys.push('snapshot', 'sha256');
    if (!(value.snapshot instanceof ArrayBuffer) || value.snapshot.byteLength < 1 || value.snapshot.byteLength > LIMITS.snapshotBytes || !validHash(value.sha256)) throw new Error('invalid-snapshot-envelope');
  }
  if (Object.keys(value).some(key => !keys.includes(key))) throw new Error('unexpected-request-field');
  return value;
}
export function responseShape(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !validId(value.id) || !validId(value.instanceId) || !validId(value.generation) || !validId(value.workerId)) throw new Error('invalid-response-identity');
  if (value.type === 'error') {
    if (typeof value.error !== 'string' || value.error.length > 160 || typeof value.fatal !== 'boolean') throw new Error('invalid-error-envelope');
    return value;
  }
  if (value.type !== 'result' || !['RUNNING', 'PAUSED'].includes(value.state) || value.running !== (value.state === 'RUNNING') || !Number.isInteger(value.counter) || value.counter < 0 || value.counter > 15 || !Number.isSafeInteger(value.instructions) || value.instructions < 0 || typeof value.stdout !== 'string' || value.stdout.length > LIMITS.stdoutChars || !Number.isSafeInteger(value.serialLines) || value.serialLines < 1) throw new Error('invalid-guest-observation');
  if (!['wasm', 'fallback'].includes(value.backend) || value.wasmSha256 !== ASSETS[value.backend].sha256 || value.romSha256 !== ASSETS.rom.sha256 || value.guestMemoryConfiguredBytes !== LIMITS.guestMemoryBytes || value.diskConfiguredBytes !== LIMITS.blankDiskBytes || value.networkRelayConfigured !== false) throw new Error('invalid-runtime-configuration');
  if (value.snapshot !== undefined && (!(value.snapshot instanceof ArrayBuffer) || value.snapshot.byteLength < 1 || value.snapshot.byteLength > LIMITS.snapshotBytes || !validHash(value.snapshotSha256))) throw new Error('invalid-saved-snapshot');
  return value;
}
