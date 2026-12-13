import { access, constants, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sessions } from './sessions.mjs'
import { hostState } from './state.mjs'
import { readTurn } from './sender.mjs'

const runtime = new URL('./vendor/runtime.mjs', import.meta.url)
const { monitor } = await import(runtime.href).catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error
  return import('../../cloud/runtime.mjs')
})

async function findBrowser() {
  const windows = process.platform === 'win32'
  const candidates = [
    process.resourcesPath && join(process.resourcesPath, 'chromium', windows ? 'chrome.exe' : 'chrome'),
    ...(windows ? [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean)
      .flatMap(root => [join(root, 'Microsoft/Edge/Application/msedge.exe'), join(root, 'Google/Chrome/Application/chrome.exe')])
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

function register(origin, store, pool, metrics, status) {
  const url = endpoint(origin)
  let ws, timer, pulse, stopped = false, attempts = 0
  function connect() {
    if (stopped) return
    let registered = false, challenged = false, last = Date.now()
    const socket = ws = new WebSocket(url)
    function disconnect() {
      if (ws !== socket || stopped) return
      ws = null
      clearInterval(pulse)
      socket.close()
      status(origin, false)
      const wait = Math.min(30000, 500 * 2 ** Math.min(attempts++, 6))
      timer = setTimeout(connect, wait + Math.random() * wait / 4)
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
          status(origin, true)
          return
        }
        if (task.op === 'heartbeat') { last = Date.now(); return }
        if (!/^[a-f0-9-]{36}$/.test(task.request)) return disconnect()
        const reply = { op: 'result', request: task.request }
        try { send({ ...reply, ok: true, value: await pool.execute(task) }) }
        catch (error) {
          const known = ['invalid', 'busy', 'gone', 'recovering'].includes(error.message)
          send({ ...reply, ok: false, error: known ? error.message : 'failed' })
        }
      } catch { disconnect() }
    }
  }
  connect()
  return () => {
    stopped = true
    clearTimeout(timer)
    clearInterval(pulse)
    ws?.close()
  }
}

export async function startHost({ directory, report, signal, networkFile, onPage }) {
  const network = JSON.parse(await readFile(networkFile ?? new URL('../network.json', import.meta.url), 'utf8'))
  const origins = [...new Set([network.gateway, network.backup].filter(Boolean))]
  const executablePath = await findBrowser()
  if (!origins.length || !executablePath) {
    report('Unreachable', !origins.length ? 'Gateway unavailable' : 'Chromium unavailable')
    return async () => {}
  }
  origins.forEach(endpoint)
  signal.throwIfAborted()
  const store = await hostState(directory)
  const turn = await readTurn(directory)
  const measure = monitor(executablePath)
  const first = await measure()
  const capacity = Math.max(1, Math.min(8, Math.floor(first.cores), Math.floor(first.totalMiB / 768)))
  const pool = await sessions({ store, directory, executablePath, turn, onPage, capacity })
  const metrics = async () => {
    const facts = await measure()
    const platform = { win32: 'Windows', linux: 'Linux', darwin: 'macOS' }[facts.platform] ?? facts.platform
    return { name: platform + ' ' + store.id.slice(0, 6), platform, cores: Math.floor(facts.cores),
      totalMiB: facts.totalMiB, freeMiB: facts.freeMiB, cpuPercent: facts.cpuPercent, gpu: facts.gpus[0]?.name,
      capacity: Math.min(capacity, pool.count + Math.floor(facts.freeMiB / 512)), sessions: pool.count, rtc: !!turn }
  }
  const live = new Set()
  const status = (origin, connected) => {
    if (connected) live.add(origin)
    else live.delete(origin)
    report(live.size ? 'Online' : 'Unreachable')
  }
  const disconnect = origins.map(origin => register(origin, store, pool, metrics, status))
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
