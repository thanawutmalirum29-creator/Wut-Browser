# Owned runtime presentation policy

This module adjusts how often Wut draws its own runtime output. It does not stop,
destroy or reload game Workers, reject additional instances, or control an
external website. The module and a disposable browser sampling page have been
tested; this report does not by itself establish the integrated runtime UI or a
physical device result.

## Inputs and decisions

`src/runtime/adaptive.ts` exports `readOwnedDeviceHints()` and
`createOwnedPresentationPolicy(hints)`. A policy exposes
`choose(mode, liveInstances)`, `getTarget()`, `observe(sample)`, `reset(reason)`
and `getState()`. The policy owns no DOM, Worker, network, storage or timer handle.

| Choice | Presentation target | What can change it |
| --- | --- | --- |
| Auto | Starts at 30 draws/second; can reduce to 15 | Exposed coarse device hints under instance load, or sustained measured pressure in Wut's own drawing |
| Battery | 15 draws/second | Another explicit choice |
| Balanced | 30 draws/second | Another explicit choice |
| Performance | 60 draws/second | Another explicit choice |

These are scheduling targets. They are not measured game FPS, a promise that the
browser will deliver that rate, or a limit on the number of open games.

Auto uses available `hardwareConcurrency` and `deviceMemory` values only as
coarse hints. At two or more live instances, an exposed value of at most two
logical processors or two GiB lowers the presentation target to 15. At four or
more instances, the corresponding threshold is four. Missing, invalid or
throwing properties stay `null`. Unknown hardware does not create an instance
limit. Reducing the live instance count does not immediately undo a previous
reduction: fresh stable timing evidence is required.

The browser can report fewer logical processors than the hardware provides;
`deviceMemory` is deliberately coarsened and clamped. Neither value measures
current available memory or thermal pressure. See the primary API references for
[hardwareConcurrency](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/hardwareConcurrency)
and [deviceMemory](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/deviceMemory).

## Timing contract and hysteresis

Call `observe({ nowMs, rafGapMs, drawDurationMs, visible })` with a monotonic
timestamp, the gap between **native** `requestAnimationFrame` callbacks, and the
measured synchronous duration of Wut's own drawing calls. A callback where no
drawing was measured must pass `drawDurationMs: null`. Do not use the deliberately
throttled interval between paints as the native callback gap. Do not count time
awaiting a Worker or Promise as synchronous drawing or GPU execution.

| Bound or condition | Value |
| --- | --- |
| Recent sample window | At most 2 seconds and 180 samples |
| Assessment interval | At least 250 ms between assessments |
| Initial sample count | At least 12 observations |
| Pressure condition | 90th percentile native callback gap above 45 ms, or own drawing duration above 20 ms |
| Pressure hold before 30 → 15 | At least 2 seconds of sustained pressure assessments |
| Recovery condition | At least 8 callback-gap and 4 drawing measurements; 90th percentiles at most 37.5 ms and 10 ms respectively |
| Recovery hold before 15 → 30 | At least 8 seconds of consecutive clean assessments, with the coarse hint target also permitting 30 |
| Timestamp discontinuity | A gap above 5 seconds clears timing history |

An isolated stall does not establish sustained pressure. Neutral or invalid
measurements interrupt a recovery streak. Invalid samples and non-monotonic
timestamps clear history instead of allowing an unobserved interval to satisfy a
hold. A visibility reset clears old timing evidence while preserving the explicit
manual choice and a previously reduced Auto target. The first callback gap after
a hidden page becomes visible is excluded. The caller should also reset its own
previous-callback timestamp on a visibility change.

The timing sources have deliberate limits:
[requestAnimationFrame](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)
depends on browser scheduling and display refresh and is commonly paused in
background pages. [performance.now()](https://developer.mozilla.org/en-US/docs/Web/API/Performance/now)
provides a monotonic duration source; timing around a drawing API call does not
measure when GPU work completes.

Every snapshot records the selected mode, current target, reason, exposed hints,
live count, bounded measurement counts and percentiles. The following unmeasured
fields remain `null`: `totalProcessMemoryBytes`, `gpuDurationMs`, `thermalStatus`
and `externalGameFps`. The module does not invent them from a browser name, canvas
size, instance count or timing result.

## Actual validation

On 12 December 2026, the strict TypeScript check passed. The complete harness
passed **107 assertions**: 69 assertions in nine policy cases, two final source
stability checks, and 12 actual browser assertions in each of three engines.
The policy cases cover manual overrides, missing hints, coarse-hint load,
isolated and sustained stalls, delayed recovery, neutral/invalid interruptions,
visibility, clock discontinuities, bounded history and missing drawing samples.

The browser phase served the same policy module from an owned loopback origin.
It measured actual native callbacks and `performance.now()` around owned
Canvas2D drawing plus a bounded synchronous drawing loop. All engines began at
Auto 30, reduced to 15 under sustained measured work, and recovered to 30 only
after the clean hold. There were no page errors or off-origin requests.

| Actual engine | Stress phase until target 15 | Observed clean recovery hold | Result |
| --- | ---: | ---: | --- |
| Chromium 151.0.7922.34 | 2,282.8 ms | 8,183.0 ms | Passed |
| Firefox 153.0 | 2,349.6 ms | 8,216.8 ms | Passed |
| Playwright WebKit / Linux WPE 26.5 | 2,447.0 ms | 8,031.0 ms | Passed |

The recovery hold begins after the recent window satisfies the clean criteria,
so the complete recovery phase is longer. Linux WPE is separate from Safari on
macOS, iPhone and iPad. Those physical/installed environments were not tested by
this harness. The diagnostic page does not establish integrated game rendering,
Worker lifecycle, battery savings or thermal behavior.

The complete report, raw timing samples and three screenshots are in the task
evidence directory `web-test-tools/runtime-adaptive-real/`. Its `report.json`
SHA-256 is
`a3a2de0d5a6d7a9cc6450dfae2d58c6e232bff5cc87becf49afa0e461f071238`.
It records 18:28:44–18:29:28 UTC and these unchanged source hashes:

| Source | SHA-256 |
| --- | --- |
| `src/runtime/adaptive.ts` | `59edbf23fbc75e105c883d677ac9b05ccb48a95c6fc9a6d590a5b7fff8dc445c` |
| `tests/runtime-adaptive.mjs` | `46fd1cef041a06739e947945f205ab90a3bbbcc4cce5f0a828bcc06a9862ae30` |

Run the nine policy cases with Node 24 and the project's installed dependencies:

```sh
node tests/runtime-adaptive.mjs
```

Set `WUT_ADAPTIVE_BROWSER_DEMO=1` to include all three installed browser engines.
`WUT_RUNTIME_ADAPTIVE_EVIDENCE` selects the output directory. Optional
`WUT_TEST_CHROMIUM_EXECUTABLE`, `WUT_TEST_FIREFOX_EXECUTABLE` and
`WUT_TEST_WEBKIT_EXECUTABLE` select qualified local executables;
`WUT_TEST_ENGINES` can select a subset, which must be reported as a subset. Node's
TypeScript stripping is used only by the harness and emits its experimental API
warning. No production dependency or browser security setting is changed.

## สรุปภาษาไทย

นโยบายนี้ปรับความถี่การวาดภาพของโปรแกรมที่ Wut เป็นเจ้าของเท่านั้น โหมด Auto
เริ่มที่เป้าหมาย 30 ครั้งต่อวินาที และลดเป็น 15 เมื่อข้อมูลอุปกรณ์แบบหยาบร่วมกับ
จำนวนโปรแกรม หรือเวลาวาดภาพที่วัดจริง แสดงภาระต่อเนื่อง การกลับไป 30 ต้องมีช่วง
เวลาที่วัดได้ว่าปกติต่อเนื่องอย่างน้อย 8 วินาที โหมด Battery / Balanced /
Performance เป็นตัวเลือกของผู้ใช้ที่ 15 / 30 / 60 ตามลำดับ

โมดูลนี้ไม่ปิด Worker ไม่รีโหลดเกม และไม่จำกัดจำนวนเกมที่เปิด ข้อมูล RAM ทั้งระบบ
เวลา GPU อุณหภูมิ และ FPS ของเว็บไซต์ภายนอกที่วัดไม่ได้จะแสดงเป็น `null`
เป้าหมายการวาดภาพไม่ใช่คำรับรองว่าเกมจะทำ FPS ได้ตามนั้น

การทดสอบโมดูลและหน้า Canvas2D ที่สร้างเองผ่านจริง 107 ข้อใน Chromium 151,
Firefox 153 และ Linux WPE 26.5 ผลนี้ยังไม่ใช่การทดสอบ Safari บน iPhone/iPad
หรือ PWA ที่ติดตั้งบนอุปกรณ์จริง และไม่ใช่หลักฐานว่าเกมภายนอกจะใช้ RAM หรือ
แบตเตอรี่น้อยลง
