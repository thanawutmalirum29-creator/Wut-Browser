/** Presentation policy for Wut-owned drawing only. It owns no game/Worker handles. */
export type PresentationMode = 'auto' | 'battery' | 'balanced' | 'performance';
export type PresentationTarget = 15 | 30 | 60;
export interface OwnedDeviceHints { hardwareConcurrency: number | null; deviceMemory: number | null }
export interface OwnedFrameObservation {
  nowMs: number;
  /** Gap between native rAF callbacks, not the interval between throttled paints. */
  rafGapMs: number | null;
  /** Measured synchronous own drawing time; null means no measurement, not zero. */
  drawDurationMs: number | null;
  visible: boolean;
}
export interface PresentationSnapshot {
  mode: PresentationMode; target: PresentationTarget; autoTarget: 15 | 30; hintTarget: 15 | 30;
  liveInstances: number; visible: boolean; hints: Readonly<OwnedDeviceHints>; reason: string;
  sampleCount: number; observedWindowMs: number; rejectedSamples: number;
  measured: { rafGapP90Ms: number | null; drawDurationP90Ms: number | null; rafSamples: number; drawingSamples: number };
  pressureSinceMs: number | null; recoverySinceMs: number | null; lastChangeMs: number | null;
  unavailable: { totalProcessMemoryBytes: null; gpuDurationMs: null; thermalStatus: null; externalGameFps: null };
}
export interface OwnedPresentationPolicy {
  choose(mode: PresentationMode, liveInstances: number): Readonly<PresentationSnapshot>;
  getTarget(): PresentationTarget;
  observe(sample: OwnedFrameObservation): Readonly<PresentationSnapshot>;
  reset(reason?: string): Readonly<PresentationSnapshot>;
  getState(): Readonly<PresentationSnapshot>;
}
export const OWNED_PRESENTATION_LIMITS = Object.freeze({
  windowMs: 2000, maxSamples: 180, assessmentIntervalMs: 250, minimumSamples: 12,
  sparsePressureMinimumSamples: 3, sparsePressureMinimumWindowMs: 1000,
  pressureHoldMs: 2000, recoveryHoldMs: 8000, discontinuityMs: 5000,
  referenceBudgetMs: 1000 / 30,
  pressureRafGapMs: 45, pressureDrawingMs: 20,
  recoveryRafGapMs: 37.5, recoveryDrawingMs: 10,
});

/** Browser-provided coarse hints only. Unavailable, invalid or throwing values stay null. */
export function readOwnedDeviceHints(source: { hardwareConcurrency?: unknown; deviceMemory?: unknown } | null = typeof navigator === 'undefined' ? null : navigator): OwnedDeviceHints {
  let hardwareConcurrency: unknown, deviceMemory: unknown;
  try { hardwareConcurrency = source?.hardwareConcurrency; } catch { /* unavailable */ }
  try { deviceMemory = source?.deviceMemory; } catch { /* unavailable */ }
  return {
    hardwareConcurrency: typeof hardwareConcurrency === 'number' && Number.isSafeInteger(hardwareConcurrency) && hardwareConcurrency > 0 ? hardwareConcurrency : null,
    deviceMemory: typeof deviceMemory === 'number' && Number.isFinite(deviceMemory) && deviceMemory > 0 ? deviceMemory : null,
  };
}

type Sample = { at: number; raf: number | null; draw: number | null };
const percentile90 = (values: number[]): number | null => values.length ? values.sort((a, b) => a - b)[Math.ceil(values.length * 0.9) - 1]! : null;
const manualTargets = { battery: 15, balanced: 30, performance: 60 } as const;

export function createOwnedPresentationPolicy(input: OwnedDeviceHints = readOwnedDeviceHints()): OwnedPresentationPolicy {
  const hints = Object.freeze(readOwnedDeviceHints(input));
  let mode: PresentationMode = 'auto', liveInstances = 0, visible = true;
  let autoTarget: 15 | 30 = 30, hintTarget: 15 | 30 = 30, reason = 'auto-default';
  let samples: Sample[] = [], rejectedSamples = 0, lastNow: number | null = null, assessedAt: number | null = null;
  let pressureSince: number | null = null, recoverySince: number | null = null, lastChange: number | null = null;
  let measured: PresentationSnapshot['measured'] = { rafGapP90Ms: null, drawDurationP90Ms: null, rafSamples: 0, drawingSamples: 0 };
  const target = (): PresentationTarget => mode === 'auto' ? autoTarget : manualTargets[mode];
  function snapshot(): Readonly<PresentationSnapshot> {
    return Object.freeze({ mode, target: target(), autoTarget, hintTarget, liveInstances, visible, hints, reason,
      sampleCount: samples.length, observedWindowMs: samples.length > 1 ? samples.at(-1)!.at - samples[0]!.at : 0,
      rejectedSamples, measured: Object.freeze({ ...measured }), pressureSinceMs: pressureSince,
      recoverySinceMs: recoverySince, lastChangeMs: lastChange,
      unavailable: Object.freeze({ totalProcessMemoryBytes: null, gpuDurationMs: null, thermalStatus: null, externalGameFps: null }),
    });
  }
  function clearHistory(why: string) {
    samples = []; lastNow = null; assessedAt = null; pressureSince = null; recoverySince = null;
    measured = { rafGapP90Ms: null, drawDurationP90Ms: null, rafSamples: 0, drawingSamples: 0 };
    reason = why;
    // A visibility toggle or timestamp discontinuity is not evidence of recovery.
    // Preserve the selected/manual cadence and any previous Auto reduction.
  }
  function hintedTarget(count: number): 15 | 30 {
    const cores = hints.hardwareConcurrency, memory = hints.deviceMemory;
    if (count >= 2 && (cores !== null && cores <= 2 || memory !== null && memory <= 2)) return 15;
    if (count >= 4 && (cores !== null && cores <= 4 || memory !== null && memory <= 4)) return 15;
    return 30;
  }
  function assess(now: number) {
    const raf = samples.flatMap(sample => sample.raf === null ? [] : [sample.raf]);
    const draw = samples.flatMap(sample => sample.draw === null ? [] : [sample.draw]);
    measured = { rafGapP90Ms: percentile90(raf), drawDurationP90Ms: percentile90(draw), rafSamples: raf.length, drawingSamples: draw.length };
    const denseWindow = samples.length >= OWNED_PRESENTATION_LIMITS.minimumSamples;
    // Severe native callback slowdown can leave fewer than 12 samples in 2 s.
    // Only pressure may use this path: multiple measured slow gaps must span
    // real observed time. A single stall, unknown gap or mixed window cannot.
    const sparsePressureWindow = samples.length >= OWNED_PRESENTATION_LIMITS.sparsePressureMinimumSamples &&
      samples.at(-1)!.at - samples[0]!.at >= OWNED_PRESENTATION_LIMITS.sparsePressureMinimumWindowMs &&
      raf.length === samples.length && raf.every(gap => gap > OWNED_PRESENTATION_LIMITS.pressureRafGapMs);
    if (mode !== 'auto' || !liveInstances || !denseWindow && !sparsePressureWindow) { pressureSince = null; recoverySince = null; return; }
    const pressure = measured.rafGapP90Ms !== null && measured.rafGapP90Ms > OWNED_PRESENTATION_LIMITS.pressureRafGapMs ||
      measured.drawDurationP90Ms !== null && measured.drawDurationP90Ms > OWNED_PRESENTATION_LIMITS.pressureDrawingMs;
    const recovery = denseWindow && raf.length >= 8 && draw.length >= 4 && measured.rafGapP90Ms !== null && measured.drawDurationP90Ms !== null &&
      measured.rafGapP90Ms <= OWNED_PRESENTATION_LIMITS.recoveryRafGapMs && measured.drawDurationP90Ms <= OWNED_PRESENTATION_LIMITS.recoveryDrawingMs;
    if (pressure) {
      recoverySince = null; pressureSince ??= now;
      if (autoTarget === 30 && now - pressureSince >= OWNED_PRESENTATION_LIMITS.pressureHoldMs) {
        autoTarget = 15; lastChange = now; reason = 'sustained-own-frame-pressure';
      }
    } else {
      pressureSince = null;
      if (autoTarget === 15 && hintTarget === 30 && recovery) {
        recoverySince ??= now;
        if (now - recoverySince >= OWNED_PRESENTATION_LIMITS.recoveryHoldMs) {
          autoTarget = 30; lastChange = now; reason = 'sustained-own-frame-recovery'; recoverySince = null;
        }
      } else recoverySince = null;
    }
  }
  return {
    choose(nextMode, count) {
      if (!['auto', 'battery', 'balanced', 'performance'].includes(nextMode)) throw new TypeError('unknown-presentation-mode');
      if (!Number.isSafeInteger(count) || count < 0) throw new TypeError('invalid-live-instance-count');
      if (nextMode === mode && count === liveInstances) return snapshot();
      const before = target(), at = lastNow; mode = nextMode; liveInstances = count;
      clearHistory(mode === 'auto' ? 'auto-workload-changed' : `manual-${mode}`);
      hintTarget = hintedTarget(count);
      if (hintTarget === 15) { autoTarget = 15; if (mode === 'auto') reason = 'coarse-hints-with-live-instances'; }
      // A lower instance count alone never immediately raises a reduced Auto target.
      if (target() !== before) lastChange = at;
      return snapshot();
    },
    getTarget: target,
    observe(sample) {
      if (!sample || !Number.isFinite(sample.nowMs) || sample.nowMs < 0 || typeof sample.visible !== 'boolean') { rejectedSamples++; clearHistory('invalid-observation'); return snapshot(); }
      if (!sample.visible) { if (visible || samples.length) clearHistory('page-hidden'); visible = false; return snapshot(); }
      let gap = sample.rafGapMs;
      if (!visible) { clearHistory('page-visible'); gap = null; }
      visible = true;
      const validGap = gap === null || typeof gap === 'number' && Number.isFinite(gap) && gap > 0 && gap <= OWNED_PRESENTATION_LIMITS.discontinuityMs;
      const validDraw = sample.drawDurationMs === null || typeof sample.drawDurationMs === 'number' && Number.isFinite(sample.drawDurationMs) && sample.drawDurationMs >= 0 && sample.drawDurationMs <= OWNED_PRESENTATION_LIMITS.discontinuityMs;
      if (!validGap || !validDraw || gap === null && sample.drawDurationMs === null) { rejectedSamples++; clearHistory('invalid-observation'); return snapshot(); }
      if (lastNow !== null && sample.nowMs <= lastNow) { rejectedSamples++; clearHistory('non-monotonic-observation'); return snapshot(); }
      if (lastNow !== null && sample.nowMs - lastNow > OWNED_PRESENTATION_LIMITS.discontinuityMs) { clearHistory('observation-discontinuity'); gap = null; }
      lastNow = sample.nowMs;
      samples.push({ at: sample.nowMs, raf: gap, draw: sample.drawDurationMs });
      const cutoff = sample.nowMs - OWNED_PRESENTATION_LIMITS.windowMs;
      while (samples.length && samples[0]!.at < cutoff) samples.shift();
      if (samples.length > OWNED_PRESENTATION_LIMITS.maxSamples) samples.splice(0, samples.length - OWNED_PRESENTATION_LIMITS.maxSamples);
      if (assessedAt === null || sample.nowMs - assessedAt >= OWNED_PRESENTATION_LIMITS.assessmentIntervalMs) { assessedAt = sample.nowMs; assess(sample.nowMs); }
      return snapshot();
    },
    reset(why = 'visibility') { clearHistory(why); return snapshot(); },
    getState: snapshot,
  };
}
