'use strict'
const $ = id => document.getElementById(id)
const thai = new URLSearchParams(location.search).get('lang') === 'th'
document.documentElement.lang = thai ? 'th' : 'en'
const tr = (en, th) => thai ? th : en
$('scope').textContent = tr('View only · this device', 'ดูเท่านั้น · ในเครื่องนี้')
$('heading').textContent = tr('Share a single test app', 'แชร์เฉพาะแอปทดสอบ')
$('help').textContent = tr('Open the reference clock and check its FPS first. Choose “Share clock only” there. Keep both windows visible. No audio, control or recording.',
  'เปิดนาฬิกาเพื่อดู FPS ก่อน แล้วกด “แชร์เฉพาะนาฬิกา” ในหน้าต่างนั้น วางทั้งสองหน้าต่างให้มองเห็นพร้อมกัน ไม่มีเสียง การควบคุม หรือการบันทึก')
$('open').textContent = tr('Open clock', 'เปิดนาฬิกา')
$('stop').textContent = tr('Stop and close clock', 'หยุดและปิดนาฬิกา')
const embedded = location.origin === 'https://clock.wut.invalid'
if (embedded) {
  document.body.classList.add('mobile')
  $('help').textContent = tr('Check the clock FPS, then share its chart below. Only this test app is supported. No sound or recording.',
    'ดู FPS ของนาฬิกา แล้วแชร์เฉพาะภาพทดสอบด้านล่าง รองรับเฉพาะแอปทดสอบนี้ ไม่มีเสียงหรือการบันทึก')
}
let sourceFrame, clockInterval
const canvas = document.querySelector('canvas')
const context = canvas.getContext('bitmaprenderer')
const idle = tr('No image', 'ไม่มีภาพ')
let queued, source, port, active, last, since, draws, previous, skipped, latencies
function status(state, text) {
  $('status').dataset.state = state
  $('status').textContent = text
}
function blank(text) {
  canvas.width = canvas.height = 0
  canvas.hidden = true
  $('empty').hidden = false
  $('empty').textContent = text
  $('stats').textContent = ''
}
function stop() {
  queued?.bitmap.close()
  queued = null
  active = false
  clockInterval = null
  port?.postMessage('stop')
  port?.close()
  port = null
  if (embedded) {
    sourceFrame?.remove()
    sourceFrame = null
    document.body.classList.remove('opened')
  } else source?.close()
  source = null
  blank(idle)
  $('last').textContent = ''
  $('open').disabled = false
  $('stop').disabled = true
  status('idle', tr('Not sharing', 'ไม่ได้แชร์'))
}
stop()
$('stop').onclick = stop
window.addEventListener('pagehide', stop)
$('open').onclick = event => {
  if (!event.isTrusted || source) return
  const url = 'source.html' + location.search
  if (embedded) {
    sourceFrame = document.createElement('iframe')
    sourceFrame.title = 'Reference Clock'
    sourceFrame.src = url
    document.body.classList.add('opened')
    document.querySelector('footer').before(sourceFrame)
    source = sourceFrame.contentWindow
  } else source = window.open(url, '_blank')
  if (!source) return status('error', tr('Could not open clock', 'เปิดนาฬิกาไม่ได้'))
  $('open').disabled = true
  $('stop').disabled = false
  status('waiting', tr('Waiting for consent in the clock', 'รออนุญาตจากหน้าต่างนาฬิกา'))
}

function frame(data, channel) {
  if (channel !== port) return data.bitmap?.close()
  if (data === 'stop') return stop()
  if (data === 'start') {
    active = true
    draws = skipped = previous = 0
    latencies = []
    since = last = performance.now()
    status('starting', tr('Waiting for first frame', 'รอภาพแรก'))
    return
  }
  const {bitmap, sequence} = data
  if (!active || !(bitmap instanceof ImageBitmap) || bitmap.width !== 960 || bitmap.height !== 540 ||
      !Number.isSafeInteger(sequence)) return stop()
  // Allow capture during the previous paint, but paint only the newest frame.
  if (sequence <= (queued?.sequence ?? previous)) {
    bitmap.close()
    return channel.postMessage('consumed')
  }
  if (queued) {
    queued.bitmap.close()
    queued = data
    return channel.postMessage('consumed')
  }
  queued = data
  requestAnimationFrame(() => {
    if (port !== channel || !active) return
    if (source.closed) return stop()
    const {bitmap, sequence, sent, fps} = queued
    queued = null
    const now = performance.now()
    const delay = performance.timeOrigin + now - sent
    if (delay > 1500) {
      bitmap.close()
      channel.postMessage('consumed')
      return
    }
    if (!canvas.width) {
      canvas.width = bitmap.width
      canvas.height = bitmap.height
    }
    context.transferFromImageBitmap(bitmap)
    channel.postMessage('consumed')
    if (previous) skipped += sequence - previous - 1
    previous = sequence
    last = now
    draws++
    latencies.push(delay)
    if (canvas.hidden) {
      canvas.hidden = false
      $('empty').hidden = true
      status('live', tr('Live', 'กำลังแสดงภาพ'))
    }
    $('last').textContent = tr('Last draw ', 'วาดภาพล่าสุด ') + new Date().toTimeString().slice(0, 8)
    if (now - since >= 1000) {
      latencies.sort((a,b) => a - b)
      const percentile = p => Math.round(latencies[Math.ceil(p * latencies.length) - 1])
      const drawn = Math.round(draws * 1000 / (now - since))
      clockInterval = {fps, drawn, p50:percentile(.5), p95:percentile(.95), skipped}
      $('stats').textContent = '960 × 540 · ' + tr('Source / drawn ', 'ต้นทาง / วาดจริง ') +
        fps + ' / ' + drawn + ' FPS · p50 / p95 ' + percentile(.5) + ' / ' + percentile(.95) +
        ' ms · ' + tr('Skipped ', 'ข้ามสะสม ') + skipped
      since = now
      draws = 0
      latencies = []
    }
  })
}
window.addEventListener('message', event => {
  if (port || !source || event.source !== source || event.origin !== location.origin || event.data !== 'ready') return
  const {port1, port2} = new MessageChannel()
  port = port1
  port.onmessage = ({data}) => frame(data, port1)
  port.onmessageerror = stop
  source.postMessage('connect', location.origin, [port2])
})
setInterval(() => {
  if (source?.closed) return stop()
  if (active && performance.now() - last > 1500 && $('status').dataset.state !== 'stalled') {
    blank(tr('No new frames', 'ไม่มีเฟรมใหม่'))
    status('stalled', tr('Paused · check the clock window', 'ภาพหยุด · ตรวจหน้าต่างนาฬิกา'))
  }
}, 150)
