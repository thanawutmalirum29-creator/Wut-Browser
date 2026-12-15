import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto'
import { connect, createServer, isIP } from 'node:net'
import { networkInterfaces } from 'node:os'
import { once } from 'node:events'
import ipaddr from 'ipaddr.js'

const { command, result, telemetry } = await import('./vendor/protocol.mjs').catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error
  return import('../../cloud/public/protocol.mjs')
})
const port = 49637
const hash = data => createHash('sha256').update(data).digest()
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const token = () => randomBytes(32).toString('hex')
const handle = key => hash(key).toString('hex')
const check = ok => { if (!ok) throw Error('Invalid peer message') }
const maxRequest = 128 * 1024
const maxResponse = 4 * 1024 * 1024

// This type is created only after authenticating a reply bound to our request.
// A transport failure or arbitrary exception message cannot request a reopen.
export class PeerRejection extends Error {
  constructor(code) {
    const known = ['gone','busy','recovering','denied'].includes(code) ? code : 'denied'
    super(known)
    this.code = known
  }
}

// Matches Android PeerWire.grant. A missed first reply can be recovered
// with a fresh, authenticated info request, never by replaying the ticket.
export function peerGrant(id, ticket, seed) {
  check(hex(id) && hex(ticket) && hex(seed))
  return handle(['wut-peer-v2', 'grant', id, ticket, seed].join('|'))
}

function validAddress(ip) {
  if (!isIP(ip) || ip.includes('%') || ip === '168.63.129.16') return false
  const address = ipaddr.parse(ip)
  return ['unicast', 'private', 'uniqueLocal'].includes(address.range()) &&
    (address.kind() !== 'ipv6' || (address.parts[0] & 0xe000) === 0x2000 || address.range() === 'uniqueLocal')
}
function validate(row) {
  check(row?.protocol === 'wut-peer-v2' && row.scope === 'tabs' && hex(row.id) && hex(row.token) &&
    Array.isArray(row.addresses) && JSON.stringify(row.addresses).length <= 600 &&
    (row.addresses.length || row.relay === true) && row.addresses.every(validAddress))
  const { protocol, scope, id, token, expires, addresses, relay } = row
  return { protocol, scope, id, token, expires, addresses, relay: relay === true, seededGrant: row.seededGrant === true }
}

function cipherKey(row, replyTo) {
  return createHmac('sha256', Buffer.from(row.token, 'hex'))
    .update('WUT2|' + row.id + '|' + (replyTo ? 'response' : 'request')).digest()
}

export function seal(row, body, replyTo, iv = randomBytes(12)) {
  const cipher = createCipheriv('aes-256-gcm', cipherKey(row, replyTo), iv)
  if (replyTo) cipher.setAAD(hash(replyTo))
  return Buffer.concat([replyTo ? Buffer.alloc(0) : hash(row.token), iv,
    cipher.update(JSON.stringify(body)), cipher.final(), cipher.getAuthTag()])
}

export function open(row, input, replyTo) {
  const start = replyTo ? 0 : 32
  const cipher = createDecipheriv('aes-256-gcm', cipherKey(row, replyTo), input.subarray(start, start + 12))
  if (replyTo) cipher.setAAD(hash(replyTo))
  cipher.setAuthTag(input.subarray(-16))
  return JSON.parse(Buffer.concat([cipher.update(input.subarray(start + 12, -16)), cipher.final()]))
}

function receive(socket, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    socket.once('error', reject)
    socket.once('close', () => reject(Error('Connection closed')))
    socket.on('data', chunk => {
      size += chunk.length
      if (size > limit + 4) return socket.destroy()
      chunks.push(chunk)
      if (size < 4) return
      const n = (chunks[0].length >= 4 ? chunks[0] : Buffer.concat(chunks, 4)).readUInt32BE()
      if (n < 28 || n > limit || size > n + 4) return socket.destroy()
      if (size === n + 4) {
        socket.pause()
        resolve(Buffer.concat(chunks).subarray(4))
      }
    })
  })
}
function frame(packet) {
  const size = Buffer.alloc(4)
  size.writeUInt32BE(packet.length)
  return Buffer.concat([size, packet])
}

export function authority({ pool, metrics, now = Date.now, saved = [], journal, authorized = () => true }) {
  const [routeKey = token(), ...rows] = saved
  check(hex(routeKey))
  const id = handle(routeKey)
  const devices = new Map()
  for (const { token, through } of rows) {
    check(hex(token) && Number.isSafeInteger(through))
    devices.set(handle(token), { token, through, cutoff: through, nonces: new Map() })
  }
  // Store only grants and a timestamp per device. Never store an invitation,
  // frame, typed content or command. Nonces allow equal timestamps in a live
  // process. A restarted process rejects every old mutation through cutoff.
  const save = () => journal.save([routeKey, ...Array.from(devices.values(),
    ({ token, through }) => ({ token, through }))])
  let ticket, expires
  async function processPacket(packet) {
    check(authorized() && packet.length >= 60 && packet.length <= maxRequest)
    const key = packet.subarray(0, 32).toString('hex')
    const guest = devices.get(key)
    check(guest || (ticket && key === handle(ticket) && expires > now()))
    const row = { id, token: guest?.token ?? ticket }
    const { at, body } = open(row, packet)
    check(Number.isSafeInteger(at) && Math.abs(now() - at) <= 120000)
    const info = async () => ({ ...telemetry(await metrics()), status: 'Online', id, rtc: false })
    let value
    try {
      if (!guest) {
        check(body.op === 'pair')
        const grant = body.seed === undefined ? token() : peerGrant(id, ticket, body.seed)
        ticket = null
        const device = { token: grant, through: 0, cutoff: 0, pairing: true, nonces: new Map() }
        devices.set(handle(grant), device)
        try { if (journal) await save() }
        catch (error) { devices.delete(handle(grant)); throw error }
        check(authorized() && devices.get(handle(grant)) === device)
        device.pairing = false
        value = { ...await info(), grant }
      } else {
        const nonce = packet.subarray(32, 44).toString('hex')
        for (const [n, expiry] of guest.nonces) if (expiry < now()) guest.nonces.delete(n)
        check(!guest.pairing && !guest.nonces.has(nonce))
        guest.nonces.set(nonce, at + 120000)
        if (body.op === 'info') value = await info()
        else {
          const cmd = command(body)
          check(cmd && body.host === id)
          if (journal && cmd.op !== 'frame') {
            check(at > guest.cutoff)
            // Reserve a short interval once for a burst of touch events.
            // Concurrent requests in that interval share its durable write.
            if (at > guest.through) {
              guest.through = Math.ceil(at / 250) * 250
              guest.reservation = save()
            }
            await guest.reservation
            check(authorized() && devices.get(key) === guest)
          }
          const session = handle([id, key, body.id, body.token].join('|'))
          value = result(cmd, await pool.execute({ ...cmd, session }))
          check(value && devices.get(key) === guest)
        }
      }
      return seal(row, { ok: true, value }, packet)
    } catch (e) {
      return seal(row, { ok: false, error: ['gone','busy','recovering'].includes(e.message) ? e.message : 'denied' }, packet)
    }
  }
  return {
    id, routeKey, processPacket,
    issue(addresses, relay = false) {
      ticket = token()
      expires = now() + 300000
      const data = validate({ protocol: 'wut-peer-v2', scope: 'tabs', addresses, id, token: ticket, expires, relay, seededGrant: true })
      const code = 'WUT2.' + Buffer.from(JSON.stringify(data)).toString('base64url')
      check(code.length <= 1205)
      return { code, expires }
    },
    get active() { return !!ticket && expires > now() },
    clear() { devices.clear(); ticket = null }
  }
}

export async function servePeers({ pool, metrics, owner, relay, report, journal }) {
  const authorized = () => owner.store.intent() === owner.revision
  const saved = await journal.load()
  const host = authority({ pool, metrics, journal, saved, authorized })
  if (!saved.length) await journal.save([host.routeKey])
  const sockets = new Set()
  const server = createServer(async socket => {
    if (sockets.size >= 32) return socket.destroy()
    sockets.add(socket)
    const timer = setTimeout(() => socket.destroy(), 6000)
    socket.on('error', () => socket.destroy())
    socket.on('close', () => { clearTimeout(timer); sockets.delete(socket) })
    try {
      const packet = await receive(socket, maxRequest)
      clearTimeout(timer)
      socket.setTimeout(45000, () => socket.destroy())
      const out = await host.processPacket(packet)
      check(out.length <= maxResponse)
      socket.end(frame(out))
    } catch { socket.destroy() }
  })
  server.listen(port)
  await once(server, 'listening')
  let stopped = false, ws, reconnect
  const publish = connected => owner.store.write('peer-status', {
    id: host.id, revision: owner.revision, relay: relay || '', connected
  })
  publish(false)
  function register() {
    if (stopped || !relay || !/^https:\/\/[a-z0-9.-]+$/.test(relay)) return
    ws = new WebSocket(relay.replace('https:', 'wss:') + '/host/' + host.id, 'wut2.' + host.routeKey)
    ws.binaryType = 'arraybuffer'
    ws.onopen = () => { if (!stopped) publish(true) }
    ws.onmessage = async ({ data }) => {
      if (!(data instanceof ArrayBuffer) || data.byteLength > maxRequest + 16) return
      const packet = Buffer.from(data)
      try {
        const out = await host.processPacket(packet.subarray(16))
        if (!stopped && ws.readyState === WebSocket.OPEN) ws.send(Buffer.concat([packet.subarray(0,16), out]))
      } catch { /* Unauthenticated. */ }
    }
    ws.onclose = () => {
      if (!stopped) { publish(false); reconnect = setTimeout(register, 5000) }
    }
  }
  register()
  // Never mint a fresh invitation on restart from an already used request.
  owner.store.write('invite', null)
  let last = owner.store.read('issued-request') ?? undefined, issued
  const refresh = () => {
    if (!authorized()) return
    const request = owner.store.read('invite-request')?.nonce
    if (request !== last || !host.active && issued) {
      const create = request && request !== last
      issued = null
      owner.store.write('invite', null)
      if (create) {
        const ips = [...new Set(Object.values(networkInterfaces()).flat().filter(n => n && !n.internal)
          .map(n => n.address).filter(validAddress))]
        try {
          issued = host.issue(ips, !!relay)
          owner.store.write('issued-request', request)
          last = request
          owner.store.write('invite', { ...issued, revision: owner.revision })
          report('Listening')
        } catch { report('Unreachable') }
      }
    }
  }
  report('Listening')
  const timer = setInterval(refresh, 1000)
  return () => {
    stopped = true
    clearInterval(timer)
    clearTimeout(reconnect)
    ws?.close()
    host.clear()
    owner.store.write('invite', null)
    for (const socket of sockets) socket.destroy()
    server.close()
  }
}

async function readRelayResponse(response) {
  const body = response.body
  let reader, complete = false
  try {
    reader = body?.getReader()
    check(response.ok && Number(response.headers.get('content-length')) <= maxResponse && reader)
    let bytes = Buffer.alloc(0)
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) { complete = true; break }
      const nextSize = size + value.byteLength
      check(nextSize <= maxResponse)
      if (nextSize === size) continue
      // Keep one bounded accumulator even if a peer fragments every byte.
      if (nextSize > bytes.length) {
        const grown = Buffer.alloc(Math.min(maxResponse, Math.max(4096, bytes.length * 2, nextSize)))
        bytes.copy(grown, 0, 0, size)
        bytes = grown
      }
      bytes.set(value, size)
      size = nextSize
    }
    return bytes.subarray(0, size)
  } finally {
    // A rejected or interrupted body must stop producing bytes. Cancellation
    // acknowledgement cannot hold up rejection or replace the original error.
    if (!complete) {
      try { (reader ? reader.cancel() : body?.cancel())?.catch(() => {}) } catch {}
    }
    try { reader?.releaseLock() } catch {}
  }
}

export async function call(row, body, relay) {
  validate(row)
  const packet = seal(row, { at: Date.now(), body })
  check(packet.length <= maxRequest)
  let reply
  for (const ip of row.addresses) {
    const socket = connect({ host: ip, port })
    const timer = setTimeout(() => socket.destroy(), 1500)
    let responseTimer, responseDeadline = 0
    socket.once('connect', () => {
      clearTimeout(timer)
      const timeout = body.op === 'info' ? 3500 : 20000
      // Activity can prolong an idle timeout. Bound writing and the complete
      // reply separately, once per endpoint, without renewing on partial data.
      responseDeadline = performance.now() + timeout
      responseTimer = setTimeout(() => socket.destroy(), timeout)
      socket.setTimeout(timeout, () => socket.destroy())
      socket.write(frame(packet))
    })
    try {
      const bytes = await receive(socket, maxResponse)
      // A delayed timer must not admit a reply after its response budget.
      check(performance.now() <= responseDeadline)
      reply = open(row, bytes, packet)
      break
    }
    catch { /* Try the next address using the identical single-use packet. */ }
    finally { clearTimeout(timer); clearTimeout(responseTimer); socket.destroy() }
  }
  if (!reply && row.relay && relay && /^https:\/\/[a-z0-9.-]+$/.test(relay)) {
    const response = await fetch(relay + '/route/' + row.id, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000), body: packet
    })
    reply = open(row, await readRelayResponse(response), packet)
  }
  if (!reply) throw Error('offline')
  if (reply.ok !== true) throw new PeerRejection(reply.error)
  return reply.value
}

export function parseCode(code) {
  check(/^WUT2\.[A-Za-z0-9_-]{1,1200}$/.test(code))
  const row = validate(JSON.parse(Buffer.from(code.slice(5), 'base64url')))
  check(Number.isSafeInteger(row.expires) && row.expires > Date.now() && row.expires <= Date.now() + 660000)
  return row
}
