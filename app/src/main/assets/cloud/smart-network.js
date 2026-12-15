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
  // Targets are per tab. Leave room for headers, control and health traffic.
  // Actual on-wire bandwidth also depends on the proxy and retransmissions.
  const budgets = new Map([
    ['kb64', { kbps: 64, height: 144, jpeg: 36, period: 1800 }],
    ['kb128', { kbps: 128, height: 240, jpeg: 44, period: 1300 }],
    ['kb512', { kbps: 512, height: 360, jpeg: 62, period: 1000 }],
  ])
  class Network {
    nextCapture = 0
    budgetMode = ''

    // Charge the actual encoded JSON body, including base64 expansion, even
    // if a later input invalidates the response before the decoder sees it.
    charge(mode, startedAt, bytes) {
      const target = budgets.get(mode)
      if (!target) return
      this.budgetMode = mode
      this.nextCapture = startedAt + Math.ceil((bytes + 512) * 8 / (.75 * target.kbps))
    }

    wait(now, mode) {
      return this.budgetMode === mode ? Math.max(0, this.nextCapture - now) : 0
    }

    level = 2
    slow = 0
    fast = 0
    still = 0
    motion = 0
    responsiveImages = 0
    smallMovingImages = 0
    quiet = false
    changedAt = -Infinity
    activeUntil = -Infinity
    reconnects = 0
    failures = 0
    frames = 0

    resetMotion() {
      this.still = this.motion = this.responsiveImages = this.smallMovingImages = 0
      this.quiet = false
    }

    interact(now) {
      this.activeUntil = now + 1800
      this.resetMotion()
    }

    sample({ now, elapsed, bytes, host, failed = false, androidAuto = false }) {
      if (!failed) {
        if (this.response != null) {
          const delta = Math.abs(elapsed - this.response)
          this.variation = this.variation == null ? delta : (3 * this.variation + delta) / 4
        }
        this.response = elapsed
        this.still = bytes ? 0 : this.still + 1
        // A change of encoding alone can produce a new hash. Keep a quiet
        // board at one size until sustained motion or explicit interaction.
        this.motion = bytes ? this.motion + 1 : 0
        if (this.still >= 3 && now >= this.activeUntil) this.quiet = true
        if (this.motion >= 3) this.quiet = false
      } else this.failures++
      const transfer = bytes >= 1024 && elapsed > 0 ? bytes * 8 / elapsed : undefined
      if (transfer != null) this.goodput = transfer
      const pressure = host?.cpuPercent >= 85 || (host?.freeMiB != null && host.freeMiB < 384)
      // Serial Android captures include a full round trip and the encoder.
      // A small JPEG delivered within the next 2 FPS slot can have very low
      // payload kbps even on a healthy link. Reducing its size compounds this.
      const timely = androidAuto && !failed && !pressure && bytes > 0 && elapsed <= 350
      this.responsiveImages = timely ? this.responsiveImages + 1 : 0
      // Keep resolution backoff independent of cadence. A 510 ms reply
      // already occupies the entire 2 FPS slot, so serial polling need not
      // add another half second. Bound this exception to ~128 kbps of JPEG.
      const small = androidAuto && !failed && !pressure && bytes > 0 && bytes <= 8000 && elapsed <= 700
      this.smallMovingImages = small ? this.smallMovingImages + 1 : 0
      const slow = failed || pressure || elapsed > 900 || (!timely && transfer < 160)
      const fast = !slow && transfer >= 512 && elapsed < 400 && !(this.variation > 180)
      // A quick hash-only reply cannot contradict a slow image transfer.
      // Only a substantive transfer, pressure or a timeout changes evidence.
      if (slow || transfer != null || this.responsiveImages >= 3) {
        this.slow = slow ? this.slow + 1 : 0
        this.fast = fast ? this.fast + 1 : 0
      } else return
      if (now - this.changedAt < 8000) return
      const next = this.slow >= 2 ? Math.max(0, this.level - 1)
        : this.level === 0 && this.responsiveImages >= 4 ? 1
        : this.fast >= 4 ? Math.min(levels.length - 1, this.level + 1) : this.level
      if (next !== this.level) {
        this.level = next
        this.slow = this.fast = 0
        this.changedAt = now
      }
    }

    // Android V2 captures are serial request/response exchanges. Raise the
    // target only after sustained motion and short responses. Hash-only
    // replies must not qualify a slow link for the fastest cadence.
    snapshotPeriod(now, host, load = 0) {
      if (load === 2 || host?.cpuPercent >= 85 || host?.freeMiB < 384) return 1000
      const paced = this.smallMovingImages >= 2 && !(host?.sessions > 1)
      if (this.slow || this.response > 500) return paced ? 500 : 1000
      if (this.still >= 3 && now >= this.activeUntil) return 1000
      // Keep the 240p load cap. A single moving pane can spend the savings
      // on cadence without promoting the resolution or bypassing byte limits.
      if (this.responsiveImages >= 3 && this.level >= 1 && this.response <= 220 &&
          !(this.variation > 140) && !(host?.sessions > 1) && (load === 1 || this.level === 1)) return 200
      if (this.level < 2) return paced || this.responsiveImages >= 2 ? 500 : 1000
      if (load === 1 || this.response > 220 || this.variation > 140 || host?.sessions > 3) return 500
      return this.motion >= 3 && this.response < 100 && this.goodput >= 512 &&
        !(host?.sessions > 1) ? 100 : 200
    }

    plan(now, { mode, height, jpeg }, host) {
      const limited = budgets.get(mode)
      if (limited) {
        const idle = now >= this.activeUntil && this.still >= 3
        return { ...limited, height: Math.min(height, limited.height),
          period: idle ? 4000 : limited.period }
      }
      const manual = ({ saver: 0, balanced: 2, high: 3, custom: 2 })[mode]
      const quiet = manual == null && this.quiet
      const tier = levels[manual ?? (quiet ? Math.min(1, this.level) : this.level)]
      const busy = host?.sessions > 1
      const active = now < this.activeUntil
      // Conserve captures on a still screen. A slow host/link keeps its floor
      // even after a tap. No polling burst while a request is in flight.
      const burst = active && !this.slow && this.response < 350 && tier.period === 1000 && mode !== 'custom'
      const idle = !active && this.still >= 3 && mode !== 'custom'
      const period = burst ? 400 : idle ? Math.max(tier.period, busy ? 4500 : 3000) : tier.period
      return { period, height: mode === 'custom' ? height : Math.min(height, tier.height),
        // Re-encoding a static frame can cost one extra full image. Use the
        // saver quantization while quiet, retaining the 240p text grid.
        jpeg: mode === 'custom' ? jpeg : quiet ? levels[0].jpeg : tier.jpeg }
    }
  }
  globalThis.WutNetwork = Network
})()
