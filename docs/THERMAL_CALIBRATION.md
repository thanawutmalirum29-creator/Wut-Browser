# Thermal headroom calibration

The pressure policy uses actual Android memory, CPU, battery and thermal observations. Starting on API 35, the sampler also reads `PowerManager.getThermalHeadroomThresholds()` beside every headroom observation. API 36 can change these thresholds while the process is running, so they are sampled again rather than treated as a fixed device constant.

The policy accepts a calibration only when LIGHT, MODERATE and SEVERE are all present, every supplied status is a defined nonzero thermal status, every value is finite and positive, values strictly increase with status, and SEVERE equals the platform's normalized value of 1.0. Missing, sparse, invalid or unsupported maps retain the existing 0.5/0.8/1.0 fallback. A headroom of at least 1.0 always means critical pressure. Actual severe thermal status, low-memory signals, protected-document rules and the recovery cooldown remain unchanged.

## Evidence behind this change

The first API 37 run, [48988051452](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48988051452), used the `android-37.0;google_apis;x86_64` revision 8 image and WebView 145.0.7632.218. Its completed two-tab sample passed storage and document checks, but recorded `CONSTRAINED`, an effective resident cap of 2, and a requested cap of 8. Attempts to admit further protected documents then failed. The actual process list contained `android.hardware.thermal-service.example`.

The AOSP example AIDL thermal service reports a skin temperature of 30.1°C and thresholds of 31°C for LIGHT, 32°C for MODERATE and 33°C for SEVERE. The framework normalizes temperatures over the 30°C interval below SEVERE. Those source values produce headroom about 0.9033, below that device's LIGHT threshold about 0.9333 and MODERATE threshold about 0.9667. A universal 0.8 boundary incorrectly treats that source-backed case as constrained.

**The first run did not retain the actual thermal readings or threshold map. Its thermal root cause is therefore an inference from the recorded pressure state, HAL identity and primary sources, not a measured temperature claim.** The subsequent CI run must verify actual sampled inputs and the complete unchanged acceptance suite. No emulator identity exemption or forced test pressure is used.

Debug builds now emit actual sampled metrics, native thresholds and policy reasons under the `WutPressure` logcat tag. Both CI lanes retain bounded `dumpsys thermalservice`, `/proc/meminfo` and system `dumpsys meminfo` captures before and after the run under `resource-provenance/`. Unsupported readings remain null and failed diagnostic commands remain visible in their files. These diagnostics do not alter policy inputs or decide test success.

## Measured follow-up: CI48991152329

The API37 run at source `207e1ef3b7a839a1111c8ac506f89369db63998b` retained actual `WutPressure` observations: thermal status **0**, headroom **0.9033333659**, native LIGHT **0.9333333373**, MODERATE **0.9666666389** and SEVERE **1.0**. The calibrated policy reported **NORMAL**. The captured total device RAM was **4,103,208,960 bytes**. These are measured emulator conditions; they do not retroactively establish the missing readings from the first failed run, represent a physical phone, or prove game-memory savings.

The unchanged full instrumentation suite passed **47 of 55 methods**, with **8 expected phase/optional-smoke skips and no failures or incomplete tests**. It exercised all shared/independent 2/4/8 populations and real profile operations. The overall job subsequently failed in the separate profile-upgrade seed because the test compared two different JSON slash-escape representations of the same URL. That test decoding repair and a successful complete new workflow remain required; the full-suite success alone is not release approval.

## Primary references

- [PowerManager API, including getThermalHeadroomThresholds](https://developer.android.com/reference/android/os/PowerManager#getThermalHeadroomThresholds()) — API 35; device-specific status thresholds and API 36 changes.
- [Android thermal guidance](https://developer.android.com/games/optimize/adpf/thermal) — equal headroom values may correspond to different throttling statuses on different devices.
- [AOSP example AIDL thermal HAL](https://android.googlesource.com/platform/hardware/interfaces/+/refs/heads/main/thermal/aidl/default/Thermal.cpp) — example sensor and temperature thresholds.
- [AOSP ThermalManagerService](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/services/core/java/com/android/server/power/ThermalManagerService.java) — temperature normalization and per-status headroom thresholds.

The unit cases cover this calibration, status boundaries, invalid and incomplete native maps, severe and memory precedence, and recovery cooldown. Runtime profile counts, native deletion and migration assertions are unchanged.
