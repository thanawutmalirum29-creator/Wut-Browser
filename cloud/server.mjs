import { createServer } from 'node:http'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { providerCatalog } from './directory.mjs'
import { gateway } from './gateway.mjs'
import { deviceAuth, privateJson, fingerprint } from './devices.mjs'
import { orderedControl } from './control.mjs'
import { launchSnapshot, readSnapshot } from './snapshot.mjs'
import { inputLeaseMs, launchGame } from './host.mjs'
import { configureAuth } from './auth.mjs'
import { catalog, channel } from './updates.mjs'
import { capacity, monitor, runtimeConfig } from './runtime.mjs'

const android = 'https://wut-cloud.invalid'
const player = new URL('../app/src/main/assets/cloud/', import.meta.url)
const pages = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/player.css', ['player.css', 'text/css']],
  ['/layout.js', ['layout.js', 'application/javascript']],
  ['/pool.js', ['pool.js', 'application/javascript']],
  ['/accounts.js', ['accounts.js', 'application/javascript']],
  ['/manager.js', ['manager.js', 'application/javascript']],
  ['/rtc.js', ['rtc.js', 'application/javascript']],
  ...['editor.js','keyboard.js','devices.js','remote.js'].map(file => ['/' + file, [file, 'application/javascript']]),
  ['/player.js', ['player.js', 'application/javascript']]
])
const api = new Set(['/api/device', '/api/config', '/api/snapshot', '/api/frame', '/api/control', '/api/play', '/api/stop', '/api/pair', '/api/resume', '/api/health', '/api/reserve'])
const inputCapability = session => ({
  ...(session.control && { controlSync: true }),
  ...(session.inputLeaseMs === inputLeaseMs && { inputLeaseMs })
})
function exactOrigin(value) {
  if (!value.startsWith('https://') || value.includes('*') || !URL.canParse(value)) return false
  const url = new URL(value)
  return url.origin === value && url.port !== '0'
}

export function config(input) {
  const env = { ...input }
  for (const name of ['WUT_KEYS', 'WUT_DRAIN_KEY', 'WUT_TURN_SECRET']) {
    const file = env[name + '_FILE']
    if (!file) continue
    if (env[name]) throw new Error('Set either a secret file or the corresponding value')
    env[name] = readFileSync(file, 'utf8').trim()
  }
  const port = Number(env.PORT ?? 3000)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT')
  // Only a Pod explicitly exposing this HTTP port can opt in to a non-loopback
  // listener. The proxy terminates TLS. Never publish this port as direct TCP.
  const proxyPod = env.WUT_RUNPOD_HTTP === '1'
  if (proxyPod) {
    if (!/^[a-z0-9-]+$/.test(env.RUNPOD_POD_ID ?? '') || env.WUT_PAIRING_PIN !== undefined ||
        env.WUT_PRIVATE_PAIRING || env.WUT_RELAY_ONLY !== '1' ||
        !/^(?:turns:[^?]+|turns?:[^?]+\?transport=tcp)$/.test(env.WUT_TURN ?? '')) {
      throw new Error('Runpod HTTP requires a Pod ID, external TURN relay and no PIN')
    }
    const podOrigin = 'https://' + env.RUNPOD_POD_ID + '-' + port + '.proxy.runpod.net'
    if (env.WUT_ORIGIN && env.WUT_ORIGIN !== podOrigin) throw new Error('Unexpected Pod origin')
    env.WUT_ORIGIN = podOrigin
    env.WUT_MACHINE_ID ??= env.RUNPOD_POD_ID
  }
  const publicOrigin = env.WUT_ORIGIN
  if (publicOrigin !== undefined && !exactOrigin(publicOrigin)) {
    throw new Error('WUT_ORIGIN must be an exact HTTPS origin, e.g. https://play.example.org')
  }
  const players = env.WUT_PLAYER_ORIGINS ? env.WUT_PLAYER_ORIGINS.split(',') : []
  if (!players.every(exactOrigin)) throw new Error('WUT_PLAYER_ORIGINS requires comma-separated exact HTTPS origins')
  const maxHeight = Number(env.WUT_MAX_HEIGHT ?? 720)
  const maxFps = Number(env.WUT_MAX_FPS ?? 30)
  if (![720, 1080].includes(maxHeight) || ![30, 60].includes(maxFps)) {
    throw new Error('Set WUT_MAX_HEIGHT to 720 or 1080 and WUT_MAX_FPS to 30 or 60')
  }
  const games = catalog(JSON.parse(env.WUT_GAMES ?? '[]'))
  const createAuth = configureAuth(env, publicOrigin)
  if (env.WUT_DEVICE_AUTH_FILE && !publicOrigin) throw new Error('Device login requires WUT_ORIGIN')
  const devices = env.WUT_DEVICE_AUTH_FILE && deviceAuth(publicOrigin, () => privateJson(env.WUT_DEVICE_AUTH_FILE))
  const registry = env.WUT_GATEWAY_FILE && gateway(() => privateJson(env.WUT_GATEWAY_FILE))
  if (registry && (!publicOrigin || env.WUT_KEYS.split(',').some(registry.accepts) ||
    (env.WUT_DRAIN_KEY && registry.accepts(env.WUT_DRAIN_KEY)))) throw new Error('Gateway requires HTTPS and separate agent credentials')
  const stun = env.WUT_STUN
  const turn = env.WUT_TURN
  const secret = env.WUT_TURN_SECRET
  const relay = env.WUT_RELAY_ONLY === '1'
  if ((stun && !/^stuns?:[^\s/@]+$/.test(stun)) || (turn && !/^turns?:[^\s/@]+$/.test(turn)) ||
      Boolean(turn) !== Boolean(secret) || (turn && secret.length < 24) || (relay && !turn)) {
    throw new Error('Invalid STUN or TURN settings. Relay mode needs a TURN URL and a shared secret.')
  }
  return {
    port, publicOrigin, devices, registry, bind: proxyPod ? '0.0.0.0' : '127.0.0.1', playerOrigins: new Set(players), createAuth, games,
    settings: channel(games, env.WUT_UPDATES_FILE), runtime: runtimeConfig(env),
    maxHeight, maxFps,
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

async function readJson(req, limit = 64 * 1024) {
  let size = 0
  const chunks = []
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > limit) {
      req.resume()
      return null
    }
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}

function offer(value) {
  if (typeof value?.sdp !== 'string' || !value.sdp.startsWith('v=0\r\n') ||
      /^m=audio\b/im.test(value.sdp)) return null
  return { type: 'offer', sdp: value.sdp }
}

async function readOffer(req, games) {
  const value = await readJson(req)
  if (!games.has(value?.game) || Object.keys(value).some(k => !['game', 'sdp', 'audio', 'lease'].includes(k))) return null
  // Older receivers explicitly sent false. Never accept an opt-in.
  if (value.audio !== undefined && value.audio !== false) return null
  const description = offer(value)
  return description && { lease: value.lease, game: games.get(value.game), offer: description }
}

export function createHost(options, launch = launchGame) {
  const sessions = new Map()
  const auth = options.createAuth()
  const { maxHeight, maxFps } = options
  const slots = capacity(options.runtime, sessions)
  const measure = options.measure ?? monitor(options.executablePath)
  let closing = false
  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, async (req, res) => {
    const reply = (status, body = {}) => {
      if (!res.destroyed) res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    res.setHeader('Content-Security-Policy', "default-src 'self'; connect-src 'self' https:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'")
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
    const token = /^Bearer ([\w-]+)$/.exec(req.headers.authorization ?? '')?.[1]
    if (req.url === '/internal/agent' && options.registry) {
      try {
        if (req.method !== 'POST' || req.headers.origin || req.headers['content-type'] !== 'application/json' ||
            !options.registry.accepts(token)) return reply(403)
        const data = await readJson(req, 16 * 1024 * 1024)
        const value = await options.registry.report(token, data)
        return value ? reply(200, value) : reply(403)
      } catch { return reply(400) }
    }
    // The controller can only drain an idle host. Never expose this route via CORS.
    if (req.url === '/internal/drain') {
      if (req.method !== 'POST' || req.headers.origin || req.headers['content-type'] !== 'application/json' ||
          !options.runtime.canDrain(token)) return reply(403)
      const body = await readJson(req, 256).catch(() => null)
      if (body?.id !== options.runtime.machineId) return reply(403)
      if (body.minIdle === null) return reply(200, { serverId: origin, ...slots.status() })
      if (!Number.isSafeInteger(body?.minIdle) || body.minIdle < 0) return reply(400)
      return slots.drain(body.minIdle) ? reply(200, { serverId: origin, ...slots.status() }) : reply(409)
    }
    if (!api.has(req.url)) return reply(404)
    const source = req.headers.origin
    if (source !== origin && source !== android && !options.playerOrigins.has(source)) return reply(403)
    res.setHeader('Access-Control-Allow-Origin', source)
    res.setHeader('Vary', 'Origin')
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      return reply(204)
    }
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return reply(400)
    if (req.url === '/api/device') {
      if (!options.devices) return reply(403)
      try {
        const result = await options.devices.exchange(source, await readJson(req, 2048))
        if (result?.limited) return reply(429)
        return result ? reply(200, result) : reply(401)
      } catch { return reply(401) }
    }
    if (req.url === '/api/pair') {
      const result = auth.pair(req, await readJson(req, 256).catch(() => null))
      if (result.retryAfter) res.setHeader('Retry-After', result.retryAfter)
      return reply(result.status, result.body)
    }
    if (['/api/stop','/api/resume','/api/frame','/api/control'].includes(req.url)) {
      if (!token || token.length !== 43) return reply(401)
      const session = sessions.get(token)
      if (session?.deviceId && !options.devices.allowed(session.deviceId)) { session.end(); return reply(401) }
      if (session && (session.source !== source || (session.paired && !auth.privateClient(req)))) return reply(401)
      if (req.url === '/api/stop') {
        // A peer can close before its keepalive POST arrives. Repeating stop is harmless.
        session?.end()
        return reply(204)
      }
      if (!session) return reply(401)
      if (req.url === '/api/control' || req.url === '/api/frame') {
        const body = await readJson(req, 256 * 1024).catch(() => null)
        if (body?.sessionId !== session.id || !sessions.has(token)) return reply(409)
        session.touch?.()
        if (req.url === '/api/control') {
          if (!session.control) return reply(410)
          const result = await session.control(body).catch(() => null)
          return result ? reply(200, result) : reply(409)
        }
        if (!session.frame) return reply(410)
        if (body.metadataOnly === true) return reply(204)
        const capture = body.capture
        if (capture !== undefined && (session.agent || !Number.isInteger(capture?.height) ||
            capture.height < 64 || capture.height > maxHeight || !Number.isInteger(capture.quality) ||
            capture.quality < 20 || capture.quality > 95 || !Number.isInteger(capture.fps) ||
            capture.fps < 1 || capture.fps > 10)) return reply(400)
        try {
          const frame = await session.frame(body.known, capture)
          if (!frame) return reply(204)
          if (!res.destroyed) {
            res.writeHead(200, { 'Content-Type': 'image/' + frame.format, 'X-Wut-Frame': frame.hash,
              ...(Number.isFinite(frame.captureMs) && { 'X-Wut-Capture-Ms': frame.captureMs }),
              'Access-Control-Expose-Headers': 'X-Wut-Frame, X-Wut-Capture-Ms' }).end(frame.bytes)
          }
          return
        } catch { return reply(503) }
      }
      const value = await readJson(req).catch(() => null)
      const description = offer(value)
      if (!description || Object.keys(value).length !== 1 || req.aborted || res.destroyed) return reply(400)
      if (!sessions.has(token) || !session.resume) return reply(410)
      if (session.resuming) return reply(409)
      session.resuming = true
      try {
        const answer = await session.resume({ offer: description, rtc: options.rtc() })
        if (!sessions.has(token)) return reply(410)
        return reply(200, { answer, serverId: origin, sessionId: session.id, ...inputCapability(session) })
      } catch { return reply(503) }
      finally { session.resuming = false }
    }
    const deviceId = options.devices?.authorize(token, source)
    const access = deviceId ? 'device' : auth.authorize(req, token)
    if (!access) return reply(401)
    const owner = deviceId ?? fingerprint(token)
    const { games: local, update } = await options.settings()
    const catalog = new Map(local)
    let hosts = []
    if (options.registry && access !== 'paired') {
      try {
        const directory = options.registry.directory(owner)
        hosts = directory.hosts
        for (const game of directory.games) catalog.set(game.id, game)
      } catch { return reply(503) }
    }
    const games = Array.from(catalog.values(), ({ id, title, agent, runtime }) => ({ id, title, agent, runtime }))
    const common = { games, hosts, protocol: { version: 1, control: 1, videoV2: true, snapshotV2: true, snapshot: ['jpeg','webp'], runtime: 'browser' }, serverId: origin, maxHeight, maxFps, update }
    if (req.url === '/api/config') return reply(200, { ...common, providerCatalog, rtc: options.rtc() })
    if (req.url === '/api/health' || req.url === '/api/reserve') {
      const body = await readJson(req, 1024).catch(() => null)
      const machine = await measure().catch(() => null)
      if (!machine || Date.now() - machine.measuredAt > 8000 || closing) return reply(503)
      const state = slots.status()
      const ready = !state.draining && (machine.installed || hosts.some(h => ['ready','running'].includes(h.state)))
      if (req.url === '/api/health') {
        // Pool admission sees aggregate load. Game and stream details belong
        // only to the player whose session generated them.
        const running = [...sessions.values()].filter(s => s.owner === owner && catalog.has(s.game)).map(s => ({ game: s.game,
          stream: Date.now() - s.stream?.measuredAt < 10000 ? s.stream : null }))
        return reply(200, { ...common, ...state, machine, ready, running, ageMs: Date.now() - machine.measuredAt })
      }
      if (!catalog.has(body?.game) || req.aborted || res.destroyed) return reply(400)
      const lease = ready && slots.reserve(token, source, body.game)
      return lease ? reply(200, { lease }) : reply(409)
    }
    const snapshot = req.url === '/api/snapshot'
    const request = snapshot
      ? readSnapshot(await readJson(req, 2048).catch(() => null), catalog, maxHeight)
      : await readOffer(req, local).catch(() => null)
    if (!request || req.aborted || res.destroyed) return reply(400)
    if (snapshot) {
      for (const [stopKey, existing] of sessions) {
        if (existing.requestId !== request.requestId || existing.source !== source || existing.owner !== owner) continue
        if (existing.game !== request.game.id || !existing.frame) return reply(409)
        return reply(200, { stopKey, serverId: origin, sessionId: existing.id, ...inputCapability(existing) })
      }
    }
    if (closing || !slots.admit(request.lease, token, source, request.game.id)) return reply(409)
    let idle
    const controller = new AbortController()
    const { signal } = controller
    function end() {
      if (signal.aborted) return
      clearTimeout(idle)
      clearTimeout(handshake)
      controller.abort()
      sessions.delete(stopKey)
      slots.ended()
      if (closing && !sessions.size) server.close()
    }
    // Reap incomplete negotiations only. Connected players have no idle or play limit.
    const handshake = setTimeout(end, 40_000)
    const connected = () => clearTimeout(handshake)
    const stopKey = randomBytes(32).toString('base64url')
    const session = { id: randomUUID(), owner, deviceId, source, paired: access === 'paired', game: request.game.id, end }
    if (snapshot) {
      session.agent = !!request.game.agent
      session.requestId = request.requestId
      session.touch = () => { clearTimeout(idle); idle = setTimeout(end, 120000) }
    }
    sessions.set(stopKey, session)
    slots.started()
    res.once('close', () => { if (!res.writableFinished) end() })
    try {
      const run = request.game.agent ? options.registry.launch : snapshot ? (options.launchSnapshot ?? launchSnapshot) : launch
      const answer = await run({
        onControl: (apply, capability) => {
          session.control = orderedControl(session.id, apply)
          session.inputLeaseMs = capability?.inputLeaseMs === inputLeaseMs ? inputLeaseMs : undefined
        },
        onFrame: capture => { session.frame = capture; session.touch() },
        executablePath: options.executablePath, sandbox: options.sandbox,
        ...request, rtc: options.rtc(), connected, end, signal, maxHeight, maxFps,
        onMetrics: metrics => { session.stream = metrics },
        onResume: callback => { session.resume = callback }
      })
      if (signal.aborted) return reply(503)
      reply(200, { answer, stopKey, serverId: origin, sessionId: session.id, ...inputCapability(session) })
    } catch (error) {
      end()
      if (error?.message === 'game-denied') return reply(422, { error: 'game-denied' })
      reply(503)
    }
  })
  if (options.devices) {
    const check = setInterval(() => {
      for (const session of sessions.values()) {
        if (session.deviceId && !options.devices.allowed(session.deviceId)) session.end()
      }
    }, 15000)
    check.unref()
    server.once('close', () => clearInterval(check))
  }
  const shutdown = () => { closing = true; server.close(); for (const session of sessions.values()) session.end() }
  return { server, shutdown, graceful() {
    closing = true
    if (!sessions.size) server.close()
    else setTimeout(shutdown, 60_000).unref()
  } }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = config(process.env)
  const { server, shutdown, graceful } = createHost(options)
  server.listen(options.port, options.bind, () => {
    console.log('Wut Cloud Play 0.2.1 · ' + (options.publicOrigin ?? 'http://127.0.0.1:' + options.port))
  })
  process.once('SIGTERM', graceful)
  process.once('SIGINT', shutdown)
}
