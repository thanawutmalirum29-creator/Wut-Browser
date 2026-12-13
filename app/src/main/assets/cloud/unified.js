// One receiver per native tab or retained pane. Never put a capability in the URL,
// history, the host directory, or a message to the containing browser.
;(() => {
  'use strict'
  const $ = selector => document.querySelector(selector)
  const params = new URLSearchParams(location.hash.slice(1))
  document.documentElement.lang = (params.get('lang') || navigator.language).startsWith('th') ? 'th' : 'en'
  const id = params.get('id'), requested = params.get('host')
  const image = $('img'), video = $('video'), stage = $('main')
  const validHost = s => typeof s === 'string' && /^[\w-]{1,128}$/.test(s)
  const https = value => {
    try {
      const u = new URL(value)
      if (u.protocol === 'https:' && !u.username && !u.password && u.href.length <= 8192) return u.href
    } catch {}
    return ''
  }
  let url = https(params.get('url')), title = '', state = 'Offline'
  let host, alternate, endpoints = [], session, seq = 0, known, objectURL, latency
  let polling = false, connected = false, closed = false, timer, failures = 0, streaming, queue = Promise.resolve()
  let visible = true, applying = false, joining = false, lastPublished
  const storeKey = 'wut.network.tab.v1.' + id
  const storage = () => location.hostname === 'wut-cloud.invalid' ? localStorage : sessionStorage
  const desktop = location.protocol === 'wut:' && window.parent !== window ? window.parent.wutDesktop : null
  const persist = async () => {
    if (closed) return
    if (desktop) return desktop.saveSession(id, session).catch(() => false)
    try { storage().setItem(storeKey, JSON.stringify(session)) } catch {}
  }
  const info = () => ({ url, title, host: host?.name || 'Cloud', status: state })
  const emit = data => {
    if (https(data?.url)) url = https(data.url)
    if (typeof data?.title === 'string') title = data.title.replace(/[\p{C}]/gu, '').slice(0, 160)
    const detail = info()
    const stamp = JSON.stringify(detail)
    if (stamp !== lastPublished) {
      lastPublished = stamp
      window.dispatchEvent(new CustomEvent('wut-location', { detail }))
    }
    $('#signal').textContent = '☁ ' + detail.host + (state === 'Online' ? '' : ' · ' + state)
    const metrics = [detail.host + ' · ' + state]
    if (latency != null) metrics.push('Session RTT ' + latency + ' ms')
    if (host?.ping != null) metrics.push('Host ↔ gateway ' + host.ping + ' ms')
    if (host?.cores) metrics.push(host.cores + ' CPU cores')
    if (host?.gpu) metrics.push(host.gpu)
    if (host?.freeMiB != null) metrics.push(host.freeMiB + ' MiB free')
    if (host?.sessions != null) metrics.push(host.sessions + ' sessions')
    const height = video.hidden ? image.naturalHeight : video.videoHeight
    if (height) metrics.push((video.hidden ? 'Snapshot' : 'WebRTC') + ' · ' + height + 'p')
    $('output').textContent = metrics.join('\n')
  }
  function status(value, reason = '') {
    state = value
    $('section').hidden = state === 'Online'
    $('#status').textContent = value
    $('#reason').textContent = reason
    $('#retry').hidden = !['Offline', 'Unreachable'].includes(value)
    $('#alternative').hidden = !alternate || state !== 'Unreachable'
    emit()
  }
  async function request(path, body, safeRetry = true) {
    let error
    for (const origin of endpoints) {
      const at = performance.now()
      try {
        const response = await fetch(origin + path, {
          cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
          signal: AbortSignal.timeout(body?.op === 'open' ? 30000 : 12000),
          ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
        })
        if (!response.ok) throw Object.assign(new Error('Gateway unavailable'), { status: response.status })
        const result = await response.json()
        if (closed && body?.op !== 'close') throw new Error('Closed')
        if (body) latency = Math.round(performance.now() - at)
        endpoints = [origin, ...endpoints.filter(other => other !== origin)]
        return result
      } catch (e) {
        error = e
        if (!safeRetry || closed || (e.status < 500 && e.status !== 404)) break
      }
    }
    throw error || new Error('No gateway')
  }
  const rpc = (op, args = {}, retry = true) => request('/v1/session',
    { ...args, op, host: session.host, token: session.token, id }, retry)
  function schedule(delay) {
    clearTimeout(timer)
    if (!closed) timer = setTimeout(poll, delay)
  }
  function stopVideo() {
    const pc = streaming
    streaming = null
    pc?.close()
    video.srcObject = null
    video.hidden = true
    image.hidden = !objectURL
  }
  async function unavailable(error) {
    if (closed) return
    failures++
    const gone = error?.status === 410
    status(gone || failures >= 3 ? 'Unreachable' : 'Recovering',
      gone ? 'Session ended. A new tab cannot transfer live game state.' : 'Waiting for the same host…')
    if (state === 'Unreachable') {
      try {
        const result = await request('/v1/hosts')
        alternate = result.hosts.find(h => validHost(h.id) && h.id !== session?.host && h.sessions < h.capacity)
        $('#alternative').hidden = !alternate || state !== 'Unreachable'
      } catch {}
    }
    if (!gone) schedule(Math.min(30000, 1000 * 2 ** Math.min(5, failures - 1)))
  }
  async function poll() {
    if (closed || joining) return
    if (!connected) return join()
    if (polling) return
    polling = true
    const at = performance.now()
    try {
      const result = await rpc('frame', known ? { known } : {})
      if (result.data) {
        const bytes = Uint8Array.from(atob(result.data), c => c.charCodeAt(0))
        const next = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }))
        const previous = objectURL
        objectURL = image.src = next
        if (previous) URL.revokeObjectURL(previous)
        image.hidden = !video.hidden
        known = result.hash
      }
      if (Number.isSafeInteger(result.seq)) seq = Math.max(seq, result.seq)
      failures = 0
      if (state !== 'Online') status('Online')
      emit(result)
      schedule(document.hidden || !visible || !video.hidden ? 10000 : Math.max(0, 1000 - (performance.now() - at)))
    } catch (e) { await unavailable(e) }
    finally { polling = false }
  }
  async function join() {
    if (closed || joining) return
    joining = true
    try {
      if (!endpoints.length) {
        const config = await (await fetch('network.json', { credentials: 'omit', redirect: 'error' })).json()
        endpoints = [config.gateway, config.backup].filter(value => {
          if (!value) return false
          const u = new URL(value)
          return value === u.origin && (u.protocol === 'https:' ||
            (u.protocol === 'http:' && u.hostname === '127.0.0.1'))
        })
        if (!endpoints.length && /^https?:$/.test(location.protocol) && location.hostname !== 'wut-cloud.invalid') {
          endpoints = [location.origin]
        }
      }
      if (!session) {
        if (desktop) session = await desktop.readSession(id)
        else try { session = JSON.parse(storage().getItem(storeKey)) } catch {}
      }
      if (session && (session.requested !== requested || !validHost(session.host) ||
          !/^[0-9a-f]{64}$/.test(session.token))) return status('Invalid session')
      let target
      for (const origin of [...endpoints]) {
        endpoints = [origin, ...endpoints.filter(other => other !== origin)]
        try {
          const directory = await request('/v1/hosts?auto=1', null, false)
          target = session?.host || (requested === 'auto' ? directory.recommended : requested)
          host = directory.hosts.find(h => h.id === target && validHost(h.id))
          if (host) break
        } catch {}
      }
      if (!host) throw new Error('Host not online')
      if (!session) {
        const token = Array.from(crypto.getRandomValues(new Uint8Array(32)),
          byte => byte.toString(16).padStart(2, '0')).join('')
        session = { token, host: target, requested, opened: false, height: 360, fps: 1 }
        await persist()
      }
      if (closed) return
      $('#height').value = String(session.height)
      $('#rate').value = String(session.fps)
      if (!session.opened) {
        const result = await rpc('open', { url, height: session.height, fps: 1 })
        session.opened = true
        persist()
        emit(result)
      }
      connected = true
      schedule(0)
      if (session.fps > 1) void quality()
    } catch (e) { await unavailable(e) }
    finally { joining = false }
  }
  function ordered(fn) {
    const next = queue.then(async () => {
      if (closed || !connected || state !== 'Online') return false
      return fn()
    })
    queue = next.catch(() => false)
    return queue
  }
  const control = command => ordered(async () => {
    const next = seq + 1
    const response = await rpc('control', { seq: next, commands: [command] })
    seq = Math.max(seq, next)
    const answer = response.results?.[0]
    if (answer?.focus && command.op === 'game' && ['tap','up'].includes(command.type)) keyboard(answer.focus)
    return command.op === 'copy' ? answer?.text : answer?.ok === true
  })
  const keyboard = (kind = 'text') => window.WutKeyboard.open({ kind, send: control, live: () => !closed })
  const action = (op, args) => ordered(async () => {
    const result = await rpc(op, args, false)
    emit(result)
    schedule(0)
    return true
  })
  function close() {
    if (closed) return
    closed = true
    clearTimeout(timer)
    stopVideo()
    if (objectURL) URL.revokeObjectURL(objectURL)
    if (desktop) void desktop.saveSession(id, null).catch(() => {})
    else try { storage().removeItem(storeKey) } catch {}
    if (session) {
      // The pane may be removed synchronously by the parent.
      const body = JSON.stringify({ op: 'close', host: session.host, id, token: session.token })
      for (const origin of endpoints) fetch(origin + '/v1/session', {
        method: 'POST', keepalive: true, credentials: 'omit', redirect: 'error',
        headers: { 'Content-Type': 'application/json' }, body
      }).catch(() => {})
    }
  }
  window.wutTab = { info, close, keyboard, reload: () => action('reload'), back: () => action('back'),
    forward: () => action('forward'), navigate: value => https(value) && action('navigate', { url: https(value) }) }

  async function quality() {
    if (closed || applying || !connected) return
    applying = true
    const height = Number($('#height').value), fps = Number($('#rate').value)
    $('#notice').textContent = ''
    stopVideo()
    try {
      await rpc('quality', { height, fps })
      if (fps !== 1) {
        if (!host.rtc) throw new Error("Relay unavailable")
        const pc = streaming = new RTCPeerConnection({ iceServers: [] })
        pc.addTransceiver('video', { direction: 'recvonly' })
        pc.ontrack = ({ track }) => {
          if (streaming !== pc) return
          video.srcObject = new MediaStream([track])
          video.onplaying = () => {
            if (streaming === pc) { video.hidden = false; image.hidden = true }
          }
          video.play().catch(() => {})
        }
        await pc.setLocalDescription(await pc.createOffer())
        if (pc.iceGatheringState !== 'complete') await new Promise(resolve => {
          pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') resolve() }
          setTimeout(resolve, 3000)
        })
        const { answer } = await rpc('rtc', { offer: pc.localDescription.toJSON() }, false)
        if (answer?.type !== 'answer') throw new Error('No video')
        await pc.setRemoteDescription(answer)
        const fallback = () => {
          if (streaming !== pc) return
          stopVideo()
          $('#rate').value = '1'
          $('#notice').textContent = 'WebRTC disconnected · Snapshot 1 FPS'
          session.fps = 1
          persist()
          rpc('quality', { height, fps: 1 }).catch(() => {})
          schedule(0)
        }
        pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') fallback() }
        setTimeout(() => { if (video.hidden) fallback() }, 12000)
      }
      Object.assign(session, { height, fps })
    } catch {
      stopVideo()
      $('#notice').textContent = 'Streaming unavailable · Snapshot 1 FPS'
      $('#rate').value = '1'
      session.fps = 1
      await rpc('quality', { height: session.height, fps: 1 }).catch(() => {})
      $('#height').value = String(session.height)
    } finally {
      applying = false
      persist()
      schedule(0)
    }
  }
  $('#height').onchange = $('#rate').onchange = quality
  $('#retry').onclick = () => { failures = 0; schedule(0) }
  $('#alternative').onclick = () => {
    if (alternate) window.dispatchEvent(new CustomEvent('wut-alternative', { detail: { host: alternate.id, url } }))
  }
  $('#signal').onclick = async () => {
    $('#details').hidden = !$('#details').hidden
    $('#signal').setAttribute('aria-expanded', String(!$('#details').hidden))
    if (!$('#details').hidden && host) {
      try {
        const result = await request('/v1/hosts?id=' + host.id)
        host = result.hosts.find(h => h.id === host.id) || host
        emit()
      } catch {}
    }
  }
  $('#keys').onclick = () => keyboard()
  for (const media of [image, video]) {
    let active, lastMove = 0
    const point = (event, type) => {
      const rect = media.getBoundingClientRect()
      const ratio = (media.naturalWidth || media.videoWidth) / (media.naturalHeight || media.videoHeight)
      const w = Math.min(rect.width, rect.height * ratio), h = w / ratio
      if (!w || !h) return
      const x = (event.clientX - rect.x - (rect.width - w) / 2) / w
      const y = (event.clientY - rect.y - (rect.height - h) / 2) / h
      if (type === 'down' && (x < 0 || x > 1 || y < 0 || y > 1)) return
      const clamp = v => Math.max(0, Math.min(1, v))
      void control({ op: 'game', type, x: clamp(x), y: clamp(y) })
      return true
    }
    media.onpointerdown = e => {
      if (active != null || !point(e, 'down')) return
      stage.focus()
      active = e.pointerId
      media.setPointerCapture(active)
    }
    media.onpointermove = e => {
      if (e.pointerId !== active || performance.now() - lastMove < 40) return
      lastMove = performance.now()
      point(e, 'move')
    }
    media.onpointerup = media.onpointercancel = e => {
      if (e.pointerId === active) { point(e, 'up'); active = null }
    }
  }
  stage.onkeydown = stage.onkeyup = e => {
    if (e.target !== stage || e.ctrlKey || e.metaKey || e.altKey) return
    if (/^(Arrow(Left|Right|Up|Down)|Key[A-Z]|Digit[0-9]|Space|Enter|Escape|ShiftLeft|Backspace)$/.test(e.code)) {
      e.preventDefault()
      if (!e.repeat) void control({ op: 'game', type: 'key', key: e.code, down: e.type === 'keydown' })
    } else if (e.key.length === 1 && e.type === 'keydown') void control({ op: 'insert', text: e.key })
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    if (visible && connected) schedule(0)
  }).observe(stage)
  window.addEventListener('online', () => schedule(0))
  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(0) })
  if (!url || !validHost(requested) || !/^[a-f0-9-]{36}$/.test(id)) return status('Invalid tab')

  void join()
})()
