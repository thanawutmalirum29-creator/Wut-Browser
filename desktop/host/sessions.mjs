import { randomUUID } from 'node:crypto'
import { mkdir, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { launchTab, heights, rates } from './browser.mjs'
import { website } from './egress.mjs'

const ttl = 180000
const validSession = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id)
const validProfile = id => typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)

async function within(promise, ms) {
  let timer
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('unresponsive')), ms)
    })])
  } finally { clearTimeout(timer) }
}

// Each profile has its own serialized input/navigation queue, health probe
// and recovery budget. Disconnecting a gateway does not change tab ownership.
class Tab {
  #browser
  #starting
  #retry
  #attempt = 0
  #queued = 0
  #reading = false
  #tail = Promise.resolve()
  #probing = false
  #closed = false

  constructor(state, options) {
    this.state = state
    this.options = options
  }

  async start() {
    if (this.#closed) throw new Error('gone')
    if (this.#retry) throw new Error('recovering')
    if (!this.#browser) {
      this.#starting ??= this.#launch().finally(() => { this.#starting = null })
      await this.#starting
    }
  }

  async #launch() {
    try {
      const browser = await launchTab({ ...this.options, state: this.state, onFault: () => this.recover() })
      if (this.#closed || this.#retry) { await browser.close(); throw new Error('gone') }
      this.#browser = browser
    } catch (cause) {
      this.recover()
      // Keep the public recovery code stable while preserving the launch failure
      // for local diagnostics and CI (remote responses still carry only message).
      throw new Error('recovering', { cause })
    }
  }

  recover() {
    if (this.#closed || this.#retry) return
    const cleanup = this.#browser?.close()
    this.#browser = null
    this.#retry = setTimeout(async () => {
      await cleanup
      if (this.#closed) return
      this.#retry = null
      this.start().catch(() => {})
    }, Math.min(30000, 500 * 2 ** Math.min(6, this.#attempt++)))
  }

  async probe() {
    if (this.#closed || !this.#browser || this.#probing) return
    this.#probing = true
    const browser = this.#browser
    try {
      await within(browser.probe(), 8000)
      this.#attempt = 0
    } catch {
      if (this.#browser === browser) this.recover()
    } finally { this.#probing = false }
  }

  async execute(task) {
    const frame = task.op === 'frame'
    if (frame ? this.#reading : this.#queued >= 12) throw new Error('busy')
    if (frame) this.#reading = true
    else this.#queued++
    const run = async () => {
      await this.start()
      const browser = this.#browser
      if (!browser) throw new Error('recovering')
      try {
        return await within(browser.execute(task), 18000)
      } catch (error) {
        if (error.message === 'unresponsive' && this.#browser === browser) this.recover()
        throw error
      }
    }
    // Keep input/navigation ordered, with just one outstanding read. A slow
    // capture must never hold the input queue, even without the media socket.
    if (frame) {
      try { return await run() } finally { this.#reading = false }
    }
    const response = this.#tail.then(run)
    this.#tail = response.catch(() => {})
    try { return await response } finally { this.#queued-- }
  }

  async close() {
    this.#closed = true
    clearTimeout(this.#retry)
    await Promise.allSettled([this.#starting, this.#browser?.close()])
  }
}

export async function sessions({ directory, store, executablePath, turn, onPage, measure }) {
  const root = join(directory, 'profiles')
  const tabs = new Map()
  const save = () => store.save([...tabs.values()].map(tab => tab.state))
  let stopped = false
  let starting = 0
  function attach(state) {
    const tab = new Tab(state, { profile: join(root, state.profileId), executablePath, turn, onPage, save })
    tabs.set(state.session, tab)
    return tab
  }
  await mkdir(root, { mode: 0o700, recursive: true })
  const retained = new Set()
  const registry = await store.load()
  const ids = new Set(), partitions = new Set()
  // Validate every binding before opening a browser or collecting expired directories.
  // A damaged row must not silently turn a retained profile into an orphan.
  if (!Array.isArray(registry)) throw Error('Invalid profile registry')
  for (const state of registry) {
    if (!state || !validProfile(state.profileId) || !validSession(state.session) ||
        (state.peerOwner !== undefined && !validSession(state.peerOwner)) ||
        partitions.has(state.profileId) || ids.has(state.session) || !website(state.url) ||
        !Number.isSafeInteger(state.seen) || state.seen < 0) throw Error('Invalid profile binding')
    partitions.add(state.profileId)
    ids.add(state.session)
  }
  for (const state of registry) {
    if (Date.now() - state.seen >= ttl) continue
    retained.add(state.profileId)
    attach(state)
  }
  function owned(task) {
    const tab = tabs.get(task.session)
    if ((task.peerOwner !== undefined && !validSession(task.peerOwner)) ||
        (tab && tab.state.peerOwner !== task.peerOwner)) throw Error('gone')
    return tab
  }
  const discard = profileId => rm(join(root, profileId), { recursive: true, force: true, maxRetries: 3 })
  for (const id of await readdir(root)) if (validProfile(id) && !retained.has(id)) await discard(id)
  for (const tab of tabs.values()) tab.start().catch(() => {})
  async function close(tab) {
    tabs.delete(tab.state.session)
    await Promise.all([save(), tab.close()])
    await discard(tab.state.profileId)
  }
  const monitor = setInterval(() => {
    for (const tab of tabs.values()) {
      if (Date.now() - tab.state.seen >= ttl) close(tab).catch(() => {})
      else tab.probe().catch(() => {})
    }
    if (tabs.size) save().catch(() => {})
  }, 10000)
  return {
    get count() { return tabs.size },
    async revoke(peerOwner) {
      if (!validSession(peerOwner)) throw new Error('invalid')
      await Promise.all([...tabs.values()].filter(t=>t.state.peerOwner===peerOwner).map(close))
    },
    async execute(task) {
      if (stopped || !validSession(task.session)) throw new Error('invalid')
      let tab = owned(task)
      if (!tab) {
        if (task.op !== 'open') throw new Error('gone')
        const url = website(task.url)
        if (!url || !heights.includes(task.height) || !rates.includes(task.fps)) throw new Error('invalid')
        // Recheck identity after sampling. Reserve memory for concurrent
        // Chromium launches and leave existing profiles running under pressure.
        if (measure) {
          const facts = await measure()
          if (stopped) throw new Error('gone')
          if (tabs.has(task.session)) return owned(task).execute(task)
          if (facts.freeMiB != null && facts.freeMiB < 160 * (starting + 1)) throw new Error('busy')
        }
        tab = attach({ session: task.session, ...(validSession(task.peerOwner) ? {peerOwner:task.peerOwner} : {}), tabId: randomUUID(), profileId: randomUUID(), seq: 0,
          url, blockAds: task.blockAds !== false, view: task.view, height: task.height, fps: task.fps, seen: Date.now() })
        starting++
        try {
          await save()
          return await tab.execute(task)
        } finally { starting-- }
      }
      tab.state.seen = Date.now()
      if (task.op === 'close') { await close(tab); return {} }
      return tab.execute(task)
    },
    async stop({ forget = true } = {}) {
      stopped = true
      clearInterval(monitor)
      const open = [...tabs.values()]
      if (forget) tabs.clear()
      await Promise.all([save(), ...open.map(tab => tab.close())])
      if (forget) await Promise.all(open.map(tab => discard(tab.state.profileId)))
    }
  }
}
