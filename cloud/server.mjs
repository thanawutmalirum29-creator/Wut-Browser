import { createServer } from 'node:http'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { launchGame } from './host.mjs'

const android = 'https://wut-cloud.invalid'
const player = new URL('../app/src/main/assets/cloud/', import.meta.url)
const pages = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/player.css', ['player.css', 'text/css']],
  ['/player.js', ['player.js', 'application/javascript']]
])
const api = new Set(['/api/config', '/api/play', '/api/stop'])
const keyPattern = /^[A-Za-z0-9_-]{32,128}$/
function same(a, b) {
  return typeof a === 'string' && keyPattern.test(a) && a.length === b.length &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
}

// URLs are deployment configuration. The receiver only ever sees IDs and titles.
function catalog(json) {
  const games = new Map([['orbit-catch', { id: 'orbit-catch', title: 'Orbit Catch' }]])
  const entries = JSON.parse(json ?? '[]')
  if (!Array.isArray(entries)) throw new Error('WUT_GAMES must be a JSON array')
  for (const { id, title, url } of entries) {
    const target = new URL(url)
    if (typeof id !== 'string' || !/^[a-z0-9-]{1,64}$/.test(id) || games.has(id) ||
        typeof title !== 'string' || !title.trim() || title.length > 80 ||
        target.protocol !== 'https:' || target.username || target.password || target.hostname.endsWith('.invalid')) {
      throw new Error('Each game needs a unique ID, a title and an HTTPS URL without credentials')
    }
    games.set(id, { id, title, url: target.href })
  }
  return games
}

export function config(env) {
  const keys = (env.WUT_KEYS ?? '').split(',')
  if (keys.some(k => !keyPattern.test(k)) || new Set(keys).size !== keys.length) {
    throw new Error('Set WUT_KEYS to distinct random base64url tokens (32–128 characters), separated by commas')
  }
  const port = Number(env.PORT ?? 3000)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT')
  const publicOrigin = env.WUT_ORIGIN
  if (publicOrigin && (!publicOrigin.startsWith('https://') || new URL(publicOrigin).origin !== publicOrigin)) {
    throw new Error('WUT_ORIGIN must be an exact HTTPS origin, e.g. https://play.example.org')
  }
  const stun = env.WUT_STUN
  const turn = env.WUT_TURN
  const secret = env.WUT_TURN_SECRET
  const relay = env.WUT_RELAY_ONLY === '1'
  if ((stun && !/^stuns?:[^\s/@]+$/.test(stun)) || (turn && !/^turns?:[^\s/@]+$/.test(turn)) ||
      Boolean(turn) !== Boolean(secret) || (turn && secret.length < 24) || (relay && !turn)) {
    throw new Error('Invalid STUN or TURN settings. Relay mode needs a TURN URL and a shared secret.')
  }
  return {
    port, publicOrigin, keys, games: catalog(env.WUT_GAMES),
    executablePath: env.WUT_CHROMIUM || '/usr/bin/chromium',
    // Production listeners always require the browser sandbox.
    sandbox: true,
    rtc() {
      const iceServers = stun ? [{ urls: stun }] : []
      if (turn) {
        // coturn REST credentials are separate for each peer and valid for one day.
        const username = Math.ceil(Date.now() / 1000 + 86400) + ':' + randomBytes(12).toString('hex')
        const credential = createHmac('sha1', secret).update(username).digest('base64')
        iceServers.push({ urls: turn, username, credential })
      }
      return { iceServers, iceTransportPolicy: relay ? 'relay' : 'all' }
    }
  }
}

async function readOffer(req, games) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > 64 * 1024) return null
    chunks.push(chunk)
  }
  const value = JSON.parse(Buffer.concat(chunks).toString())
  if (!games.has(value?.game) || Object.keys(value).some(k => !['game', 'sdp', 'audio'].includes(k)) ||
      typeof value.sdp !== 'string' || !value.sdp.startsWith('v=0\r\n')) return null
  const { audio = false } = value
  if (typeof audio !== 'boolean' || audio !== /^m=audio /m.test(value.sdp)) return null
  return { game: games.get(value.game), audio, offer: { type: 'offer', sdp: value.sdp } }
}

export function createHost(options, launch = launchGame) {
  const sessions = new Map()
  const games = Array.from(options.games.values(), ({ id, title }) => ({ id, title }))
  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, async (req, res) => {
    const reply = (status, body = {}) => {
      if (!res.destroyed) res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'")
    const origin = options.publicOrigin ?? 'http://127.0.0.1:' + server.address().port
    if (req.headers.host !== new URL(origin).host) return reply(403)
    if (req.method === 'GET' && req.url === '/favicon.ico') return reply(204)
    if (req.method === 'GET' && pages.has(req.url)) {
      const [file, type] = pages.get(req.url)
      try {
        const bytes = await readFile(new URL(file, player))
        res.writeHead(200, { 'Content-Type': type }).end(bytes)
      } catch { reply(500) }
      return
    }
    if (!api.has(req.url)) return reply(404)
    if (req.headers.origin !== origin && req.headers.origin !== android) return reply(403)
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin)
    res.setHeader('Vary', 'Origin')
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      return reply(204)
    }
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return reply(400)
    const token = /^Bearer ([\w-]+)$/.exec(req.headers.authorization ?? '')?.[1]
    if (req.url === '/api/stop') {
      if (!token || token.length !== 43) return reply(401)
      // A peer can close before its keepalive POST arrives. Repeating stop is harmless.
      sessions.get(token)?.()
      return reply(204)
    }
    if (!options.keys.some(key => same(token, key))) return reply(401)
    if (req.url === '/api/config') return reply(200, { games, rtc: options.rtc() })
    const request = await readOffer(req, options.games).catch(() => null)
    if (!request || req.aborted || res.destroyed) return reply(400)
    const controller = new AbortController()
    const { signal } = controller
    function end() {
      if (signal.aborted) return
      clearTimeout(handshake)
      controller.abort()
      sessions.delete(stopKey)
    }
    // Reap incomplete negotiations only. Connected players have no idle or play limit.
    const handshake = setTimeout(end, 40_000)
    const connected = () => clearTimeout(handshake)
    const stopKey = randomBytes(32).toString('base64url')
    sessions.set(stopKey, end)
    res.once('close', () => { if (!res.writableFinished) end() })
    try {
      const answer = await launch({
        executablePath: options.executablePath, sandbox: options.sandbox,
        ...request, rtc: options.rtc(), connected, end, signal
      })
      if (signal.aborted) return reply(503)
      reply(200, { answer, stopKey })
    } catch {
      end()
      reply(503)
    }
  })
  return { server, shutdown: () => { server.close(); for (const stop of sessions.values()) stop() } }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = config(process.env)
  const { server, shutdown } = createHost(options)
  server.listen(options.port, '127.0.0.1', () => {
    console.log('Wut Cloud Play 0.1.4 · ' + (options.publicOrigin ?? 'http://127.0.0.1:' + options.port))
  })
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
}
