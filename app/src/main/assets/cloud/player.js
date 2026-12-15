'use strict'
// The bundled player also runs on WebViews prior to Chromium 86.
if (!Element.prototype.replaceChildren) {
  Object.defineProperty(Element.prototype, 'replaceChildren', {
    configurable: true, writable: true, value(...items) { this.textContent = ''; this.append(...items) }
  })
}
const $ = id => document.getElementById(id)
const embedded = location.origin === 'https://wut-cloud.invalid'
const th = embedded ? location.search === '?lang=th' : navigator.language.startsWith('th')
const t = (en, thai) => th ? thai : en
if (th) {
  document.documentElement.lang = 'th'
  for (const element of document.querySelectorAll('[data-th]')) element.textContent = element.dataset.th
}
const sessions = new Set()
const order = []
const held = new Map()
let expanded = false
let preset = 'auto'
let pendingSession
let disposed = false
let active, pinned
let mediaBudget = 0
const mediaKey = 'wut.cloud.media.kbps'
try {
  const saved = Number(localStorage.getItem(mediaKey))
  if (Number.isSafeInteger(saved) && saved>=0 && saved<=1000000) mediaBudget = saved
} catch {}
const primaryScreen = () => pinned || active
const mediaLimit = s => mediaShare(s,sessions,primaryScreen(),mediaBudget)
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
  if (!/^https:\/\/[^\s\p{Cc}\p{Cf}@\\/?#%]+\/?$/iu.test(value)) throw new Error('origin')
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' ||
      url.search || url.hash || ['wut-cloud.invalid', 'metadata.google.internal', '100.100.100.200',
        '168.63.129.16', '[fd00:ec2::254]'].includes(url.hostname.replace(/\.$/, '')) ||
      url.hostname.startsWith('169.254.') || url.port === '0') throw new Error('origin')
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
function selectServer(remote) {
  $('servers').hidden = !remote
  $('host').required = remote
  $('host').disabled = !remote
  $('key').value = ''
  $('remote').setAttribute('aria-expanded', String(remote))
  $('remote').textContent = remote ? t('Use this server', 'ใช้เซิร์ฟเวอร์นี้') : t('Use another server', 'ใช้เซิร์ฟเวอร์อื่น')
}
$('remote').hidden = embedded
$('remote').onclick = () => selectServer($('servers').hidden)
$('usePin').onchange = () => {
  const pin = $('usePin').checked || $('useDevice').checked
  const field = $('key')
  field.value = ''
  field.inputMode = pin ? 'numeric' : 'text'
  field.maxLength = pin ? 6 : 128
  field.pattern = pin ? '[0-9]{6}' : '.{32,128}'
  if (!navigator.maxTouchPoints) field.focus()
}
bindDevice()
selectServer(embedded)
{
  $('host').oninput = () => { $('key').value = ''; $('fingerprint').textContent = '' }
  try {
    servers = JSON.parse(localStorage.getItem('wut.hosts') || '[]').map(serverOrigin)
    showServers(servers)
    if (embedded && servers.length) $('host').value = servers[0]
  } catch { servers = [] }
}

async function post(origin, path, key, body = {}, keepalive = false) {
  if (key && deviceGrants.has(key)) key = await resolveGrant(origin, key)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ['play','snapshot'].includes(path) ? 40000 : path === 'manage' ? 60000 : path === 'health' ? 5000 : 12000)
  try {
    const response = await fetch(origin + '/api/' + path, {
      method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
      body: JSON.stringify(body), signal: controller.signal, keepalive
    })
    if (!response.ok) {
      const failure = new Error(String(response.status))
      if (path === 'manage') failure.reason = (await response.json().catch(() => null))?.error
      throw failure
    }
    if (response.status !== 204) return path === 'frame' ? response : await response.json()
  } finally { clearTimeout(timer) }
}
function explain(error) {
  if (error.message === 'origin') return t('Enter an HTTPS origin without a path.', 'ใส่ที่อยู่ HTTPS โดยไม่ระบุเส้นทาง')
  if (error.message === '401') return t('Check the key or PIN, or pair again.', 'ตรวจคีย์หรือ PIN หรือจับคู่อีกครั้ง')
  if (error.message === '403') return t('Pairing or access from this player is disabled.', 'เซิร์ฟเวอร์ไม่อนุญาตการจับคู่หรือการเข้าถึงจากตัวเล่นนี้')
  if (error.message === '409') return t('No free session. Check host capacity.', 'ช่องเล่นเต็ม กรุณาตรวจทรัพยากรเครื่อง')
  if (error.message === '429') return t('Too many PIN attempts. Try later or use the server key.', 'ลอง PIN บ่อยเกินไป กรุณารอหรือใช้คีย์เซิร์ฟเวอร์')
  if (error.message === '422') return t('The game site denied access (HTTP 403).', 'เว็บไซต์เกมปฏิเสธการเข้าถึง (HTTP 403)')
  if (error.message === '503') return t('The host could not start this game.', 'เซิร์ฟเวอร์เริ่มเกมนี้ไม่ได้')
  if (error.message === 'rtc') return t('Update WebView or use a browser with WebRTC.', 'อัปเดต WebView หรือใช้เบราว์เซอร์ที่รองรับ WebRTC')
  return t('Could not connect. Check HTTPS, the server and the WebRTC route.', 'เชื่อมต่อไม่ได้ ตรวจ HTTPS เซิร์ฟเวอร์และเส้นทาง WebRTC')
}
function busy(value, message = '') {
  connecting = value
  $('status').textContent = message
  for (const control of document.querySelectorAll('#welcome button, #welcome input, #tabs button')) control.disabled = value
  $('manager').inert = value
  if (!value) $('host').disabled = $('servers').hidden
}
$('login').onsubmit = async event => {
  event.preventDefault()
  if (connecting) return
  busy(true, t('Checking server…', 'กำลังตรวจเซิร์ฟเวอร์…'))
  let key = $('key').value.trim()
  $('key').value = ''
  try {
    if (!window.isSecureContext) throw new Error('rtc')
    const origin = !$('servers').hidden ? serverOrigin($('host').value.trim()) : location.origin
    if ($('useDevice').checked) {
      key = await deviceLogin(origin, key)
    } else if ($('usePin').checked) {
      if (!/^[0-9]{6}$/.test(key)) throw new Error('401')
      key = (await post(origin, 'pair', null, { pin: key })).token
    }
    if (!/^[\w-]{32,128}$/.test(key)) throw new Error('401')
    const data = await post(origin, 'config', key)
    if (disposed) return
    if (origin !== location.origin) remember([origin, ...servers])
    const saved = manager.profile(origin)
    if (saved) saved.key = key
    showCatalog({ origin, key }, data)
  } catch (error) { busy(false, explain(error)) }
}
const manager = createManager()
function showCatalog(next, data) {
  if (!data) {
    account = next
    refreshCatalog(true)
    return
  }
  if (data.serverId && data.serverId !== next.origin) throw new Error('identity')
  const update = playerUpdate(data)
  if (next === account && next.revision > update?.revision) {
    if (connecting) busy(false)
    $('revision').textContent = t('Older server data ignored.', 'ข้ามข้อมูลเซิร์ฟเวอร์รุ่นเก่า')
    return
  }
  $('snapshotOptions').hidden = !data.protocol?.snapshot
  for (const option of $('transport').options) {
    option.disabled = ['snapshot','economy'].includes(option.value) && !data.protocol?.snapshot
  }
  if ($('transport').selectedOptions[0]?.disabled) $('transport').value = 'auto'
  const hosts = Array.isArray(data.hosts) ? data.hosts : []
  $('agents').hidden = !hosts.length
  const names = [['', t('All machines','ทุกเครื่อง')], ...hosts.map(h => [h.id, h.name + ' · ' + h.state])]
  choices($('agent'), names)
  function filterCatalog() {
    const id = $('agent').value
    const query = hosts.length ? $('findAgent').value.toLowerCase().trim() : ''
    const host = hosts.find(h => h.id === id)
    const describe = h => h ? [h.name,h.provider,h.region,h.platform,h.arch,h.cores && h.cores + ' CPU',h.gpu,
      h.totalMiB && h.totalMiB + ' MiB',h.storageMiB && h.storageMiB + ' MiB ' + t('disk free','พื้นที่ว่าง'),
      h.rate != null && h.rate + ' ' + h.currency + t('/h','/ชม.'),h.release,...h.runtimes,h.state].filter(Boolean).join(' · ') : ''
    $('agentInfo').textContent = describe(host)
    const items = data.games.filter(game => (!id || game.agent === id) &&
      (game.title + ' ' + describe(hosts.find(h => h.id === game.agent))).toLowerCase().includes(query))
    $('games').replaceChildren(...items.map(game => button(game.title, () => start(game))))
  }
  $('agent').onchange = $('findAgent').oninput = filterCatalog
  filterCatalog()
  account = next
  account.revision = update?.revision
  $('revision').textContent = update ? [
    t('Server data ', 'ข้อมูลเซิร์ฟเวอร์ ') + 'r' + update.revision,
    update.stale ? t('Using previous data', 'ใช้ข้อมูลชุดเดิม') : '', update.notice
  ].filter(Boolean).join(' · ') : ''
  manager.updateDirectory(update, data.providerCatalog)
  $('serverName').textContent = account.origin
  $('login').hidden = true
  $('catalog').hidden = false
  busy(false)
}
async function refreshCatalog(manual) {
  const current = account
  if (!current || connecting || disposed) return
  if (manual) busy(true, t('Checking updates…', 'กำลังตรวจอัปเดต…'))
  try {
    const next = await post(current.origin, 'config', current.key)
    if (current !== account || disposed || (!manual && connecting)) return
    if (manual || next.hosts?.length || !$('agents').hidden || next.update?.revision > current.revision || next.update?.stale) showCatalog(current, next)
    if (manual) busy(false, t('Checked just now', 'ตรวจสอบแล้ว'))
  } catch (error) {
    if (current === account && manual) busy(false, explain(error))
  }
}
$('updates').onclick = () => refreshCatalog(true)
setInterval(() => {
  if (!document.hidden && !$('catalog').hidden && !$('welcome').hidden && !$('lobby').hidden) refreshCatalog(false)
}, 60000)
$('change').onclick = () => {
  account = null
  $('games').replaceChildren()
  $('login').hidden = false
  $('catalog').hidden = true
  busy(false)
}

function quality(s) {
  if (s.snapshot) return s.frames?.visibility()
  if (s.reconnecting || s.channel?.readyState !== 'open' || !s.sessionId) return
  const target = targetQuality(s, primaryScreen()===s, document.hidden || !active || s.tile.hidden,mediaLimit(s))
  const encoded = JSON.stringify(target)
  if (encoded === s.requested || s.channel.bufferedAmount > 8192) return
  s.channel.send(encoded)
  s.requested = encoded
}

function refresh(s) {
  const elapsed = Math.floor((performance.now() - s.started) / 1000)
  const text = [
    s.reconnecting ? t('Reconnecting…', 'กำลังเชื่อมต่อใหม่…') : s.snapshot ? 'Snapshot' : s.pc.connectionState,
    s.size, s.fps + ' FPS', s.kbps + ' kbps', 'ACK ' + s.ack + ' ms', 'RTT ' + s.rtt + ' ms',
    t('Lost ', 'สูญหาย ') + s.loss + '%', t('Dropped ', 'เฟรมตก ') + s.dropped,
    ...(s.stream ? ['Render ' + s.stream.renderHeight + 'p', 'Game ' + (s.stream.gameFps ?? '—') + ' FPS', 'Capture ' + (s.stream.captureFps ?? '—') + ' FPS',
      (s.stream.encoder ?? 'Encoder') + ' ' + (s.stream.encodeMs ?? '—') + ' ms'] : []),
    'CPU ' + s.cpu + '%', 'PSS ' + s.ram + ' MiB', Math.floor(elapsed / 60) + ':' + String(elapsed % 60).padStart(2, '0')
  ].join(' · ')
  s.badge.textContent = $('details').checked ? s.title + ' · ' + text :
    s.reconnecting ? t('Reconnecting…', 'กำลังเชื่อมต่อใหม่…') : sessions.size > 1 && !expanded ? String(s.number) : ''
  if (active !== s) return
  $('stats').textContent = text + ' · ' + s.title
  const info = s.applied
  const usage = [...sessions].reduce((sum,game)=>sum+(game.mediaBytes||0),0)
  const measured = [t('Image data','ข้อมูลภาพ')+' '+((s.mediaBytes||0)/1e6).toFixed(3)+' MB',
    t('All open games','เกมที่เปิดทั้งหมด')+' '+(usage/1e6).toFixed(3)+' MB']
  if (s.captureMs!=null) measured.push('Capture '+s.captureMs+' ms')
  if (s.decodeMs!=null) measured.push(t('Decode + draw ','ถอดรหัสและวาด ')+s.decodeMs+' ms')
  if (s.unchanged!=null) measured.push(t('Unchanged ','ภาพเดิม ')+s.unchanged)
  if (mediaBudget && [...sessions].some(item=>!item.snapshot && !item.videoV2)) {
    measured.push(t('Legacy video cannot enforce this budget.','วิดีโอจากเครื่องรุ่นเดิมจำกัดงบไม่ได้'))
  }
  $('measured').textContent = measured.join(' · ')
  $('applied').textContent = s.snapshot ? '' : info?.paused ?
    t('Stream paused','หยุดส่งภาพ') : !s.sessionId || info?.unsupported ? t('The host cannot change quality.', 'โฮสต์ปรับคุณภาพไม่ได้') :
    info ? t('Encoder limit ', 'เพดานการเข้ารหัส ') + info.height + 'p · ' + info.fps + ' FPS · ' + Math.round(info.bitrate / 1000) + ' kbps' : ''
}

async function sample(s) {
  if (s.ended || s.reconnecting || s.sampling) return
  s.sampling = true
  try {
    const pc = s.pc
    const stats = await pc.getStats()
    if (pc !== s.pc || s.ended) return
    for (const item of stats.values()) {
      if (item.type === 'candidate-pair' && item.nominated && Number.isFinite(item.currentRoundTripTime)) {
        s.rtt = Math.round(item.currentRoundTripTime * 1000)
      }
      if (item.type === 'inbound-rtp' && (item.kind || item.mediaType) === 'video') observeStream(s, item)
    }
    quality(s)
    refresh(s)
    warn()
  } finally { s.sampling = false }
}
function warn() {
  const overloaded = order.some(s => !s.tile.hidden && !s.preferences.freeze &&
    (s.pressure >= 2 || s.stalled >= 3 || s.cpu >= 90))
  const small = order.some(s => !s.tile.hidden && (s.tile.clientWidth < 128 || s.tile.clientHeight < 72))
  $('notice').textContent = active?.controlBlocked ?
    t('Input paused. Reopen this game to regain control.', 'พักการควบคุม เปิดเกมใหม่เพื่อควบคุมอีกครั้ง') :
    overloaded ?
    t('Frames are dropping or stalled. Lower quality or show fewer streams.', 'เฟรมตกหรือภาพหยุด ลองลดคุณภาพหรือจำนวนจอ') :
    small ? t('Limited space. Expand a game to control it.', 'พื้นที่จำกัด ขยายเกมเพื่อควบคุม') : ''
}
function arrange() {
  if (!active) return
  const screen = $('screen')
  const tiles = expanded ? [active] : order
  const boxes = tileLayout(tiles.map(s => s.weight), preset, $('columns').valueAsNumber,
    screen.clientWidth > screen.clientHeight)
  for (const s of order) s.tile.hidden = expanded && s !== active
  tiles.forEach((s, i) => {
    for (const [name, value] of Object.entries(boxes[i])) s.tile.style[name] = value * 100 + '%'
  })
  for (const s of sessions) {
    quality(s)
    refresh(s)
  }
  warn()
}
if (window.ResizeObserver) new ResizeObserver(arrange).observe($('screen'))
else window.addEventListener('resize', arrange)

function select(s) {
  if (s !== active) {
    if (active) active.focus++
    WutKeyboard.hide()
    releaseKeys()
  }
  $('keyboard').hidden = !s.control
  active = s
  $('hint').hidden = $('pause').hidden = s.game !== 'orbit-catch'
  $('swap').disabled = $('resize').disabled = sessions.size < 2
  $('selected').textContent = s.title
  $('mode').value = s.preferences.mode
  for (const [id, items, max, unit] of [['height', heights, s.maxHeight, 'p'], ['fps', rates, s.maxFps, ' FPS']]) {
    const field = $(id)
    field.replaceChildren(new Option(t('By mode', 'ตามโหมด'), '0'),
      ...items.filter(n => n <= max).map(n => new Option(n + unit, String(n))))
    if (s.videoV2 && s.preferences[id] && !items.includes(s.preferences[id])) {
      field.add(new Option(s.preferences[id]+unit,String(s.preferences[id])))
    }
    field.value = String(s.preferences[id])
  }
  for (const id of ['mode', 'height', 'fps']) $(id).disabled = s.snapshot || !s.sessionId
  showStreamSettings(s)
  for (const game of sessions) {
    game.tab.setAttribute('aria-current', String(game === s))
    game.tile.classList.toggle('current', game === s)
    refresh(game)
    quality(game)
  }
  s.tab.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

function show(next) {
  WutKeyboard.hide()
  if (active) active.focus++
  releaseInput()
  toggleSettings(false)
  document.body.classList.toggle('playing', Boolean(next))
  $('lobby').hidden = Boolean(next)
  $('play').hidden = !next
  const tabs = $('tabs')
  tabs.hidden = !sessions.size
  tabs.replaceChildren()
  for (const s of order) {
    s.tab = button(s.title, () => show(s))
    tabs.append(s.tab)
  }
  tabs.append(button(t('+ Game', '+ เปิดเกม'), () => show(null)))
  if (!next) {
    active = null
    for (const s of sessions) {
      s.tab.setAttribute('aria-current', 'false')
      quality(s)
    }
    return
  }
  select(next)
  arrange()
}

function zoom(value) {
  releaseInput()
  expanded = value
  document.title = value ? 'Wut Cloud Play · Fullscreen' : 'Wut · Cloud Play'
  document.body.classList.toggle('expanded', value)
  $('expand').textContent = value ? t('Restore', 'คืนจอ') : t('Expand', 'ขยาย')
  $('layout').value = value ? '1' : preset
  if (!value && document.fullscreenElement) document.exitFullscreen().catch(() => {})
  arrange()
}
$('expand').onclick = () => {
  zoom(!expanded)
  if (expanded && !embedded && document.fullscreenEnabled) document.documentElement.requestFullscreen().catch(() => {})
}
document.onfullscreenchange = () => { if (!document.fullscreenElement && expanded) zoom(false) }
$('layout').onchange = () => {
  const value = $('layout').value
  if (value === '1') return zoom(true)
  preset = value
  $('columnBox').hidden = value !== 'custom'
  if (value !== 'custom') for (const s of sessions) s.weight = 1
  zoom(false)
}
$('columns').oninput = arrange
$('resize').onclick = () => {
  active.weight = active.weight === 1 ? 1.5 : active.weight === 1.5 ? 2 : 1
  arrange()
}
$('swap').onclick = () => {
  const i = order.indexOf(active)
  const j = (i + 1) % order.length
  ;[order[i], order[j]] = [order[j], order[i]]
  show(active)
}
function toggleSettings(open) {
  $('settings').hidden = !open
  $('options').setAttribute('aria-expanded', String(open))
}
$('options').onclick = () => toggleSettings($('settings').hidden)
$('done').onclick = () => toggleSettings(false)
$('keyboard').onclick = () => openKeyboard(active)
window.wutBack = () => {
  if (WutKeyboard.hide()) return true
  if (connecting) return true
  if (!active && !$('manager').hidden) manager.close()
  else if (!$('settings').hidden) toggleSettings(false)
  else if (expanded) zoom(false)
  else if (!active && sessions.size) show(order[0])
  else return false
  return true
}
for (const id of ['mode', 'height', 'fps']) $(id).onchange = () => {
  if (id === 'mode') {
    active.preferences.mode = $('mode').value
    active.preferences.height = active.preferences.fps = 0
    $('height').value = $('fps').value = '0'
  } else active.preferences[id] = Number($(id).value)
  showStreamSettings(active)
  quality(active)
}
function showStreamSettings(s) {
  const prefs = s.preferences
  $('customVideo').hidden = !s.videoV2
  $('snapshotCadence').hidden = !s.snapshot
  $('liveCapture').hidden = !s.snapshotV2
  $('holdImage').parentElement.hidden = $('thisBudget').hidden = !s.snapshot && !s.videoV2
  $('holdImage').checked = !!prefs.freeze
  $('pinImage').checked = pinned===s
  $('mediaBudget').value = mediaBudget
  $('gameBudget').value = prefs.limit || 0
  if (s.snapshot) {
    $('delivery').value = prefs.delivery
    $('cadence').min = s.snapshotV2 ? .1 : 1
    $('captureFps').max = s.snapshotV2 ? 10 : 1
    $('cadence').value = prefs.seconds
    $('captureFps').value = 1/prefs.seconds
    $('onInput').checked = prefs.interaction
    $('captureHeight').max = s.maxHeight
    $('captureHeight').value = prefs.height
    $('captureQuality').value = prefs.quality
  } else if (s.videoV2) {
    $('liveHeight').max = s.maxHeight
    $('liveHeight').value = prefs.height || ''
    $('liveFps').max = s.maxFps
    $('liveFps').value = prefs.fps || ''
  }
}
$('latestFrame').onclick = () => active?.frames?.dirty(true)
for (const name of ['liveHeight','liveFps','pinImage','holdImage','gameBudget','mediaBudget',
    'delivery','cadence','onInput','captureFps','captureHeight','captureQuality']) {
  $(name).onchange = event => {
    if (!active) return
    const field = event.target, prefs = active.preferences
    if (field.type==='number' && (!field.checkValidity() || !Number.isFinite(field.valueAsNumber))) {
      field.reportValidity()
      return showStreamSettings(active)
    }
    if (name==='pinImage') pinned = field.checked ? active : undefined
    else if (name==='holdImage') prefs.freeze = field.checked
    else if (name==='onInput') prefs.interaction = field.checked
    else if (name==='gameBudget') prefs.limit = field.valueAsNumber
    else if (name==='mediaBudget') {
      mediaBudget = field.valueAsNumber
      try { localStorage.setItem(mediaKey,String(mediaBudget)) } catch {}
    } else if (name==='delivery') prefs.delivery = field.value
    else if (name==='cadence' || name==='captureFps') {
      prefs.seconds = Math.min(86400,name==='cadence' ? field.valueAsNumber : 1/field.valueAsNumber)
      prefs.delivery = 'interval'
    } else if (name==='captureQuality') prefs.quality = field.valueAsNumber
    else if (name==='liveFps') prefs.fps = field.valueAsNumber
    else prefs.height = field.valueAsNumber
    if (active.snapshot) active.frames.configure()
    select(active)
  }
}
$('details').onchange = () => sessions.forEach(refresh)
function stop(s, message = '') {
  if (!s || s.ended) return
  s.ended = true
  if (WutKeyboard.target?.session === s) WutKeyboard.hide()
  s.frames?.close()
  s.control?.close()
  clearInterval(s.interval)
  clearInterval(s.inputKeep)
  clearTimeout(s.disconnect)
  s.cancel?.()
  s.pc?.close()
  s.video.srcObject = null
  s.video.remove()
  s.tile.remove()
  if (s.stopKey) post(s.origin, 'stop', s.stopKey, {}, true).catch(() => {})
  if (s===pinned) pinned = undefined
  if (sessions.delete(s)) {
    order.splice(order.indexOf(s), 1)
    if (active === s && expanded) zoom(false)
    if (!disposed) show(active === s ? order[0] : active)
  }
  if (message) $(active ? 'notice' : 'status').textContent = message
}

async function start(game, chosen = account, lease, request) {
  if (connecting || !chosen || disposed) return
  busy(true, t('Starting game…', 'กำลังเริ่มเกม…'))
  const { origin, key } = chosen
  const number = ++sequence
  const video = document.createElement('video')
  video.autoplay = video.playsInline = video.muted = true
  const s = pendingSession = {
    origin, lease, game: game.id, number, video, weight: 1,
    title: number + ' · ' + game.title + ' · ' + new URL(origin).host,
    tile: document.createElement('div'), badge: document.createElement('output'),
    focus: 0, id: 0, pending: new Map(), size: '—', fps: '—', dropped: '—', ack: '—', ram: '—',
    cpu: '—', kbps: '—', rtt: '—', loss: '—', pressure: 0, bandwidth: 1, healthy: 0, stalled: 0,
    preferences: { mode: 'auto', height: 0, fps: 0 }
  }
  try {
    const config = await post(origin, 'config', key)
    if (s.ended) return
    if (config.serverId && config.serverId !== origin) throw new Error('identity')
    s.preferences = { mode: playerUpdate(config)?.mode ?? 'auto', height: request?.height ?? 0, fps: request?.fps ?? 0 }
    s.rtc = config.rtc
    s.maxHeight = config.maxHeight === 1080 ? 1080 : 720
    s.maxFps = config.maxFps === 60 ? 60 : 30
    const mode = $('transport').value
    const snapshot = !!config.protocol?.snapshot && (game.agent || mode === 'snapshot' || mode === 'economy' ||
      (mode === 'auto' && (!window.RTCPeerConnection || /wolvesville/i.test(game.id))))
    s.runtime = game.runtime ?? config.protocol?.runtime
    s.snapshotV2 = !!snapshot && !game.agent && config.protocol?.snapshotV2===true
    s.videoV2 = !snapshot && config.protocol?.videoV2===true
    if (snapshot) {
      const height = mode === 'economy' ? 360 : Math.min(s.maxHeight, Number($('resolution').value))
      await startSnapshot(s, key, { height, format: $('format').value,
        quality: mode === 'economy' ? 45 : Number($('compression').value) })
    } else {
      if (!window.RTCPeerConnection) throw new Error('rtc')
      if (mode === 'performance') s.preferences.mode = 'performance'
      // WebKit needs a visible, inline preview before moving to the grid.
      $('status').before(video)
      await connect(s, key)
    }
    if (s.ended) return
    if (config.protocol?.control === 1 && s.stopKey && s.sessionId) s.control = controlLane(s)
    startInputLease(s)
    s.started = performance.now()
    if (!snapshot) s.interval = setInterval(() => sample(s).catch(() => {}), 1000)
    s.tile.className = 'tile'
    s.tile.append(s.video, s.badge)
    $('screen').append(s.tile)
    bindPointer(s.video, s)
    sessions.add(s)
    order.push(s)
    busy(false)
    show(s)
  } catch (error) {
    stop(s)
    if (error.message === '401') {
      busy(false)
      $('change').click()
    }
    busy(false, explain(error))
  } finally { pendingSession = null }
}
// This is the only place that creates peers. A layout/focus change never negotiates.
async function connect(s, key, deadline) {
  const resume = Boolean(s.stopKey)
  const { video, origin } = s
  const pc = s.pc = new RTCPeerConnection(s.rtc)
  const channel = s.channel = pc.createDataChannel('controls')
  const incoming = new MediaStream()
  s.requested = s.last = undefined
  s.pending.clear()
  const current = () => s.pc === pc && !s.ended
  const recover = () => {
    if (current() && sessions.has(s) && !s.reconnecting) reconnect(s)
  }
  pc.onconnectionstatechange = () => {
    if (!current()) return
    clearTimeout(s.disconnect)
    if (pc.connectionState === 'failed') recover()
    else if (pc.connectionState === 'disconnected') s.disconnect = setTimeout(recover, 3500)
    refresh(s)
  }
  channel.onclose = recover
  channel.onmessage = ({ data }) => {
    if (!current() || typeof data !== 'string' || data.length > 2048) return
    let msg
    try { msg = JSON.parse(data) } catch { return }
    if (msg?.type === 'ready' && sessions.has(s) && !s.reconnecting) {
      s.requested = undefined
      quality(s)
    }
    if (msg?.type === 'usage') {
      s.stream = msg.stream
      s.ram = msg.pssMiB ?? '—'
      s.cpu = msg.cpuPercent ?? '—'
    }
    if (msg?.type === 'quality') s.applied = msg
    if (msg?.type === 'ack' && s.pending.has(msg.id)) {
      s.ack = Math.round(performance.now() - s.pending.get(msg.id))
      s.pending.delete(msg.id)
    }
    refresh(s)
  }
  pc.ontrack = event => {
    if (!current() || event.track.kind !== 'video') return
    if ('jitterBufferTarget' in event.receiver) event.receiver.jitterBufferTarget = 0
    incoming.addTrack(event.track)
    video.srcObject = incoming
    event.track.onunmute = () => {
      if (!current() || video.videoWidth) return
      video.srcObject = new MediaStream(incoming.getTracks())
      video.play().catch(() => {})
    }
  }
  pc.addTransceiver('video', { direction: 'recvonly' })
  await pc.setLocalDescription(await pc.createOffer())
  if (pc.iceGatheringState !== 'complete') await new Promise(resolve => {
    const timer = setTimeout(resolve, 5500)
    pc.onicegatheringstatechange = () => {
      if (pc.iceGatheringState !== 'complete') return
      clearTimeout(timer)
      resolve()
    }
  })
  if (!current()) throw new Error('closed')
  const sdp = pc.localDescription.sdp
  if (resume && performance.now() >= deadline) throw new Error('timeout')
  const result = resume ? await post(origin, 'resume', s.stopKey, { sdp }) :
    await post(origin, 'play', key, { game: s.game, sdp, lease: s.lease })
  if (!current()) {
    if (result.stopKey) post(origin, 'stop', result.stopKey, {}, true).catch(() => {})
    throw new Error('closed')
  }
  if (!resume) {
    s.lease = null
    s.stopKey = result.stopKey
    s.sessionId = result.sessionId
    s.serverId = result.serverId ?? origin
  }
  if (s.serverId !== origin || (resume && (result.sessionId !== s.sessionId || result.serverId !== origin))) {
    throw new Error('identity')
  }
  s.controlSync = result.controlSync === true
  s.inputLeaseMs = result.inputLeaseMs === 15000 ? 15000 : 0
  const timeout = resume ? Math.min(10000, deadline - performance.now()) : 20000
  if (timeout <= 0) throw new Error('timeout')
  await attachPeer(s, result.answer, { timeout, legacy: !s.sessionId, waitForFrame: !resume })
  // A hidden WebKit tile may not paint until restored. Verify the new track
  // instead of trusting dimensions left over from the previous connection.
  if (resume && !incoming.getVideoTracks().length) throw new Error('transport')
}

async function reconnect(s) {
  if (!s.sessionId) return stop(s, t('Legacy host disconnected.', 'โฮสต์รุ่นเดิมหลุดการเชื่อมต่อ'))
  s.reconnecting = true
  clearTimeout(s.disconnect)
  if (s.control) s.control.interrupt()
  else releaseInput(s)
  refresh(s)
  const deadline = performance.now() + 55000
  let delay = 400
  while (!s.ended && performance.now() < deadline) {
    s.pc.close()
    await new Promise(resolve => setTimeout(resolve, delay))
    if (s.ended) return
    if (performance.now() >= deadline) break
    try {
      await connect(s, undefined, deadline)
      if (s.ended) return
      s.reconnecting = false
      startInputLease(s)
      quality(s)
      refresh(s)
      return
    } catch (error) {
      if (['401', '403', '404', '410', 'identity'].includes(error.message)) break
      delay = Math.min(4000, delay * 2)
    }
  }
  stop(s, t('Could not resume ', 'กู้เซสชันไม่ได้ ') + s.title)
}

function startInputLease(s) {
  clearInterval(s.inputKeep)
  if (s.inputLeaseMs !== 15000 || !s.control) return
  s.inputKeep = setInterval(() => {
    if (s.inputLeaseMs !== 15000 || s.ended || disposed || document.hidden ||
        active !== s || s.reconnecting || s.tile.hidden) return
    if (!s.drag && !Array.from(held.values()).includes(s)) return
    s.control.send({ op: 'game', type: 'keep' })
  }, 5000)
}

function send(s, command) {
  if (s?.control) {
    // Each native down renews the Host lease. Count the first idle interval
    // from that down so a session timer cannot split a short press or drag.
    if (s.inputLeaseMs === 15000 && (command.type === 'down' || (command.type === 'key' && command.down))) {
      startInputLease(s)
    }
    return s.control.send({ op: 'game', ...command })
  }
  if (s?.channel?.readyState !== 'open') return
  const id = ++s.id
  if (s.pending.size >= 64) s.pending.delete(s.pending.keys().next().value)
  s.pending.set(id, performance.now())
  s.channel.send(JSON.stringify({ id, ...command }))
}
function bindPointer(video, s) {
  // Account for object-fit: contain, including letterboxes after rotation.
  const point = (event, clamp) => {
    const rect = video.getBoundingClientRect()
    const width = s.snapshot ? video.width : video.videoWidth
    const height = s.snapshot ? video.height : video.videoHeight
    if (!width || !height || !rect.width || !rect.height) return
    const scale = Math.min(rect.width / width, rect.height / height)
    const x = (event.clientX - rect.left - rect.width / 2) / (width * scale) + 0.5
    const y = (event.clientY - rect.top - rect.height / 2) / (height * scale) + 0.5
    if (!clamp && (x < 0 || y < 0 || x > 1 || y > 1)) return
    return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) }
  }
  video.onpointerdown = event => {
    if (event.button !== 0 || s.drag || s.reconnecting) return
    event.preventDefault()
    document.activeElement?.blur()
    toggleSettings(false)
    if (active !== s) select(s)
    s.focus++
    const pos = point(event, false)
    if (!pos) return
    video.setPointerCapture(event.pointerId)
    if (event.pointerType === 'touch' && s.game === 'orbit-catch') return send(s, { type: 'tap', ...pos })
    s.drag = { id: event.pointerId, pos }
    send(s, { type: 'down', ...pos })
  }
  video.onpointermove = event => {
    if (s.drag?.id !== event.pointerId) return
    s.drag.pos = point(event, true) || s.drag.pos
    if (s.control || s.channel.bufferedAmount < 8192) send(s, { type: 'move', ...s.drag.pos })
  }
  video.onpointerup = video.onpointercancel = video.onlostpointercapture = event => {
    if (s.drag?.id === event.pointerId) releaseDrag(s)
  }
}
function releaseDrag(s) {
  if (s.drag) send(s, { type: 'up', ...s.drag.pos })
  s.drag = null
}
function releaseKeys(only) {
  for (const [key, owner] of held) {
    if (only && owner !== only) continue
    send(owner, { type: 'key', key, down: false })
    held.delete(key)
  }
}
function releaseInput(only) {
  releaseKeys(only)
  if (only) releaseDrag(only)
  else sessions.forEach(releaseDrag)
}
window.onkeydown = window.onkeyup = event => {
  if (event.target.localName === 'wut-keyboard') return
  const key = event.code
  const down = event.type === 'keydown'
  if (!down && held.has(key)) {
    send(held.get(key), { type: 'key', key, down })
    held.delete(key)
    return
  }
  if (!down || !active || active.reconnecting || event.ctrlKey || event.metaKey || event.altKey ||
      event.target.matches?.('input, select, textarea') || !/^(?:Arrow(?:Left|Up|Right|Down)|Digit[0-9]|Key[A-Z]|Enter|Space|Escape|ShiftLeft|Backspace)$/.test(key)) return
  if (key === 'Escape' && window.wutBack()) return
  if (event.target.matches?.('button') && (key === 'Space' || key === 'Enter')) return
  event.preventDefault()
  if (event.repeat && !held.has(key)) return
  held.set(key, active)
  send(active, { type: 'key', key, down })
}
window.onblur = () => releaseInput()
window.addEventListener('offline', () => {
  for (const s of sessions) s.control?.interrupt()
})
document.onvisibilitychange = () => {
  if (document.hidden) releaseInput()
  sessions.forEach(quality)
}
$('pause').onclick = () => {
  for (const down of [true, false]) send(active, { type: 'key', key: 'KeyP', down })
}
$('stop').onclick = () => stop(active)
window.onpagehide = () => {
  disposed = true
  manager.reset()
  deviceGrants.clear()
  stop(pendingSession)
  for (const session of sessions) stop(session)
  account = null
  $('key').value = ''
}
window.onpageshow = event => {
  if (!event.persisted) return
  disposed = false
  busy(false)
  $('change').click()
  zoom(false)
  show(null)
}
