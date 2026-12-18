import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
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
const clockSkew = 120000
const maxMutationNonces = 16384
const frameReservationMs = 1000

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
  const { protocol, scope, id, token, expires, addresses, relay, relayHash } = row
  check(relayHash === undefined || (relay === true && hex(relayHash)))
  if (row.reusable !== undefined) check(row.reusable === true && expires === 0 && row.seededGrant === true)
  return { protocol, scope, id, token, expires, addresses, ...(row.reusable ? {reusable:true} : {}), relay: relay === true, ...(relayHash ? {relayHash} : {}), seededGrant: row.seededGrant === true }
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

// Only the encrypted route secret and owner consent revision can reproduce this invitation.
export function reusableInvite(route, revision, addresses, relay, relayHash) {
  check(hex(route) && typeof revision === 'string' && /^[a-f0-9-]{36}$/.test(revision))
  const key = handle(['wut-peer-v2', 'invitation', route, revision].join('|'))
  const data = validate({protocol:'wut-peer-v2',scope:'tabs',id:handle(route), token:key, expires:0,
    seededGrant:true, reusable:true, addresses, relay, relayHash})
  const code = 'WUT2.' + Buffer.from(JSON.stringify(data)).toString('base64url')
  check(code.length <= 1205)
  return {code, expires:0}
}

export function authority({ pool, metrics, now = Date.now, saved, checkpoint = async () => {}, authorized = () => true }) {
  const routeKey = saved == null ? token() : saved.route
  check(hex(routeKey))
  const id = handle(routeKey)
  const devices = new Map()
  let ticket, expires, invitationRevision = saved?.invitationRevision
  if (invitationRevision !== undefined) check(typeof invitationRevision === 'string' && /^[a-f0-9-]{36}$/.test(invitationRevision))
  const validTicket = () => !!ticket && (expires === 0 || expires > now())
  let closed = false, pending = Promise.resolve()
  if (saved != null) {
    check(saved.replayVersion === 2 && hex(routeKey) && Array.isArray(saved.devices))
    let count = 0
    for (const row of saved.devices) {
      check(hex(row.token) && row.nonces && typeof row.nonces === 'object' && !Array.isArray(row.nonces))
      // A valid encrypted checkpoint can outlive a wall-clock adjustment.
      // Ingress still enforces the usual clock skew on every new packet.
      check(Number.isSafeInteger(row.frameThrough) && row.frameThrough >= 0)
      const mutations = new Map()
      for (const [nonce, expiry] of Object.entries(row.nonces)) {
        check(/^[a-f0-9]{24}$/.test(nonce) && Number.isSafeInteger(expiry) && expiry > 0 && ++count <= maxMutationNonces)
        if (expiry >= now()) mutations.set(nonce, expiry)
      }
      const key = handle(row.token)
      check(!devices.has(key))
      devices.set(key, { token: row.token, nonces: new Map(mutations), mutations,
        frameThrough: row.frameThrough, recoveredFrameThrough: row.frameThrough })
    }
  }
  const trim = () => {
    for (const guest of devices.values()) {
      for (const map of [guest.nonces, guest.mutations]) {
        for (const [nonce, expiry] of map) if (expiry < now()) map.delete(nonce)
      }
    }
  }
  function persist() {
    check(!closed && authorized())
    trim()
    // Invitations and user commands never enter this encrypted checkpoint.
    const snapshot = { replayVersion: 2, route: routeKey, ...(invitationRevision ? {invitationRevision} : {}), devices: [...devices.values()].map(guest =>
      ({ token: guest.token, nonces: Object.fromEntries(guest.mutations), frameThrough: guest.frameThrough })) }
    pending = Promise.resolve(checkpoint(snapshot))
    return pending
  }
  async function processPacket(packet) {
    check(!closed && authorized())
    check(packet.length >= 60 && packet.length <= maxRequest)
    const key = packet.subarray(0, 32).toString('hex')
    const guest = devices.get(key)
    check(guest || (validTicket() && key === handle(ticket)))
    const row = { id, token: guest?.token ?? ticket }
    const { at, body } = open(row, packet)
    check(Number.isSafeInteger(at) && Math.abs(now() - at) <= clockSkew)
    const info = async () => ({ ...telemetry(await metrics()), status: 'Online', id, rtc: false })
    let value
    try {
      if (!guest) {
        check(body.op === 'pair' && (expires !== 0 || hex(body.seed)))
        const grant = body.seed === undefined ? token() : peerGrant(id, ticket, body.seed)
        check(!devices.has(handle(grant)))
        if (expires !== 0) ticket = null
        const device = { token: grant, nonces: new Map(), mutations: new Map(), frameThrough: 0, recoveredFrameThrough: 0 }
        devices.set(handle(grant), device)
        try { await persist() }
        catch (error) { devices.delete(handle(grant)); throw error }
        check(!closed && authorized() && devices.get(handle(grant)) === device)
        value = { ...await info(), grant }
      } else {
        const nonce = packet.subarray(32, 44).toString('hex')
        trim()
        check(!guest.nonces.has(nonce))
        guest.nonces.set(nonce, at + clockSkew)
        if (body.op === 'info') value = await info()
        else {
          const cmd = command(body)
          check(cmd && body.host === id)
          if (cmd.op === 'frame') {
            // Frames can suspend or resume a sender. Reserve a short timestamp
            // range durably before dispatch, then share that successful commit
            // across concurrent panes. Restart may conservatively delay fresh
            // frames by the remaining second, without revoking their grant.
            if (at <= guest.recoveredFrameThrough) throw Error('recovering')
            if (at > guest.frameThrough || !guest.frameReservation) {
              guest.frameThrough = Math.max(guest.frameThrough, at + frameReservationMs)
              guest.frameReservation = null
              const reservation = persist()
              guest.frameReservation = reservation
              reservation.catch(() => {
                if (guest.frameReservation === reservation) guest.frameReservation = null
              })
            }
            await guest.frameReservation
          } else {
            if ([...devices.values()].reduce((sum, device) => sum + device.mutations.size, 0) >= maxMutationNonces) {
              throw Error('busy')
            }
            guest.mutations.set(nonce, at + clockSkew)
            await persist()
          }
          check(!closed && authorized() && devices.get(key) === guest)
          const session = handle([id, key, body.id, body.token].join('|'))
          const peerOwner = handle(key)
          try { value = result(cmd, await pool.execute({ ...cmd, session, peerOwner })) }
          finally {
            // A revocation may race a slow launch. Retire only that receiver's tabs.
            if (devices.get(key) !== guest && !closed) await pool.revoke?.(peerOwner)
          }
          check(value && devices.get(key) === guest)
        }
      }
      check(!closed && authorized())
      return seal(row, { ok: true, value }, packet)
    } catch (e) {
      return seal(row, { ok: false, error: ['gone','busy','recovering'].includes(e.message) ? e.message : 'denied' }, packet)
    }
  }
  return {
    id, routeKey, processPacket,
    relayHandles() {
      const handles = [...devices.keys()]
      if (validTicket()) handles.push(handle(ticket))
      return handles.map(handle).join(',')
    },
    async revoke(peerOwner) {
      check(!closed && authorized() && hex(peerOwner))
      const key = [...devices.keys()].find(k=>handle(k)===peerOwner)
      if (!key) return false
      devices.delete(key)
      ticket = null
      invitationRevision = randomUUID()
      await persist()
      await pool.revoke?.(peerOwner)
      return true
    },
    async issueReusable(revision, addresses, relay = false, relayHash) {
      const generation = invitationRevision
      const issued = reusableInvite(routeKey,generation ?? revision,addresses,relay,relayHash)
      await persist()
      check(!closed && authorized() && invitationRevision === generation)
      ticket = parseCode(issued.code).token
      expires = 0
      return issued
    },
    issue(addresses, relay = false, relayHash) {
      check(!closed && authorized())
      ticket = token()
      expires = now() + 300000
      const data = validate({ protocol: 'wut-peer-v2', scope: 'tabs', addresses, id, token: ticket, expires, relay, relayHash, seededGrant: true })
      const code = 'WUT2.' + Buffer.from(JSON.stringify(data)).toString('base64url')
      check(code.length <= 1205)
      return { code, expires }
    },
    get active() { return validTicket() },
    clear({ forget = true } = {}) {
      closed = true
      devices.clear()
      ticket = null
      // Serialize revocation after every outstanding replay checkpoint.
      return pending.catch(() => {}).then(() => forget ? checkpoint(null) : undefined)
    }
  }
}

export async function servePeers({ pool, metrics, owner, relay, report, store }) {
  const host = authority({ pool, metrics,
    saved: await store.loadPeerAuthority(owner.revision),
    checkpoint: value => store.savePeerAuthority(owner.revision, value),
    authorized: () => owner.store.intent() === owner.revision })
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
  let stopped = false, ws, reconnect, filterSocket, sentFilter
  function syncRelay() {
    if (!filterSocket || filterSocket !== ws || ws.readyState !== WebSocket.OPEN) return
    const next = host.relayHandles()
    if (sentFilter !== next) { ws.send(next); sentFilter = next }
  }
  function register() {
    if (stopped || !relay || !/^https:\/\/[a-z0-9.-]+$/.test(relay)) return
    ws = new WebSocket(relay.replace('https:', 'wss:') + '/host/' + host.id, 'wut2.' + host.routeKey)
    ws.binaryType = 'arraybuffer'
    ws.onmessage = async ({ data }) => {
      if (data === 'WUT2/handles') {
        filterSocket = ws
        sentFilter = undefined
        syncRelay()
        return
      }
      if (!(data instanceof ArrayBuffer) || data.byteLength > maxRequest + 16) return
      const packet = Buffer.from(data)
      try {
        const out = await host.processPacket(packet.subarray(16))
        syncRelay()
        if (!stopped && ws.readyState === WebSocket.OPEN) ws.send(Buffer.concat([packet.subarray(0,16), out]))
      } catch { /* Unauthenticated. */ }
    }
    ws.onclose = () => { if (!stopped) reconnect = setTimeout(register, 5000) }
  }
  register()
  let last, issued, refreshing = false
  const refresh = async () => {
    const removal = owner.store.read('remove-request')
    if (removal?.revision === owner.revision && hex(removal.device) && hex(removal.id) &&
        removal.id !== owner.store.read('remove-result')?.id) {
      owner.store.write('invite',null)
      last = null
      const removed = await host.revoke(removal.device)
      if (stopped || owner.store.intent() !== owner.revision) return
      owner.store.write('remove-result',{id:removal.id,removed})
    }
    const requestRow = owner.store.read('invite-request')
    const request = requestRow?.nonce
    if (request !== last || !host.active && issued) {
      const create = request && request !== last
      last = request
      issued = null
      owner.store.write('invite', null)
      if (create) {
        const ips = [...new Set(Object.values(networkInterfaces()).flat().filter(n => n && !n.internal)
          .map(n => n.address).filter(validAddress))]
        try {
          const addresses = ips.slice(0,10), relayHash = relay ? handle(relay) : undefined
          if (requestRow.reusable === true && request === owner.revision) {
            issued = await host.issueReusable(request,addresses,!!relay,relayHash)
            if (stopped || owner.store.intent() !== request) return
            owner.store.write('invite', {reusable:true, addresses, relay:!!relay, relayHash, revision:request})
          } else {
            issued = host.issue(addresses, !!relay, relayHash)
            owner.store.write('invite', { ...issued, revision: owner.revision })
          }
        } catch { if (!stopped) { last = null; report('Unreachable') } }
      }
    }
  }
  report('Listening')
  const timer = setInterval(() => {
    if (!refreshing) {
      refreshing = true
      refresh().catch(() => report('Unreachable')).finally(()=>{ refreshing=false })
    }
    syncRelay()
  }, 1000)
  return ({ forget = true } = {}) => {
    stopped = true
    clearInterval(timer)
    clearTimeout(reconnect)
    ws?.close()
    const checkpoint = host.clear({ forget })
    owner.store.write('invite', null)
    for (const socket of sockets) socket.destroy()
    return Promise.all([checkpoint, new Promise(resolve => server.close(resolve))])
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
    // The installed relay must match the invitation when the host supplies a digest.
    check(!row.relayHash || row.relayHash === handle(relay))
    const response = await fetch(relay + '/route/' + row.id, {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' },
      redirect: 'error', signal: AbortSignal.timeout(20000), body: packet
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
  if (!row.reusable) check(Number.isSafeInteger(row.expires) && row.expires > Date.now() && row.expires <= Date.now() + 660000)
  return row
}
