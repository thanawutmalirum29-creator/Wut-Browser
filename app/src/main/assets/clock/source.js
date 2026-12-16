'use strict'
// Open source.html directly for the standalone baseline. Only the isolated
// clock viewer can offer a port. Sending always requires a fresh local click.
const $ = id => document.getElementById(id)
const thai = new URLSearchParams(location.search).get('lang') === 'th'
document.documentElement.lang = thai ? 'th' : 'en'
const tr = (en, th) => thai ? th : en
const embedded = location.origin === 'https://clock.wut.invalid' && parent !== window
const viewer = embedded ? parent : location.origin === 'wut://clock' ? opener : null
const canvas = document.querySelector('canvas')
const ctx = canvas.getContext('2d', {alpha:false})
let port, sharing = false, paused = false, inFlight = 0
let sequence = 0, count = 0, start = performance.now(), fps = 0
function labels() {
  $('pause').textContent = paused ? tr('Resume', 'วาดต่อ') : tr('Pause drawing', 'หยุดวาดชั่วคราว')
  $('share').hidden = !port
  $('share').className = sharing ? 'stop' : ''
  $('share').textContent = sharing ? tr('Stop sharing', 'หยุดแชร์') : tr('Share clock only', 'แชร์เฉพาะนาฬิกา')
  $('state').textContent = sharing ? tr('Only the chart goes to the local viewer.', 'กำลังส่งเฉพาะภาพทดสอบไปยังหน้าดูในเครื่อง')
    : tr('Standalone · no sharing', 'แสดงผลโดยตรง · ยังไม่ได้แชร์')
}
labels()
window.addEventListener('message', event => {
  if (!viewer || event.source !== viewer ||
      event.origin !== location.origin || event.data !== 'connect' || !event.ports[0] || port) return
  port = event.ports[0]
  port.onmessage = ({data}) => {
    if (data === 'consumed') inFlight--
    if (data === 'stop' && !embedded) window.close()
  }
  labels()
})
viewer?.postMessage('ready', location.origin)
$('pause').onclick = () => { paused = !paused; labels() }
$('share').onclick = event => {
  if (!event.isTrusted || !port) return
  if (sharing) {
    sharing = false
    port.postMessage('stop')
    if (!embedded) window.close()
  } else {
    sharing = true
    port.postMessage('start')
    labels()
  }
}
window.addEventListener('pagehide', () => port?.postMessage('stop'))

function draw() {
  requestAnimationFrame(draw)
  const now = performance.now()
  if (now - start >= 1000) {
    fps = Math.round(count * 1000 / (now - start))
    $('fps').textContent = fps + ' FPS'
    count = 0
    start = now
  }
  if (paused) return
  count++
  sequence++
  const date = new Date()
  const time = date.toTimeString().slice(0, 8) + '.' + String(date.getMilliseconds()).padStart(3, '0')
  ctx.fillStyle = '#0b1020'
  ctx.fillRect(0, 0, 960, 540)
  const bars = ['#ffffff','#ffe34b','#31eade','#37d78e','#fe6edd','#ff4848','#4560ff','#000000']
  bars.forEach((color, i) => {
    ctx.fillStyle = color
    ctx.fillRect(i * 120, 0, 120, 130)
  })
  ctx.fillStyle = '#f5f9ff'
  ctx.font = 'bold 98px monospace'
  ctx.textAlign = 'center'
  ctx.fillText(time, 480, 292)
  ctx.font = '34px monospace'
  ctx.fillText('960 × 540    /    #' + sequence, 480, 370)
  ctx.fillStyle = '#263750'
  ctx.fillRect(50, 439, 860, 6)
  ctx.fillStyle = '#81ead2'
  ctx.beginPath()
  ctx.arc(480 - Math.cos(now * Math.PI / 1500) * 430, 442, 22, 0, 2 * Math.PI)
  ctx.fill()
  for (let x = 0; x < 960; x += 2) ctx.fillRect(x, 508, 1, 32)

  // Never queue a backlog or change the reference resolution to catch up.
  if (!sharing || inFlight >= 2) return
  inFlight++
  const number = sequence
  const sent = performance.timeOrigin + performance.now()
  createImageBitmap(canvas).then(bitmap => {
    port.postMessage({bitmap, sent, sequence:number, fps}, [bitmap])
  }).catch(() => { port.postMessage('stop'); window.close() })
}
requestAnimationFrame(draw)
