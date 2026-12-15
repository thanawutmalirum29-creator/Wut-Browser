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
  const unbounded = (value.unbounded ?? old.unbounded) === true
  const capacity = unbounded ? null : count(value.capacity ?? old.capacity, Number.MAX_SAFE_INTEGER)
  const sessions = count(value.sessions, Number.MAX_SAFE_INTEGER)
  if ((!unbounded && capacity == null) || sessions == null) return
  return {
    capacity, sessions, unbounded, gpuPercent: metric(value.gpuPercent, 100),
    rtc: (value.rtc ?? old.rtc) === true,
    name: label(value.name ?? old.name, 48) || 'Wut Host',
    platform: label(value.platform ?? old.platform, 32),
    cores: count(value.cores ?? old.cores, 4096),
    totalMiB: count(value.totalMiB ?? old.totalMiB, 2 ** 32),
    freeMiB: metric(value.freeMiB, 2 ** 32),
    swapMiB: metric(value.swapMiB, 2 ** 32),
    cpuPercent: metric(value.cpuPercent, 100),
    gpu: label(value.gpu ?? old.gpu, 80) || null
  }
}

// Prefer hosts with measured CPU and memory headroom per admitted session.
// Ping is gateway-to-agent round-trip time, not a client RTT estimate.
export function score(h) {
  if (!h.unbounded && h.sessions >= h.capacity) return 0
  const cpu = (h.cores ?? 1) * (100 - (h.cpuPercent ?? 75)) / 100
  const memory = (h.freeMiB ?? 256) / 1024
  const available = h.unbounded ? 1 / (1 + h.sessions / (h.cores || 1)) : (h.capacity - h.sessions) / h.capacity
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

// Match the host's bounded control vocabulary. Rebuild each item so fields
// such as session, request and destination cannot cross the gateway boundary.
function input(c) {
  const op = c?.op
  if (op === 'copy' || op === 'all') return { op }
  if (op === 'insert' || op === 'cut') {
    if (typeof c.text !== 'string' || !c.text.length || c.text.length > 32768) return
    return { op, text: c.text, ...(op === 'insert' && c.typed === true ? { typed: true } : {}) }
  }
  if (op === 'key') {
    if (c.ctrl || c.alt || (c.shift != null && typeof c.shift !== 'boolean') ||
        typeof c.key !== 'string' || !/^(?:Arrow(?:Left|Up|Down|Right)|Tab|Escape|Enter|Backspace|[a-zA-Z0-9])$/.test(c.key)) return
    return { op, key: c.key, shift: c.shift === true }
  }
  if (op === 'game') {
    const { type, x, y, key, down } = c
    if (['down', 'move', 'up', 'tap'].includes(type) && metric(x, 1) != null && metric(y, 1) != null) {
      return { op, type, x, y }
    }
    if (['touchStart','touchMove','touchEnd','touchCancel'].includes(type) && metric(x, 1) != null && metric(y, 1) != null) {
      return { op, type, x, y }
    }
    if (type === 'keep' || type === 'release') return { op, type }
    if (type === 'wheel' && metric(x, 1) != null && metric(y, 1) != null &&
        [c.dx, c.dy].every(v => Number.isFinite(v) && Math.abs(v) <= 4096)) {
      return { op, type, x, y, dx: c.dx, dy: c.dy }
    }
    if (type === 'key' && typeof down === 'boolean' && typeof key === 'string' &&
        /^(?:Arrow(?:Left|Up|Down|Right)|Key[A-Z]|Digit[0-9]|Space|Enter|Escape|ShiftLeft|Backspace)$/.test(key)) {
      return { op, type, key, down }
    }
  }
}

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
    if (body.view != null) {
      const { width, height } = body.view
      if (![width, height].every(n => Number.isInteger(n) && n >= 64 && n <= 2048) ||
          width * height > 2400000 || width > height * 8 || height > width * 8) return
      cmd.view = { width, height }
    }
    cmd.height = body.height ?? 360
    cmd.fps = body.fps ?? 1
    if (!qualities.includes(cmd.height) || !rates.includes(cmd.fps)) return
  }
  if (body.op === 'frame') {
    if (body.capture != null) {
      const { height, jpeg } = body.capture
      if (body.metadataOnly || !Number.isInteger(height) || height < 64 || height > 1080 || !Number.isInteger(jpeg) || jpeg < 30 || jpeg > 90) return
      cmd.capture = { height, jpeg }
      if (body.capture.fps !== undefined) {
        if (!Number.isInteger(body.capture.fps) || body.capture.fps < 1 || body.capture.fps > 10) return
        cmd.capture.fps = body.capture.fps
      }
    }
    if (body.region !== undefined) {
      if (body.region !== true || body.probe || body.metadataOnly) return
      cmd.region = true
    }
    if (body.tiles !== undefined) {
      if (!cmd.region || body.tiles !== true) return
      cmd.tiles = true
    }
    if (body.probe !== undefined) {
      if (body.probe !== true || !cmd.capture || cmd.capture.height !== 64) return
      cmd.probe = true
    }
    if (body.known != null) {
      if (typeof body.known !== 'string' || !/^[a-zA-Z0-9_-]{0,128}$/.test(body.known)) return
      cmd.known = body.known
    }
    for (const option of ['metadataOnly', 'suspend']) {
      if (body[option] === undefined) continue
      if (typeof body[option] !== 'boolean') return
      cmd[option] = body[option]
    }
  }
  if (body.op === 'control') {
    if (body.sync !== undefined) {
      if (!Number.isSafeInteger(body.sync) || body.sync < 1 || body.seq !== undefined || body.commands !== undefined) return
      return { op:'control', sync:body.sync }
    }
    if (!Number.isSafeInteger(body.seq) || body.seq < 1 || !Array.isArray(body.commands) ||
        !body.commands.length || body.commands.length > 64) return
    cmd.seq = body.seq
    cmd.commands = body.commands.map(input)
    if (!cmd.commands.every(Boolean)) return
  }
  if (body.op === 'rtc') {
    if (body.offer?.type !== 'offer' || typeof body.offer.sdp !== 'string' ||
        !body.offer.sdp.startsWith('v=0\r\n') || /^m=audio\b/im.test(body.offer.sdp) || body.offer.sdp.length > 65536) return
    cmd.offer = { type: 'offer', sdp: body.offer.sdp }
  }
  return cmd
}

function region(item,known) {
  if (!item?.patch || typeof item.data !== 'string' || !item.data.startsWith('iVBORw0KGgo') ||
      !/^[a-zA-Z0-9+/]+=*$/.test(item.data)) return
  const { base, x, y, width, height, fullWidth, fullHeight } = item.patch
  if (base !== known || ![x,y,width,height,fullWidth,fullHeight].every(Number.isSafeInteger) ||
      x < 0 || y < 0 || width <= 0 || height <= 0 || fullWidth > 2048 || fullHeight > 1080 ||
      x + width > fullWidth || y + height > fullHeight) return
  const header = Buffer.from(item.data.slice(0,32), 'base64')
  if (header.length !== 24 || header.toString('ascii',12,16) !== 'IHDR' ||
      header.readUInt32BE(16) !== width || header.readUInt32BE(20) !== height) return
  return { base, x, y, width, height, fullWidth, fullHeight }
}

// Hosts are untrusted. Return only typed tab data, never arbitrary headers,
// host responses, navigation schemes or internal exception text.
export function result(cmd, value) {
  if (cmd.op === 'close') return {}
  if (!value || typeof value !== 'object') return
  const data = {}
  if (value.controlSync === true) data.controlSync = true
  if (value.autoFit === true) data.autoFit = true
  if (value.touchScroll === true) data.touchScroll = true
  if (value.snapshotV2 === true && [720,1080].includes(value.maxSnapshot)) {
    data.snapshotV2 = true
    data.maxSnapshot = value.maxSnapshot
    if (value.maxSnapshotFps === 10) data.maxSnapshotFps = 10
    if (value.region === true) data.region = true
    if (data.region && (value.tiles === true || Array.isArray(value.tiles))) data.tiles = true
  }
  if (value.url) {
    data.url = publicURL(value.url)
    if (!data.url && value.url !== 'about:blank') return
  }
  if (value.title != null) data.title = label(value.title, 160)
  if (count(value.seq, Number.MAX_SAFE_INTEGER) != null) data.seq = value.seq
  if (cmd.op === 'frame' && !cmd.metadataOnly) {
    if (value.patch != null || Array.isArray(value.tiles)) {
      if (!cmd.region || !cmd.known || cmd.probe || !value.hash || value.hash === cmd.known) return
      if (Array.isArray(value.tiles)) {
        if (!cmd.tiles || value.data != null || value.patch != null || value.tiles.length < 2 || value.tiles.length > 8) return
        data.tiles = []
        for (const item of value.tiles) {
          const patch = region(item,cmd.known)
          if (!patch || data.tiles.some(({patch:other}) =>
            other.fullWidth !== patch.fullWidth || other.fullHeight !== patch.fullHeight ||
            (patch.x < other.x + other.width && other.x < patch.x + patch.width &&
             patch.y < other.y + other.height && other.y < patch.y + patch.height))) return
          data.tiles.push({ patch, data:item.data })
        }
      } else {
        data.patch = region(value,cmd.known)
        if (!data.patch) return
      }
    }
    if (value.data != null && (typeof value.data !== 'string' ||
        !data.patch && !value.data.startsWith('/9j/') || !/^[a-zA-Z0-9+/]+=*$/.test(value.data))) return
    if (value.hash != null && (typeof value.hash !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value.hash))) return
    data.data = cmd.probe || value.hash && value.hash === cmd.known ? null : value.data ?? null
    for (const field of ['captureMs','encodeMs','queueMs']) {
      if (Number.isInteger(value[field]) && value[field] >= 0 && value[field] <= 120000) data[field] = value[field]
    }
    data.hash = value.hash ?? ''
  }
  if (cmd.op === 'control') {
    if (cmd.sync !== undefined) {
      if (value.seq !== cmd.sync || typeof value.applied !== 'boolean') return
      return { seq:value.seq, applied:value.applied }
    }
    if (value.seq !== cmd.seq || !Array.isArray(value.results) || value.results.length !== cmd.commands.length) return
    data.results = value.results.map((item, i) => {
      const row = { ok: item?.ok === true }
      if (cmd.commands[i].op === 'copy' && row.ok && typeof item.text === 'string' && item.caret?.masked !== true &&
          !['password', 'pin'].includes(item.focus)) row.text = item.text.slice(0, 32768)
      if (['', 'text', 'number', 'password', 'pin'].includes(item?.focus)) row.focus = item.focus
      if (row.ok && item.caret) {
        const { length, start, end, masked } = item.caret
        if (masked === true || ['password', 'pin'].includes(row.focus)) row.caret = { masked: true }
        else if ([length, start, end].every(Number.isSafeInteger) && start >= 0 &&
            start <= end && end <= length && length <= 4096) row.caret = { length, start, end }
      }
      return row
    })
  }
  if (cmd.op === 'rtc') {
    if (value.answer?.type !== 'answer' || typeof value.answer.sdp !== 'string' ||
        !value.answer.sdp.startsWith('v=0\r\n') || /^m=audio\b/im.test(value.answer.sdp) || value.answer.sdp.length > 65536) return
    data.answer = { type: 'answer', sdp: value.answer.sdp }
  }
  return data
}
