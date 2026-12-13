// The game, simulation clock, hit tests, audio and canvas all live in Chromium
// on the host. Only the resulting tracks and small control messages leave it.
const canvas = document.querySelector('canvas')
// Keep the game's coordinate space fixed across adaptive encoder changes.
const scale = window.innerHeight / 720
canvas.width = 1280 * scale
canvas.height = 720 * scale
const ctx = canvas.getContext('2d', { alpha: false })
ctx.scale(scale, scale)
const worker = new Worker('/orbit-worker.js')
const side = 672
const left = (1280 - side) / 2
const topEdge = (720 - side) / 2
const mint = '#75f5cc'
const lilac = '#b4a5ff'
const white = '#f7f6ff'
let cursor = { x: 0.5, y: 0.5 }
let mark
let paused = false
let audio
let serial = 0
let state
let stepping = false
const pending = new Map()
function request(type, fields = {}) {
  return new Promise((resolve, reject) => {
    const id = ++serial
    pending.set(id, { resolve, reject })
    worker.postMessage({ id, type, ...fields })
  })
}
worker.onmessage = ({ data }) => {
  const task = pending.get(data.id)
  pending.delete(data.id)
  if (data.ok) {
    state = data.result
    task.resolve(state)
  } else task.reject(new Error(data.code))
}
worker.onerror = () => { throw new Error('Orbit worker unavailable') }
function tone(freq, duration) {
  const oscillator = audio.createOscillator()
  const gain = audio.createGain()
  const now = audio.currentTime
  oscillator.frequency.setValueAtTime(freq, now)
  oscillator.frequency.exponentialRampToValueAtTime(freq * 1.5, now + duration)
  gain.gain.setValueAtTime(0.16, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration)
  oscillator.connect(gain).connect(audio.destination)
  oscillator.start()
  oscillator.stop(now + duration)
}
function circle(x, y, radius, color, stroke = 0) {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  if (stroke) {
    ctx.lineWidth = stroke
    ctx.strokeStyle = color
    ctx.stroke()
  } else {
    ctx.fillStyle = color
    ctx.fill()
  }
}
function label(text, x, y, size, color = white) {
  ctx.fillStyle = color
  ctx.font = 'bold ' + size + 'px sans-serif'
  ctx.fillText(text, x, y)
}
function background() {
  const sky = ctx.createRadialGradient(650, 340, 20, 650, 340, 750)
  sky.addColorStop(0, '#242553')
  sky.addColorStop(1, '#0c1021')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, 1280, 720)
  for (let i = 0; i < 360; i++) {
    circle(Math.random() * 1280, Math.random() * 720, Math.random() * 1.8, '#c9d2ff88')
  }
  ctx.beginPath()
  ctx.roundRect(left, topEdge, side, side, 32)
  ctx.strokeStyle = '#938bef77'
  ctx.lineWidth = 2
  ctx.stroke()
  for (let n = 1; n < 5; n++) circle(640, 360, n * 78, '#9e9af428', 2)
  label('W U T   /   0 1', 48, 220, 19, mint)
  label('Orbit', 44, 307, 68)
  label('Catch', 44, 377, 68)
  label('Tap the star', 48, 448, 24, lilac)
  label('CAUGHT', 1030, 240, 22, mint)
  label('MISSED', 1030, 430, 22, lilac)
  const layer = document.createElement('canvas')
  layer.width = canvas.width
  layer.height = canvas.height
  layer.getContext('2d').drawImage(canvas, 0, 0)
  return layer
}
const sky = background()
window.orbitDraws = 0
function draw() {
  window.orbitDraws++
  ctx.drawImage(sky, 0, 0, 1280, 720)
  label(String(state.score), 1026, 330, 78)
  label(String(state.misses), 1026, 520, 78)
  const x = left + state.x * side
  const y = topEdge + state.y * side
  for (let i = 7; i >= 1; i--) {
    circle(x - state.vx * i * 50, y - state.vy * i * 50, 20 - i * 2, '#75f5cc32')
  }
  circle(x, y, side * 0.06, mint, 3)
  circle(x, y, 35, '#75f5cc35')
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(state.elapsedSeconds * 1.5)
  ctx.fillStyle = '#ffde87'
  ctx.beginPath()
  for (let n = 0; n < 10; n++) {
    const r = n % 2 ? 14 : 30
    ctx.lineTo(Math.sin(n * Math.PI / 5) * r, Math.cos(n * Math.PI / 5) * r)
  }
  ctx.fill()
  ctx.restore()
  circle(left + cursor.x * side, topEdge + cursor.y * side, 10, white, 3)
  if (mark && performance.now() < mark.until) {
    circle(left + mark.x * side, topEdge + mark.y * side, 22, mark.hit ? mint : '#ff829c', 5)
  }
  if (paused) {
    ctx.fillStyle = '#080923aa'
    ctx.fillRect(0, 0, 1280, 720)
    label('Paused', 522, 378, 58)
  }
}
const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
const clamp = n => Math.max(0, Math.min(1, n))
window.startOrbit = async (withAudio, maxFps) => {
  await request('init')
  if (withAudio) {
    audio = new AudioContext()
    await audio.resume()
  }
  async function catchStar() {
    const result = await request('pointer', cursor)
    mark = { ...cursor, hit: result.hit, until: performance.now() + 230 }
    if (audio) tone(result.hit ? 660 : 180, 0.24)
  }
  canvas.onpointerdown = event => {
    if (paused) return
    const x = (event.offsetX / scale - left) / side
    const y = (event.offsetY / scale - topEdge) / side
    if (x < 0 || x > 1 || y < 0 || y > 1) return
    cursor = { x, y }
    catchStar()
  }
  window.onkeydown = ({ code, repeat }) => {
    if (code === 'KeyP' && !repeat) paused = !paused
    else if (paused) return
    else if (Object.hasOwn(arrows, code)) {
      const [dx, dy] = arrows[code]
      cursor = { x: clamp(cursor.x + dx * 0.05), y: clamp(cursor.y + dy * 0.05) }
    } else if (code === 'Space') catchStar()
  }
  let previous = performance.now()
  setInterval(async () => {
    if (stepping) return
    const now = performance.now()
    stepping = true
    if (!paused) await request('step', { seconds: Math.min(0.1, (now - previous) / 1000) })
    previous = now
    draw()
    stepping = false
  }, 1000 / maxFps)
}
