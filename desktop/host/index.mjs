import { access, constants, readFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { checkBrowser } from './browser.mjs'
import { sessions } from './sessions.mjs'
import { hostState } from './state.mjs'
import { readTurn } from './sender.mjs'

const runtime = new URL('./vendor/runtime.mjs', import.meta.url)
const { monitor, runtimeConfig } = await import(runtime.href).catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error
  return import('../../cloud/runtime.mjs')
})

async function findBrowser() {
  const windows = process.platform === 'win32'
  if (process.env.WUT_CHROMIUM) {
    const path = process.env.WUT_CHROMIUM
    if (!isAbsolute(path)) throw new Error('Expected absolute Chromium path')
    return access(path, constants.X_OK).then(() => path, () => undefined)
  }
  const candidates = [
    process.resourcesPath && join(process.resourcesPath, 'chromium', windows ? 'chrome.exe' : 'chrome'),
    ...(windows ? ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe']
      .flatMap(file => [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean)
        .map(root => join(root, file)))
      : ['/usr/bin/chromium', '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'])
  ]
  for (const path of candidates) {
    if (path && await access(path, constants.X_OK).then(() => true, () => false)) return path
  }
}

function endpoint(origin) {
  const url = URL.parse(origin)
  if (!url || origin !== url.origin ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1'))) {
    throw new Error('Invalid gateway')
  }
  return origin.replace(/^http/, 'ws') + '/v1/agent'
}

const backoff = attempts => {
  const ms = Math.min(30000, 500 * 2 ** Math.min(attempts, 6))
  return ms + Math.random() * ms / 4
}

async function respond(task, pool, send) {
  if (!/^[a-f0-9-]{36}$/.test(task.request)) throw new Error('Invalid request')
  const reply = { op: 'result', request: task.request }
  try { send({ ...reply, ok: true, value: await pool.execute(task) }) }
  catch (error) {
    const known = ['invalid', 'busy', 'gone', 'recovering'].includes(error.message)
    send({ ...reply, ok: false, error: known ? error.message : 'failed' })
  }
}

// Optional second connection, bound to this registration only. A blocked JPEG
// transfer must not delay input acknowledgements, heartbeats or owner shutdown.
function mediaChannel(origin, id, mediaKey, pool) {
  let current, timer, attempts = 0
  function open() {
    const socket = current = new WebSocket(origin.replace(/^http/, 'ws') + '/v1/media')
    let bound = false
    function retry() {
      if (current !== socket) return
      current = null
      clearTimeout(timer)
      socket.close()
      timer = setTimeout(open, backoff(attempts++))
    }
    function send(body) {
      if (current !== socket) return
      if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 4 * 1024 * 1024) return retry()
      socket.send(JSON.stringify(body))
    }
    timer = setTimeout(retry, 10000)
    socket.onclose = socket.onerror = retry
    socket.onopen = () => send({ op: 'bind', id, mediaKey })
    socket.onmessage = async event => {
      if (current !== socket) return
      try {
        if (typeof event.data !== 'string' || event.data.length > 4096) return retry()
        const task = JSON.parse(event.data)
        if (!bound && task.op === 'bound') {
          clearTimeout(timer)
          bound = true
          attempts = 0
          return
        }
        if (!bound || task.op !== 'frame' || task.metadataOnly) return retry()
        await respond(task, pool, send)
      } catch { retry() }
    }
  }
  open()
  return () => {
    clearTimeout(timer)
    const socket = current
    current = null
    socket?.close()
  }
}

function register(origin, store, pool, metrics, status) {
  const url = endpoint(origin)
  let ws, timer, pulse, closeMedia, stopped = false, attempts = 0
  function connect() {
    if (stopped) return
    let registered = false, challenged = false, last = Date.now()
    const socket = ws = new WebSocket(url)
    function disconnect() {
      if (ws !== socket || stopped) return
      ws = null
      clearInterval(pulse)
      closeMedia?.()
      socket.close()
      status(origin, false)
      timer = setTimeout(connect, backoff(attempts++))
    }
    const send = body => {
      if (socket !== ws || stopped) return
      if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 4 * 1024 * 1024) return disconnect()
      socket.send(JSON.stringify(body))
    }
    pulse = setInterval(async () => {
      if (Date.now() - last > 30000) return disconnect()
      if (registered) {
        try { send({ op: 'heartbeat', ...await metrics() }) } catch { disconnect() }
      }
    }, 10000)
    socket.onclose = socket.onerror = disconnect
    socket.onmessage = async event => {
      try {
        if (socket !== ws || stopped) return
        if (typeof event.data !== 'string' || event.data.length > 100000) return disconnect()
        const task = JSON.parse(event.data)
        if (!registered) {
          if (!challenged && task.op === 'challenge' && /^[a-f0-9]{64}$/.test(task.nonce)) {
            challenged = true
            return send({ op: 'hello', key: store.key, signature: store.signature(origin, task.nonce), ...await metrics() })
          }
          if (!challenged || task.op !== 'registered' || task.id !== store.id) return disconnect()
          attempts = 0
          registered = true
          last = Date.now()
          if (typeof task.mediaKey === 'string' && /^[a-f0-9]{64}$/.test(task.mediaKey)) {
            closeMedia = mediaChannel(origin, store.id, task.mediaKey, pool)
          }
          status(origin, true)
          return
        }
        if (task.op === 'heartbeat') { last = Date.now(); return }
        await respond(task, pool, send)
      } catch { disconnect() }
    }
  }
  connect()
  return () => {
    stopped = true
    clearTimeout(timer)
    clearInterval(pulse)
    closeMedia?.()
    ws?.close()
  }
}

export async function startHost({ directory, report, signal, networkFile, onPage, direct }) {
  const network = JSON.parse(await readFile(networkFile ?? new URL('../network.json', import.meta.url), 'utf8'))
  const origins = direct ? [] : [...new Set([network.gateway, network.backup].filter(Boolean))]
  const executablePath = await findBrowser()
  if ((!direct && !origins.length) || !executablePath) {
    report('Unreachable', !origins.length ? 'Gateway unavailable' : 'Chromium unavailable')
    return async () => {}
  }
  origins.forEach(endpoint)
  signal.throwIfAborted()
  const { limit, floorMiB } = runtimeConfig({
    WUT_SESSION_LIMIT: process.env.WUT_SESSION_LIMIT, WUT_MIN_FREE_MIB: process.env.WUT_MIN_FREE_MIB
  })
  const store = await hostState(directory)
  const turn = await readTurn(directory)
  // A browser binary can exist on disk yet be unusable (e.g. missing sandbox
  // support in a container). Never publish an online host in that case.
  try { await checkBrowser(directory, executablePath) }
  catch (cause) {
    report('Unreachable', 'Sandboxed Chromium unavailable')
    // Preserve the local preflight error for diagnostics. Only the generic
    // availability status is sent to observers.
    throw new Error('Sandboxed Chromium unavailable', { cause })
  }
  signal.throwIfAborted()
  const measure = monitor(executablePath)
  const first = await measure()
  const capacity = Math.max(1, Math.min(limit ?? 8, 8, Math.floor(first.cores), Math.floor(first.totalMiB / 768)))
  // Share admission across all gateways. No network request can override the
  // owner ceiling or claim the same free memory for two simultaneous tabs.
  const room = facts => Math.max(0, Math.floor((facts.freeMiB - floorMiB) / 512))
  let available = Math.min(capacity, room(first))
  const pool = await sessions({ store, directory, executablePath, turn, onPage, capacity,
    canAdmit: count => count < available })
  const metrics = async () => {
    const facts = await measure()
    available = Math.min(capacity, pool.count + room(facts))
    const platform = { win32: 'Windows', linux: 'Linux', darwin: 'macOS' }[facts.platform] ?? facts.platform
    return { name: platform + ' ' + store.id.slice(0, 6), platform, cores: Math.floor(facts.cores),
      totalMiB: facts.totalMiB, freeMiB: facts.freeMiB, cpuPercent: facts.cpuPercent, gpu: facts.gpus[0]?.name,
      capacity: available, sessions: pool.count, rtc: !!turn }
  }
  const live = new Set()
  const status = (origin, connected) => {
    if (connected) live.add(origin)
    else live.delete(origin)
    report(live.size ? 'Online' : 'Unreachable')
  }
  const disconnect = origins.map(origin => register(origin, store, pool, metrics, status))
  if (direct) {
    const { directServer, pairing } = await import('../public/direct.mjs')
    const { rm, chmod } = await import('node:fs/promises')
    const pairs = pairing({ ...direct, id: store.id })
    const server = directServer({ ...direct, id: store.id, pairs, pool, metrics, report })
    await rm(direct.socket, { force: true })
    await new Promise((resolve, reject) => server.once('error', reject).listen(direct.socket, resolve))
    // Only the host and TLS sidecar have this private socket volume.
    await chmod(direct.socket, 0o666)
    report('Unreachable')
    disconnect.push(() => server.shutdown())
  }
  let stopping
  function stop({ forget = true } = {}) {
    if (!stopping) {
      for (const close of disconnect) close()
      stopping = pool.stop({ forget })
      report('Offline')
    }
    return stopping
  }
  signal.addEventListener('abort', () => { stop().catch(() => {}) }, { once: true })
  if (signal.aborted) await stop()
  return stop
}
