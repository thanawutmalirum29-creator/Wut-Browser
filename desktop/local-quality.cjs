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
  return (fractionFree, cpuOneCore, battery) => {
    const pressure = battery === true || (Number.isFinite(fractionFree) && fractionFree < .10) ||
      (Number.isFinite(cpuOneCore) && cpuOneCore >= 85)
    const clear = battery === false && fractionFree >= .18 && Number.isFinite(cpuOneCore) && cpuOneCore < 55
    high = pressure ? high + 1 : 0
    healthy = clear ? healthy + 1 : 0
    if (high >= 2) reduced = true
    if (healthy >= 9) reduced = false
    return reduced
  }
}

function hints(q, reduced, hidden) {
  const low = q.reduceBackground && hidden && !q.keepAlive
  const size = q.size === 'auto' ? (reduced ? 240 : 480) : q.size === 'native' ? 0 : Number(q.size)
  const fps = q.fps === 'auto' ? (reduced ? 15 : 30) : q.fps === 'unlimited' ? 0 : Number(q.fps)
  return {type:'wut-local-performance', schema:1, height:size, fps:low ? 1 : fps,
    reduceEffects:q.reduceEffects || low || (q.preset === 'auto' && reduced), saveData:q.saveData}
}

function manageQuality(store, live) {
  const {app, powerMonitor} = require('electron')
  let interval
  function sample() {
    const metrics = app.getAppMetrics()
    const free = os.freemem() / os.totalmem()
    const cores = os.cpus().length
    const battery = powerMonitor.isOnBatteryPower()
    for (const tab of live.values()) {
      if (!tab.automatic || tab.view.webContents.isDestroyed() || tab.view.webContents.isCrashed()) continue
      const pid = tab.view.webContents.getOSProcessId()
      const cpu = metrics.find(m => m.pid === pid)?.cpu?.percentCPUUsage
      // Process CPU is normalized across logical cores and may be shared.
      const reduced = tab.tracker(free, cpu * cores, battery)
      if (tab.reduced !== reduced) { tab.reduced = reduced; apply(tab) }
    }
  }
  function schedule() {
    const needed = [...live.values()].some(t => t.automatic)
    if (needed && !interval) interval = setInterval(sample, 5000).unref()
    if (!needed) { clearInterval(interval); interval = undefined }
  }
  function apply(tab) {
    const wc = tab.view.webContents
    const q = effective(store.quality, tab.row)
    const hidden = !tab.view.getVisible()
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
    const data = hints(q, tab.reduced, hidden)
    const payload = JSON.stringify(data)
    if (tab.lastHint === payload || (!tab.lastHint && payload === JSON.stringify(hints(original)))) return
    wc.send('wut:local-quality', new URL(tab.row.url).origin, payload)
    tab.lastHint = payload
  }
  function attach(tab) {
    const wc = tab.view.webContents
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
      requested:hints(effective(store.quality, tab.row), tab.reduced, !tab.view.getVisible())}
  }
  return {attach, apply, settings, schedule}
}

module.exports = {preference, effective, change, mediaHint, pressureTracker, hints, manageQuality}
