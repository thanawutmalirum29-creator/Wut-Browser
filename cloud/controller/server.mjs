import { createServer } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { fleet } from './fleet.mjs'
import { journal, origin, secret } from './guard.mjs'
import { Failure, requireValue } from './providers/http.mjs'

export function controller({ address, players, managerKey, execute }) {
  const host = origin(address).host
  const allowed = new Set(players.map(p => origin(p).origin))
  let calls = 0
  let reset = 0
  return createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    const reply = (status, data) => {
      if (!res.destroyed) res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data))
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const source = req.headers.origin
    if (req.headers.host !== host || req.url !== '/api/manage' || !allowed.has(source)) return reply(403)
    res.setHeader('Access-Control-Allow-Origin', source)
    res.setHeader('Vary', 'Origin')
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      return reply(204)
    }
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return reply(400)
    if (Date.now() >= reset) { calls = 0; reset = Date.now() + 60000 }
    if (++calls > 120) {
      res.setHeader('Retry-After', Math.ceil((reset - Date.now()) / 1000))
      return reply(429)
    }
    try {
      const key = managerKey()
      const token = /^Bearer ([\w-]{32,128})$/.exec(req.headers.authorization ?? '')?.[1]
      if (!token || !/^[\w-]{32,128}$/.test(key) || token.length !== key.length ||
          !timingSafeEqual(Buffer.from(key), Buffer.from(token))) return reply(401)
      const chunks = []
      let size = 0
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length
        if (size > 4096) { req.resume(); return reply(413) }
        chunks.push(chunk)
      }
      let body
      try { body = JSON.parse(Buffer.concat(chunks)) } catch { return reply(400) }
      if (!body || typeof body.action !== 'string' || req.aborted || res.destroyed) return reply(400)
      reply(200, await execute(body))
    } catch (e) {
      if (e instanceof Failure) return reply(e.status, { error: e.message })
      reply(503, { error: 'unavailable' })
    }
  })
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env
  const manager = fleet({ settings: () => JSON.parse(secret(env.WUT_FLEET_FILE)), journal: journal(env.WUT_JOURNAL_FILE) })
  const port = Number(env.PORT ?? 3100)
  requireValue(Number.isSafeInteger(port) && port > 0 && port < 65536)
  const server = controller({ address: env.WUT_CONTROLLER_ORIGIN, players: env.WUT_CONTROLLER_PLAYERS.split(','),
    managerKey: () => secret(env.WUT_MANAGER_KEY_FILE), execute: manager.execute })
  server.listen(port, '127.0.0.1')
  let running = false
  setInterval(async () => {
    if (running) return
    running = true
    try { await manager.tick() } catch { console.warn('Cloud schedule unavailable') }
    finally { running = false }
  }, 30000).unref()
}
