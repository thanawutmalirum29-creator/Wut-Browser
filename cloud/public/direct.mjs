// The direct listener lives in the supervised host. Only Caddy can reach the
// Unix socket. Only the local operator can assign update rights.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { isIP } from 'node:net'
import ipaddr from 'ipaddr.js'
import { readdirSync } from 'node:fs'
import { WebSocketServer } from 'ws'
import { command, digest, hex, result, telemetry } from './protocol.mjs'
import { exactOrigin, rateLimit, read } from './server.mjs'
import pkg from './package.json' with { type: 'json' }

const random = () => randomBytes(32).toString('hex')
const protocol = 'wut-direct-v1'
const scope = 'tabs'
const ttl = 10 * 60_000
const equal = (a, b) => hex(a) && hex(b) && timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'))

export function publicAddress(value) {
  if (!isIP(value) || value === '168.63.129.16' || value.includes('%')) return false
  const ip = ipaddr.parse(value)
  return ip.range() === 'unicast' && (ip.kind() === 'ipv4' || ip.match(ipaddr.parse('2000::'), 3))
}

export function endpoint(origin) {
  if (typeof origin === 'string' && origin.length < 262 && exactOrigin(origin)) {
    const { hostname, port } = new URL(origin)
    const dns = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(hostname) &&
      !/\.(?:localhost|local|lan|internal|home|arpa|invalid)$/.test(hostname)
    if (!port && (dns || (isIP(hostname) === 4 && publicAddress(hostname)))) return origin
  }
  throw Error('Expected a public HTTPS hostname or IPv4 address')
}

export function pairing({ state, origin, id, revision, now = Date.now }) {
  endpoint(origin)
  if (!hex(id) || !revision) throw Error('Host disabled')
  const live = () => state.intent() === revision
  const generation = () => state.read('direct-generation') ?? revision
  const record = token => ({ key: digest(token), origin, id, revision, generation: generation() })
  const valid = row => live() && row?.origin === origin && row.id === id && row.revision === revision &&
    row.generation === generation() && hex(row.key)
  function lookup(handle) {
    if (!hex(handle)) return
    const invite = state.read('direct-invite')
    if (valid(invite) && invite.expires > now() && invite.expires <= now() + ttl && equal(digest(invite.key), handle)) {
      return { ...invite, invite: true }
    }
    const row = state.read('direct-' + handle)
    if (valid(row) && equal(digest(row.key), handle)) return row
  }
  // A tab grant alone never confers maintenance rights. The grant must
  // still be live, including after a local revoke or a consent change.
  function owner(handle) {
    const grant = lookup(handle)
    return !!grant && !grant.invite && state.read('update-owner')?.handle === handle
  }
  function pending() {
    const row = state.read('update-request')
    return row && hex(row.nonce) && hex(row.handle) && row.expires > now() &&
      row.expires <= now() + 900000 && owner(row.handle) ? row : null
  }
  return {
    owner, pending,
    delegate(device) {
      if (device === 'off') {
        state.write('update-owner', {})
        state.write('update-request', {})
        return
      }
      if (!/^[a-f0-9]{16}$/.test(device)) throw Error('Expected a local device fingerprint')
      const matches = readdirSync(state.directory).flatMap(file => {
        const handle = /^direct-([a-f0-9]{64})\.json$/.exec(file)?.[1]
        const grant = handle?.startsWith(device) && lookup(handle)
        return grant && !grant.invite ? [handle] : []
      })
      if (matches.length !== 1) throw Error('Unknown device')
      state.write('update-request', {})
      state.write('update-owner', {handle:matches[0]})
    },
    requestUpdate(handle) {
      if (!owner(handle) || pending()) return false
      state.write('update-request', {handle, nonce:random(), expires:now()+900000})
      return true
    },
    finishUpdate(nonce, status) {
      if (!hex(nonce) || state.read('update-request')?.nonce !== nonce ||
          !['current','failed','restored','installed'].includes(status)) return false
      state.write('update-request', {status})
      return true
    },
    updateStatus(handle) {
      if (!owner(handle)) return {}
      const status = state.read('update-request')?.status
      return {updateAllowed:true,updateState:pending() ? 'pending' :
        ['current','failed','restored','installed'].includes(status) ? status : 'ready'}
    },
    probe() {
      if (!live()) throw Error('Host disabled')
      const secret = random()
      state.write('direct-probe', { ...record(secret), expires: now() + 15000 })
      return secret
    },
    issue() {
      if (!live()) throw Error('Host disabled')
      const token = random()
      const expires = now() + ttl
      state.write('direct-invite', { ...record(token), expires })
      return 'WUT1.' + Buffer.from(JSON.stringify({ protocol, origin, id, token, expires, scope })).toString('base64url')
    },
    // This fingerprint identifies a grant locally. It cannot authenticate a tab.
    devices() {
      return readdirSync(state.directory).flatMap(file => {
        const handle = /^direct-([a-f0-9]{64})\.json$/.exec(file)?.[1]
        if (!handle) return []
        const row = lookup(handle)
        return row && !row.invite ? [{ device: handle.slice(0, 16), pairedAt: row.pairedAt ?? null }] : []
      })
    },
    revoke(device) {
      if (device !== undefined) {
        if (!/^[a-f0-9]{16}$/.test(device)) throw Error('Invalid device')
        const matches = readdirSync(state.directory).filter(file =>
          /^direct-[a-f0-9]{64}\.json$/.test(file) && file.startsWith('direct-' + device))
        if (matches.length !== 1 || !lookup(matches[0].slice(7, -5))) throw Error('Unknown device')
        state.write(matches[0].slice(0, -5), null)
        return
      }
      state.write('direct-generation', random())
      state.write('direct-invite', null)
    },
    proof(channel, request) {
      if (!hex(request?.nonce) || request.id !== id) return
      // The local installer checks both public routes before rotating an
      // invitation. Its short-lived probe cannot be redeemed or open tabs.
      const probe = state.read('direct-probe')
      const row = valid(probe) && probe.expires > now() && equal(digest(probe.key), request.handle)
        ? probe : lookup(request.handle)
      if (!row) return
      const text = [protocol, channel, origin, id, request.nonce].join('|')
      return { id, proof: createHmac('sha256', row.key).update(text).digest('hex') }
    },
    redeem(token, seed) {
      if (!hex(token) || (seed !== undefined && !hex(seed))) return
      const invite = lookup(digest(digest(token)))
      if (!invite?.invite || !equal(invite.key, digest(token))) return
      // One process owns the socket. No await between check and consumption.
      state.write('direct-invite', null)
      // Both ends can compute this device's grant before the POST returns.
      // Neither the invitation nor the independent client seed is retained.
      // A replay still fails the same synchronous, one-use check above.
      const grant = seed ? digest([protocol, 'grant', origin, id, token, seed].join('|')) : random()
      const row = { ...record(grant), pairedAt: now() }
      if (row.generation !== invite.generation || !live()) return
      state.write('direct-' + digest(row.key), row)
      return { id, grant, scope }
    },
    authorized(token) {
      if (!hex(token)) return
      const handle = digest(digest(token))
      const grant = lookup(handle)
      if (grant && !grant.invite && equal(grant.key, digest(token))) return handle
    },
    active(handle) {
      const row = lookup(handle)
      return !!row && !row.invite
    }
  }
}

export function directServer({ origin, id, pairs, pool, metrics, report, playerOrigins = [], now = Date.now }) {
  endpoint(origin)
  if (!playerOrigins.every(exactOrigin)) throw Error('Untrusted player origin')
  const allowed = new Set(['https://wut-cloud.invalid', 'https://wut-browser-web.pages.dev', 'wut://app', ...playerOrigins])
  // Each visible Direct tab renews its WSS challenge every 20 s. Eight
  // simultaneous tabs must not drain the slower gateway registration bucket.
  const rate = rateLimit(now, { agentPerSecond: 1 })
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false })
  const challenges = new Map()
  const connected = new Map()
  const verified = new Map()
  const fresh = (map, key, ttl) => map.has(key) && now() - map.get(key) >= 0 && now() - map.get(key) <= ttl
  const prune = (map, ttl) => {
    for (const key of map.keys()) if (!fresh(map, key, ttl)) map.delete(key)
  }
  const active = new Map()
  let opening = 0
  const address = req => {
    const h = req.headers
    if (h.host !== new URL(origin).host || h.forwarded || h['x-forwarded-proto'] !== 'https' ||
        (h.origin && !allowed.has(h.origin))) return
    if (h['x-forwarded-for'] && isIP(h['x-forwarded-for'])) return h['x-forwarded-for']
  }
  const sweep = setInterval(() => {
    rate.sweep()
    prune(challenges, 12000)
    prune(connected, 45000)
    for (const [handle, at] of verified) if (now() - at > 45000 || !pairs.active(handle)) verified.delete(handle)
    for (const [session, item] of active) {
      if (!pairs.active(item.handle)) {
        active.delete(session)
        pool.execute({ op: 'close', session }).catch(() => {})
      } else if (now() - item.at > 180000) active.delete(session)
    }
    report(verified.size ? 'Online' : 'Unreachable')
  }, 3000).unref()
  const server = createServer({ headersTimeout: 10000, requestTimeout: 15000, maxHeaderSize: 8192 }, async (req, res) => {
    const reply = (status, data = {}) => {
      if (!res.destroyed) res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" }).end(JSON.stringify(data))
    }
    const ip = address(req)
    if (!ip) return reply(403)
    if (req.headers.origin) {
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin)
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
      res.setHeader('Access-Control-Max-Age', '600')
    }
    if (!rate.allow(ip, 'traffic')) return reply(429)
    if (req.method === 'OPTIONS') return reply(204)
    const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization)?.[1]
    try {
      const post = req.method === 'POST' && /^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')
      if (post && req.url === '/v1/direct/probe') {
        const request = await read(req)
        const proof = pairs.proof('https', request)
        if (proof) {
          if (challenges.size >= 1024) return reply(429)
          challenges.set(request.handle + request.nonce, now())
        }
        return proof ? reply(200, request.features === true
          ? { ...proof, version: pkg.version, seededGrant: true, time: now() } : proof) : reply(403)
      }
      if (post && req.url === '/v1/direct/pair') {
        if (!rate.allow(ip, 'open')) return reply(429)
        const body = await read(req)
        const grant = body?.id === id && token && fresh(connected, digest(digest(token)), 45000) && pairs.redeem(token, body.seed)
        return grant ? reply(200, grant) : reply(403)
      }
      const handle = pairs.authorized(token)
      if (!handle) return reply(403)
      if (req.method === 'GET' && req.url.split('?')[0] === '/v1/hosts') {
        if (!fresh(connected, handle, 45000)) return reply(503)
        const host = telemetry(await metrics())
        if (!host || !pairs.active(handle)) return reply(503)
        verified.set(handle, connected.get(handle))
        return reply(200, { hosts: [{ ...host, id, version: pkg.version, status: 'Online', ...pairs.updateStatus?.(handle) }],
          recommended: host.unbounded || host.sessions < host.capacity ? id : null })
      }
      if (post && req.url === '/v1/direct/update') {
        if (!fresh(connected, handle, 45000) || !pairs.owner?.(handle)) return reply(403)
        const body = await read(req)
        if (body?.id !== id || body.action !== 'update' || Object.keys(body).length !== 2) return reply(400)
        const host = telemetry(await metrics())
        if (!host || host.sessions || active.size || opening || !pairs.requestUpdate(handle)) return reply(409)
        return reply(200, { queued: true })
      }
      if (!post || req.url !== '/v1/session') return reply(404)
      const body = await read(req)
      const cmd = command(body)
      if (!cmd || body.host !== id || !pairs.active(handle)) return reply(400)
      if (cmd.op === 'open' && !rate.allow(ip, 'open')) return reply(429)
      if (cmd.op !== 'close') {
        if (!fresh(connected, handle, 45000)) return reply(503)
        verified.set(handle, connected.get(handle))
      }
      if (cmd.op === 'open') {
        if (pairs.pending?.()) return reply(409)
        opening++
      }
      const session = digest([id, handle, body.id, body.token].join(':'))
      try {
        const value = await pool.execute({ ...cmd, session })
        if (!pairs.active(handle)) {
          await pool.execute({ op: 'close', session }).catch(() => {})
          return reply(403)
        }
        if (cmd.op === 'close') active.delete(session)
        else active.set(session, { handle, at: now() })
        const data = result(cmd, value)
        return data ? reply(200, data) : reply(502)
      } catch (e) {
        return reply(({ busy: 429, gone: 410, invalid: 400, recovering: 503 })[e.message] || 502)
      }
      finally { if (cmd.op === 'open') opening-- }
    } catch { reply(400) }
  })
  server.maxConnections = 512
  server.on('upgrade', (req, socket, head) => {
    const ip = address(req)
    if (!ip || req.url !== '/v1/direct/probe' || sockets.clients.size >= 128 || !rate.allow(ip, 'agent')) {
      return socket.destroy()
    }
    sockets.handleUpgrade(req, socket, head, ws => {
      const timer = setTimeout(() => ws.terminate(), 7000)
      ws.on('error', () => ws.terminate())
      ws.once('close', () => clearTimeout(timer))
      ws.once('message', (data, binary) => {
        try {
          const request = JSON.parse(data.toString())
          const proof = !binary && pairs.proof('wss', request)
          const key = request.handle + request.nonce
          if (!proof || !fresh(challenges, key, 12000)) return ws.terminate()
          challenges.delete(key)
          connected.set(request.handle, now())
          ws.send(JSON.stringify(proof), () => ws.close())
        } catch { ws.terminate() }
      })
    })
  })
  server.shutdown = () => {
    clearInterval(sweep)
    for (const ws of sockets.clients) ws.terminate()
    sockets.close()
    server.close()
    server.closeAllConnections()
  }
  return server
}
