'use strict'
const $ = id => document.getElementById(id)
const embedded = location.origin === 'https://wut-cloud.invalid'
const th = embedded ? location.search === '?lang=th' : navigator.language.startsWith('th')
const t = (en, thai) => th ? thai : en
if (th) {
  document.documentElement.lang = 'th'
  for (const element of document.querySelectorAll('[data-th]')) element.textContent = element.dataset.th
}
const sessions = new Set()
let active
let account
let sequence = 0
let connecting = false
function button(text, action) {
  const element = document.createElement('button')
  element.type = 'button'
  element.textContent = text
  element.onclick = action
  return element
}
function serverOrigin(value) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' ||
      url.search || url.hash || url.origin === location.origin) throw new Error('origin')
  return url.origin
}
function showServers(entries) {
  $('saved').replaceChildren()
  for (const url of entries) {
    const select = button(new URL(url).host, () => {
      $('host').value = url
      $('key').value = ''
      $('key').focus()
    })
    const forget = button('×', () => remember(entries.filter(item => item !== url)))
    forget.setAttribute('aria-label', t('Forget ', 'ลบ ') + url)
    $('saved').append(select, forget)
  }
}
let servers = []
function remember(entries) {
  servers = [...new Set(entries)]
  showServers(servers)
  try { localStorage.setItem('wut.hosts', JSON.stringify(servers)) } catch { /* Optional. */ }
}
if (embedded) {
  $('servers').hidden = false
  $('host').required = true
  $('host').oninput = () => { $('key').value = '' }
  try { remember(JSON.parse(localStorage.getItem('wut.hosts') || '[]').map(serverOrigin)) } catch { /* Start empty. */ }
}

async function post(origin, path, key, body = {}, keepalive = false) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), path === 'play' ? 40000 : 12000)
  try {
    const response = await fetch(origin + '/api/' + path, {
      method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify(body), signal: controller.signal, keepalive
    })
    if (!response.ok) throw new Error(String(response.status))
    if (response.status !== 204) return await response.json()
  } finally { clearTimeout(timer) }
}
function explain(error) {
  if (error.message === 'origin') return t('Enter an HTTPS origin without a path.', 'ใส่ที่อยู่ HTTPS โดยไม่ระบุเส้นทาง')
  if (error.message === '401') return t('Check the access key for this server.', 'กรุณาตรวจคีย์สำหรับเซิร์ฟเวอร์นี้')
  if (error.message === '503') return t('The host could not start this game.', 'เซิร์ฟเวอร์เริ่มเกมนี้ไม่ได้')
  if (error.message === 'rtc') return t('Update WebView or use a browser with WebRTC.', 'อัปเดต WebView หรือใช้เบราว์เซอร์ที่รองรับ WebRTC')
  return t('Could not connect. Check HTTPS, the server and the WebRTC route.', 'เชื่อมต่อไม่ได้ ตรวจ HTTPS เซิร์ฟเวอร์และเส้นทาง WebRTC')
}
function busy(value, message = '') {
  connecting = value
  $('status').textContent = message
  for (const control of document.querySelectorAll('section button, section input')) control.disabled = value
}
$('login').onsubmit = async event => {
  event.preventDefault()
  if (connecting) return
  busy(true, t('Checking server…', 'กำลังตรวจเซิร์ฟเวอร์…'))
  const key = $('key').value.trim()
  $('key').value = ''
  try {
    if (!window.RTCPeerConnection || !window.isSecureContext) throw new Error('rtc')
    const origin = embedded ? serverOrigin($('host').value.trim()) : location.origin
    if (!/^[\w-]{32,128}$/.test(key)) throw new Error('401')
    const { games } = await post(origin, 'config', key)
    const items = games.map(game => button(game.title, () => start(game)))
    $('games').replaceChildren(...items)
    account = { origin, key }
    if (embedded) remember([origin, ...servers])
    $('serverName').textContent = origin
    $('login').hidden = true
    $('catalog').hidden = false
    busy(false)
  } catch (error) { busy(false, explain(error)) }
}
$('change').onclick = () => {
  account = null
  $('withAudio').checked = false
  $('games').replaceChildren()
  $('login').hidden = false
  $('catalog').hidden = true
  busy(false)
}

function refresh(session) {
  if (active !== session) return
  $('stats').textContent = [
    session.size, session.fps + ' FPS', 'ACK ' + session.ack + ' ms',
    t('Dropped ', 'เฟรมตก ') + session.dropped, 'PSS ' + session.ram + ' MiB'
  ].join(' · ')
  $('sound').hidden = !session.audio
  $('sound').textContent = session.video.muted ? t('Sound on', 'เปิดเสียง') : t('Mute', 'ปิดเสียง')
}
async function sample(session) {
  const stats = await session.pc.getStats()
  for (const item of stats.values()) {
    if (item.type !== 'inbound-rtp' || item.kind !== 'video') continue
    session.size = item.frameWidth ? item.frameWidth + '×' + item.frameHeight : '—'
    session.dropped = item.framesDropped ?? '—'
    session.fps = item.framesPerSecond ?? '—'
  }
  refresh(session)
}
function show(next) {
  releaseInput()
  active = next
  $('lobby').hidden = Boolean(next)
  $('play').hidden = !next
  const tabs = $('tabs')
  tabs.hidden = !sessions.size
  tabs.replaceChildren()
  for (const session of sessions) {
    const select = button(session.title, () => show(session))
    select.setAttribute('aria-current', String(session === next))
    tabs.append(select)
    session.video.hidden = session !== next
    session.video.muted = session !== next || !session.sound
  }
  tabs.append(button(t('+ Game', '+ เปิดเกม'), () => show(null)))
  if (!next) return
  $('hint').hidden = $('pause').hidden = next.game !== 'orbit-catch'
  next.video.play().catch(() => { next.video.muted = true; refresh(next); next.video.play().catch(() => {}) })
  refresh(next)
  tabs.querySelector('[aria-current="true"]').scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
function stop(session, message = '') {
  if (session.ended) return
  session.ended = true
  clearInterval(session.interval)
  clearTimeout(session.timeout)
  sessions.delete(session)
  session.pc.close()
  session.video.srcObject = null
  session.video.remove()
  if (session.stopKey) post(session.origin, 'stop', session.stopKey, {}, true).catch(() => {})
  if (active === session || !active) show(null)
  else show(active)
  if (message) $('status').textContent = message
}
async function start(game) {
  if (connecting || !account) return
  busy(true, t('Starting game…', 'กำลังเริ่มเกม…'))
  const { origin, key } = account
  // Each session starts video-only unless explicitly requested for this launch.
  const audio = $('withAudio').checked
  $('withAudio').checked = false
  let session
  try {
    // Refresh ephemeral TURN credentials even if the catalog has been open for hours.
    const { rtc } = await post(origin, 'config', key)
    const pc = new RTCPeerConnection(rtc)
    const video = document.createElement('video')
    video.autoplay = video.playsInline = video.muted = true
    // WebKit can decode RTP without producing a frame for a video in a
    // hidden container. Mount the muted preview in the visible lobby first.
    const incoming = new MediaStream()
    $('status').before(video)
    const channel = pc.createDataChannel('controls')
    session = {
      origin, pc, video, channel, audio, sound: audio, game: game.id, title: ++sequence + ' · ' + game.title + ' · ' + new URL(origin).host,
      id: 0, pending: new Map(), size: '—', fps: '—', dropped: '—', ack: '—', ram: '—'
    }
    const failed = () => stop(session, t('Stream ended. Start again to reconnect.', 'สตรีมสิ้นสุดแล้ว เลือกเกมเพื่อเชื่อมต่อใหม่'))
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') failed() }
    channel.onclose = failed
    channel.onmessage = ({ data }) => {
      const msg = JSON.parse(data)
      if (msg.type === 'usage') session.ram = msg.pssMiB ?? '—'
      if (msg.type === 'ack' && session.pending.has(msg.id)) {
        session.ack = Math.round(performance.now() - session.pending.get(msg.id))
        session.pending.delete(msg.id)
      }
      refresh(session)
    }
    pc.ontrack = event => {
      if ('jitterBufferTarget' in event.receiver) event.receiver.jitterBufferTarget = 0
      incoming.addTrack(event.track)
      if (event.track.kind !== 'video') return
      video.srcObject = incoming
      // WebKit may decode RTP without displaying a stream attached while
      // the inbound track was still muted. Bind once the source is live.
      event.track.onunmute = () => {
        if (session.ended || video.videoWidth) return
        video.srcObject = new MediaStream(incoming.getTracks())
        video.play().catch(() => {})
      }
    }
    pc.addTransceiver('video', { direction: 'recvonly' })
    if (audio) pc.addTransceiver('audio', { direction: 'recvonly' })
    await pc.setLocalDescription(await pc.createOffer())
    if (pc.iceGatheringState !== 'complete') await new Promise(resolve => {
      pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') resolve() }
      setTimeout(resolve, 5500)
    })
    const result = await post(origin, 'play', key, { game: game.id, audio, sdp: pc.localDescription.sdp })
    session.stopKey = result.stopKey
    await pc.setRemoteDescription(result.answer)
    await new Promise((resolve, reject) => {
      session.timeout = setTimeout(() => reject(new Error('timeout')), 20000)
      const ready = () => {
        if (channel.readyState === 'open' && video.videoWidth) resolve()
      }
      channel.onopen = video.onloadeddata = video.onresize = ready
      video.play().catch(() => {})
      ready()
    })
    if (session.ended) throw new Error('closed')
    clearTimeout(session.timeout)
    session.interval = setInterval(() => sample(session).catch(() => {}), 1000)
    $('screen').append(video)
    bindPointer(video, session)
    sessions.add(session)
    busy(false)
    show(session)
  } catch (error) {
    if (session) stop(session)
    busy(false, explain(error))
  }
}

function send(session, command) {
  if (session?.channel.readyState !== 'open') return
  const id = ++session.id
  if (session.pending.size >= 64) session.pending.delete(session.pending.keys().next().value)
  session.pending.set(id, performance.now())
  session.channel.send(JSON.stringify({ id, ...command }))
}
let drag
function bindPointer(video, session) {
  const point = event => {
    const r = video.getBoundingClientRect()
    const clamp = v => Math.max(0, Math.min(1, v))
    return { x: clamp((event.clientX - r.left) / r.width), y: clamp((event.clientY - r.top) / r.height) }
  }
  video.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0 || session !== active) return
    event.preventDefault()
    video.setPointerCapture(event.pointerId)
    const pos = point(event)
    if (event.pointerType === 'touch' && session.game === 'orbit-catch') return send(session, { type: 'tap', ...pos })
    drag = { id: event.pointerId, pos }
    send(session, { type: 'down', ...pos })
  }
  video.onpointermove = event => {
    if (drag?.id !== event.pointerId || session !== active) return
    drag.pos = point(event)
    if (session.channel.bufferedAmount < 8192) send(session, { type: 'move', ...drag.pos })
  }
  video.onpointerup = video.onpointercancel = video.onlostpointercapture = event => {
    if (drag?.id === event.pointerId && session === active) {
      send(session, { type: 'up', ...drag.pos })
      drag = null
    }
  }
}
const held = new Set()
function releaseInput() {
  for (const key of held) send(active, { type: 'key', key, down: false })
  held.clear()
  if (drag) send(active, { type: 'up', ...drag.pos })
  drag = null
}
window.onkeydown = window.onkeyup = event => {
  if (!active || event.ctrlKey || event.metaKey || event.altKey ||
      !/^(?:Arrow(?:Left|Up|Right|Down)|Digit[0-9]|Key[A-Z]|Enter|Space|Escape|ShiftLeft|Backspace)$/.test(event.code)) return
  event.preventDefault()
  const down = event.type === 'keydown'
  if (down) held.add(event.code)
  else held.delete(event.code)
  send(active, { type: 'key', key: event.code, down })
}
window.onblur = releaseInput
$('pause').onclick = () => {
  for (const down of [true, false]) send(active, { type: 'key', key: 'KeyP', down })
}
$('sound').onclick = () => {
  const session = active
  session.sound = session.video.muted
  session.video.muted = !session.sound
  session.video.play().catch(() => { session.video.muted = true; refresh(session) })
  refresh(session)
}
$('stop').onclick = () => stop(active)
window.onpagehide = () => {
  for (const session of sessions) stop(session)
  $('change').click()
}
