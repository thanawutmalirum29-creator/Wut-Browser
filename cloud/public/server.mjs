import { createServer } from 'node:http'
import { isIP } from 'node:net'
import { pathToFileURL } from 'node:url'
import { WebSocketServer } from 'ws'
import { hex } from './protocol.mjs'
import { registry } from './registry.mjs'

export function exactOrigin(text) {
  if (!URL.canParse(text)) return false
  const url = new URL(text)
  return url.protocol === 'https:' && url.origin === text && !text.includes('*') && url.port !== '0'
}

export function rateLimit(now, { agentPerSecond = .25 } = {}) {
  const clients = new Map()
  return {
    allow(address, lane) {
      const time = now()
      if (!clients.has(address)) {
        if (clients.size >= 8192) return false
        clients.set(address, { time, traffic: 360, open: 32, agent: 16 })
      }
      const c = clients.get(address)
      const elapsed = Math.max(0, time - c.time) / 1000
      c.time = time
      c.traffic = Math.min(360, c.traffic + 180 * elapsed)
      c.open = Math.min(32, c.open + elapsed / 2)
      c.agent = Math.min(16, c.agent + elapsed * agentPerSecond)
      if (c[lane] < 1) return false
      c[lane]--
      return true
    },
    sweep() {
      for (const [key, c] of clients) if (now() - c.time > 120000) clients.delete(key)
    }
  }
}

export async function read(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    if ((total += chunk.length) > 98304) {
      req.resume()
      return
    }
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}

// In deployment the only upstream is a single TLS proxy on this machine.
// In local mode never accept proxy headers, even from the loopback interface.
export function createGateway({ publicOrigin, playerOrigins = [], now = Date.now } = {}) {
  if ((publicOrigin && !exactOrigin(publicOrigin)) || !playerOrigins.every(exactOrigin)) {
    throw new Error('Expected exact HTTPS origins')
  }
  const allowed = new Set(['https://wut-cloud.invalid', 'wut://app', 'https://wut-browser-web.pages.dev', ...playerOrigins])
  const rate = rateLimit(now)
  const machines = registry(now)
  const agents = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024, perMessageDeflate: false })
  const sweep = setInterval(() => { machines.sweep(); rate.sweep() }, 5000).unref()
  const origin = () => publicOrigin || 'http://127.0.0.1:' + server.address().port
  function address(req) {
    const h = req.headers
    if (h.host !== new URL(origin()).host || h.forwarded) return
    const ip = h['x-forwarded-for']
    if (publicOrigin) return h['x-forwarded-proto'] === 'https' && isIP(ip) ? ip : undefined
    if (!ip && !h['x-forwarded-proto']) return req.socket.remoteAddress
  }

  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    const reply = (status, body = {}) => {
      if (!res.destroyed) res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(body))
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const ip = address(req)
    if (!ip) return reply(403)
    if (!rate.allow(ip, 'traffic')) return reply(429)
    const caller = req.headers.origin
    if (caller) {
      const local = !publicOrigin && /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(caller)
      if (!local && caller !== origin() && !allowed.has(caller)) return reply(403)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Origin', caller)
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      res.setHeader('Access-Control-Max-Age', '600')
    }
    if (req.method === 'OPTIONS') return reply(204)
    if (req.method === 'GET' && req.url === '/healthz') return reply(200, { ready: true })
    if (req.method === 'GET' && /^\/v1\/hosts(?:\?|$)/.test(req.url)) {
      const id = new URL(req.url, origin()).searchParams.get('id')
      if (id != null && !hex(id)) return reply(400)
      return reply(200, machines.directory(id))
    }
    if (req.method !== 'POST' || req.url !== '/v1/session') return reply(404)
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return reply(415)
    try {
      const body = await read(req)
      if (!body) return reply(400)
      if (body.op === 'open' && !rate.allow(ip, 'open')) return reply(429)
      const { code, data } = await machines.route(body)
      reply(code, data)
    } catch { reply(400) }
  })
  server.maxConnections = 2048
  server.on('upgrade', (req, socket, head) => {
    const ip = address(req)
    if (!ip || !['/v1/agent', '/v1/media'].includes(req.url) || req.headers.origin || agents.clients.size >= 1280 ||
        !rate.allow(ip, 'agent')) return socket.destroy()
    agents.handleUpgrade(req, socket, head, agent => machines.connect(agent, origin(), req.url === '/v1/media'))
  })
  server.on('close', () => { clearInterval(sweep); agents.close() })
  server.shutdown = () => new Promise(resolve => {
    for (const socket of agents.clients) socket.terminate()
    server.close(resolve)
    server.closeAllConnections()
  })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.WUT_PUBLIC_PORT ?? '8787')
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid WUT_PUBLIC_PORT')
  const server = createGateway({
    publicOrigin: process.env.WUT_PUBLIC_ORIGIN,
    playerOrigins: process.env.WUT_PLAYER_ORIGINS?.split(',')
  })
  server.listen(port, '127.0.0.1', () => console.log('Wut public gateway listening on loopback port', port))
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.shutdown())
}
