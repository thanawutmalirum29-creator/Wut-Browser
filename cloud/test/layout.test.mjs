import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'

const source = await readFile(new URL('../../app/src/main/assets/cloud/layout.js', import.meta.url), 'utf8')
const { tileLayout, targetQuality, observeStream } = vm.runInNewContext(
  source + '\n;({tileLayout,targetQuality,observeStream})')

test('all tiles remain disjoint and fill the surface, including uneven and uncapped custom grids', () => {
  for (const count of [1, 2, 3, 4, 6, 8, 9, 17, 33]) {
    for (const landscape of [false, true]) {
      for (const preset of ['auto', '2', '3', '4', '6', '8', 'custom']) {
        const tiles = tileLayout(Array.from({ length: count }, (_, i) => 1 + i % 3 / 2), preset, 5, landscape)
        assert.equal(tiles.length, count)
        let area = 0
        for (const [i, a] of tiles.entries()) {
          assert.ok(a.width > 0 && a.height > 0 && a.left >= 0 && a.top >= 0)
          assert.ok(a.left + a.width <= 1 + 1e-9 && a.top + a.height <= 1 + 1e-9)
          area += a.width * a.height
          for (const b of tiles.slice(i + 1)) {
            assert.ok(a.left + a.width <= b.left + 1e-9 || a.top + a.height <= b.top + 1e-9)
          }
        }
        assert.ok(Math.abs(1 - area) < 1e-9)
      }
    }
  }
  for (const count of [2, 3, 4, 6, 8]) {
    for (const landscape of [false, true]) {
      const tiles = tileLayout(Array(count).fill(1), 'auto', 0, landscape)
      for (const t of tiles) assert.ok(Math.abs(t.width * t.height - 1 / count) < 1e-9)
      if (count === 4) assert.ok(tiles.every(t => t.width === 0.5 && t.height === 0.5))
    }
  }
})

const session = () => ({
  preferences: { mode: 'auto', height: 0, fps: 0 }, maxHeight: 720, maxFps: 30,
  pressure: 0, bandwidth: 1, healthy: 0, stalled: 0, tile: { clientHeight: 300, clientWidth: 600 }
})
test('focus, audio-independent video modes, manual and server caps', () => {
  const s = session()
  assert.equal(targetQuality(s, true, false).height, 720)
  assert.equal(targetQuality(s, false, false).height, 360)
  assert.equal(targetQuality(s, true, true).fps, 10)
  s.preferences.mode = 'battery'
  assert.equal(targetQuality(s, true, false).fps, 10)
  assert.equal(targetQuality(s, true, false).height, 144)
  assert.equal(targetQuality(s, false, true).height, 144)
  s.preferences.mode = 'balanced'
  assert.equal(targetQuality(s, true, false).fps, 20)
  s.preferences.mode = 'performance'
  assert.equal(targetQuality(s, true, false).height, 720)
  s.maxHeight = 1080
  s.maxFps = 60
  for (const height of [144, 240, 360, 480, 720, 1080]) {
    for (const fps of [10, 15, 20, 30, 60]) {
      s.preferences = { mode: 'performance', height, fps }
      const q = targetQuality(s, true, false)
      assert.equal(q.height, height)
      assert.equal(q.fps, fps)
    }
  }
})
test('counter deltas lower only the stressed peer and sustained recovery restores quality', () => {
  const s = session()
  const other = session()
  const frame = n => ({ timestamp: 1000 * n, packetsReceived: 90 * n, packetsLost: n ? 10 : 0,
    framesDecoded: n * 20, framesDropped: 0, bytesReceived: n * 50000 })
  observeStream(s, frame(0))
  observeStream(s, frame(1))
  assert.equal(s.kbps, 400)
  assert.equal(s.fps, 20)
  assert.equal(s.loss, '10.0')
  assert.ok(targetQuality(s, true, false).bitrate < targetQuality(other, true, false).bitrate)
  assert.equal(targetQuality(s, true, false).height, 480)
  for (let n = 2; n <= 17; n++) observeStream(s, frame(n))
  assert.equal(targetQuality(s, true, false).bitrate, targetQuality(other, true, false).bitrate)
})
