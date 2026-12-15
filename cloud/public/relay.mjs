/** Optional opaque transport. Bind only to loopback behind an operator's HTTPS/WSS origin. */
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { WebSocketServer, WebSocket } from 'ws'

export function relayServer({origins=[],allowedHosts=[]}={}) {
  const access = new Set(allowedHosts)
  const sites = new Set(origins)
  if ([...sites].some(v=>!v.startsWith('https://') || new URL(v).origin!==v) ||
      [...access].some(v=>!/^[a-f0-9]{64}$/.test(v)) || sites.size && !access.size) {
    throw Error('Browser relay requires exact HTTPS origins and approved host IDs')
  }
  const hosts = new Map()
  const ws = new WebSocketServer({ noServer: true, maxPayload: 4194320, perMessageDeflate: false })
  const server = createServer({ requestTimeout: 10000, headersTimeout: 5000 }, async (req, res) => {
    const fail = code => { res.writeHead(code, { 'Cache-Control': 'no-store' }); res.end() }
    const id = /^\/route\/([0-9a-f]{64})$/.exec(req.url)?.[1]
    if (!id || access.size && !access.has(id)) return fail(403)
    const origin = req.headers.origin
    if (origin !== undefined) {
      if (!sites.has(origin)) return fail(403)
      res.setHeader('Access-Control-Allow-Origin',origin)
      res.setHeader('Vary','Origin')
      if (req.method==='OPTIONS' && req.headers['access-control-request-method']==='POST') {
        res.writeHead(204,{'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Content-Type',
          'Access-Control-Max-Age':'300','Cache-Control':'no-store'})
        return res.end()
      }
      if (req.headers['content-type']!=='application/octet-stream') return fail(415)
    }
    if (req.method!=='POST') return fail(403)
    const host = hosts.get(id)
    if (!host || host.readyState !== WebSocket.OPEN) return fail(503)
    if (host.pending.size >= 32 || host.bufferedAmount > 4194304) return fail(429)
    try {
      const chunks = []
      let length = 0
      for await (const chunk of req) {
        length += chunk.length
        if (length > 131072) return fail(413)
        chunks.push(chunk)
      }
      if (length < 60 || req.aborted) return fail(400)
      if (host !== hosts.get(id) || host.pending.size >= 32) return fail(503)
      const tag = randomBytes(16)
      const key = tag.toString('hex')
      const timer = setTimeout(() => done(null), 18000)
      function clear() { host.pending.delete(key); clearTimeout(timer) }
      function done(data) {
        clear()
        if (!data) return fail(503)
        res.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type': 'application/octet-stream', 'Content-Length': data.length })
        res.end(data)
      }
      res.once('close', clear)
      host.pending.set(key, done)
      host.send(Buffer.concat([tag, ...chunks]), error => { if (error && host.pending.has(key)) done(null) })
    } catch { if (!res.headersSent) fail(400) }
  })
  server.on('upgrade', (req, socket, head) => {
    const id = /^\/host\/([a-f0-9]{64})$/.exec(req.url)?.[1]
    const secret = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization)?.[1] ??
      /^wut2\.([a-f0-9]{64})$/.exec(req.headers['sec-websocket-protocol'])?.[1]
    if (access.size && !access.has(id) || req.headers.origin || !secret || createHash('sha256').update(secret).digest('hex') !== id ||
        hosts.has(id)) return socket.destroy()
    ws.handleUpgrade(req, socket, head, host => {
      hosts.set(id, host)
      host.pending = new Map()
      host.alive = true
      host.on('error', () => host.terminate())
      host.on('pong', () => { host.alive = true })
      host.on('close', () => {
        hosts.delete(id)
        for (const done of host.pending.values()) done(null)
      })
      host.on('message', (packet, binary) => {
        if (!binary || packet.length < 44) return host.terminate()
        host.pending.get(packet.subarray(0, 16).toString('hex'))?.(packet.subarray(16))
      })
    })
  })
  const beat = setInterval(() => {
    for (const peer of hosts.values()) {
      if (!peer.alive) peer.terminate()
      else { peer.alive = false; peer.ping() }
    }
  }, 20000)
  beat.unref()
  server.on('close', () => clearInterval(beat))
  return server
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const list = name => (process.env[name]||'').split(',').map(x=>x.trim()).filter(Boolean)
  relayServer({origins:list('WUT_RELAY_ORIGINS'),allowedHosts:list('WUT_RELAY_HOSTS')}).listen(49638, '127.0.0.1')
}
