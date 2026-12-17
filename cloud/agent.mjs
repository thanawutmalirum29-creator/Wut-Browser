import { access, constants, statfs } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { monitor } from './runtime.mjs'
import { privateJson } from './devices.mjs'
import { catalog } from './updates.mjs'
import { launchSnapshot } from './snapshot.mjs'

const executable = path => path && access(path, constants.X_OK).then(() => true, () => false)
const defaults = {
  win32: ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'],
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium'],
  linux: ['/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome-stable','/usr/bin/google-chrome']
}

export async function detect(config, env = process.env) {
  const candidates = config.browser ? [config.browser] : (defaults[process.platform] ?? [])
  const found = []
  for (const path of candidates) if (await executable(path)) found.push(path)
  const extra = process.platform === 'linux' ? ['/usr/bin/firefox','/usr/bin/waydroid','/usr/bin/docker'] : []
  const installed = found.map(path => path.split(/[\\/]/).at(-1))
  for (const path of extra) if (await executable(path)) installed.push(path.split('/').at(-1))
  const measure = monitor(found[0] ?? '')
  const facts = await measure()
  const storage = await statfs(process.cwd()).catch(() => null)
  return { executablePath: found[0], measure, facts: {
    platform: facts.platform, arch: facts.arch, totalMiB: facts.totalMiB, freeMiB: facts.freeMiB,
    cores: facts.cores, installed, gpu: facts.gpus[0]?.name, vramMiB: facts.gpus[0]?.totalMiB,
    storageMiB: storage && Math.floor(storage.bavail * storage.bsize / 1048576),
    virtualization: process.platform === 'linux' && await access('/dev/kvm', constants.R_OK | constants.W_OK).then(() => true, () => false),
    protocols: ['https','snapshot'],
    display: env.WAYLAND_DISPLAY ? 'Wayland' : env.DISPLAY ? 'X11' : process.platform,
    release: '0.4.7'
  } }
}

function secure(origin) {
  const url = new URL(origin)
  if (url.origin !== origin || url.protocol !== 'https:' || url.port === '0') throw new Error('HTTPS origin required')
  return origin
}
// An operator-installed gateway can implement approved application, Android
// or desktop APIs. Only named resources cross the boundary, never shell text,
// scripts, credentials, filenames or player-selected network destinations.
export function providerAdapter(settings, fetcher = fetch) {
  const endpoint = secure(settings.origin) + '/wut/v1/session'
  if (typeof settings.key !== 'string' || settings.key.length < 32) throw new Error('Provider credential required')
  return async ({ session, app, snapshot, signal, onFrame, onControl }) => {
    const call = async (action, body = {}) => {
      const response = await fetcher(endpoint, { method: 'POST', redirect: 'error',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + settings.key },
        signal: action === 'close' ? AbortSignal.timeout(12000) : AbortSignal.any([signal, AbortSignal.timeout(12000)]),
        body: JSON.stringify({ session, action, ...body }) })
      if (!response.ok) throw new Error('Provider unavailable')
      if (response.status === 204) return null
      return response.json()
    }
    signal.addEventListener('abort', () => { call('close').catch(() => {}) }, { once: true })
    const opened = await call('open', { id: app.id, runtime: app.runtime, snapshot })
    if (!opened?.authorized || opened.session !== session) throw new Error('Permission required')
    onControl(command => call('input', { command }))
    onFrame(async known => {
      const frame = await call('frame', { known })
      if (!frame) return null
      return { bytes: Buffer.from(frame.data, 'base64'), format: frame.format, hash: frame.hash }
    })
  }
}

export function agentRuntime(apps, adapters) {
  const sessions = new Map()
  const requests = new Map()
  function close(id) {
    const s = sessions.get(id)
    if (!s) return
    clearTimeout(s.idle)
    sessions.delete(id)
    s.controller.abort()
  }
  async function execute(task) {
    const { op, session } = task
    if (op === 'close') { close(session); return true }
    if (op === 'open') {
      const app = apps.find(a => a.id === task.app)
      if (!app || sessions.has(session) || !adapters.has(app.runtime)) throw new Error('Unavailable')
      const controller = new AbortController()
      const s = { controller, touch() {
        clearTimeout(s.idle)
        s.idle = setTimeout(() => close(session), 150000)
      } }
      sessions.set(session, s)
      s.touch()
      try {
        await adapters.get(app.runtime)({ session, app, game: app, snapshot: task.snapshot,
          signal: controller.signal, connected() {}, end: () => close(session),
          onFrame: fn => { s.frame = fn }, onControl: (fn, capability) => {
            s.input = fn
            s.inputLeaseMs = capability?.inputLeaseMs === 15000 ? 15000 : undefined
          } })
        if (controller.signal.aborted || !s.frame || !s.input) throw new Error('Unavailable')
        // Old adapters keep their boolean response. Only an explicitly leased
        // controller can opt the player into keep messages through the gateway.
        return s.inputLeaseMs === 15000 ? { inputLeaseMs: 15000 } : true
      } catch (error) { close(session); throw error }
    }
    const s = sessions.get(session)
    if (!s) throw new Error('Missing session')
    s.touch()
    if (op === 'input') return s.input(task.command)
    if (op === 'frame') {
      const frame = await s.frame(task.known)
      if (!frame) return null
      return { format: frame.format, hash: frame.hash, data: frame.bytes.toString('base64') }
    }
    throw new Error('Unsupported')
  }
  return {
    handle(task) {
      const { id } = task
      if (!requests.has(id)) {
        const result = execute(task).then(value => ({ id, ok: true, value }), () => ({ id, ok: false }))
        requests.set(id, result)
        result.finally(() => setTimeout(() => requests.delete(id), 45000).unref())
      }
      return requests.get(id)
    },
    received(id) { requests.delete(id) },
    close() { for (const id of sessions.keys()) close(id) }
  }
}

export async function runAgent(config, signal) {
  const url = secure(config.gateway) + '/internal/agent'
  if (!/^[\w-]{32,128}$/.test(config.key) || !/^[\w-]{1,80}$/.test(config.id)) throw new Error('Enrollment required')
  const { executablePath, facts, measure } = await detect(config)
  const adapters = new Map()
  const apps = []
  if (executablePath) {
    for (const game of catalog(config.games ?? []).values()) apps.push({ ...game, runtime: 'browser' })
    adapters.set('browser', args => launchSnapshot({ ...args, executablePath, sandbox: true }))
  }
  for (const provider of config.providers ?? []) {
    if (!['android','application','desktop'].includes(provider.runtime) || adapters.has(provider.runtime)) throw new Error('Unknown adapter')
    adapters.set(provider.runtime, providerAdapter(provider))
    for (const item of provider.apps) apps.push({ id: item.id, title: item.title, runtime: provider.runtime })
  }
  if (new Set(apps.map(a => a.id)).size !== apps.length) throw new Error('Ambiguous app')
  const runtime = agentRuntime(apps, adapters)
  const hello = { ...facts, capture: apps.length > 0, input: apps.length > 0,
    apps: apps.map(({ id, title, runtime }) => ({ id, title, runtime })) }
  const refresh = setInterval(async () => {
    const current = await measure().catch(() => null)
    if (current) Object.assign(hello, { freeMiB: current.freeMiB, cpuPercent: current.cpuPercent })
  }, 15000)
  const post = async data => {
    const response = await fetch(url, { method: 'POST', redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(22000)]),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.key },
      body: JSON.stringify({ version: 1, id: config.id, ...data }) })
    if (!response.ok) throw new Error('Registration unavailable')
    return response.json()
  }
  async function poll(lane) {
    let delay = 400
    while (!signal.aborted) {
      try {
        const task = await post({ lane, hello })
        if (task.id) {
          const result = await runtime.handle(task)
          if ((await post({ result })).received) runtime.received(task.id)
        }
        delay = 400
      } catch {
        await sleep(delay, null, { signal }).catch(() => {})
        delay = Math.min(15000, delay * 2)
      }
    }
  }
  signal.addEventListener('abort', () => runtime.close(), { once: true })
  try { await Promise.all(['session','input','capture'].map(poll)) }
  finally { clearInterval(refresh); runtime.close() }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const stop = new AbortController()
  process.once('SIGINT', () => stop.abort())
  process.once('SIGTERM', () => stop.abort())
  try { await runAgent(privateJson(process.env.WUT_AGENT_FILE), stop.signal) }
  catch { console.error('Check the private Wut Agent configuration and executable permissions.'); process.exitCode = 1 }
}
