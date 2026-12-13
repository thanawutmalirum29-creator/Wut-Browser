import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { WebSocket } from 'ws'
import { command, digest, hex, identity, result, score, telemetry } from './protocol.mjs'

const heartbeatTTL = 35_000
const sessionTTL = 180_000
const hostCodes = new Map([['busy', 429], ['gone', 410], ['invalid', 400], ['recovering', 503]])
const failure = code => ({ code, data: { error: code === 410 ? 'gone' : code === 503 ? 'unavailable' : 'rejected' } })

export function registry(now = Date.now) {
  const hosts = new Map()
  const auto = new Map()
  const online = host => host?.socket?.readyState === WebSocket.OPEN && now() - host.seen < heartbeatTTL

  function summary(h) {
    return {
      id: h.id, ...h.metrics, ping: h.ping,
      sessions: Math.max(h.metrics.sessions, h.active.size + h.starting.size),
      status: 'Online'
    }
  }

  function directory(id) {
    const candidates = [...hosts.values()].filter(h => online(h) && (!id || h.id === id))
    const rows = candidates.map(summary).sort((a, b) => score(b) - score(a))
    const recommended = rows.find(h => h.sessions < h.capacity)?.id ?? null
    return { hosts: rows, recommended,
      ...(id ? { status: rows.length ? 'Online' : hosts.has(id) ? 'Offline' : 'Unreachable' } : {}) }
  }

  function detachMedia(h, socket) {
    if (!socket || h.media !== socket) return
    h.media = undefined
    for (const complete of h.pending.values()) {
      if (complete.socket === socket) complete(failure(503))
    }
    socket.terminate()
  }

  function disconnect(h, socket) {
    if (h.socket !== socket) return
    h.socket = undefined
    h.mediaKey = undefined
    detachMedia(h, h.media)
    for (const complete of h.pending.values()) complete(failure(503))
    socket.terminate()
  }

  function probe(h) {
    const stamp = randomBytes(12)
    h.probe = { stamp, started: performance.now() }
    h.socket.ping(stamp)
  }

  // A media connection can neither enroll a host nor acknowledge controls.
  // Its binding expires with this exact registration on this gateway.
  function connect(socket, origin, media = false) {
    let host
    const challenge = randomBytes(32).toString('hex')
    const deadline = setTimeout(() => socket.terminate(), 5000)
    socket.on('error', () => socket.terminate())
    socket.once('close', () => {
      clearTimeout(deadline)
      if (host) (media ? detachMedia : disconnect)(host, socket)
    })
    socket.on('pong', data => {
      if (host?.socket !== socket || !host.probe?.stamp.equals(data)) return
      host.ping = Math.round(performance.now() - host.probe.started)
      host.probe = null
    })
    let received = 0
    let window = now()
    socket.on('message', (bytes, binary) => {
      if (now() - window >= 1000) { received = 0; window = now() }
      if (binary || ++received > 512 || (!host && bytes.length > 4096)) return socket.terminate()
      try {
        const message = JSON.parse(bytes)
        if (!host) {
          if (media) {
            const current = hosts.get(message.id)
            if (message.op !== 'bind' || !online(current) || !hex(message.mediaKey) ||
                !timingSafeEqual(current.mediaKey, Buffer.from(message.mediaKey, 'hex'))) return socket.terminate()
            clearTimeout(deadline)
            host = current
            detachMedia(host, host.media)
            host.media = socket
            socket.send(JSON.stringify({ op: 'bound' }))
            return
          }
          const id = identity(message, origin, challenge)
          const metrics = id && telemetry(message)
          if (!metrics || (!hosts.has(id) && hosts.size >= 512)) return socket.terminate()
          clearTimeout(deadline)
          host = hosts.get(id) ?? { id, active: new Map(), starting: new Map(), pending: new Map() }
          if (host.socket) disconnect(host, host.socket)
          Object.assign(host, { socket, seen: now(), metrics, ping: null, mediaKey: randomBytes(32) })
          hosts.set(id, host)
          socket.send(JSON.stringify({ op: 'registered', id, mediaKey: host.mediaKey.toString('hex') }))
          probe(host)
          return
        }
        if ((media ? host.media : host.socket) !== socket) return
        if (!media && message.op === 'heartbeat') {
          const metrics = telemetry(message, host.metrics)
          if (!metrics) return socket.terminate()
          host.metrics = metrics
          host.seen = now()
          socket.send(JSON.stringify({ op: 'heartbeat' }))
          probe(host)
        } else if (message.op === 'result') {
          const done = host.pending.get(message.request)
          if (done?.socket === socket) done(message.ok === true ? { code: 200, data: message.value } :
            failure(hostCodes.get(message.error) ?? 502))
        } else socket.terminate()
      } catch { socket.terminate() }
    })
    if (!media) socket.send(JSON.stringify({ op: 'challenge', nonce: challenge }))
  }

  function send(host, session, cmd) {
    const image = cmd.op === 'frame' && !cmd.metadataOnly
    const socket = image && host.media?.readyState === WebSocket.OPEN ? host.media : host.socket
    // Reserve queue space for control and close, even during a slow transfer.
    if (host.pending.size >= (image ? 64 : 128) || socket.bufferedAmount > 1024 * 1024) return Promise.resolve(failure(429))
    return new Promise(resolve => {
      const request = randomUUID()
      const finish = reply => {
        clearTimeout(timer)
        host.pending.delete(request)
        resolve(reply)
      }
      const timer = setTimeout(() => finish(failure(504)), cmd.op === 'open' ? 45_000 : 20_000)
      finish.session = session
      finish.socket = socket
      host.pending.set(request, finish)
      socket.send(JSON.stringify({ ...cmd, request, session }), error => { if (error) finish(failure(503)) })
    })
  }

  async function route(body) {
    const cmd = command(body)
    if (!cmd) return failure(400)
    const key = digest(body.id + ':' + body.token)
    const target = body.host === 'auto' ? auto.get(key)?.host ?? directory().recommended : body.host
    const host = hosts.get(target)
    if (!online(host)) return failure(503)
    // The same client capability can be resumed on the same machine through
    // a second gateway, without replicating URLs, inputs or bearer tokens.
    const session = digest(host.id + ':' + body.id + ':' + body.token)
    const known = host.active.has(session)
    const opening = cmd.op === 'open'
    if (opening && host.starting.has(session)) return host.starting.get(session)
    const stats = summary(host)
    // A full host may already have this tab after a lost open response or
    // a gateway restart. Probe the exact session without creating another.
    const resume = opening && !known && stats.sessions >= stats.capacity
    if (body.host === 'auto') {
      if (!auto.has(key) && auto.size >= 32768) return failure(429)
      auto.set(key, { host: target, at: now() })
    }
    const task = send(host, session, resume ? { op: 'frame', metadataOnly: true } : cmd).then(reply => {
      // Count an acknowledged open only once, including in this response.
      if (opening && !known && !resume) host.starting.delete(session)
      if (resume && reply.code === 410) return failure(429)
      if (reply.code === 410 || (cmd.op === 'close' && reply.code === 200)) {
        host.active.delete(session)
        auto.delete(key)
        for (const done of host.pending.values()) {
          if (done.session === session) done(failure(410))
        }
      }
      if (reply.code !== 200) return reply
      const data = result(cmd, reply.data)
      if (!data) return failure(502)
      if (cmd.op !== 'close') {
        if (host.active.size < 64 || known) host.active.set(session, now())
        if (auto.has(key)) auto.get(key).at = now()
      }
      if (opening) Object.assign(data, { id: body.id, token: body.token, host: summary(host) })
      return { code: 200, data }
    })
    if (opening && !known && !resume) host.starting.set(session, task)
    return task
  }

  function sweep() {
    const at = now()
    for (const [id, host] of hosts) {
      if (host.socket && !online(host)) disconnect(host, host.socket)
      if (at - host.seen >= sessionTTL) hosts.delete(id)
      for (const [session, last] of host.active) if (at - last >= sessionTTL) host.active.delete(session)
    }
    for (const [key, route] of auto) if (at - route.at >= sessionTTL) auto.delete(key)
  }

  return { connect, directory, route, sweep }
}
