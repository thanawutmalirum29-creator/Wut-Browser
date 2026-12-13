'use strict'
const path = require('node:path')
const { fork } = require('node:child_process')
const { states } = require('./state.cjs')

// The heartbeat only covers the local process. Network loss, provider failure and a
// broken individual tab belong to other layers and must never reboot a host.
function watch(store, {
  runtime = path.join(__dirname, 'runtime.cjs'),
  every = 2000, timeout = 15000, shutdown = 4000, minimum = 2000, maximum = 120000,
  stable = 60000, now = Date.now, idle = () => {}
} = {}) {
  let current, revision, closing = false, stopped = false, next = 0, failures = 0
  let status = 'Recovering', resolve
  const done = new Promise(r => { resolve = r })
  let lastReport
  function publish() {
    if (!revision) return
    const at = now()
    const responsive = current?.answered === true && !current.stopping
    if (lastReport?.responsive === responsive && lastReport.revision === revision && lastReport.status === status &&
        lastReport.failures === failures && lastReport.next === next &&
        at - lastReport.at < 6000 && at >= lastReport.at) return
    lastReport = { revision, at, status, failures, next, responsive }
    store.write('health', lastReport)
  }
  function failed() {
    failures++
    next = now() + Math.min(maximum, minimum * (2 ** Math.min(16, failures - 1)))
    status = failures >= 5 ? 'Unreachable' : 'Restarting'
    publish()
  }
  function send(item, message) {
    if (item.worker.connected) item.worker.send(message, () => {})
  }
  function terminate(item, fault) {
    if (item.stopping) return
    item.stopping = true
    item.fault = fault
    if (fault) status = 'Restarting'
    send(item, 'stop')
    item.deadline = setTimeout(() => item.worker.kill('SIGKILL'), shutdown)
  }
  function launch() {
    let worker
    try {
      worker = fork(runtime, [store.directory, revision], {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true, execArgv: []
      })
    } catch { failed(); return }
    const item = current = { worker, revision, birth: now(), last: now(), stopping: false }
    status = 'Recovering'
    worker.on('message', message => {
      if (current !== item || item.stopping || !states.includes(message?.status)) return
      item.answered = true
      item.last = now()
      status = message.status
      if (item.last - item.birth >= stable) failures = 0
    })
    // Failed spawns emit error followed by close, ordinary crashes also reach close.
    worker.on('error', () => {})
    worker.once('close', () => {
      clearTimeout(item.deadline)
      if (current !== item) return
      current = null
      if (revision === item.revision && !closing && (item.fault || !item.stopping)) failed()
      tick()
    })
  }
  function tick() {
    if (stopped) return
    const desired = closing ? null : store.intent()
    if (desired !== revision) {
      revision = desired
      if (current) terminate(current, false)
      const prior = store.read('health')
      const retry = revision && prior?.revision === revision
      failures = retry && Number.isSafeInteger(prior.failures) ? prior.failures : 0
      next = retry && Number.isFinite(prior.next) ? Math.min(now() + maximum, prior.next) : 0
      status = failures ? 'Restarting' : 'Recovering'
    }
    if (!desired && !current) {
      // Also complete a revocation interrupted by a runtime crash. Closing
      // an authorized daemon for an OS/container restart retains its tabs.
      if (!store.intent() && store.read('last-owner-consent')) {
        store.forgetGuests()
        store.write('last-owner-consent', null)
      }
      if (closing || idle()) {
        const health = store.read('health')
        if (health?.revision === store.intent()) {
          store.write('health', { ...health, status: 'Offline', responsive: false, at: now() })
        }
        stopped = true
        clearInterval(timer)
        resolve()
      }
      return
    }
    if (current) {
      if (current.last > now()) current.last = now()
      if (now() - current.last >= timeout) terminate(current, true)
      else if (!current.stopping) send(current, 'ping')
    } else if (desired && now() >= next) {
      launch()
    }
    publish()
  }
  const timer = setInterval(tick, every)
  tick()
  return { done, close() { closing = true; tick(); return done } }
}
module.exports = { watch }
