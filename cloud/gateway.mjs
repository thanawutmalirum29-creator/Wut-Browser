import { randomUUID } from 'node:crypto'
import { fingerprint } from './devices.mjs'

// Machine identity is provisioned once by the owner, independent of client IP.
// Agents make outbound HTTPS requests. No address learned from them is dialled.
// The allowlist is re-read on every poll and catalog lookup for revocation.
const slug = v => typeof v === 'string' && /^[\w-]{1,80}$/.test(v)
const label = v => typeof v === 'string' && !/\p{C}/u.test(v) ? v.slice(0, 80) : ''
const metrics = v => Number.isFinite(v) && v >= 0 ? v : null
const kinds = new Set(['browser','android','application','desktop'])
export function gateway(settings, now = Date.now) {
  const machines = new Map()
  const outstanding = new Map()
  const current = () => {
    const { agents } = settings()
    if (!Array.isArray(agents) || new Set(agents.map(a => a.id)).size !== agents.length ||
        new Set(agents.map(a => a.keyHash)).size !== agents.length) throw new Error('Agent identity')
    const secrets = new Set(agents.map(a => a.keyHash))
    const hash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
    for (const agent of agents) {
      if (!slug(agent.id) || !hash(agent.keyHash) || !Array.isArray(agent.apps) || !agent.apps.every(slug) ||
          !Array.isArray(agent.players) || !agent.players.every(id => hash(id) && !secrets.has(id))) {
        throw new Error('Check the machine, application and player allowlists')
      }
    }
    return agents
  }
  const online = m => m && now() - m.seen < 35000
  function report(token, data) {
    if (!token || token.length < 32 || !slug(data?.id) || data.version !== 1) return
    const hash = fingerprint(token)
    const entry = current().find(a => a.id === data.id && a.keyHash === hash)
    if (!entry) return
    let m = machines.get(entry.id)
    if (!m || m.hash !== hash) {
      m = { hash, id: entry.id, pending: new Map(), waiters: new Map() }
      machines.set(entry.id, m)
    }
    if (data.hello) {
      const h = data.hello
      if (!Array.isArray(h.apps) || new Set(h.apps.map(a => a.id)).size !== h.apps.length || !h.apps.every(a => slug(a.id) && label(a.title) && kinds.has(a.runtime))) return
      m.apps = h.apps.map(({ id, title, runtime }) => ({ id, title: label(title), runtime }))
      m.facts = { platform: label(h.platform), arch: label(h.arch), cores: metrics(h.cores), totalMiB: metrics(h.totalMiB),
        storageMiB: metrics(h.storageMiB), cpuPercent: metrics(h.cpuPercent),
        freeMiB: metrics(h.freeMiB), gpu: label(h.gpu), vramMiB: metrics(h.vramMiB), release: label(h.release),
        virtualization: h.virtualization === true, display: label(h.display), capture: h.capture === true,
        input: h.input === true, installed: Array.isArray(h.installed) ? h.installed.map(label).slice(0, 12) : [] }
    }
    if (!m.facts) return { register: true }
    m.seen = now()
    if (data.result) {
      const slot = outstanding.get(data.result.id)
      if (slot?.machine === m) slot.complete(data.result)
      return { received: true }
    }
    if (!['input','capture','session'].includes(data.lane)) return { registered: true }
    return poll(m, data.lane)
  }

  // Long polling keeps input independent of periodic frames. Poll redelivery
  // uses the same opaque request id until a result arrives.
  function poll(m, lane) {
    const available = () => [...m.pending.values()].find(item => item.lane === lane && item.next <= now())
    m.waiters.get(lane)?.()
    return new Promise(resolve => {
      const deliver = () => {
        clearTimeout(timer)
        m.waiters.delete(lane)
        const item = available()
        if (item) item.next = now() + 4000
        resolve(item?.request ?? {})
      }
      const timer = setTimeout(deliver, 10000)
      if (available()) deliver()
      else m.waiters.set(lane, deliver)
    })
  }

  function call(m, session, op, payload = {}) {
    const lane = op === 'frame' ? 'capture' : op === 'input' ? 'input' : 'session'
    const request = { id: randomUUID(), session, op, ...payload }
    return new Promise((resolve, reject) => {
      function complete(result) {
        clearTimeout(timer)
        outstanding.delete(request.id)
        m.pending.delete(request.id)
        if (result?.ok === true) resolve(result.value)
        else reject(new Error('Agent unavailable'))
      }
      const timer = setTimeout(complete, op === 'open' ? 35000 : 18000)
      outstanding.set(request.id, { machine: m, complete })
      m.pending.set(request.id, { lane, request, next: 0 })
      m.waiters.get(lane)?.()
    })
  }
  function directory(player) {
    const hosts = []
    const games = []
    for (const a of current()) {
      if (!slug(a.id) || !Array.isArray(a.players) || !a.players.includes(player)) continue
      const m = machines.get(a.id)
      const matched = m?.hash === a.keyHash
      const ready = matched && online(m) && m.facts.capture && m.facts.input
      const name = label(a.name) || a.id
      const state = !matched ? 'discovered' : !online(m) ? 'offline' : !ready ? 'unsupported' :
        m.sessions?.size ? 'running' : 'ready'
      hosts.push({ id: a.id, name, provider: label(a.provider), region: label(a.region), state,
        rate: metrics(a.rate), currency: label(a.currency), sessions: matched ? m.sessions?.size ?? 0 : 0,
        ...(matched ? m.facts : {}), runtimes: matched ? [...new Set(m.apps.filter(app => a.apps.includes(app.id)).map(app => app.runtime))] : [] })
      if (ready) for (const app of m.apps) {
        if (!a.apps?.includes(app.id)) continue
        games.push({ id: 'remote/' + a.id + '/' + app.id, title: name + ' · ' + app.title, runtime: app.runtime,
          agent: a.id, app: app.id, player })
      }
    }
    return { hosts, games }
  }

  async function launch({ game, snapshot, signal, connected, onFrame, onControl, end }) {
    const m = machines.get(game.agent)
    if (!online(m)) throw new Error('Agent offline')
    const entry = current().find(a => a.id === game.agent)
    if (!entry) throw new Error('Agent permission')
    const sid = randomUUID()
    const rpc = async (op, data) => {
      if (signal.aborted || !directory(game.player).games.some(g => g.id === game.id) || machines.get(game.agent) !== m) {
        end()
        throw new Error('Agent permission')
      }
      return call(m, sid, op, data)
    }
    m.sessions ??= new Set()
    m.sessions.add(sid)
    signal.addEventListener('abort', () => {
      m.sessions.delete(sid)
      call(m, sid, 'close').catch(() => {})
    }, { once: true })
    const opened = await rpc('open', { app: game.app, snapshot })
    onFrame(async known => {
      const frame = await rpc('frame', { known })
      if (!frame) return null
      if (typeof frame.data !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(frame.hash) || !['jpeg','webp'].includes(frame.format)) throw new Error('Frame')
      const bytes = Buffer.from(frame.data, 'base64')
      return { bytes, format: frame.format, hash: frame.hash }
    })
    onControl(async command => {
      const result = await rpc('input', { command })
      const response = { ok: result?.ok === true }
      // Providers use the same clipboard boundary as direct tab Hosts. A
      // failed copy or a masked field must never become a client clipboard.
      if (command.op === 'copy' && response.ok && typeof result?.text === 'string' &&
          result.caret?.masked !== true && !['password', 'pin'].includes(result.focus)) {
        response.text = result.text.slice(0, 32768)
      }
      if (['', 'text','password','pin','number'].includes(result?.focus)) response.focus = result.focus
      if (response.ok && result.caret) {
        const { length, start, end, masked } = result.caret
        if (masked === true || ['password', 'pin'].includes(response.focus)) response.caret = { masked: true }
        else if ([length, start, end].every(Number.isSafeInteger) && start >= 0 &&
            start <= end && end <= length && length <= 4096) response.caret = { length, start, end }
      }
      return response
    }, opened?.inputLeaseMs === 15000 ? { inputLeaseMs: 15000 } : undefined)
    connected()
  }
  function accepts(token) {
    return typeof token === 'string' && token.length >= 32 && token.length <= 128 &&
      current().some(a => a.keyHash === fingerprint(token))
  }
  return { accepts, report, directory, launch }
}
