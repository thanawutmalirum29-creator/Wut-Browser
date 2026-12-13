import { availableParallelism, cpus, freemem, totalmem } from 'node:os'
import { readFile, access, constants } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomBytes, timingSafeEqual } from 'node:crypto'

const run = promisify(execFile)
const mib = 1024 ** 2
const cgroup = name => readFile('/sys/fs/cgroup/' + name, 'utf8').catch(() => '')
const number = n => n !== '' && Number.isFinite(Number(n)) ? Number(n) : null

export function parseGPU(csv) {
  return csv.trim().split('\n').filter(Boolean).map(line => {
    const [name, total, free, load, encoding] = line.split(',').map(v => v.trim())
    return { name, totalMiB: number(total), freeMiB: number(free), load: number(load), encoding: number(encoding) }
  })
}
async function gpu() {
  try {
    const { stdout } = await run('/usr/bin/nvidia-smi', [
      '--query-gpu=name,memory.total,memory.free,utilization.gpu,utilization.encoder', '--format=csv,noheader,nounits'
    ], { timeout: 1500, maxBuffer: 32 * 1024, env: { LANG: 'C' } })
    return parseGPU(stdout)
  } catch { return [] }
}

// pmon reports per-process utilization. Inventory and an idle GPU are not proof
// that a particular Chromium process tree used the hardware.
export async function gpuActive(pids) {
  try {
    const { stdout } = await run('/usr/bin/nvidia-smi', ['pmon', '-s', 'u', '-c', '1'],
      { timeout: 2200, maxBuffer: 65536, env: { LANG: 'C' } })
    for (const line of stdout.split('\n')) {
      const [, pid, , sm] = line.trim().split(/\s+/)
      if (pids.includes(Number(pid)) && Number(sm) > 0) return true
    }
  } catch { /* Not available on every driver or in every PID namespace. */ }
  return null
}

// cgroup v2 memory.current includes the inactive file cache, including files
// read while installing a host. Use Docker's working-set convention, bounded
// by both the container limit and the operating system's available memory.
export function memoryBudget(max, current, stats, physical = totalmem(), available = freemem()) {
  const limit = number(max)
  const used = number(current)
  const total = Math.min(physical, limit ?? physical)
  const inactive = number(/^inactive_file (\d+)$/m.exec(stats)?.[1])
  const reclaimable = inactive > 0 && inactive <= used ? inactive : 0
  const remaining = limit == null || used == null ? total : limit - used + reclaimable
  return { total, free: Math.max(0, Math.min(total, available, remaining)) }
}

export function monitor(path) {
  let previous
  let cached
  let until = 0
  async function measure() {
    const [max, used, memstat, quota, stat, gpus, installed] = await Promise.all([
      cgroup('memory.max'), cgroup('memory.current'), cgroup('memory.stat'), cgroup('cpu.max'), cgroup('cpu.stat'), gpu(),
      access(path, constants.X_OK).then(() => true, () => false)
    ])
    const [amount, period] = quota.split(' ').map(Number)
    const cores = Math.min(availableParallelism(), amount / period || Infinity)
    const { total: memory, free } = memoryBudget(max, used, memstat)
    const usage = number(/^usage_usec (\d+)/m.exec(stat)?.[1])
    const time = performance.now()
    const times = cpus().map(c => c.times)
    const idle = times.reduce((v, c) => v + c.idle, 0)
    const total = times.reduce((v, c) => v + Object.values(c).reduce((a, b) => a + b, 0), 0)
    let cpuPercent = null
    if (previous && usage != null && previous.usage != null) {
      cpuPercent = (usage - previous.usage) / (time - previous.time) / cores / 10
    } else if (previous && total > previous.total) {
      cpuPercent = 100 * (1 - (idle - previous.idle) / (total - previous.total))
    }
    previous = { time, usage, idle, total }
    return { cores, cpuPercent: cpuPercent == null ? null : Math.max(0, Math.min(100, Math.round(cpuPercent))),
      totalMiB: Math.floor(memory / mib), freeMiB: Math.floor(free / mib), gpus, installed,
      platform: process.platform, arch: process.arch, measuredAt: Date.now() }
  }
  return () => {
    if (Date.now() >= until) {
      until = Date.now() + 2000
      cached = measure()
    }
    return cached
  }
}

export function runtimeConfig(env) {
  const limit = env.WUT_SESSION_LIMIT === undefined ? null : Number(env.WUT_SESSION_LIMIT)
  const floorMiB = Number(env.WUT_MIN_FREE_MIB ?? 0)
  const key = env.WUT_DRAIN_KEY
  if ((limit !== null && (!Number.isSafeInteger(limit) || limit < 1)) ||
      !Number.isSafeInteger(floorMiB) || floorMiB < 0 ||
      (key !== undefined && (!/^[\w-]+$/.test(env.WUT_MACHINE_ID ?? '') || !/^[\w-]{32,128}$/.test(key) || env.WUT_KEYS.split(',').includes(key)))) {
    throw new Error('Check WUT_SESSION_LIMIT, WUT_MIN_FREE_MIB and the separate WUT_DRAIN_KEY')
  }
  return { limit, floorMiB, machineId: env.WUT_MACHINE_ID, canDrain: token => !!key && token?.length === key.length &&
    timingSafeEqual(Buffer.from(token), Buffer.from(key)) }
}

// This object and the existing sessions Map belong to one runtime process.
// No await between admission, lease consumption and sessions.set().
export function capacity(options, sessions, now = Date.now) {
  const leases = new Map()
  let idleSince = now()
  let activeSince
  let activeMs = 0
  let draining = false
  function sweep() {
    for (const [key, l] of leases) if (l.until <= now()) leases.delete(key)
  }
  function available() {
    sweep()
    return !draining && (options.limit == null || sessions.size + leases.size < options.limit)
  }
  function status() {
    sweep()
    return { draining, activeSeconds: Math.floor((activeMs + (activeSince == null ? 0 : now() - activeSince)) / 1000),
      playing: sessions.size, reserved: leases.size, limit: options.limit,
      idleSeconds: sessions.size || leases.size ? 0 : Math.floor((now() - idleSince) / 1000) }
  }
  return {
    status,
    started() { activeSince ??= now() },
    ended() {
      idleSince = now()
      if (!sessions.size && activeSince != null) { activeMs += idleSince - activeSince; activeSince = null }
    },
    drain(minIdle) {
      const state = status()
      if (state.playing || state.reserved || state.idleSeconds < minIdle) return false
      draining = true
      return true
    },
    reserve(token, source, game) {
      if (!options.limit || !available()) return null
      const id = randomBytes(32).toString('base64url')
      leases.set(id, { token, source, game, until: now() + 25_000 })
      idleSince = now()
      return id
    },
    admit(id, token, source, game) {
      if (id === undefined) return available()
      sweep()
      const lease = leases.get(id)
      if (draining || !lease || lease.token !== token || lease.source !== source || lease.game !== game) return false
      leases.delete(id)
      return true
    }
  }
}
