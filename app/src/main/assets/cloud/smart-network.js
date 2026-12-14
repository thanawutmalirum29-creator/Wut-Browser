// The receiver observes application responses, not link speed. Small unchanged
// replies can prove congestion, but cannot justify a resolution increase.
;(() => {
  'use strict'
  const levels = [
    { height: 144, jpeg: 38, period: 2600 },
    { height: 240, jpeg: 50, period: 1600 },
    { height: 360, jpeg: 67, period: 1000 },
    { height: 720, jpeg: 82, period: 1000 }
  ]
  class Network {
    level = 2
    slow = 0
    fast = 0
    still = 0
    changedAt = -Infinity
    activeUntil = -Infinity
    reconnects = 0
    failures = 0
    frames = 0

    interact(now) {
      this.activeUntil = now + 1800
      this.still = 0
    }

    sample({ now, elapsed, bytes, host, failed = false }) {
      if (!failed) {
        if (this.response != null) {
          const delta = Math.abs(elapsed - this.response)
          this.variation = this.variation == null ? delta : (3 * this.variation + delta) / 4
        }
        this.response = elapsed
        this.still = bytes ? 0 : this.still + 1
      } else this.failures++
      const transfer = bytes >= 1024 && elapsed > 0 ? bytes * 8 / elapsed : undefined
      if (transfer != null) this.goodput = transfer
      const pressure = host?.cpuPercent >= 85 || (host?.freeMiB != null && host.freeMiB < 384)
      const slow = failed || pressure || elapsed > 900 || transfer < 160
      const fast = !slow && transfer >= 512 && elapsed < 400 && !(this.variation > 180)
      this.slow = slow ? this.slow + 1 : 0
      // Unchanged frames are neutral when gathering evidence for an upgrade.
      if (fast) this.fast++
      else if (bytes || slow) this.fast = 0
      if (now - this.changedAt < 8000) return
      const next = this.slow >= 2 ? Math.max(0, this.level - 1)
        : this.fast >= 4 ? Math.min(levels.length - 1, this.level + 1) : this.level
      if (next !== this.level) {
        this.level = next
        this.slow = this.fast = 0
        this.changedAt = now
      }
    }

    plan(now, { mode, height, jpeg }, host) {
      const tier = levels[({ saver: 0, balanced: 2, high: 3, custom: 2 })[mode] ?? this.level]
      const busy = host?.sessions > 1
      const active = now < this.activeUntil
      // Conserve captures on a still screen. A slow host/link keeps its floor
      // even after a tap. No polling burst while a request is in flight.
      const burst = active && this.response < 350 && tier.period === 1000 && mode !== 'custom'
      const idle = !active && this.still >= 3 && mode !== 'custom'
      const period = burst ? 400 : idle ? Math.max(tier.period, busy ? 4500 : 3000) : tier.period
      return { period, height: mode === 'custom' ? height : Math.min(height, tier.height),
        jpeg: mode === 'custom' ? jpeg : tier.jpeg }
    }
  }
  globalThis.WutNetwork = Network
})()
