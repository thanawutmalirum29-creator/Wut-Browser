'use strict'
// Pure functions: positions never depend on DOM order or move a live video.
function tileLayout(weights, preset, columns, landscape) {
  const count = weights.length
  const slots = Number(preset) || count
  const standard = { 1: 1, 2: landscape ? 2 : 1, 3: landscape ? 3 : 1, 4: 2,
    6: landscape ? 3 : 2, 8: landscape ? 4 : 2 }
  const requested = preset === 'custom' ? columns :
    (standard[slots] ?? Math.ceil(Math.sqrt(slots * (landscape ? 1 : 0.5))))
  const width = Math.min(count, Math.max(1, Math.floor(requested) || 1))
  const rows = []
  for (let first = 0; first < count; first += width) {
    const cells = weights.slice(first, first + width)
    rows.push({ cells, weight: Math.max(...cells) })
  }
  const total = rows.reduce((sum, row) => sum + row.weight, 0)
  let y = 0
  return rows.flatMap(({ cells, weight }) => {
    const size = cells.reduce((sum, w) => sum + w, 0)
    const top = y / total
    y += weight
    let x = 0
    return cells.map(w => {
      const left = x / size
      x += w
      return { top, left, width: w / size, height: weight / total }
    })
  })
}

const heights = [144, 240, 360, 480, 720, 1080]
const rates = [10, 15, 20, 30, 60]
function targetQuality(s, focused, hidden) {
  const { mode, height, fps } = s.preferences
  const presets = { battery: [144, 10], balanced: [480, 20], performance: [1080, 60], auto: [720, 30] }
  let [h, f] = presets[mode]
  if (mode === 'auto' && !focused) {
    const edge = Math.min(s.tile.clientHeight, s.tile.clientWidth * 9 / 16)
    h = edge <= 144 ? 144 : edge <= 240 ? 240 : edge <= 360 ? 360 : 480
    f = edge <= 240 ? 10 : 15
  }
  const level = mode === 'auto' ? s.pressure : 0
  const down = (values, value) => values[Math.max(0, values.indexOf(value) - level)]
  h = hidden ? 144 : down(heights, Math.min(s.maxHeight, height || h))
  f = hidden ? 10 : down(rates, Math.min(s.maxFps, fps || f))
  const budget = [180000, 320000, 650000, 1300000, 3000000, 6000000][heights.indexOf(h)]
  return { type: 'quality', height: h, fps: f,
    bitrate: Math.round(budget * Math.sqrt(f / 30) * (focused ? 1 : 0.8) * s.bandwidth) }
}

// Loss and decoder drops are counters. Compare deltas over the last interval,
// and recover gradually so a single bad sample does not keep shrinking a tile.
function observeStream(s, report) {
  const prev = s.last
  s.last = report
  s.size = report.frameWidth ? report.frameWidth + '×' + report.frameHeight : '—'
  s.dropped = report.framesDropped ?? '—'
  s.fps = report.framesPerSecond ?? '—'
  if (!prev || report.timestamp <= prev.timestamp) return
  const seconds = (report.timestamp - prev.timestamp) / 1000
  const delta = key => Math.max(0, report[key] - prev[key])
  const decoded = delta('framesDecoded')
  const dropped = delta('framesDropped')
  const lost = delta('packetsLost')
  const packets = lost + delta('packetsReceived')
  const kbps = delta('bytesReceived') * 8 / seconds / 1000
  if (Number.isFinite(kbps)) s.kbps = Math.round(kbps)
  if (s.fps === '—' && Number.isFinite(decoded)) s.fps = Math.round(decoded / seconds)
  s.loss = packets ? (lost * 100 / packets).toFixed(1) : '—'
  s.stalled = decoded === 0 ? s.stalled + 1 : 0
  const stressed = lost / packets > 0.03 || dropped / (decoded + dropped) > 0.08 || s.stalled >= 3
  if (stressed) {
    s.healthy = 0
    s.bandwidth = Math.max(0.4, s.bandwidth * 0.75)
    s.pressure = Math.min(4, s.pressure + 1)
  } else if (decoded > 0 && ++s.healthy >= 8) {
    s.healthy = 0
    s.pressure = Math.max(0, s.pressure - 1)
    s.bandwidth = Math.min(1, s.bandwidth + 0.15)
  }
}
