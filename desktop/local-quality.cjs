'use strict'
const os = require('node:os')

const original = Object.freeze({
  preset:'original', size:'native', fps:'unlimited', reduceEffects:false, saveData:false,
  reduceBackground:false, muteBackground:false, keepAlive:false
})

function preference(value) {
  if (!value || !['original','high','balanced','performance','battery','ultra','custom','auto'].includes(value.preset) ||
      !['native','1080','720','480','360','240','144','auto'].includes(value.size) ||
      !['unlimited','60','30','20','15','10','5','1','auto'].includes(value.fps) ||
      Object.keys(original).some(k => typeof original[k] !== typeof value[k])) throw Error('Invalid local quality')
  return Object.fromEntries(Object.keys(original).map(k => [k, value[k]]))
}

// Tab IDs own persistent partitions. Site overrides are scoped to the active
// launcher profile and keyed only by origin. No URL path, query or secrets.
function keys(row) {
  return {defaults:'defaults', site:'site/' + row.launcherId + '/' + new URL(row.url).origin, tab:'tab/' + row.id}
}
function lookup(map, row) {
  const {defaults, site, tab} = keys(row)
  return {defaults:map.get(defaults) ?? original, site:map.get(site), tab:map.get(tab)}
}
function effective(map, row) {
  const q = lookup(map, row)
  return q.tab ?? q.site ?? q.defaults
}
function change(store, row, {origin, scope, value}) {
  const names = keys(row)
  if (!Object.hasOwn(names, scope) || origin !== new URL(row.url).origin) throw Error('Stale local settings')
  const next = new Map(store.quality)
  next.delete(names[scope])
  if (value !== null) next.set(names[scope], preference(value))
  const prior = store.quality
  store.quality = next
  try { store.save() } catch (error) { store.quality = prior; throw error }
}

// Save-Data is a voluntary server hint. Never rewrite a navigational request,
// authentication/API call, WebSocket, cross-origin asset or request body.
function mediaHint(details, origin, enabled) {
  if (!enabled || details.method !== 'GET' || !['image','media'].includes(details.resourceType) ||
      new URL(details.url).origin !== origin) return {}
  return {requestHeaders:{...details.requestHeaders, 'Save-Data':'on'}}
}

function pressureTracker() {
  let high = 0, healthy = 0, reduced = false
  return (fractionFree, cpuOneCore, battery, thermal, gpuCpu) => {
    const pressure = battery === true || thermal === 'serious' || thermal === 'critical' ||
      (Number.isFinite(fractionFree) && fractionFree < .10) || (Number.isFinite(gpuCpu) && gpuCpu >= 85) ||
      (Number.isFinite(cpuOneCore) && cpuOneCore >= 85)
    const clear = !pressure && battery === false && Number.isFinite(fractionFree) && fractionFree >= .18 &&
      Number.isFinite(cpuOneCore) && cpuOneCore < 55 && (!Number.isFinite(gpuCpu) || gpuCpu < 55)
    high = pressure ? high + 1 : 0
    healthy = clear ? healthy + 1 : 0
    if (high >= 2) reduced = true
    if (healthy >= 9) reduced = false
    return reduced
  }
}

function hints(q, reduced, hidden, secondary = false) {
  if (q.preset === 'auto' && hidden && !q.keepAlive) reduced = true
  const low = q.reduceBackground && hidden && !q.keepAlive
  const size = q.size === 'auto' ? (reduced ? 240 : 480) : q.size === 'native' ? 0 : Number(q.size)
  const limited = q.preset === 'auto' && secondary && !hidden
  const automatic = limited ? (reduced ? 10 : 20) : (reduced ? 15 : 30)
  const fps = q.fps === 'auto' ? automatic : q.fps === 'unlimited' ? 0 : Number(q.fps)
  return {type:'wut-local-performance', schema:1, height:size, fps:low ? 1 : fps,
    reduceEffects:q.reduceEffects || low || (q.preset === 'auto' && reduced), saveData:q.saveData}
}

// The first Electron CPU reading is always zero. Do not display that as
// measured activity or use it for recovery. PIDs alone can be recycled.
function processReadings(rows, previous, cores) {
  const processes = new Map()
  for (const row of rows) {
    const amount = row.cpu?.percentCPUUsage
    const same = Number.isFinite(row.creationTime) && previous.get(row.pid)?.created === row.creationTime
    const cpu = same && Number.isFinite(amount) && amount >= 0 && cores > 0 ? amount * cores : undefined
    const kb = row.memory?.workingSetSize
    processes.set(row.pid, {created:row.creationTime, cpu, kb:Number.isFinite(kb) && kb > 0 ? kb : undefined})
  }
  return processes
}

function manageQuality(store, live) {
  const {app, powerMonitor} = require('electron')
  let interval, measuredAt, latest, controlledId
  let processes = new Map()
  function measure() {
    const now = performance.now()
    if (latest && now - measuredAt < 4000) return latest
    const rows = app.getAppMetrics()
    const cores = os.cpus().length
    processes = processReadings(rows, processes, cores)
    const thermal = process.platform === 'darwin' ? powerMonitor.getCurrentThermalState() : undefined
    const main = processes.get(process.pid)
    const gpu = processes.get(rows.find(row => row.type === 'GPU')?.pid)
    // GPU process CPU describes CPU work, not GPU hardware utilization.
    latest = {mainCPU:main?.cpu, mainKB:main?.kb, gpuCPU:gpu?.cpu, free:os.freemem() / os.totalmem(),
      battery:powerMonitor.isOnBatteryPower(), thermal}
    measuredAt = now
    return latest
  }
  function sample() {
    const m = measure()
    for (const tab of live.values()) {
      if (!tab.automatic || tab.view.webContents.isDestroyed() || tab.view.webContents.isCrashed()) continue
      const pid = tab.view.webContents.getOSProcessId()
      const reduced = tab.tracker(m.free, processes.get(pid)?.cpu, m.battery, m.thermal, m.gpuCPU)
      if (tab.reduced !== reduced) { tab.reduced = reduced; apply(tab) }
    }
  }
  function schedule() {
    if (controlledId && !live.has(controlledId)) focus(undefined)
    const needed = [...live.values()].some(t => t.automatic)
    if (needed && !interval) interval = setInterval(sample, 5000).unref()
    if (!needed) { clearInterval(interval); interval = undefined }
  }
  function focus(id) {
    if (id === controlledId) return
    const previous = controlledId
    controlledId = id
    for (const item of live.values()) {
      if (previous && id && previous !== item.row.id && id !== item.row.id) continue
      if (item.view.getVisible() && item.automatic) apply(item)
    }
  }
  function secondary(tab) {
    return !!controlledId && controlledId !== tab.row.id
  }
  function apply(tab) {
    const wc = tab.view.webContents
    const q = effective(store.quality, tab.row)
    const hidden = !tab.view.getVisible()
    if (hidden && controlledId === tab.row.id) focus(undefined)
    const muted = q.muteBackground && hidden
    if (tab.muted !== muted) { wc.setAudioMuted(muted); tab.muted = muted }
    // Leave the network path untouched until the user explicitly opts in.
    if (tab.saveData !== q.saveData) {
      tab.saveData = q.saveData
      wc.session.webRequest.onBeforeSendHeaders(q.saveData ? (details, done) => {
        if (details.webContentsId !== wc.id || live.get(tab.row.id) !== tab) return done({})
        done(mediaHint(details, new URL(tab.row.url).origin, effective(store.quality, tab.row).saveData))
      } : null)
    }
    if (tab.keepAlive !== q.keepAlive) {
      wc.setBackgroundThrottling(!q.keepAlive)
      tab.keepAlive = q.keepAlive
    }
    const automatic = tab.optedIn === true && (q.size === 'auto' || q.fps === 'auto')
    if (tab.automatic !== automatic) {
      tab.automatic = automatic
      tab.tracker = pressureTracker()
      tab.reduced = false
      schedule()
    }
    if (!tab.readyForHints) return
    const data = hints(q, tab.reduced, hidden, secondary(tab))
    const payload = JSON.stringify(data)
    if (tab.lastHint === payload || (!tab.lastHint && payload === JSON.stringify(hints(original)))) return
    wc.send('wut:local-quality', new URL(tab.row.url).origin, payload)
    tab.lastHint = payload
  }
  function attach(tab) {
    const wc = tab.view.webContents
    wc.on('focus', () => {
      if (live.get(tab.row.id) === tab && tab.view.getVisible()) focus(tab.row.id)
    })
    wc.on('did-start-navigation', (_event, _url, inPage, main) => {
      if (!main || inPage) return
      tab.readyForHints = false
      tab.optedIn = undefined
      tab.lastHint = undefined
    })
    wc.ipc.on('wut:quality-support', (event, origin, supported) => {
      if (live.get(tab.row.id) !== tab || event.senderFrame !== wc.mainFrame ||
          new URL(tab.row.url).origin !== origin || tab.optedIn === supported) return
      tab.optedIn = supported === true
      apply(tab)
    })
    apply(tab)
  }
  function settings(tab, edit) {
    if (edit !== undefined) {
      change(store, tab.row, edit)
      for (const item of live.values()) apply(item)
    }
    return {...lookup(store.quality, tab.row), optedIn:tab.optedIn, origin:new URL(tab.row.url).origin,
      device:{...measure(), resident:live.size, saved:store.rows.size, deferred:!tab.view},
      requested:hints(effective(store.quality, tab.row), tab.reduced, !tab.view?.getVisible(), secondary(tab))}
  }
  return {attach, apply, settings, schedule}
}

module.exports = {preference, effective, change, mediaHint, pressureTracker, processReadings, hints, manageQuality}
