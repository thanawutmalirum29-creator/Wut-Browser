// A separate Worker and one hibernating Durable Object per owner. No public
// directory, retention of frames, arbitrary destinations or TCP forwarding.
const MAX_IN = 131072, MAX_OUT = 4194304
const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2,'0')).join('')
const digest = async value => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))))
const reply = (status, body = null) => new Response(body, { status, headers: {
  'Cache-Control':'no-store, no-transform', 'Content-Type':'application/octet-stream',
  ...(body ? {'X-Wut-Length':String(body.byteLength)} : {}),
  'X-Content-Type-Options':'nosniff'
}})

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const path = /^\/(host|route)\/([0-9a-f]{64})$/.exec(url.pathname)
    if (!path || url.search) return reply(404)
    const [,type,id] = path
    const origin = request.headers.get('Origin')
    if (type === 'host') {
      if (origin !== null || request.method !== 'GET' ||
          request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return reply(403)
      const secret = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('Authorization'))?.[1] ??
        /^wut2\.([0-9a-f]{64})$/.exec(request.headers.get('Sec-WebSocket-Protocol'))?.[1]
      if (!secret || await digest(secret) !== id) return reply(403)
    } else {
      if (request.method !== 'POST' || (origin !== null && origin !== url.origin)) return reply(403)
      if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/octet-stream') return reply(415)
      const len = Number(request.headers.get('Content-Length'))
      if (!Number.isSafeInteger(len) || len < 60 || len > MAX_IN) return reply(413)
    }
    const room = env.ROOMS.get(env.ROOMS.idFromName(id))
    // Strip all caller headers, including the registration secret.
    const result = await room.fetch('https://room.invalid/'+type, type === 'host'
      ? { headers: { Upgrade:'websocket' } } : { method:'POST', body:request.body })
    const protocol = request.headers.get('Sec-WebSocket-Protocol')
    if (result.status === 101 && /^wut2\.[0-9a-f]{64}$/.test(protocol)) {
      return new Response(null,{status:101,webSocket:result.webSocket,headers:{'Sec-WebSocket-Protocol':protocol}})
    }
    return result
  }
}

export class Room {
  constructor(ctx) {
    this.ctx = ctx
    this.waiting = new Map()
    this.permitted = null
    this.sync = null
  }
  async fetch(request) {
    const socket = this.ctx.getWebSockets()[0]
    if (new URL(request.url).pathname === '/host') {
      if (socket) return reply(409)
      const [client,host] = Object.values(new WebSocketPair())
      this.ctx.acceptWebSocket(host)
      this.permitted = null
      host.send('WUT2/handles')
      return new Response(null,{status:101,webSocket:client})
    }
    if (!socket) return reply(503)
    if (this.waiting.size >= 16) return reply(429)
    const input = new Uint8Array(await request.arrayBuffer())
    if (input.length < 60 || input.length > MAX_IN) return reply(413)
    // Only relay a current invitation or active grant approved by this
    // socket. Obtain fresh hashes after hibernation, not from database state.
    if (!this.permitted && !this.sync) {
      this.sync = Promise.withResolvers()
      const pending = this.sync
      pending.timer = setTimeout(()=>this.synced(false),2400)
      try { socket.send('WUT2/handles') } catch { this.synced(false); return reply(503) }
    }
    if (this.sync && !await this.sync.promise) return reply(503)
    const handle = await digest(hex(input.subarray(0,32)))
    if (this.ctx.getWebSockets()[0] !== socket) return reply(503)
    if (!this.permitted?.has(handle)) return reply(403)
    if (this.waiting.size >= 16 || socket.bufferedAmount > MAX_OUT) return reply(429)
    const msg = new Uint8Array(input.length+16)
    crypto.getRandomValues(msg.subarray(0,16))
    msg.set(input,16)
    const key = hex(msg.subarray(0,16))
    return new Promise(resolve => {
      const done = response => {
        clearTimeout(timer)
        this.waiting.delete(key)
        resolve(response)
      }
      const timer = setTimeout(()=>done(reply(504)),16000)
      this.waiting.set(key,done)
      try { socket.send(msg) } catch { done(reply(503)) }
    })
  }
  synced(ready) {
    if (!this.sync) return
    clearTimeout(this.sync.timer)
    this.sync.resolve(ready)
    this.sync = null
  }
  webSocketMessage(socket, message) {
    if (typeof message === 'string') {
      const list = message.length <= 66560 && message.split(',')
      if (!list || message && !list.every(s=>/^[0-9a-f]{64}$/.test(s))) return socket.close(1008)
      this.permitted = new Set(message ? list : [])
      this.synced(true)
      return
    }
    if (message.byteLength < 44 || message.byteLength > MAX_OUT+16) return socket.close(1009)
    this.waiting.get(hex(new Uint8Array(message,0,16)))?.(reply(200,message.slice(16)))
  }
  webSocketClose(socket) {
    this.permitted = null
    this.synced(false)
    for (const done of this.waiting.values()) done(reply(503))
    try { socket.close(1000) } catch { /* Already closed. */ }
  }
  webSocketError(socket) { this.webSocketClose(socket) }
}
