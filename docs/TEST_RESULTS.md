# Wut Browser v0.1.1 — actual verification record

Date: 2026-12-12 (Asia/Bangkok). This report separates executed checks from planned or unavailable validation. A compiled test is not a passed device test.

## Local v0.1.1 checks

| Check | Recorded outcome |
| --- | --- |
| Core JVM tests | **25 passed, 0 failed** (8 browser policy, 7 adaptive policy, 10 pressure tracker) |
| APK-update JVM tests | **3 passed, 0 failed** |
| Debug and dedicated-key signed release assembly | **Passed** |
| Debug and release Android Lint | **Passed with no errors**; warnings retained in build reports |
| Android test APK compilation | **Passed** for adaptive, retained-view, profile, file-picker, process-recovery and upgrade cases, including the pinned-source migration method |
| Local Android instrumentation execution | **Not run**: this host has no KVM; the bounded software-emulator attempt did not finish booting |
| Adaptive Android CI execution | Pending the exact current-source run; do not count implementation as a device-test pass |

The local signed build uses the same dedicated Wut certificate intended for both preview releases. Public SHA-256 certificate fingerprint: `ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71`. The Release asset checksum is independent and must be read from that Release's `SHA256SUMS`.

## Verified v0.1.0 baseline

[Baseline run 48968717500](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48968717500), source `1f26ac68cc362e54413c23938d0af0d133d7319e`, passed build and controlled device jobs on API 35 / WebView 124.0.6367.219.

- Ordinary suite: **14 tests, 10 passed, 4 skipped, 0 failed**. Skips were unsupported full-profile clearing and three intentionally separate upgrade phases.
- Seed, same-version fresh-process preflight, and higher-version install-r verification: **one passed test in each phase**.
- 1/2/4/8 tabs, **100 switches at each count**, retained existing WebView/document identities.
- Supported profile cookie/localStorage/IndexedDB/CacheStorage isolation and sharing, split/rotation, foreground/background and injected memory pressure, renderer termination/recovery and encrypted persistence checks passed.
- The storage seed ran normally for **10 seconds** before process-stop preflight. This is not a guarantee for an immediate kill after a fresh web-storage write.
- That package replacement used **baseline source in both APKs with a debug signer**, versionCode 1 to 2. It is separate from the new baseline-source to adaptive-source migration gate.

Raw selected measurements/provenance are retained in [EVIDENCE_V0_1_0.json](EVIDENCE_V0_1_0.json). See [RAM_CPU_REPORT.md](RAM_CPU_REPORT.md) for the actual baseline numbers and measurement boundaries. The earlier failed run is documented in the v0.1.0 tag's full report; it is not substituted for the corrected passing run.

## External game observation

The official browser-play link is `https://www.wolvesville.com/?play`. Authorized email sign-in reached the lobby in the development session's **cloud Chrome browser**. This does not verify Android WebView login or gameplay. Player credentials, account identifiers and tokens are excluded from repository evidence.

An optional one-page official Android smoke is implemented behind an explicit workflow-dispatch input. It opens one official URL without clicks, credentials or gameplay. Its results are recorded separately from the controlled fixture suite and must not be described as successful login or a completed match.

## Remaining acceptance work

- Real low-end phones, physical thermal/battery behavior and real OS low-memory killing.
- Sustained 30/60/120-minute game sessions, memory-leak analysis, cumulative CPU/battery comparison and game reconnect after actual network loss.
- Android game login, completed matches, provider-specific Google/OAuth and native callback flows.
- Full camera/microphone/location acceptance, external mouse/keyboard and accessibility coverage.
- Modern WebView full-profile-clearing capability on a provider that supports the API.
- Production-release-signer in-place upgrade on a physical device. Debug-signer emulator migrations answer narrower questions.

No synthetic metric is displayed as a real measurement. Injected pressure states test policy decisions; they do not simulate physical heat. UI frame callbacks do not measure game FPS, and main-process PSS/CPU do not include every renderer or establish per-game attribution.
