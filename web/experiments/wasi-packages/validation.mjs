import { PACKAGE_ID, TRUSTED_PACKAGES } from './catalog.mjs';
export const LIMITS = Object.freeze({ packageBytes: 4096, moduleBytes: 512, noteBytes: 1024, outputBytes: 4096, commandMs: 15000 });
export const CAPABILITIES = Object.freeze(['stdout', 'stderr', 'exit']);
export const sha256 = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
export const trustedVersion = version => TRUSTED_PACKAGES.find(entry => entry.version === version) ?? null;
const exactKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...keys].sort());
const fail = code => { throw new Error(code); };
export function noteValue(value) {
  if (typeof value !== 'string' || value.length > LIMITS.noteBytes || new TextEncoder().encode(value).length > LIMITS.noteBytes) fail('app-data-size-exceeded');
  return value;
}
export async function validatePackage(input) {
  if (!(input instanceof Uint8Array) || !(input.buffer instanceof ArrayBuffer) || !input.byteLength || input.byteLength > LIMITS.packageBytes) fail('package-size-or-type');
  // Make an owned copy before any async hash/compile; callers cannot change an
  // accepted package's bytes while validation is in flight.
  const rawBytes = new Uint8Array(input); let value;
  try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(rawBytes)); } catch { fail('malformed-package'); }
  if (!exactKeys(value, ['schema', 'kind', 'id', 'version', 'license', 'abi', 'capabilities', 'module']) || value.schema !== 1 ||
      value.kind !== 'wut-owned-wasi-package' || value.id !== PACKAGE_ID || value.license !== 'MIT' || value.abi !== 'wasi-preview1-console-v1') fail('unsupported-package');
  const trusted = trustedVersion(value.version); if (!trusted) fail('unsupported-version');
  if (JSON.stringify(value.capabilities) !== JSON.stringify(CAPABILITIES)) fail('unsupported-capability');
  const module = value.module;
  if (!exactKeys(module, ['encoding', 'byteLength', 'sha256', 'base64']) || module.encoding !== 'base64' || module.byteLength !== trusted.moduleBytes ||
      module.byteLength > LIMITS.moduleBytes || module.sha256 !== trusted.moduleSha256 || typeof module.base64 !== 'string' || module.base64.length > 4 * Math.ceil(LIMITS.moduleBytes / 3)) fail('unsupported-module');
  if (rawBytes.length !== trusted.packageBytes || await sha256(rawBytes) !== trusted.packageSha256) fail('package-integrity-failed');
  let moduleBytes;
  try {
    const decoded = atob(module.base64); if (btoa(decoded) !== module.base64) fail('invalid-module-encoding');
    moduleBytes = Uint8Array.from(decoded, char => char.charCodeAt(0));
  } catch { fail('invalid-module-encoding'); }
  if (moduleBytes.length !== trusted.moduleBytes || await sha256(moduleBytes) !== trusted.moduleSha256) fail('module-integrity-failed');
  const compiled = await WebAssembly.compile(moduleBytes);
  const imports = WebAssembly.Module.imports(compiled), exports = WebAssembly.Module.exports(compiled);
  if (imports.length !== 2 || !imports.every((entry, index) => entry.module === 'wasi_snapshot_preview1' && entry.kind === 'function' && entry.name === ['fd_write', 'proc_exit'][index]) ||
      exports.length !== 2 || !exports.every((entry, index) => entry.name === ['memory', '_start'][index] && entry.kind === ['memory', 'function'][index])) fail('unsupported-host-interface');
  return Object.freeze({ ...trusted, rawBytes, moduleBytes, compiled });
}
export async function readPackageFile(file) {
  if (!file || typeof file.name !== 'string' || !/\.wutpkg\.json$/i.test(file.name)) fail('unsupported-file-type');
  if (!Number.isSafeInteger(file.size) || !file.size || file.size > LIMITS.packageBytes) fail('package-size-or-type');
  return new Uint8Array(await file.arrayBuffer());
}
export async function downloadPackage(version, { signal } = {}) {
  const trusted = trustedVersion(version); if (!trusted) fail('unsupported-version');
  const response = await fetch(new URL('./packages/' + trusted.filename, import.meta.url), { credentials: 'omit', redirect: 'error', signal });
  if (!response.ok || !response.body) fail('package-download-failed');
  const reader = response.body.getReader(), buffer = new Uint8Array(trusted.packageBytes); let offset = 0;
  try {
    for (;;) { const { value, done } = await reader.read(); if (done) break; if (value.length > buffer.length - offset) { await reader.cancel(); fail('package-size-or-type'); } buffer.set(value, offset); offset += value.length; }
  } finally { reader.releaseLock(); }
  if (offset !== buffer.length) fail('package-size-or-type');
  return buffer;
}
