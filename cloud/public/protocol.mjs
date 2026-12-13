import { createHash, createPublicKey, verify } from 'node:crypto'
import { isIP } from 'node:net'
import ipaddr from 'ipaddr.js'

export const digest = value => createHash('sha256').update(value).digest('hex')
export const hex = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
const uuid = s => typeof s === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(s)
const label = (s, size) => typeof s === 'string' ? s.replace(/\p{C}/gu, '').trim().slice(0, size) : ''
const metric = (v, max) => Number.isFinite(v) && v >= 0 && v <= max ? v : null
const count = (v, max) => Number.isSafeInteger(v) ? metric(v, max) : null

// A gateway learns a public key. It cannot use the signature on its own
// challenge to register the machine at another gateway.
export function identity(hello, origin, challenge) {
  if (hello?.op !== 'hello' || typeof hello.key !== 'string' ||
      !/^302a300506032b6570032100[0-9a-f]{64}$/.test(hello.key) ||
      typeof hello.signature !== 'string' || !/^[0-9a-f]{128}$/.test(hello.signature)) return
  const key = createPublicKey({ key: Buffer.from(hello.key, 'hex'), format: 'der', type: 'spki' })
  const message = Buffer.from('wut-host-v1:' + origin + ':' + challenge)
  if (verify(null, message, key, Buffer.from(hello.signature, 'hex'))) return digest(hello.key)
}

export function telemetry(value, old = {}) {
  const capacity = count(value.capacity ?? old.capacity, 64)
  const sessions = count(value.sessions, 64)
  if (capacity == null || sessions == null) return
  return {
    capacity, sessions,
    rtc: (value.rtc ?? old.rtc) === true,
    name: label(value.name ?? old.name, 48) || 'Wut Host',
    platform: label(value.platform ?? old.platform, 32),
    cores: count(value.cores ?? old.cores, 4096),
    totalMiB: count(value.totalMiB ?? old.totalMiB, 2 ** 32),
    freeMiB: metric(value.freeMiB, 2 ** 32),
    cpuPercent: metric(value.cpuPercent, 100),
    gpu: label(value.gpu ?? old.gpu, 80) || null
  }
}

// Prefer hosts with measured CPU and memory headroom per admitted session.
// Ping is gateway-to-agent round-trip time, not a client RTT estimate.
export function score(h) {
  if (h.sessions >= h.capacity) return 0
  const cpu = (h.cores ?? 1) * (100 - (h.cpuPercent ?? 75)) / 100
  const memory = (h.freeMiB ?? 256) / 1024
  const available = (h.capacity - h.sessions) / h.capacity
  return (1 + Math.log1p(cpu) + Math.log1p(memory)) * available / (1 + (h.ping ?? 250) / 80)
}

function publicURL(raw) {
  if (typeof raw !== 'string' || raw.length > 8192 || !URL.canParse(raw)) return
  const url = new URL(raw)
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host)) {
    const ip = ipaddr.parse(host)
    if (host === '168.63.129.16' || ip.range() !== 'unicast' ||
        (ip.kind() === 'ipv6' && !ip.match(ipaddr.parse('2000::'), 3))) return
  } else if (!host.includes('.') || host.endsWith('.') || /\.(?:localhost|local|lan|internal|home|arpa)$/.test(host)) return
  // The runtime must also isolate outbound traffic and check all DNS answers,
  // redirects and subresources. The gateway never resolves a supplied URL.
  return url.href
}

const qualities = [144, 240, 360, 480, 720, 1080]
const rates = [1, 5, 10, 15, 20, 24, 30, 60]
const ops = new Set(['open', 'navigate', 'frame', 'control', 'quality', 'back', 'forward', 'reload', 'rtc', 'close'])

// Enumerate fields explicitly. Never pass player capabilities, request IDs,
// destination IPs or caller-chosen machine-management operations to an agent.
export function command(body) {
  if (!ops.has(body?.op) || !uuid(body.id) || !hex(body.token) ||
      !(hex(body.host) || (body.op === 'open' && body.host === 'auto'))) return
  const cmd = { op: body.op }
  if (body.op === 'open' || body.op === 'navigate') {
    cmd.url = publicURL(body.url)
    if (!cmd.url) return
  }
  if (body.op === 'open' || body.op === 'quality') {
    cmd.height = body.height ?? 360
    cmd.fps = body.fps ?? 1
    if (!qualities.includes(cmd.height) || !rates.includes(cmd.fps)) return
  }
  if (body.op === 'frame' && body.known != null) {
    if (typeof body.known !== 'string' || !/^[a-zA-Z0-9_-]{0,128}$/.test(body.known)) return
    cmd.known = body.known
  }
  if (body.op === 'control') {
    if (!Number.isSafeInteger(body.seq) || body.seq < 1 || !Array.isArray(body.commands) ||
        !body.commands.length || body.commands.length > 64 ||
        !body.commands.every(c => ['insert', 'cut', 'copy', 'all', 'key', 'game'].includes(c?.op))) return
    cmd.seq = body.seq
    cmd.commands = body.commands
  }
  if (body.op === 'rtc') {
    if (body.offer?.type !== 'offer' || typeof body.offer.sdp !== 'string' ||
        !body.offer.sdp.startsWith('v=0\r\n') || body.offer.sdp.length > 65536) return
    cmd.offer = { type: 'offer', sdp: body.offer.sdp }
  }
  return cmd
}

// Hosts are untrusted. Return only typed tab data, never arbitrary headers,
// host responses, navigation schemes or internal exception text.
export function result(cmd, value) {
  if (cmd.op === 'close') return {}
  if (!value || typeof value !== 'object') return
  const data = {}
  if (value.url) {
    data.url = publicURL(value.url)
    if (!data.url && value.url !== 'about:blank') return
  }
  if (value.title != null) data.title = label(value.title, 160)
  if (count(value.seq, Number.MAX_SAFE_INTEGER) != null) data.seq = value.seq
  if (cmd.op === 'frame') {
    if (value.data != null && (typeof value.data !== 'string' ||
        !value.data.startsWith('/9j/') || !/^[a-zA-Z0-9+/]+=*$/.test(value.data))) return
    data.data = value.data ?? null
    data.hash = label(value.hash, 128)
  }
  if (cmd.op === 'control') {
    if (!Array.isArray(value.results) || value.results.length !== cmd.commands.length) return
    data.results = value.results.map((item, i) => {
      const row = { ok: item?.ok === true }
      if (cmd.commands[i].op === 'copy' && row.ok && typeof item.text === 'string') row.text = item.text.slice(0, 32768)
      if (['', 'text', 'number', 'password', 'pin'].includes(item?.focus)) row.focus = item.focus
      return row
    })
  }
  if (cmd.op === 'rtc') {
    if (value.answer?.type !== 'answer' || typeof value.answer.sdp !== 'string' ||
        !value.answer.sdp.startsWith('v=0\r\n') || value.answer.sdp.length > 65536) return
    data.answer = { type: 'answer', sdp: value.answer.sdp }
  }
  return data
}
