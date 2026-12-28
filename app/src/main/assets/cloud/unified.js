// One receiver per native tab or retained pane. Never put a capability in the URL,
// history, the host directory, or a message to the containing browser.
;(() => {
  'use strict'
  const $ = selector => document.querySelector(selector)
  const params = new URLSearchParams(location.hash.slice(1))
  document.documentElement.lang = (params.get('lang') || navigator.language).startsWith('th') ? 'th' : 'en'
  const th = document.documentElement.lang === 'th'
  const tr = (en, thai) => th ? thai : en
  const limit = (name, min, max, fallback) => {
    const n = Number(params.get(name))
    return Number.isInteger(n) && min <= n && n <= max ? n : fallback
  }
  const highRtt = limit('rttMs',100,1500,250)
  const lowFps = limit('lowFps',3,30,8)
  const highLoad = limit('loadPercent',60,100,90)
  let fallbackReason = ''
  const id = params.get('id'), requested = params.get('host')
  const docked = window.parent !== window && params.get('toolbar') === 'pane'
  if (docked) document.documentElement.classList.add('wut-docked')
  const image = $('#snapshot'), video = $('video'), stage = $('main')
  const validHost = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
  const gateway = value => {
    try {
      const u = new URL(value)
      return value === u.origin && (u.protocol === 'https:' ||
        (u.protocol === 'http:' && u.hostname === '127.0.0.1' &&
          (location.protocol === 'wut:' || location.hostname === '127.0.0.1' || location.hostname === 'localhost')))
    } catch { return false }
  }
  const https = value => {
    try {
      const u = new URL(value)
      if (u.protocol === 'https:' && !u.username && !u.password && u.href.length <= 8192) return u.href
    } catch {}
    return ''
  }
  let url = https(params.get('url')), title = '', state = 'Offline'
  // A running game must keep the same layout through splits, sign-in redirects
  // and keyboard changes. The receiver letterboxes and maps touches separately.
  const isGame = value => !!value && /(^|\.)wolvesville\.com$/.test(new URL(value).hostname)
  const gamePresets = [[360,800],[360,640],[400,720],[800,360]]
    .map(([width,height]) => Object.freeze({width,height, fixed:true}))
  let fixedGame = isGame(url) || params.get('game') === '1'
  let gameView = gamePresets.find(p => fixedGame && p.width+'x'+p.height === params.get('preset')) || gamePresets[0]
  let host, alternate, endpoints = [], session, seq = 0, known, latency
  let polling = false, connected = false, closed = false, timer, failures = 0, streaming, queue = Promise.resolve(), pendingActions = 0
  // A 410 ends automatic retries, including wakes from layout and visibility.
  // Only the explicit Retry action can probe this same capability again.
  let retired = false
  let intersecting = true, shown = true, applying = false, joining = false, lastPublished
  const visible = () => shown && intersecting && !document.hidden
  // 'Online' also covers suspended metadata-only replies. Never let a room
  // action use the retained canvas until the host has confirmed its contents.
  let currentSnapshotReady = false, videoAtWake = 0
  const roomReady = () => visible() && connected && !retired && !closed && state === 'Online' &&
    !fitting && !applying && !inputPaused && !held && !buffered && !pendingActions &&
    (video.hidden ? !image.hidden && currentSnapshotReady && !pendingFrames :
      video.readyState >= 2 && !video.paused && video.currentTime !== videoAtWake)
  // CSS pixels, not device pixels. Keep the full aspect ratio when a large
  // pane exceeds the Host's compositor budget. Ignore hidden/zero-sized panes.
  const paneSize = () => {
    // Send the game size even for the first open in a hidden/background tab.
    if (fixedGame) return gameView
    const [w,h] = smart.fit(stage.clientWidth,stage.clientHeight)
    if (!w || !h || !visible()) return
    const scale = Math.min(2048 / Math.max(w, h), Math.sqrt(2400000 / (w * h)),
      Math.max(1, 64 / Math.min(w, h)))
    const width = Math.floor(w * scale), height = Math.floor(h * scale)
    if (Math.min(width, height) < 64 || Math.max(width, height) > 8 * Math.min(width, height)) return
    return { width, height }
  }
  const sameSize = (a, b) => a?.width === b?.width && a?.height === b?.height
  let fitted, autoFit, fitTimer, fitting = false, retriedSize, pendingQuality
  function resize() {
    clearTimeout(fitTimer)
    fitTimer = setTimeout(fit, 120)
  }
  async function fit() {
    const view = paneSize()
    if (!view || closed || retired || !connected || !autoFit || fitting || sameSize(fitted, view)) return
    if (direct?.peer && !canPoll()) return
    if (applying) return resize()
    if (direct?.peer && session.fps > 1) return quality()
    releasePointer()
    fitting = true
    advance(true)
    try {
      const height = session.fps===1 ? smart.captureHeight(session.height) : session.height
      const result = await rpc('quality', { view, height, fps: session.fps })
      autoFit = result.autoFit === true
      if (autoFit) session.hostHeight = height
      fitted = autoFit ? view : undefined
      known = undefined
      invalidate(true)
      if (!sameSize(view, paneSize())) resize()
    } catch {
      if (!closed && canPoll()) fitTimer = setTimeout(fit, 3000)
    } finally {
      fitting = false
      // Keep resize and quality requests serialized across gateway failover.
      // Read the latest controls after either a successful or a failed fit.
      if (pendingQuality) {
        const next = pendingQuality
        pendingQuality = undefined
        void quality(next,true)
      }
      if (connected) schedule(0)
    }
  }
  let touchScroll = false
  $('#touch-mode span').textContent = tr('Swipe to scroll · off for mouse drag', 'ปัดเพื่อเลื่อน · ปิดเพื่อลากแบบเมาส์')
  $('#swipe').onchange = () => {
    if (session) { session.swipe = $('#swipe').checked; void persist() }
  }
  function capability(result, view) {
    const rates = direct?.peer === true
      ? [15,30].filter(fps => Array.isArray(result.videoRates) && result.videoRates.includes(fps))
      : undefined
    smart.capabilities(result,host?.rtc,rates)
    touchScroll = result.touchScroll === true
    $('#touch-mode').hidden = !touchScroll
    $('#swipe').checked = session.swipe !== false
    // A retained receiver can outlive the Host process. Re-negotiate when
    // the response changes, including the first frame after an upgrade.
    const supported = result.autoFit === true
    if (autoFit === supported) return
    autoFit = supported
    fitted = supported ? view : undefined
    retriedSize = undefined
    if (supported) resize()
  }
  function geometry() {
    const view = paneSize()
    const w = video.hidden ? image.width : video.videoWidth
    const h = video.hidden ? image.height : video.videoHeight
    const mismatch = view && w && h && Math.abs(w * view.height - h * view.width) > 2 * Math.max(view.height, view.width)
    // While video starts the visible canvas is the previous JPEG. Its
    // aspect ratio cannot tell us whether the new video size was applied.
    const waitingForVideo = direct?.peer && video.hidden && (applying || streaming || session?.fps > 1)
    if (!waitingForVideo && autoFit && mismatch && !fitting && sameSize(fitted, view) && !sameSize(retriedSize, view)) {
      // An idempotent open can refer to a previous viewport. Retry once
      // per size rather than inferring success from the request alone.
      retriedSize = view
      fitted = undefined
      resize()
    }
    if (!mismatch && view && h && sameSize(fitted, view)) retriedSize = undefined
    const legacy = autoFit === false && direct
    const message = legacy ? tr('Legacy Host · fixed layout, up to ', 'Host รุ่นเดิม · คงขนาดหน้าเว็บ ส่งได้สูงสุด ') +
      session.hostHeight + tr('p · Run wut update on the VPS for Auto Fit', 'p · รัน wut update บน VPS เพื่อใช้ Auto Fit')
      : direct && autoFit && !touchScroll ? tr('Run wut update on the VPS for the portrait and swipe fixes', 'รัน wut update บน VPS เพื่อแก้ภาพแนวตั้งและการปัดเลื่อน')
      : mismatch ? tr('Frame ratio differs from pane', 'สัดส่วนภาพยังไม่ตรงกับจอ') : ''
    $('#geometry').textContent = [fixedGame ? tr('Fixed game size', 'ขนาดเกมคงที่') : 'Web 0.6.8 · Fit 4', view && tr('Pane ', 'จอ ') + view.width + '×' + view.height,
      w && tr('Image ', 'ภาพ ') + w + '×' + h, message].filter(Boolean).join(' · ')
    $('#refit').hidden = !autoFit || fixedGame
    if (legacy || mismatch) $('#signal').textContent = (legacy ? '⚠ Host' : '↻ Fit') + ' · ' + (host?.name || 'Cloud')
  }
  $('#refit').textContent = tr('Retry Auto Fit', 'ปรับภาพให้พอดีอีกครั้ง')
  $('#refit').onclick = () => { fitted = retriedSize = undefined; void fit() }
  let wasVisible = visible()
  let lastSnapshot = -Infinity, nextPoll = false, epoch = 0, intentEpoch = 0, connectedAt
  const network = new WutNetwork()
  let rtpJitter, rtpLost, inputDelay
  let pendingFrames = 0, snapshotLoad = 0
  let snapshotSample
  // One bounded counter per second. Count session sends, including retries,
  // separately from WebView activity on the Android host. Never store payloads.
  const activityBuckets = Array.from({length:60},()=>({at:-1,frames:0,commands:0}))
  let siteRequests
  function noteSend(op) {
    const now = Math.floor(performance.now()/1000)
    const slot = activityBuckets[now%60]
    if (slot.at!==now) { slot.at=now; slot.frames=0; slot.commands=0 }
    if (op==='frame') slot.frames++
    else slot.commands++
  }
  function lastMinute() {
    const now = Math.floor(performance.now()/1000)
    let frames=0,commands=0
    for (const slot of activityBuckets) if (now-slot.at<60) {
      frames+=slot.frames
      commands+=slot.commands
    }
    return {frames,commands}
  }
  let serverError, hostSentFps, sentAt = -Infinity, latencyAt = -Infinity, metricsAt = -Infinity, metricsTimer
  // Sample only the installed Android receiver. No new host requests or image reads.
  let reportTimer
  function reportVisibility() {
    clearInterval(reportTimer)
    if (!window.WutLocation || !visible() || closed) return
    reportTimer = setInterval(() => {
      if (!visible() || closed) return
      const now = performance.now()
      const live = state === 'Online'
      const fresh = live && video.hidden && now - sentAt < sampleWindow
      const painted = live && connectedAt != null ? recentFps(now) : undefined
      const rate = painted && painted !== '—' ? Number(painted) : undefined
      const sample = { state, mode: video.hidden ? 'snapshot' : 'rtc', reconnects: network.reconnects,
        sent: fresh ? hostSentFps : undefined, painted: video.hidden ? rate : undefined,
        presented: !video.hidden && streaming?.began != null ? rate : undefined,
        rtt: live && now - latencyAt < sampleWindow ? latency : undefined,
        height: live ? (video.hidden ? image.height : video.videoHeight) : undefined,
        load: fresh && hostSentFps != null ? snapshotLoad : undefined,
        ...(fresh && snapshotSample) }
      window.WutLocation.postMessage(JSON.stringify({ sample }))
    }, 1000)
  }
  const sampleWindow = 5000
  const recentPaints = []
  function recentFps(now) {
    while (recentPaints.length && recentPaints[0] <= now-sampleWindow) recentPaints.shift()
    const elapsed = Math.min(sampleWindow,now-(streaming?.began ?? connectedAt))
    return elapsed >= 1000 ? (recentPaints.length*1000/elapsed).toFixed(2) : '—'
  }
  let paneBudget = 0
  const plan = () => {
    const result = network.plan(performance.now(), session, host)
    if (!result.kbps && session.fps === 1 && [2, 5, 10].includes(session.snapshotRate)) {
      result.period = 1000 / session.snapshotRate
    }
    const adaptive = session.fps === 1 && session.mode === 'auto' && !session.fixedRate && session.snapshotRate === 1
    return smart.adjust(result, adaptive ? network.snapshotPeriod(performance.now(),host,snapshotLoad) : 0,snapshotLoad,adaptive ? paneBudget : 0)
  }
  const diagnostic = (stage, start, error) => {
    if (!direct) return
    const step = { stage, state: error ? 'FAIL' : 'PASS', ms: Math.round(performance.now() - start),
      status: error ? error.status : 200, reason: error?.reason }
    window.dispatchEvent(new CustomEvent('wut-direct-step', { detail: { machine: direct.id, step } }))
  }
  function cancelIntent(preserveDemand = false) {
    intentEpoch++
    if (preserveDemand !== true) smart.cancelDemand()
  }
  function advance(fitOnly = false,preserveDemand = false) {
    epoch++
    // Neither the retained frame nor an input ACK confirms the next screen.
    currentSnapshotReady = false
    videoAtWake = video.currentTime
    // Only an internal Auto Fit transition can retain a consumed one-shot
    // image request. User settings/input, visibility and network changes end
    // that intent even when their old response is still being decoded.
    if (fitOnly !== true) cancelIntent(preserveDemand)
  }
  function invalidate(fitOnly = false,preserveDemand = false) {
    advance(fitOnly,preserveDemand)
    lastSnapshot = -Infinity
    if (connected) schedule(0)
  }
  let inbound = 0, outbound = 0, rtcBytes = 0, videoRate
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  const size = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KiB' : (n / 1048576).toFixed(2) + ' MiB'
  const words = {
    'Offline': 'ออฟไลน์', 'Online': 'ออนไลน์', 'Recovering': 'กำลังเชื่อมต่ออีกครั้ง',
    'Unreachable': 'เชื่อมต่อไม่ได้', 'Invalid tab': 'แท็บไม่ถูกต้อง', 'Invalid session': 'เซสชันไม่ถูกต้อง'
  }
  const label = value => th && words[value] || value
  if (th) {
    $('#retry').textContent = 'เชื่อมต่ออีกครั้ง'
    $('#alternative').textContent = 'เปิดแท็บใหม่บนเครื่องอื่น'
    $('#keys').setAttribute('aria-label', 'แป้นพิมพ์ Wut')
    $('#status').textContent = 'กำลังเชื่อมต่อ…'
    $('#mode').parentElement.firstChild.textContent = 'เครือข่าย'
    $('summary').textContent = 'รายละเอียด'
    const names = ['อัตโนมัติ', 'ประหยัดสูงสุด', 'สมดุล', 'คุณภาพสูง', 'กำหนดเอง']
    Array.from($('#mode').options).slice(0, names.length).forEach((opt, i) => { opt.textContent = names[i] })
    $('#rate').parentElement.firstChild.textContent = 'โหมดภาพ'
    $('#height').parentElement.firstChild.textContent = 'เป้าหมายความสูงภาพ'
  }
  const storeKey = 'wut.network.tab.v1.' + id
  const storage = () => location.hostname === 'wut-cloud.invalid' ? localStorage : sessionStorage
  const desktop = location.protocol === 'wut:' && window.parent !== window ? window.parent.wutDesktop : null
  const profile = docked && !desktop && params.get('launcher') || ''
  const resumeHost = profile && params.get('resumeHost')
  let writes = Promise.resolve(), warned = false
  const persist = async () => {
    if (closed) return
    if (session && fixedGame) session.gameSize = gameView
    if (desktop) return desktop.saveSession(id, session).catch(() => false)
    try { storage().setItem(storeKey, JSON.stringify(session)) } catch {}
    if (profile && session?.direct && direct?.id === session.host) {
      const record = {host:session.host,id,profile,session:JSON.parse(JSON.stringify(session)),site:new URL(url).origin}
      writes = writes.then(()=>window.WutDirect('writeTab',record)).catch(()=>{
        if (!warned && !closed) window.dispatchEvent(new Event('wut-tab-storage-error'))
        warned = true
      })
      await writes
    }
  }
  const managed = docked && !desktop && params.get('quality')==='1'
  const smart = WutStreamControls.create({
    managed, initialHeight:params.has('defaultHeight') ? Number(params.get('defaultHeight')) : undefined,
    tr, session:()=>session, website:()=>url, fixedGame:()=>fixedGame, active:visible, save:persist,
    setVideo:()=>{ if (connected) void quality({fps:1}) },
    wake:()=>{ known=undefined; resize(); invalidate() }
  })
  let blockChallenge
  const info = () => ({ url, title, host: host?.name || 'Cloud', status: state, blockChallenge })
  async function changeChallenge(enabled) {
    if (typeof enabled !== 'boolean' || typeof blockChallenge !== 'boolean' || !visible() || state !== 'Online') return false
    return await action('reload', { blockChallenge:enabled }) && blockChallenge === enabled
  }
  const emit = data => {
    if (typeof data?.blockChallenge === 'boolean') blockChallenge = data.blockChallenge
    inputNotice()
    if (https(data?.url)) url = https(data.url)
    if (!fixedGame && isGame(url)) {
      fixedGame = true
      if (session) void persist()
      smart.viewportChanged()
      resize()
    }
    if (typeof data?.title === 'string') title = data.title.replace(/[\p{C}]/gu, '').slice(0, 160)
    const detail = info()
    const stamp = JSON.stringify(detail)
    if (stamp !== lastPublished) {
      lastPublished = stamp
      window.dispatchEvent(new CustomEvent('wut-location', { detail }))
    }
    $('#signal').textContent = '☁ ' + detail.host + (state === 'Online' ? '' : ' · ' + label(state))
    geometry()
    const now = performance.now()
    const elapsed = connectedAt == null ? 0 : (now - connectedAt) / 1000
    metricsAt = now
    const live = state === 'Online' && visible()
    const sent = live && video.hidden && now-sentAt < sampleWindow ? hostSentFps : undefined
    const painted = video.hidden && live && elapsed >= 1 ? recentFps(now) : undefined
    const rtt = live && now-latencyAt < sampleWindow ? latency : undefined
    const metrics = [tr('Receiver · current visit', 'เครื่องนี้ · รอบปัจจุบัน')]
    const summary = [detail.host, label(state)]
    if (live && !$('#details').hidden) {
      const {frames,commands}=lastMinute()
      metrics.push(tr('To host · 60 s · frames/status ', 'ไปโฮสต์ · 60 วิ · ภาพและสถานะ ')+frames+
        tr(' · commands ', ' · คำสั่ง ')+commands)
      if (siteRequests!==undefined && now-sentAt<sampleWindow)
        metrics.push(tr('WebView requests · 60 s · ', 'คำขอที่ WebView พบ · 60 วิ · ')+siteRequests)
    }
    if (live && serverError && now-sentAt < sampleWindow) {
      summary.push('HTTP ' + serverError)
      metrics.push(tr('A site request failed. Wait, then retry this tab only.',
        'คำขอเว็บในแท็บนี้ไม่สำเร็จ รอสักครู่แล้วลองใหม่เฉพาะแท็บนี้'))
    }
    if (autoFit && fitted) metrics.push((fixedGame ? tr('Fixed','คงที่') : 'Auto Fit') + ' · ' + fitted.width + ' × ' + fitted.height + ' CSS px')
    if (elapsed >= 1) {
      metrics.push(Math.floor(elapsed) + tr(' s · reconnects ', ' วินาที · ต่อใหม่ ') + network.reconnects)
      metrics.push(tr('Mean payload ', 'ข้อมูลเฉลี่ย ') + '↓ ' + ((inbound + rtcBytes) * 8 / elapsed / 1000).toFixed(1) +
        ' ↑ ' + (outbound * 8 / elapsed / 1000).toFixed(1) + ' kbps')
    }
    const budget = session?.fps === 1 && plan().kbps
    if (budget) metrics.push(tr('Target per tab ', 'เป้าหมายต่อแท็บ ') + budget + ' kbps')
    if (inputDelay != null) metrics.push(tr('Input ACK ', 'ยืนยันคำสั่ง ') + inputDelay + ' ms')
    if (network.variation != null) metrics.push(tr('Response variation ', 'ความแปรผันเวลาตอบ ') + Math.round(network.variation) + ' ms')
    if (network.goodput != null) metrics.push(tr('Last image payload ', 'ข้อมูลภาพล่าสุด ') + Math.round(network.goodput) + ' kbps')
    if (rtpJitter != null) metrics.push('RTP jitter ' + Math.round(rtpJitter * 1000) + ' ms')
    if (rtpLost != null) metrics.push(tr('RTP packets lost ', 'แพ็กเก็ต RTP ที่สูญหาย ') + rtpLost)
    if (video.hidden && connectedAt != null) {
      metrics.push(tr('This tab · last 5 s', 'แท็บนี้ · 5 วิล่าสุด'))
      metrics.push(tr('Host sent ', 'โฮสต์ส่ง ') + (sent?.toFixed(2) ?? '—') + ' FPS' +
        tr(' · painted ', ' · วาดจริง ') + (painted ?? '—') + ' FPS')
    }
    metrics.push(tr('Session RTT ', 'เวลาไปกลับ ') + (rtt ?? '—') + ' ms')
    const height = video.hidden ? image.height : video.videoHeight
    if (height) {
      const mode = video.hidden ? 'Snapshot' + (painted != null ? ' · ' + painted + ' FPS' : '') : 'WebRTC' + (videoRate != null ? ' · ' + videoRate + ' FPS' : '')
      summary.push(mode + ' · ' + height + 'p')
    }
    metrics.push(tr('JSON sent ', 'ส่ง JSON ') + size(outbound) + tr(' · received ', ' · รับ ') + size(inbound))
    if (rtcBytes) metrics.push(tr('RTP video received ', 'รับภาพ RTP ') + size(rtcBytes))
    const pressure = (snapshotLoad && now-sentAt < sampleWindow) || host?.cpuPercent >= highLoad ||
      host?.gpuPercent >= highLoad || (host?.totalMiB > 0 && host.freeMiB != null && host.freeMiB < host.totalMiB * .1)
    if (fallbackReason && video.hidden) metrics.push('WebRTC → JPEG · ' + fallbackReason)
    const rate = video.hidden ? painted : videoRate
    const target = video.hidden ? session?.snapshotRate : session?.fps
    if (live && elapsed >= 5 && rate != null && rate < Math.min(lowFps, target * .8)) {
      const signals = []
      if (pressure) signals.push(tr('high host load', 'โฮสต์ทำงานหนัก'))
      if (rtt >= highRtt) signals.push(tr('high latency', 'เครือข่ายหน่วง'))
      if (rtpJitter >= .03) signals.push(tr('uneven packet arrival', 'แพ็กเก็ตมาถึงไม่สม่ำเสมอ'))
      if (sent != null && sent >= 1 && rate < sent * .75) signals.push(tr('paint rate below incoming rate', 'วาดภาพช้ากว่าโฮสต์ส่ง'))
      if (!signals.length) signals.push(tr('no clear cause · static scenes can send fewer frames', 'ยังระบุสาเหตุไม่ได้ ภาพนิ่งอาจส่งเฟรมน้อย'))
      metrics.push(tr('Low FPS · ', 'FPS ต่ำ · ') + signals.join(' · '))
    }
    $('#summary').textContent = summary.join(' · ')
    if (host) metrics.push(tr('Host · ', 'เครื่องปลายทาง · ') + detail.host)
    if (host?.ping != null) metrics.push((direct ? tr('Direct probe ', 'ตรวจการเชื่อมต่อตรง ') : tr('Host ↔ gateway ', 'เครื่อง ↔ เกตเวย์ ')) + host.ping + ' ms')
    const cpu = [host?.cores && host.cores + ' CPU', host?.cpuPercent != null && Math.round(host.cpuPercent) + '%'].filter(Boolean)
    if (cpu.length) metrics.push(cpu.join(' · '))
    if (host?.gpu) metrics.push(host.gpu)
    if (host?.freeMiB != null) metrics.push('RAM ' + Math.round(host.freeMiB) + (host.totalMiB ? '/' + host.totalMiB : '') + tr(' MiB free', ' MiB ว่าง'))
    if (host?.swapMiB != null) metrics.push('Swap · ' + Math.round(host.swapMiB) + ' MiB')
    if (host?.sessions != null) metrics.push(host.sessions + '/' + (host.unbounded ? '∞' : host.capacity) + tr(' sessions', ' เซสชัน'))
    const output = $('output')
    Object.assign(output.dataset, { inbound, outbound, rtc: rtcBytes, rtt: rtt ?? '',
      sentFps: sent?.toFixed(2) ?? '', paintedFps: painted ?? '' })
    output.textContent = metrics.join('\n')
    smart.metrics()
  }
  // Count acknowledged JSON bodies in UTF-8 and decoded WebRTC RTP payloads.
  // Excludes HTTP/TLS headers and requests with no response. Never estimate from FPS.
  async function sampleVideo(pc) {
    if (!pc || streaming !== pc) return
    try {
      const stats = await pc.getStats()
      if (streaming !== pc) return
      let bytes = 0
      stats.forEach(entry => {
        if (entry.type !== 'inbound-rtp' || entry.kind !== 'video') return
        bytes += entry.bytesReceived || 0
        videoRate = entry.framesPerSecond
        if (entry.framesDecoded > (pc.decoded || 0)) pc.lastDecode = performance.now()
        pc.decoded = entry.framesDecoded
        rtpJitter = entry.jitter
        rtpLost = entry.packetsLost
      })
      rtcBytes += Math.max(0, bytes - (pc.lastCount || 0))
      pc.lastCount = bytes
      emit()
    } catch { /* An engine may not expose transport statistics. */ }
  }
  function status(value, reason = '') {
    if (state === 'Online' && value !== 'Online') {
      currentSnapshotReady = false
      videoAtWake = video.currentTime
      // A frame can reconnect before an earlier control ACK comes back.
      // Retire the whole old queue, including its open batch and local holds.
      inputEpoch++
      focusEpoch++
      if (remotePointer && !touchScroll) inputPaused = true
      waiting = undefined
      pressed.clear()
      const pointer = held?.id
      held = undefined
      if (pointer != null && stage.hasPointerCapture(pointer)) stage.releasePointerCapture(pointer)
      window.WutKeyboard?.hide()
    }
    state = value
    if (value === 'Online') {
      if (remotePointer && !touchScroll) inputPaused = true
      releaseInterruptedHolds()
    }
    $('section').hidden = state === 'Online'
    $('#status').textContent = label(value)
    $('#reason').textContent = reason
    $('#retry').hidden = !['Offline', 'Unreachable'].includes(value)
    $('#alternative').hidden = !alternate || state !== 'Unreachable'
    inputNotice()
    emit()
  }
  function inputNotice() {
    if (state !== 'Online') return
    $('section').hidden = !inputPaused
    if (!inputPaused) return
    $('#status').textContent = tr('Input paused', 'พักการควบคุม')
    $('#reason').textContent = tr('Input paused after interruption. Stop this tab and reopen it to resume controls.',
      'พักการควบคุมหลังการเชื่อมต่อขาด หากต้องการควบคุมต่อ ให้หยุดแท็บนี้แล้วเปิดใหม่')
    $('#retry').hidden = $('#alternative').hidden = true
  }
  let direct
  // Android can still reach a peer on a local-only hotspot when the WebView
  // reports no internet. Let the native authenticated probe decide reachability.
  const nativePeer = () => location.hostname === 'wut-cloud.invalid' && !!window.WutPeer
  const canPoll = () => navigator.onLine || (nativePeer() && (!direct || direct.peer))
  async function request(path, body, safeRetry = true, observation) {
    const started = inputEpoch
    if (direct) {
      if (!body) {
        const fresh = await window.WutDirect('metrics', direct.id)
        return { hosts: [fresh], recommended: direct.id }
      }
      const at = performance.now()
      let result
      const send = () => { noteSend(body.op); return window.WutDirect('session', body) }
      try { result = await send() }
      catch (error) {
        if (body.op !== 'control' || started !== inputEpoch || !safeRetry || error.error === 'recovering' ||
            error.status < 500 || closed || !canPoll()) throw error
        result = await send() // Same sequence, grant and tab only.
      }
      const received = encoder.encode(JSON.stringify(result)).length
      outbound += encoder.encode(JSON.stringify(body)).length
      inbound += received
      if (observation) observation.bytes += received
      if (closed) throw Error('Closed')
      latencyAt = performance.now()
      latency = Math.round(latencyAt - at)
      return result
    }
    let error
    const payload = body && JSON.stringify(body)
    const candidates = [...endpoints]
    // A lost acknowledgement may follow an applied edit. Only retry the
    // identical numbered batch. Never send an unnumbered navigation twice.
    if (body?.op === 'control' && candidates.length === 1) candidates.push(candidates[0])
    for (const origin of candidates) {
      const at = performance.now()
      try {
        if (body) noteSend(body.op)
        const response = await fetch(origin + path, {
          cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
          signal: AbortSignal.timeout(body?.op === 'open' ? 45000 : body ? 20000 : 5000),
          ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload } : {})
        })
        if (payload) outbound += encoder.encode(payload).length
        const bytes = await response.arrayBuffer()
        inbound += bytes.byteLength
        if (observation) observation.bytes += bytes.byteLength
        if (!response.ok) throw Object.assign(new Error('Gateway unavailable'), { status: response.status })
        const result = JSON.parse(decoder.decode(bytes))
        if (closed && body?.op !== 'close') throw new Error('Closed')
        if (body) {
          latencyAt = performance.now()
          latency = Math.round(latencyAt - at)
        }
        endpoints = [origin, ...endpoints.filter(other => other !== origin)]
        return result
      } catch (e) {
        error = e
        if (!safeRetry || closed || (body?.op === 'control' && started !== inputEpoch) ||
            (e.status < 500 && e.status !== 404)) break
      }
    }
    throw error || new Error('No gateway')
  }
  const rpc = (op, args = {}, retry = true, observation) => request('/v1/session',
    { ...args, ...(op === 'open' ? { blockAds: params.get('blockAds') !== '0' } : {}),
      op, host: session.host, token: session.token, id }, retry, observation)
  function schedule(delay) {
    clearTimeout(timer)
    if (closed || retired) return
    if (!delay && polling) nextPoll = true
    timer = setTimeout(poll, delay)
  }
  function stopVideo() {
    currentSnapshotReady = false
    videoAtWake = 0
    const pc = streaming
    streaming = null
    videoRate = rtpJitter = rtpLost = undefined
    if (pc) {
      clearTimeout(pc.deadline)
      clearInterval(pc.monitor)
      if (pc.callback != null) video.cancelVideoFrameCallback?.(pc.callback)
      video.onplaying = null
      recentPaints.length = 0
      sentAt = -Infinity
      snapshotSample = undefined
      known = undefined
    }
    pc?.close()
    video.srcObject = null
    video.hidden = true
    image.hidden = !image.width
  }
  async function unavailable(error) {
    if (closed) return
    const gone = error?.status === 410
    const exhausted = direct && error?.error === 'single'
    if (gone || exhausted) retired = true
    if (streaming?.videoId) streaming.fallback?.({ transportFailed:true })
    failures++
    const peerReason = nativePeer() && ({
      CLOCK: tr('Check time on both devices', 'เวลาสองเครื่องไม่ตรงกัน เปิดเวลาอัตโนมัติทั้งคู่'),
      MISMATCH: tr('Relay does not match', 'Relay ไม่ตรงกับโฮสต์'),
      NO_ROUTE: tr('Host IP unreachable, no relay', 'ติดต่อ IP โฮสต์ไม่ได้ ไม่มี Relay ตรวจ Wi-Fi หรือฮอตสปอต'),
      NO_RELAY: tr('Approve the same relay', 'ยังไม่มี Relay ที่อนุญาตตรงกัน'),
      RELAY: tr('Relay unavailable', 'Relay ไม่พร้อมใช้งาน'),
      RELAY_DENIED: tr('Relay denied this route', 'Relay ปฏิเสธเส้นทาง'),
      STORAGE: tr('Cannot load device access', 'อ่านข้อมูลจับคู่ไม่ได้'),
      OPEN: tr('Paired but cannot open the tab', 'จับคู่แล้วแต่เปิดแท็บไม่ได้'),
      SENDER: tr('Host capture failed', 'ตัวส่งภาพจับภาพไม่ได้'),
      UNVERIFIED: tr('No authenticated reply', 'ไม่ได้รับคำตอบที่ยืนยันสิทธิ์ได้')
    })[error?.issue]
    const reason = peerReason || (gone ? tr('Session ended. A new tab cannot transfer live game state.', 'เซสชันสิ้นสุดแล้ว แท็บใหม่จะไม่ย้ายสถานะเกมที่กำลังเล่น')
      : direct && error?.error === 'recovering' ? tr('Host is restoring this tab. Retrying the same session…', 'Host กำลังกู้คืนแท็บนี้ กำลังลองเซสชันเดิมอีกครั้ง…')
      : direct && error?.error === 'single' ? tr('This host allows one tab per start. Return to its original tab. A new QR cannot free it.',
          'โฮสต์นี้เปิดได้หนึ่งแท็บต่อการเริ่มโฮสต์ ให้กลับไปแท็บแรก สแกน QR ใหม่จะไม่เพิ่มที่ว่าง')
      : direct && error?.error === 'occupied' ? tr('This text host already has a tab. Close that tab before retrying.',
          'โฮสต์โหมดข้อความเปิดแท็บอยู่แล้ว ปิดแท็บเดิมก่อนลองอีกครั้ง')
      : error?.status === 429 ? tr('Host busy. Retrying this tab with the saved pairing…', 'โฮสต์ไม่ว่าง กำลังต่อแท็บนี้ด้วยสิทธิ์เดิม ไม่ต้องสแกน QR ใหม่…')
      : [401,403].includes(error?.status) ? tr('Connection refused. Check access on the Host. Keeping this tab…', 'การเชื่อมต่อถูกปฏิเสธ ตรวจสิทธิ์ที่ Host โดยยังเก็บแท็บนี้ไว้…')
      : error?.reason === 'csp' ? tr('This browser blocked the connection. Check connection settings. Keeping this tab…', 'เบราว์เซอร์บล็อกการเชื่อมต่อ ตรวจการตั้งค่าการเชื่อมต่อ โดยยังเก็บแท็บนี้ไว้…')
      : error?.reason === 'decode' ? tr('Could not read the Host picture. Retrying the same tab…', 'อ่านภาพจาก Host ไม่ได้ กำลังลองแท็บเดิมอีกครั้ง…')
      : error?.status || ['peer','network','timeout','http','wss'].includes(error?.reason)
        ? tr('Connection unavailable. Retrying the same tab; the Host has not confirmed its state yet…', 'ยังเชื่อมต่อไม่ได้ กำลังลองแท็บเดิม โดย Host ยังไม่ได้ยืนยันสถานะเซสชัน…')
        : error?.reason || tr('Waiting for the same host…', 'กำลังรอเครื่องเดิม…'))
    status(gone || failures >= 3 ? 'Unreachable' : !session ? 'Offline' : 'Recovering', reason)
    if (error?.status === 429) $('#retry').hidden = false
    if (exhausted) return
    if (state === 'Unreachable') {
      try {
        const result = await request('/v1/hosts')
        alternate = result.hosts.find(h => validHost(h.id) && h.id !== session?.host && (h.unbounded || h.sessions < h.capacity))
        $('#alternative').hidden = !alternate || state !== 'Unreachable'
      } catch {}
    }
    if (!gone && canPoll()) schedule(Math.min(30000, 1000 * 2 ** Math.min(5, failures - 1)))
  }
  async function poll() {
    if (closed || retired || joining || polling || applying || fitting || pendingActions) return
    if (!canPoll()) return status('Offline', tr('Waiting for network…', 'กำลังรอเครือข่าย…'))
    if (!connected) return join()
    const hidden = !visible()
    const at = performance.now()
    const version = epoch
    const intent = intentEpoch, owner = session
    const { period, height, jpeg, kbps } = plan()
    const mode = session.mode
    const wait = network.wait(at, mode)
    if (buffered && state === 'Online' && !hidden) return schedule(100)
    polling = true
    nextPoll = false
    let permit,metadataOnly=true,charged=false
    const ownsIntent = () => !closed && session===owner && intent===intentEpoch
    const currentSnapshot = () => ownsIntent() && connected && canPoll() && video.hidden && session.fps===1
    const retryAfterFit = () => {
      if (version!==epoch && currentSnapshot() && visible()) smart.retry(permit)
    }
    const observation = { bytes:0 }
    try {
      // Periodic metadata keeps the session alive even at 0 FPS and during
      // very long byte-debt intervals. Input never queues behind this permit.
      permit = await smart.permit(hidden,!!streaming,at,lastSnapshot,period,wait,ownsIntent)
      // Reconcile lost controls even when images are frozen or throttled.
      if (permit.sleep && state !== 'Online') permit = {metadata:true,wait:1}
      if (permit.sleep) return schedule(nextPoll ? 0 : permit.sleep)
      if (version !== epoch || !ownsIntent() || buffered && !hidden && state === 'Online') return schedule(0)
      metadataOnly = !!permit.metadata
      if (!metadataOnly) lastSnapshot = at
      const fps = kbps ? 1 : [1,2,5,10].find(rate => rate >= 1000 / period) || 10
      const videoId = streaming?.videoId
      const result = await rpc('frame', metadataOnly ? { metadataOnly, suspend: hidden, videoId } :
        permit.probe ? {probe:true,capture:{height:64,jpeg:30,fps:1}} : { known, capture:{height,jpeg,fps} }, true, observation)
      const bytesIn = metadataOnly ? 0 : observation.bytes
      if (!metadataOnly && kbps) { network.charge(mode,at,bytesIn); charged=true }
      const pending = !metadataOnly && result.framePending === true && !result.data
      await smart.settle(permit,bytesIn,pending ? null : result,currentSnapshot())
      permit.ticket = null
      // A response begun before a switch, change of mode or input must not
      // replace the newer display or acknowledge a sequence after recovery.
      if (closed || version !== epoch) { retryAfterFit(); return schedule(0) }
      if (videoId && streaming?.videoId === videoId) {
        // An unchanged board can legitimately have no RTP payload. Require
        // a fresh draw at the producer before treating decoder silence as a stall.
        const stalled = result.videoMoving === true && streaming.lastDecode != null &&
          performance.now() - streaming.lastDecode > 7000
        if (result.videoActive !== true || stalled) return streaming.fallback({ reason: stalled ? tr('frames stopped','ภาพหยุดส่ง') : tr('sender stopped video','โฮสต์หยุดส่งวิดีโอ') })
      }
      capability(result)
      // Only current replies can replace measurements. The sender reports
      // successful previous sends, never the requested rate of this capture.
      sentAt = performance.now()
      siteRequests = Number.isInteger(result.siteRequests) && result.siteRequests>=0 && result.siteRequests<=10000000
        ? result.siteRequests : undefined
      serverError = Number.isInteger(result.serverError) && (result.serverError === 429 || result.serverError >= 500 && result.serverError <= 599)
        ? result.serverError : undefined
      snapshotSample = metadataOnly || permit.probe ? undefined : {
        requestedFps: fps, replyBytes: bytesIn,
        frame: pending ? 'pending' : result.data ? 'image' : result.hash ? 'unchanged' : 'empty',
        captureMs: result.captureMs, encodeMs: result.encodeMs
      }
      snapshotLoad = result.snapshotV2 === true && result.adaptiveFps === 10 &&
        [1,2].includes(result.snapshotLoad) ? result.snapshotLoad : 0
      hostSentFps = result.snapshotV2 === true && Number.isFinite(result.sentFps) &&
        result.sentFps >= 0 && result.sentFps <= 120 ? result.sentFps : undefined
      if (result.paused === true) {
        status('Recovering', tr('Paused by host', 'โฮสต์พักการส่งภาพ'))
        return schedule(1000)
      }
      if (pending) {
        // The authenticated session is alive. Do not issue an open, reset
        // control ownership or blank a playable image over a missed draw.
        acknowledge(result.seq)
        pendingFrames++
        if (pendingFrames === 6 && visible()) {
          status('Recovering', tr('Waiting for a new picture from the Host…', 'กำลังรอภาพใหม่จากเครื่องโฮสต์…'))
        }
        lastSnapshot = -Infinity
        return schedule(Math.min(1000, 80 * 2 ** Math.min(pendingFrames-1,4)))
      }
      if (!metadataOnly) pendingFrames = 0
      const now = performance.now()
      if (!metadataOnly && !permit.probe && visible()) {
        if (result.data) {
          const raw = atob(result.data)
          const bytes = new Uint8Array(raw.length)
          for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
          const next = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }))
          const decoded = new Image()
          decoded.src = next
          try {
            try { await decoded.decode() }
            catch {
              if (nativePeer()) window.WutLocation?.postMessage(JSON.stringify({ issue: 'RECEIVER' }))
              throw Object.assign(Error('Invalid image'), { reason: 'decode' })
            }
            if (closed || version !== epoch || !visible() || !video.hidden) {
              retryAfterFit()
              return schedule(0)
            }
            // The decoder stays off-DOM. iPad browsers can offer an image
            // action sheet for a visible blob URL even with callout disabled.
            const first = !image.width
            if (image.width !== decoded.naturalWidth) image.width = decoded.naturalWidth
            if (image.height !== decoded.naturalHeight) image.height = decoded.naturalHeight
            image.getContext('2d', { alpha: false }).drawImage(decoded, 0, 0)
            if (first || state !== 'Online') diagnostic('frame', at)
            smart.painted(bytes.length, performance.now()-now)
            recentPaints.push(performance.now())
            recentFps(performance.now())
            network.frames++
            image.dataset.frame = network.frames
            image.hidden = false
            known = result.hash
          } finally {
            URL.revokeObjectURL(next)
          }
        }
        if (result.data || (known && result.hash === known)) currentSnapshotReady = true
        // Count a corrupt frame as a failure only, and ignore stale decodes.
        network.sample({ now, elapsed: now - at, bytes: result.data?.length ?? 0, host,
          androidAuto: result.snapshotV2 === true && result.adaptiveFps === 10 &&
            mode === 'auto' && session.fps === 1 && session.snapshotRate === 1 && !session.fixedRate })
      }
      if (!metadataOnly && image.width && state === 'Recovering') diagnostic('frame', at)
      acknowledge(result.seq)
      if (connectedAt != null && state !== 'Online') network.reconnects++
      connectedAt ??= at
      failures = 0
      if (!canPoll()) return status('Offline', tr('Waiting for network…', 'กำลังรอเครือข่าย…'))
      if (state !== 'Online') status('Online')
      else if (inputPaused && !pointerCleanup && (touchScroll || remoteKeys.size || pendingCleanup)) releaseInterruptedHolds()
      emit(result)
      // A retained WUT2 session has no fresh per-tab rates until this first
      // authenticated response. Keep its saved choice through a receiver reload.
      if (direct?.peer && session.fps > 1 && visible() && !streaming && !applying) return void quality()
      void sampleVideo(streaming)
      const delay = metadataOnly ? permit.wait : smart.forced() ? 0 :
        Math.max(0, Math.min(20000,plan().period - (performance.now()-at)))
      clearTimeout(timer)
      if (!closed) timer = setTimeout(poll, nextPoll || hidden !== !visible() ? 0 : delay)
    } catch (e) {
      if (version !== epoch) { retryAfterFit(); return schedule(0) }
      diagnostic('frame', at, e)
      if (!metadataOnly) network.sample({ now: performance.now(), failed: true })
      // Only an authenticated peer rejection can ask for this. Recovery uses
      // a fresh request with the existing tab capability; it never replays a
      // navigation or input. Hidden/closed panes must not allocate a page.
      if (direct && e.error === 'recovering' && !closed && visible()) {
        status('Recovering', tr('Restoring this tab…', 'กำลังกู้คืนแท็บนี้…'))
        try {
          const view = paneSize()
          const result = await rpc('open', { view, url, height:session.height, fps:1 }, false)
          if (closed || version !== epoch) return schedule(0)
          capability(result, view)
          acknowledge(result.seq)
          known = undefined
          lastSnapshot = -Infinity
          emit(result)
          // If a Host still cannot serve a frame, avoid an open/frame loop.
          failures++
          return schedule(failures===1 ? 0 : Math.min(30000,1000 * 2 ** Math.min(5,failures-1)))
        } catch (error) { e = error }
      }
      await unavailable(e)
    } finally {
      // The HTTP body may have arrived after the pane closed or before a
      // rejected/invalid response. Discarding it must not refund those bytes.
      if (permit?.ticket) {
        if (!charged && !metadataOnly && kbps && observation.bytes) network.charge(mode,at,observation.bytes)
        await smart.settle(permit,metadataOnly ? 0 : observation.bytes,null,currentSnapshot())
      }
      polling = false
      // A budget transaction may await another receiver's Web Lock after an
      // immediate wake has already fired. Consume that wake after settlement.
      if (nextPoll) { nextPoll = false; schedule(0) }
    }
  }
  async function join() {
    if (closed || joining) return
    joining = true
    try {
      if (!session) {
        if (desktop) session = await desktop.readSession(id)
        else {
          try { session = JSON.parse(storage().getItem(storeKey)) }
          catch { return status('Invalid session',tr('Cannot read this tab safely.', 'อ่านแท็บนี้อย่างปลอดภัยไม่ได้')) }
        }
      }
      if (session && (session.requested !== requested || !validHost(session.host) ||
          (requested !== 'auto' && requested !== session.host) || typeof session.opened !== 'boolean' ||
          !/^[0-9a-f]{64}$/.test(session.token))) return status('Invalid session')
      if (resumeHost) {
        if (!validHost(resumeHost) || (requested !== 'auto' && requested !== resumeHost) ||
            (session && (!session.direct || session.host !== resumeHost))) return status('Invalid session')
        direct = await window.WutDirect('select',resumeHost)
        if (direct?.id !== resumeHost) throw Error('Pairing unavailable')
        const saved = await window.WutDirect('readTab',{host:resumeHost,id,profile})
        if (!saved?.direct || saved.host !== resumeHost || saved.requested !== requested ||
            (session && session.token !== saved.token)) return status('Invalid session')
        session = saved
      }
      if (closed) return
      const savedSize = gamePresets.find(size => sameSize(size, session?.gameSize))
      if (savedSize) { gameView = savedSize; fixedGame = true }
      // Once enrolled, never send a private tab token through a public fallback.
      if (!resumeHost && (!session || session.direct)) {
        direct = await window.WutDirect?.('select', session?.host || requested)
        if (!direct && session?.direct) throw Error('Pairing unavailable')
      }
      if (!direct && !endpoints.length) {
        const config = await (await fetch('network.json', { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(5000) })).json()
        endpoints = [...new Set([config.gateway, config.backup].filter(gateway))]
        if (!endpoints.length && config.sameOrigin === true && gateway(location.origin) && location.hostname !== 'wut-cloud.invalid') {
          endpoints = [location.origin]
        }
        if (!endpoints.length) return status('Offline', tr('Add a Cloud Host with a connection code', 'เพิ่มเครื่องด้วยรหัสเชื่อมต่อ'))
      }
      let target, reached = false, busy = false
      host = direct
      if (direct) target = direct.id
      for (const origin of direct ? [] : [...endpoints]) {
        endpoints = [origin, ...endpoints.filter(other => other !== origin)]
        try {
          const directory = await request('/v1/hosts?auto=1', null, false)
          if (!Array.isArray(directory?.hosts)) continue
          reached = true
          busy ||= directory.hosts.length > 0 && !directory.recommended
          target = session?.host || (requested === 'auto' ? directory.recommended : requested)
          host = directory.hosts.find(h => h.id === target && validHost(h.id))
          if (host && host.status === 'Online') break
          host = undefined
        } catch {}
      }
      if (!host) {
        const reason = !reached ? tr('Gateway unavailable', 'เชื่อมต่อเกตเวย์ไม่ได้')
          : requested === 'auto' && !session ? (busy ? tr('All hosts are busy', 'เครื่องเต็มทั้งหมด') : tr('No hosts online', 'ไม่มีเครื่องออนไลน์'))
          : tr('Selected host offline', 'เครื่องที่เลือกออฟไลน์')
        throw Object.assign(new Error('No host'), { reason })
      }
      if (!session) {
        const token = Array.from(crypto.getRandomValues(new Uint8Array(32)),
          byte => byte.toString(16).padStart(2, '0')).join('')
        session = { token, host: target, requested, direct: !!direct, opened: false, height: 360, fps: 1 }
        await persist()
      }
      if (closed) return
      // Legacy quality(height) resizes the remote page. Remember the
      // original negotiated height across reloads and only scale captures.
      session.hostHeight ??= session.height
      session.mode ??= 'auto'
      session.jpeg ??= 67
      $('#mode').value = session.mode
      $('#jpeg').value = String(session.jpeg)
      $('#mode').disabled = session.fps !== 1
      $('#compression').hidden = session.mode !== 'custom' || session.fps !== 1
      $('#height').value = String(session.height)
      if (![2, 5, 10].includes(session.snapshotRate)) session.snapshotRate = 1
      $('#rate').value = session.fps === 1 && session.snapshotRate > 1 ? 's' + session.snapshotRate : String(session.fps)
      if (!session.opened) {
        const before = performance.now()
        const view = paneSize()
        const result = await rpc('open', { view, url, height: session.height, fps: 1 }).catch(error => {
          diagnostic('open', before, error)
          throw error
        })
        diagnostic('open', before)
        capability(result, view)
        session.opened = true
        await persist()
        emit(result)
      } else if (profile && session.direct) {
        // Warm upgrades migrate the old window-only handle before taking input.
        await persist()
      }
      if (closed) return
      await smart.join()
      connected = true
      schedule(0)
      if (session.fps > 1 && visible() && !direct?.peer) void quality()
    } catch (e) { await unavailable(e) }
    finally { joining = false }
  }
  let inputEpoch = 0
  function ordered(fn) {
    if (closed || !connected || state !== 'Online') return Promise.resolve(false)
    const generation = inputEpoch
    const current = () => !closed && connected && state === 'Online' && generation === inputEpoch
    const next = queue.then(() => current() && fn(current))
    queue = next.catch(() => {
      if (current()) {
        // Reconcile the host's last acknowledged sequence before new input.
        status('Recovering', tr('Checking input status…', 'กำลังตรวจสอบคำสั่ง…'))
        invalidate()
      }
      return false
    })
    return queue
  }
  // Retain possible issued holds even if a frame predates control intake.
  // A frame reports sequence reservation, not successful native execution.
  const remoteKeys = new Set()
  let remotePointer = false, pendingCleanup, inputPaused = false, pointerCleanup = false
  function acknowledge(value) {
    if (Number.isSafeInteger(value)) seq = Math.max(seq,value)
  }
  function trackHolds(commands,results) {
    for (const [i,c] of commands.entries()) {
      if (c.op !== 'game') continue
      const confirmed = results?.[i]?.ok === true
      if (c.type === 'key') {
        if (c.down) remoteKeys.add(c.key)
        else if (confirmed) remoteKeys.delete(c.key)
      }
      if (confirmed && c.type === 'release') { remoteKeys.clear(); remotePointer = false }
      if (['down','touchStart'].includes(c.type)) remotePointer = true
      if (confirmed && ['up','touchEnd','touchCancel'].includes(c.type)) remotePointer = false
    }
    // A later capability or sequence number cannot prove a release. Only
    // an acknowledged native cancellation/release can reopen paused input.
    if (inputPaused && !remotePointer) { inputPaused = false; inputNotice() }
  }
  let cleanupFailures = 0
  function releaseInterruptedHolds() {
    if (!pendingCleanup && !remotePointer && !remoteKeys.size) return
    if (inputPaused && pointerCleanup) return
    const paused = inputPaused
    if (paused) pointerCleanup = true
    // Serialize cleanup after any late ACK but before new user input. Legacy
    // Hosts have no cancel operation. Never manufacture a mouse click there.
    void ordered(async current => {
      const cancel = touchScroll && (remotePointer || remoteKeys.size)
      const commands = cancel ? [{op:'game',type:'release'}]
        : Array.from(remoteKeys,key => ({op:'game',type:'key',key,down:false}))
      if (!pendingCleanup && !commands.length) return
      // A reachable image endpoint can coexist with a sustained control
      // outage. Back off cleanup independently, without suppressing frames.
      if (cleanupFailures) {
        await new Promise(resolve => setTimeout(resolve,250 * 2 ** Math.min(4,cleanupFailures-1)))
        if (!current()) return
      }
      // Only release commands survive an unknown cleanup outcome. Reuse
      // their exact sequence/body so a legacy accepted key-up is not repeated.
      const body = pendingCleanup ??= {seq:seq+1,commands}
      cleanupFailures++
      const response = await rpc('control',body).catch(error => {
        // A conflicting reservation/busy predecessor rejected this batch.
        // Reconcile fresh metadata before choosing another cleanup sequence.
        if (error.status === 409) pendingCleanup = undefined
        throw error
      })
      if (response.seq !== body.seq || response.results?.length !== body.commands.length) throw new Error('Missing ACK')
      acknowledge(body.seq)
      trackHolds(body.commands,response.results)
      pendingCleanup = undefined
      if (response.results.some(result => result?.ok !== true)) throw new Error('Hold cleanup rejected')
      cleanupFailures = 0
    }).finally(() => { if (paused) pointerCleanup = false })
  }
  let waiting, buffered = 0
  let focusEpoch = 0
  function control(command, ack) {
    if (closed || !connected || state !== 'Online' || inputPaused || buffered >= 128) return Promise.resolve(false)
    if (command.op === 'game' && ['down', 'tap', 'touchStart'].includes(command.type)) focusEpoch++
    if (!['keep','release','touchCancel'].includes(command.type)) {
      if (command.op!=='copy') cancelIntent()
      smart.interact()
    }
    const focusAtSend = focusEpoch
    // Send control independently of snapshots. Fold movement while waiting
    // for an ACK, but never merge clicks, key transitions or clipboard edits.
    const move = command.op === 'game' && ['move', 'touchMove'].includes(command.type)
    const previous = waiting?.commands.at(-1)
    if (move && previous?.op === 'game' && previous.type === command.type) {
      waiting.commands[waiting.commands.length - 1] = command
      return Promise.resolve(true)
    }
    const bytes = encoder.encode(JSON.stringify(command)).length + 1
    if (bytes > 97000) return Promise.resolve(false)
    if (!waiting || waiting.commands.length === 64 || waiting.bytes + bytes > 97000) {
      const batch = waiting = { commands: [], bytes: 0 }
      batch.done = ordered(async current => {
        if (waiting === batch) waiting = undefined
        const next = seq + 1
        trackHolds(batch.commands)
        const before = performance.now()
        const response = await rpc('control', { seq: next, commands: batch.commands }).catch(error => {
          diagnostic('control', before, error)
          throw error
        })
        if (response.seq !== next || response.results?.length !== batch.commands.length) throw new Error('Missing ACK')
        acknowledge(next)
        trackHolds(batch.commands,response.results)
        if (!current()) return false
        // A lease renewal advances the sequence only. It is not a new
        // gesture and must not discard an in-flight image or its demand.
        if (batch.commands.every(command => command.type === 'keep')) return response.results
        inputDelay = Math.round(performance.now() - before)
        diagnostic('control', before, response.results.some(r => r?.ok === false) ? { reason: 'response' } : undefined)
        if (batch.commands.some(command => command.op !== 'copy')) {
          network.interact(performance.now())
          // The input boundary already cancelled its predecessor. Its ACK
          // must not cancel a newer manual request waiting behind this input.
          if (smart.forced()) invalidate(false,true)
          else { advance(false,true); schedule(0) }
        }
        return response.results
      }).finally(() => {
        buffered -= batch.commands.length
        if (waiting === batch) waiting = undefined
      })
    }
    const index = waiting.commands.push(command) - 1
    waiting.bytes += bytes
    buffered++
    return waiting.done.then(results => {
      const answer = results?.[index]
      if (focusAtSend === focusEpoch && visible() && typeof answer?.focus === 'string') {
        if (!answer.focus) window.WutKeyboard.hide()
        else if (command.op === 'game' || window.WutKeyboard.target?.kind !== answer.focus) keyboard(answer.focus, answer.caret, true)
      }
      if (answer && focusAtSend === focusEpoch) ack?.(answer.caret)
      return command.op === 'copy' ? answer?.text : answer?.ok === true
    })
  }
  const keyboard = (kind = 'text', caret, automatic = false) => {
    if (inputPaused) return
    if (automatic && window.WutKeyboard.hardwareDefault && !document.hasFocus()) return
    if (docked && !$('#details').hidden) void toggleDetails(false)
    if (closed || !visible()) return
    const epoch = focusEpoch
    const target = { kind, caret, identity: id + ':' + epoch, send: control,
      live: () => !closed && visible() && epoch === focusEpoch }
    if (automatic && window.WutKeyboard.hardwareDefault) window.WutKeyboard.hardware(target)
    else window.WutKeyboard.open(target)
  }
  const action = (op, args) => {
    if (inputPaused) return Promise.resolve(false)
    cancelIntent()
    waiting = undefined
    // Snapshot demand waits for all already queued navigation actions, just
    // as it waits for input ACKs and quality changes. Do not capture a page
    // which an outstanding action is still replacing.
    pendingActions++
    return ordered(async current => {
      const result = await rpc(op, args, false)
      if (!current()) return false
      emit(result)
      invalidate(false,true)
      return true
    }).finally(() => {
      pendingActions--
      if (!pendingActions && connected && !closed) schedule(0)
    })
  }
  function close() {
    if (closed) return
    closed = true
    clearTimeout(timer)
    clearTimeout(fitTimer)
    clearInterval(metricsTimer)
    clearInterval(reportTimer)
    observer.disconnect()
    smart.leave()
    stopVideo()
    if (desktop) void desktop.saveSession(id, null).catch(() => {})
    else try { storage().removeItem(storeKey) } catch {}
    const forget = profile && (resumeHost || session?.direct) ?
      writes.then(()=>window.WutDirect('forgetTab',{id,profile,host:resumeHost || session.host})).catch(()=>{}) : undefined
    if (session) {
      // The pane may be removed synchronously by the parent.
      const body = JSON.stringify({ op: 'close', host: session.host, id, token: session.token })
      if (session.direct) {
        return Promise.allSettled([forget,window.WutDirect('session', JSON.parse(body))])
      }
      for (const origin of endpoints) fetch(origin + '/v1/session', {
        method: 'POST', keepalive: true, credentials: 'omit', redirect: 'error',
        headers: { 'Content-Type': 'application/json' }, body
      }).catch(() => {})
    }
    return forget
  }
  function visibilityChange() {
    // The parent iframe, our stage and the document can all report one
    // transition. A second notification must not invalidate the suspend ACK.
    const active = visible()
    if (active === wasVisible) return
    wasVisible = active
    reportVisibility()
    recentPaints.length = 0
    sentAt = latencyAt = -Infinity
    advance()
    smart.visibility()
    if (active) resize()
    if (!active) {
      if (direct?.peer) stopVideo()
      releasePointer()
      releaseKeys()
      focusEpoch++
      window.WutKeyboard?.hide()
      if (docked) void toggleDetails(false)
    }
    else if (connected && canPoll() && session.fps > 1 && !streaming && !applying) void quality()
    // One outstanding request, with priority on return to a visible pane.
    network.resetMotion()
    if (active && network.response < 350 && !network.slow) lastSnapshot = -Infinity
    // The first open may have backed off before the receiver was backgrounded.
    if (connected || (active && canPoll() && !joining)) schedule(0)
  }
  window.addEventListener('pagehide', event => {
    if (direct?.peer) stopVideo()
    if (!event.persisted) smart.leave()
  })
  function setVisible(value) {
    if (typeof value !== 'boolean' || shown === value) return
    shown = value
    visibilityChange()
  }
  reportVisibility()
  function setPaneBudget(value) {
    if (![0,1,2].includes(value) || value === paneBudget) return
    const promoted = !value
    paneBudget = value
    if (promoted && connected && !closed && visible() && session.fps === 1 &&
        session.mode === 'auto' && !session.fixedRate && session.snapshotRate === 1) {
      lastSnapshot = -Infinity
      schedule(0)
    }
  }

  // Only a deliberate size choice changes the game's logical viewport.
  function setGameSize(width, height) {
    const next = gamePresets.find(size => sameSize(size,{width,height}))
    if (!next || !connected || !session || !autoFit || closed || retired) return false
    if (fixedGame && sameSize(gameView,next)) return true
    gameView = next
    fixedGame = true
    session.gameSize = next
    void persist()
    smart.viewportChanged()
    resize()
    return true
  }
  // The parent uses the same RoomVision classifier as the Android client.
  // It may only submit one normalized tap on a ready, visible game frame.
  const roomTap = (x,y) => {
    if (!roomReady() || !$('#details').hidden || !/^https:\/\/(?:www\.)?wolvesville\.com\//i.test(url) ||
        ![x,y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return Promise.resolve(false)
    return control({op:'game', type:'tap', x, y})
  }
  // Only expose stream metadata and validated capture changes to the shell.
  // A Snapshot change travels on the next frame, never on open or navigate.
  function streamState() {
    if (!managed || closed || !session || !connected) return
    const now = performance.now()
    const snapshot = session.fps===1
    const online = state==='Online' && !retired
    const {height:target, kbps, jpeg:encoding} = plan()
    const rate = $('#rate')
    return { ...smart.screen(), online, snapshot, target, kbps, encoding, busy:applying,
      width:video.hidden ? image.width : video.videoWidth, height:video.hidden ? image.height : video.videoHeight,
      fps:online && connectedAt!=null ? recentFps(now) : '—', rate:rate.value,
      rates:[...rate.options].filter(row=>!row.disabled && !row.hidden).map(row=>row.value),
      rtt:online && now-latencyAt<sampleWindow ? latency : undefined, load:snapshotLoad,
      sends:lastMinute(), siteRequests:online && now-sentAt<sampleWindow ? siteRequests : undefined,
      serverError:online && now-sentAt<sampleWindow ? serverError : undefined,
      sent:online && now-sentAt<sampleWindow ? hostSentFps : undefined,
      ...(snapshot ? {} : {requested:session.height,target:session.height}) }
  }
  function changeStream(change) {
    if (!managed || closed || !connected || applying || retired || state!=='Online') return false
    if (change.rate!==undefined) {
      const rate = $('#rate')
      if (![...rate.options].some(o=>!o.disabled && !o.hidden && o.value===change.rate)) return false
      if (rate.value!==change.rate) {
        rate.value = change.rate
        rate.dispatchEvent(new Event('change'))
      }
      return true
    }
    if (session.fps===1) return smart.setScreen(change)
    if (![144,240,360,480,720,1080].includes(change.height) ||
        change.height>(smart.screen().max || 720)) return false
    void quality({height:change.height})
    return true
  }
  window.wutTab = { checkpoint: () => writes, streamState, changeStream, changeChallenge, secondary:smart.setSecondary, info, roomReady, roomTap, gameSize:()=> fixedGame ? gameView : null, setGameSize, close, keyboard, paneBudget: setPaneBudget, connection: () => toggleDetails(), visible: setVisible, reload: () => action('reload'), back: () => action('back'),
    forward: () => action('forward'), navigate: value => https(value) && action('navigate', { url: https(value) }) }

  async function quality(change = {},deferred = false) {
    if (closed || retired || applying || !connected) return
    if (!deferred) cancelIntent()
    if (fitting) {
      pendingQuality = {...pendingQuality,...change}
      return
    }
    applying = true
    advance(false,true)
    $('#height').disabled = $('#rate').disabled = true
    const requestedHeight = change.height ?? session.height
    const snapshotRate = change.snapshotRate ?? session.snapshotRate
    const target = change.fps ?? session.fps
    const fps = smart.canVideo(target) ? target : 1
    const peer = direct?.peer === true
    const height = fps===1 || peer ? smart.captureHeight(requestedHeight) : requestedHeight
    $('#notice').textContent = ''
    stopVideo()
    try {
      const view = autoFit ? paneSize() : undefined
      const hostHeight = autoFit ? height : session.hostHeight
      // Snapshot-only changes already travel on capture. Do not resize
      // an old Host, or race a pending Auto Fit by changing its viewport.
      let videoId
      if (fps !== 1 || session.fps !== 1) {
        const result = await rpc('quality', peer && fps !== 1
          ? { height:hostHeight, fps:1, view, prepareVideo:fps }
          : { height:hostHeight, fps, view })
        if (peer && fps !== 1) {
          videoId = result.videoId
          if (!validHost(videoId)) throw Error('Video not available')
        }
        session.hostHeight = hostHeight
        if (view) fitted = view
      }
      if (closed) return
      if (fps !== 1) {
        if (!visible() || !canPoll() || !smart.canVideo(fps)) throw Error('Video suspended')
        const pc = streaming = new RTCPeerConnection({ iceServers: [] })
        pc.videoId = videoId
        const check = () => {
          if (streaming !== pc || closed || !visible() || !canPoll() || !smart.canVideo(fps)) {
            throw Error('Video suspended')
          }
        }
        pc.addTransceiver('video', { direction: 'recvonly' })
        pc.ontrack = ({ track }) => {
          if (streaming !== pc || track.kind !== 'video') return
          track.onended = () => pc.fallback?.()
          video.srcObject = new MediaStream([track])
          video.onplaying = () => {
            if (streaming !== pc || !video.hidden) return
            video.hidden = false
            image.hidden = true
            recentPaints.length = 0
            sentAt = -Infinity
            if (video.requestVideoFrameCallback) {
              pc.began = performance.now()
              const presented = now => {
                if (pc !== streaming) return
                recentPaints.push(now)
                recentFps(now)
                pc.callback = video.requestVideoFrameCallback(presented)
              }
              pc.callback = video.requestVideoFrameCallback(presented)
            }
            emit()
            schedule(0)
          }
          video.play().catch(() => {})
        }
        await pc.setLocalDescription(await pc.createOffer())
        if (pc.iceGatheringState !== 'complete') await new Promise(resolve => {
          pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') resolve() }
          setTimeout(resolve, 3000)
        })
        check()
        const { answer } = await rpc('rtc', { offer: pc.localDescription.toJSON(), videoId }, false)
        check()
        if (answer?.type !== 'answer') throw new Error('No video')
        await pc.setRemoteDescription(answer)
        check()
        const fallback = pc.fallback = ({ transportFailed = false, reason } = {}) => {
          if (streaming !== pc) return
          fallbackReason = reason || (transportFailed ? tr('session request failed','ติดต่อเซสชันไม่ได้') : tr('connection failed','เชื่อมต่อไม่สำเร็จ'))
          stopVideo()
          $('#rate').value = '1'
          $('#notice').textContent = tr('WebRTC disconnected · Snapshot','วิดีโอขาดการเชื่อมต่อ · ใช้ Snapshot')
          $('#mode').disabled = false
          session.fps = 1
          smart.refresh()
          persist()
          // A failed metadata request already has a retry policy. Never
          // bypass its backoff or poll a retired session after a 410.
          if (transportFailed) return
          if (canPoll()) rpc('quality', { height: hostHeight, fps: 1 }).catch(() => {})
          if (state === 'Online' && canPoll()) invalidate()
        }
        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'failed') fallback()
          if (pc.connectionState === 'disconnected') setTimeout(() => {
            if (pc.connectionState === 'disconnected') fallback({ reason: tr('disconnected for 8 s','ขาดการเชื่อมต่อ 8 วินาที') })
          }, 8000)
        }
        pc.deadline = setTimeout(() => { if (video.hidden || !video.videoWidth) fallback({ reason: tr('first frame timed out','รอภาพแรกเกินกำหนด') }) }, peer ? 6000 : 12000)
        pc.monitor = setInterval(() => { if (streaming === pc && visible()) void sampleVideo(pc) }, 1000)
      }
      fallbackReason = target > 1 && fps === 1 ? tr('video rate unsupported','ไม่รองรับอัตราวิดีโอนี้') : ''
      Object.assign(session, { height:requestedHeight, fps, snapshotRate })
    } catch {
      if (closed) return
      stopVideo()
      fallbackReason = tr('stream setup failed','ตั้งค่าสตรีมไม่สำเร็จ')
      $('#notice').textContent = tr('Streaming unavailable · Snapshot','ส่งวิดีโอไม่ได้ · ใช้ Snapshot')
      $('#rate').value = '1'
      session.fps = 1
      if (canPoll()) await rpc('quality', { height: session.hostHeight, fps: 1 }).catch(() => {})
    } finally {
      applying = false
      resize()
      $('#height').disabled = $('#rate').disabled = false
      $('#mode').disabled = session.fps !== 1
      $('#compression').hidden = session.mode !== 'custom' || session.fps !== 1
      smart.refresh()
      persist()
      // A deferred choice owns its original request boundary. Applying it
      // must preserve a newer one-shot queued while fit/quality was pending.
      invalidate(false,true)
    }
  }
  $('#mode').onchange = $('#jpeg').onchange = () => {
    if (!connected || applying) return
    session.mode = $('#mode').value
    smart.refresh()
    session.jpeg = Number($('#jpeg').value)
    if (plan().kbps) {
      session.snapshotRate = 1
      $('#rate').value = '1'
    }
    $('#compression').hidden = session.mode !== 'custom'
    network.resetMotion()
    persist()
    // Discard an old decode, but honour the new capture interval on slow
    // connections. Changing mode must not queue back-to-back full images.
    advance()
    schedule(0)
  }
  $('#height').onchange = () => {
    if (!connected || applying) return
    if (managed && session.fps===1) {
      smart.setScreen({height:Number($('#height').value)})
      return
    }
    if (session.fps === 1) {
      session.mode = $('#mode').value = 'custom'
      $('#compression').hidden = false
    }
    void quality({height:Number($('#height').value)})
  }
  $('#rate').onchange = () => {
    if (plan().kbps && $('#rate').value !== '1') session.mode = $('#mode').value = 'auto'
    const rate = $('#rate').value
    session.fixedRate = rate === '1'
    if (rate === 'auto') {
      session.mode = $('#mode').value = 'auto'
      return void quality({fps:1,snapshotRate:1})
    }
    void quality(rate.startsWith('s') ? {fps:1,snapshotRate:Number(rate.slice(1))} :
      rate==='1' ? {fps:1,snapshotRate:1} : {fps:Number(rate)})
  }
  $('#retry').onclick = () => {
    retired = false
    failures = 0
    known = undefined
    lastSnapshot = -Infinity
    schedule(0)
  }
  $('#alternative').onclick = () => {
    if (alternate) window.dispatchEvent(new CustomEvent('wut-alternative', { detail: { host: alternate.id, url } }))
  }
  async function toggleDetails(open = $('#details').hidden) {
    if (open === !$('#details').hidden) return
    $('#details').hidden = !open
    clearInterval(metricsTimer)
    // A frozen or very slow tab may receive no new replies for 20 s. Age
    // the open panel locally without issuing probes or waking a hidden tab.
    if (open && !closed) metricsTimer = setInterval(() => {
      if (!closed && visible() && performance.now()-metricsAt >= 950) emit()
    }, 1000)
    $('#signal').setAttribute('aria-expanded', String(open))
    $('#quick-quality').setAttribute('aria-expanded', String(open))
    if (docked) {
      if (open) {
        window.WutKeyboard?.hide()
        $('#close-details').focus({ preventScroll: true })
      }
      window.dispatchEvent(new CustomEvent('wut-details', { detail: open }))
    }
    if (open && host) {
      smart.metrics()
      void sampleVideo(streaming)
      try {
        const result = await request('/v1/hosts?id=' + host.id)
        host = result.hosts.find(h => h.id === host.id) || host
        emit()
      } catch {}
    }
  }
  $('#signal').onclick = () => toggleDetails()
  $('#quick-quality').onclick = () => toggleDetails()
  $('#quick-quality').title = tr('FPS and resolution for this screen','ปรับ FPS และความละเอียดจอนี้')
  $('#boost-stream').textContent = tr('⚡ Boost stream FPS','⚡ บูสต์ FPS')
  $('#boost-stream').onclick = () => {
    if (!connected || applying || retired || closed || state!=='Online' || !visible()) return
    const rate=$('#rate')
    const options=[...rate.options].filter(o=>!o.hidden && !o.disabled).map(o=>o.value)
    const best=['60','30','24','20','15','10','5','s10','s5','s2','auto','1'].find(v=>options.includes(v))
    if (best && best!==rate.value) {
      rate.value=best
      rate.dispatchEvent(new Event('change'))
    }
  }
  setInterval(() => {
    if (docked || closed || !visible()) return
    const fps=state==='Online' && connectedAt!=null ? recentFps(performance.now()) : '—'
    $('#quick-quality').textContent = '⚡ '+fps+' FPS'
  },1000)
  $('#close-details').textContent = tr('Close', 'ปิด')
  $('#close-details').onclick = () => toggleDetails(false)
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !$('#details').hidden) {
      e.preventDefault()
      void toggleDetails(false)
    }
  })
  $('#keys').onclick = () => keyboard()
  // Capture on the stable stage, not the image/video that can be replaced
  // mid-press. Never synthesize a second click or tap on pointerup.
  let held, lastMove = 0
  const surface = target => target === image || target === video || target === stage
  for (const name of ['contextmenu', 'selectstart', 'dragstart', 'dblclick', 'gesturestart',
    'gesturechange', 'touchstart', 'touchmove']) {
    stage.addEventListener(name, event => {
      if (surface(event.target) && event.cancelable) event.preventDefault()
    }, { passive: false })
  }
  function position(event, media, down = false) {
    const rect = media.getBoundingClientRect()
    const ratio = media === image ? image.width / image.height : video.videoWidth / video.videoHeight
    const w = Math.min(rect.width, rect.height * ratio), h = w / ratio
    if (!w || !h) return
    const x = (event.clientX - rect.left - (rect.width - w) / 2) / w
    const y = (event.clientY - rect.top - (rect.height - h) / 2) / h
    if (down && (x < 0 || x > 1 || y < 0 || y > 1)) return
    const clamp = v => Math.max(0, Math.min(1, v))
    return { x: clamp(x), y: clamp(y) }
  }
  function releasePointer(event) {
    if (!held || (event?.pointerId != null && event.pointerId !== held.id)) return
    const { id, media, last, touch } = held
    held = undefined
    const point = event?.type === 'pointerup' && position(event, media) || last
    const type = touch ? (event?.type === 'pointerup' ? 'touchEnd' : 'touchCancel') : 'up'
    void control({ op: 'game', type, ...point })
    if (stage.hasPointerCapture(id)) stage.releasePointerCapture(id)
  }
  stage.onpointerdown = e => {
    if (!surface(e.target)) return
    e.preventDefault()
    if (docked && !$('#details').hidden) {
      // Consume the dismissing touch here. Do not also click the remote page.
      void toggleDetails(false)
      return
    }
    if (held || fitting || inputPaused || e.button !== 0 || !e.isPrimary || state !== 'Online') return
    const media = video.hidden ? image : video
    const last = position(e, media, true)
    if (!last) return
    stage.focus({ preventScroll: true })
    const touch = touchScroll && session.swipe !== false && e.pointerType === 'touch'
    held = { id: e.pointerId, media, last, touch }
    void control({ op: 'game', type: touch ? 'touchStart' : 'down', ...last })
    try { stage.setPointerCapture(e.pointerId) } catch { /* Window still receives pointerup. */ }
  }
  window.addEventListener('pointermove', e => {
    if (e.pointerId !== held?.id || performance.now() - lastMove < 32) return
    const point = position(e, held.media)
    if (!point) return
    held.last = point
    lastMove = performance.now()
    void control({ op: 'game', type: held.touch ? 'touchMove' : 'move', ...point })
  })
  for (const name of ['pointerup', 'pointercancel', 'blur', 'pagehide']) window.addEventListener(name, releasePointer)
  stage.addEventListener('lostpointercapture', e => { if (e.target === stage) releasePointer(e) })
  const observer = new ResizeObserver(resize)
  observer.observe(stage)
  stage.addEventListener('wheel', e => {
    if (!touchScroll || !surface(e.target) || e.ctrlKey) return
    const point = position(e, video.hidden ? image : video, true)
    if (!point) return
    e.preventDefault()
    const pixels = n => Math.max(-4096, Math.min(4096, n * [1,16,stage.clientHeight][e.deltaMode]))
    void control({ op:'game', type:'wheel', ...point, dx:pixels(e.deltaX), dy:pixels(e.deltaY) })
  }, { passive:false })
  const pressed = new Set()
  setInterval(() => {
    // Never queue a renewal behind an unacknowledged press or navigation.
    if (touchScroll && visible() && !buffered && !pendingActions && (held || pressed.size)) {
      void control({ op:'game', type:'keep' })
    }
  }, 5000)
  function releaseKeys() {
    if (touchScroll && pressed.size) void control({ op:'game', type:'release' })
    else for (const key of pressed) void control({ op:'game', type:'key', key, down:false })
    pressed.clear()
  }
  window.addEventListener('blur', () => {
    if (window.WutKeyboard?.hardwareDefault) {
      focusEpoch++
      window.WutKeyboard.hide()
    }
    releaseKeys()
  })
  window.addEventListener('pagehide', releaseKeys)
  // Only this receiver's original presses own releases. Modifiers and the
  // focused element can change before the physical key comes back up.
  window.addEventListener('keyup', e => {
    if (!pressed.delete(e.code)) return
    if (e.target === stage) e.preventDefault()
    void control({ op:'game', type:'key', key:e.code, down:false })
  }, true)
  stage.onkeydown = e => {
    if (e.target !== stage || e.ctrlKey || e.metaKey || e.altKey) return
    if (/^(Arrow(Left|Right|Up|Down)|Key[A-Z]|Digit[0-9]|Space|Enter|Escape|ShiftLeft|Backspace)$/.test(e.code)) {
      e.preventDefault()
      if (e.repeat || pressed.has(e.code) || !visible() || inputPaused || state !== 'Online') return
      pressed.add(e.code)
      void control({ op:'game', type:'key', key:e.code, down:true })
    } else if (e.key.length === 1) void control({ op: 'insert', text: e.key })
  }
  new IntersectionObserver(([entry]) => {
    if (intersecting !== entry.isIntersecting) {
      intersecting = entry.isIntersecting
      visibilityChange()
    }
  }).observe(stage)
  window.addEventListener('online', () => {
    if (direct?.peer && connected && !streaming && session.fps > 1 && visible()) void quality()
    resize()
    invalidate()
    if (!connected && !joining) schedule(0)
  })
  window.addEventListener('pageshow', e => { if (e.persisted) invalidate() })
  navigator.connection?.addEventListener('change', invalidate)
  window.addEventListener('offline', () => {
    if (canPoll() && nativePeer()) { invalidate(); return }
    if (direct?.peer) stopVideo()
    advance()
    clearTimeout(timer)
    status('Offline', tr('Waiting for network…', 'กำลังรอเครือข่าย…'))
  })
  document.addEventListener('visibilitychange', visibilityChange)
  if (!url || (requested !== 'auto' && !validHost(requested)) ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)) return status('Invalid tab')

  void poll()
})()
