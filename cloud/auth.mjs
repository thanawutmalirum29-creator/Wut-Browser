import { randomBytes, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'

const keyPattern = /^[A-Za-z0-9_-]{32,128}$/
const pinPattern = /^[0-9]{6}$/
const minute = 60_000

function privateAddress(address) {
  if (isIP(address) === 4) {
    const [a, b] = address.split('.').map(Number)
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
  }
  return isIP(address) === 6 && !address.includes('%') && (address === '::1' || /^f[cd][0-9a-f]{2}:/i.test(address))
}

// The production HTTP listener binds only to 127.0.0.1. With a TLS origin,
// the *single* local proxy must overwrite X-Forwarded-For and -Proto and
// restrict ingress to authorized private machines. Never trust a proxy chain.
function clientAddress(req, proxy) {
  if (req.socket?.remoteAddress !== '127.0.0.1') return null
  const headers = req.headers
  if (['forwarded', 'via', 'cf-connecting-ip', 'x-real-ip'].some(h => h in headers)) return null
  if (!proxy) {
    if (Object.keys(headers).some(h => h.startsWith('x-forwarded-'))) return null
    return req.socket.remoteAddress
  }
  const ip = headers['x-forwarded-for']
  return headers['x-forwarded-proto'] === 'https' && privateAddress(ip) ? ip : null
}

export function configureAuth(env, publicOrigin) {
  const keys = (env.WUT_KEYS ?? '').split(',')
  if (keys.some(k => !keyPattern.test(k)) || new Set(keys).size !== keys.length) {
    throw new Error('Set WUT_KEYS to distinct random base64url tokens (32–128 characters), separated by commas')
  }
  const pin = env.WUT_PAIRING_PIN
  if (pin !== undefined || env.WUT_PRIVATE_PAIRING === '1') {
    const hostname = publicOrigin && new URL(publicOrigin).hostname.replace(/^\[|\]$/g, '')
    if (env.WUT_PRIVATE_PAIRING !== '1' || typeof pin !== 'string' || !pinPattern.test(pin) ||
        (hostname && !privateAddress(hostname))) {
      throw new Error('Pairing needs WUT_PRIVATE_PAIRING=1, a six-digit WUT_PAIRING_PIN and loopback or a private IP origin')
    }
  }

  // Per-listener state. All clients share the attempt budget, so rotating IPs
  // cannot bypass throttling. The long-key path remains available on lockout.
  return function createAuth(now = Date.now) {
    const attempts = []
    const grants = new Map()
    const privateClient = req => pin ? clientAddress(req, !!publicOrigin) : null

    function pair(req, body) {
      const address = privateClient(req)
      if (!address) return { status: 403 }
      const time = now()
      while (attempts.length && time - attempts[0] >= 60 * minute) attempts.shift()
      // Five attempts per five minutes, thirty per hour. Count successes
      // too, bounding token storage and avoiding reset by another player.
      const blockedUntil = Math.max(
        attempts.length >= 5 ? attempts.at(-5) + 5 * minute : 0,
        attempts.length >= 30 ? attempts[0] + 60 * minute : 0
      )
      if (blockedUntil > time) return { status: 429, retryAfter: Math.ceil((blockedUntil - time) / 1000) }
      attempts.push(time)
      if (typeof body?.pin !== 'string' || !pinPattern.test(body.pin) || Object.keys(body).length !== 1 ||
          !timingSafeEqual(Buffer.from(body.pin), Buffer.from(pin))) return { status: 401 }
      for (const [id, grant] of grants) if (grant.expiresAt <= time) grants.delete(id)
      const token = randomBytes(32).toString('base64url')
      const expiresAt = time + 15 * minute
      grants.set(token, { address, origin: req.headers.origin, expiresAt })
      return { status: 200, body: { token, expiresAt } }
    }

    function authorize(req, token) {
      if (!token || !keyPattern.test(token)) return null
      if (keys.some(k => k.length === token.length && timingSafeEqual(Buffer.from(k), Buffer.from(token)))) return 'key'
      const grant = grants.get(token)
      if (!grant || now() >= grant.expiresAt || req.headers.origin !== grant.origin ||
          privateClient(req) !== grant.address) return null
      return 'paired'
    }
    return { pair, authorize, privateClient }
  }
}
