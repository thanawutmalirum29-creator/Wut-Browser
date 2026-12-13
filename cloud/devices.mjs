import { createHash, createPublicKey, randomBytes, scrypt, timingSafeEqual, verify } from 'node:crypto'
import { openSync, fstatSync, readFileSync, closeSync, constants } from 'node:fs'
import { isAbsolute } from 'node:path'
import { promisify } from 'node:util'

const derive = promisify(scrypt)
export async function pinVerifier(pin, salt = randomBytes(16).toString('hex')) {
  if (typeof pin !== 'string' || !/^\d{6}$/.test(pin) || !/^[a-f0-9]{32}$/.test(salt)) throw new Error('Invalid PIN configuration')
  const hash = await derive(pin, Buffer.from(salt, 'hex'), 32)
  return salt + '.' + hash.toString('hex')
}

const random = () => randomBytes(32).toString('base64url')
export const fingerprint = raw => createHash('sha256').update(raw).digest('hex')
export function privateJson(path) {
  if (!isAbsolute(path)) throw new Error('Use an absolute private config path')
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size > 1024 * 1024 || (process.platform !== 'win32' && stat.mode & 0o077)) {
      throw new Error('Check private config permissions')
    }
    try { return JSON.parse(readFileSync(fd, 'utf8')) }
    catch { throw new Error('Invalid private configuration') }
  } finally { closeSync(fd) }
}

// A public deployment never accepts a bare PIN. The operator approves the
// fingerprint out of band. The corresponding non-exportable P-256 private key
// stays on the device. Challenges and grants are scoped to this server + origin.
export function deviceAuth(server, config, now = Date.now) {
  const challenges = new Map(), tokens = new Map(), attempts = new Map()
  function approved(id) {
    try {
      const data = config()
      return Array.isArray(data.approved) && data.approved.includes(id) && typeof data.verifier === 'string' &&
        /^[a-f0-9]{32}\.[a-f0-9]{64}$/.test(data.verifier) ? data.verifier : undefined
    } catch { return undefined }
  }
  function lookup(token, origin, kind) {
    const grant = tokens.get(token)
    if (grant?.kind === kind && grant.expires > now() && grant.origin === origin && approved(grant.id)) return grant
  }
  function issue(id, origin, until = now() + 86400000) {
    const token = random(), refresh = random(), expiresAt = Math.min(until, now() + 900000)
    tokens.set(token, { origin, id, kind: 'access', expires: expiresAt })
    tokens.set(refresh, { origin, id, kind: 'refresh', access: token, expires: until })
    return { token, refresh, expiresAt }
  }
  async function exchange(origin, body) {
    const time = now()
    for (const table of [challenges, tokens]) for (const [id, entry] of table) if (entry.expires <= time) table.delete(id)
    if (body?.action === 'refresh') {
      const grant = lookup(body.refresh, origin, 'refresh')
      if (!grant) return
      tokens.delete(body.refresh)
      tokens.delete(grant.access)
      return issue(grant.id, origin, grant.expires)
    }
    const { publicKey, action, nonce, pin, signature } = body ?? {}
    if (typeof publicKey !== 'string' || publicKey.length > 160) return
    const raw = Buffer.from(publicKey, 'base64')
    const id = fingerprint(raw)
    const expected = approved(id)
    if (!expected) return
    if (action === 'challenge') {
      if (challenges.size >= 256) return { limited: true }
      const nonce = random()
      challenges.set(nonce, { id, origin, expires: time + 60000 })
      return { nonce }
    }
    const challenge = challenges.get(nonce)
    if (action !== 'login' || !challenge || challenge.id !== id || challenge.origin !== origin) return
    challenges.delete(nonce)
    const key = createPublicKey({ format: 'der', type: 'spki', key: raw })
    if (key.asymmetricKeyDetails?.namedCurve !== 'prime256v1' || typeof signature !== 'string' ||
        !verify('sha256', Buffer.from(JSON.stringify([server, origin, nonce])), { key, dsaEncoding: 'ieee-p1363' },
          Buffer.from(signature, 'base64'))) return
    const times = (attempts.get(id) ?? []).filter(t => t > time - 3600000)
    if (times.length >= 30 || times.at(-5) > time - 300000 || tokens.size >= 4096) return { limited: true }
    attempts.set(id, [...times, time])
    if (typeof pin !== 'string' || !/^\d{6}$/.test(pin)) return
    const actual = await pinVerifier(pin, expected.slice(0,32))
    if (!timingSafeEqual(Buffer.from(expected), Buffer.from(actual)) || approved(id) !== expected) return
    attempts.delete(id)
    return issue(id, origin)
  }
  return {
    authorize: (token, origin) => lookup(token, origin, 'access')?.id,
    allowed: id => !!approved(id),
    exchange
  }
}
