import { FILE_LIMITS, LocalFilesError } from './types';
import type { Namespace } from './types';

const controls = /[\p{Cc}\p{Cf}]/u;
const identifiers = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const HASH = /^[0-9a-f]{64}$/;
const encoder = new TextEncoder();
export function problem(code: string, message: string): never { throw new LocalFilesError(code, message); }
export function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype)
    return problem('corrupt', `Malformed ${label}; existing files were preserved.`);
  return value as Record<string, unknown>;
}
export function fields(value: Record<string, unknown>, expected: readonly string[]): void {
  if (Object.keys(value).length !== expected.length || Object.keys(value).some(key => !expected.includes(key)))
    problem('corrupt', 'Unrecognized local-file record fields; existing files were preserved.');
}
export function schema(value: unknown): void {
  if (typeof value === 'number' && value > 1) problem('future-schema', 'A newer local-file schema is present. Existing files were preserved.');
  if (value !== 1) problem('corrupt', 'Invalid local-file schema. Existing files were preserved.');
}
export function identifier(value: unknown): string {
  if (typeof value !== 'string' || !identifiers.test(value)) problem('invalid-input', 'Use an identifier of 1–96 ASCII letters, digits, underscores or hyphens.');
  return value as string;
}
export function namespace(value: Namespace): Namespace {
  const v = object(value, 'namespace'); fields(v, ['profileId', 'gameId']);
  return { profileId: identifier(v.profileId), gameId: identifier(v.gameId) };
}
export function namespaceKey(value: Namespace): string { const n = namespace(value); return JSON.stringify([n.profileId, n.gameId]); }
export function parseNamespaceKey(value: unknown): Namespace {
  if (typeof value !== 'string') return problem('corrupt', 'Invalid namespace key.');
  let pair: unknown;
  try { pair = JSON.parse(value); } catch { return problem('corrupt', 'Invalid namespace key.'); }
  if (!Array.isArray(pair) || pair.length !== 2) return problem('corrupt', 'Invalid namespace key.');
  const n = { profileId: identifier(pair[0]), gameId: identifier(pair[1]) };
  if (namespaceKey(n) !== value) problem('corrupt', 'Noncanonical namespace key.');
  return n;
}
export function title(value: unknown): string {
  if (typeof value !== 'string' || controls.test(value) || !value.trim() || value.trim().length > 120)
    return problem('invalid-input', 'Use a game title of 1–120 characters without control characters.');
  return value.trim();
}
/** Relative POSIX paths; no aliases, URL decoding, platform separators, or parent traversal. */
export function normalizePath(value: unknown): string {
  if (typeof value !== 'string' || !value || controls.test(value) || /[\\:?#]/.test(value))
    return problem('invalid-path', 'Use a relative file path without controls, backslashes, URL queries or drive names.');
  const path = value.normalize('NFC');
  if (encoder.encode(path).length > FILE_LIMITS.maxPathBytes || path.split('/').some(part => !part || part === '.' || part === '..') || /%(?:2e|2f|5c|00)/i.test(path))
    return problem('invalid-path', 'Empty segments, traversal and encoded path separators are not allowed.');
  return path;
}
export function mediaType(value: unknown = 'application/octet-stream'): string {
  if (typeof value !== 'string' || value.length > 120 || !/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(value))
    return problem('invalid-input', 'Use a MIME type without parameters or control characters.');
  return value.toLowerCase();
}
export function timestamp(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) return problem('corrupt', 'Invalid saved time or size.');
  return value as number;
}
export function uuid(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) return problem('corrupt', 'Invalid owned file identifier.');
  return value;
}
export function hash(value: unknown): string {
  if (typeof value !== 'string' || !HASH.test(value)) return problem('invalid-input', 'An exact lowercase SHA-256 digest is required.');
  return value;
}
export function copyBytes(value: Uint8Array | ArrayBuffer, limit = FILE_LIMITS.maxFileBytes): Uint8Array<ArrayBuffer> {
  if (!(value instanceof Uint8Array) && !(value instanceof ArrayBuffer)) return problem('invalid-input', 'Supply selected or owned bytes, not a remote address.');
  if (value.byteLength > limit) return problem('size-limit', `The byte limit is ${limit}.`);
  return value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(value.slice(0));
}
export async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
}
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(binary);
}
export function fromBase64(value: unknown, size: number): Uint8Array<ArrayBuffer> {
  // A linear character scan avoids a repeated-group regexp over a large archive file.
  if (typeof value !== 'string' || value.length !== Math.ceil(size / 3) * 4 || /[^A-Za-z0-9+/=]/.test(value)
    || value.indexOf('=') !== -1 && value.indexOf('=') < value.length - (size % 3 === 1 ? 2 : size % 3 === 2 ? 1 : 0))
    return problem('invalid-archive', 'Noncanonical archive bytes.');
  const binary = atob(value), bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  if (bytes.length !== size || toBase64(bytes) !== value) problem('invalid-archive', 'Archive byte count differs from its declaration.');
  return bytes;
}
