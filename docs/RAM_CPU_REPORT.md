# RAM and CPU evidence

## Current conclusion

The v0.1.0 baseline has usable measurements from an actual Android emulator run. The adaptive version's device measurements are pending. **No RAM reduction, CPU improvement, battery saving, thermal improvement or game-FPS gain is claimed yet.**

The numbers below describe the app/instrumentation process while rapidly switching controlled local fixture tabs. They are not total WebView memory, per-tab memory, idle usage, sustained gameplay usage, or physical-phone results.

## Reproducible baseline

| Field | Observed value |
| --- | --- |
| Date | 12 December 2026, Asia/Bangkok |
| Source | `1f26ac68cc362e54413c23938d0af0d133d7319e` |
| Workflow | [Run 48968717500](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48968717500) |
| Device job | `150614398747`, successful |
| Device | `sdk_gphone64_x86_64`, Android 35 / API 35 |
| Runner | Ubuntu KVM, Google APIs x86_64 emulator, Pixel 2 profile, configured RAM 4096M |
| Rendering environment | Emulator with SwiftShader; not a phone GPU measurement |
| WebView | `com.google.android.webview` `124.0.6367.219` |
| Workload | Packaged `https://appassets.androidplatform.net/test/index.html`, no game-server stress |
| Tab sequence | 1, 2, 4, 8 resident tabs; 100 switches at each count, 400 total |
| Assertions | Same WebView objects and same fixture document instance IDs after switching |
| Evidence | [Device artifact 16613884630](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48968717500/artifacts/16613884630) |
| Artifact size | 1,062,477 bytes |
| Artifact SHA-256 | `c2ac444e388b0a746c33d96bfef893194ba7e049f5dccd2e92cc2a2b25f023cb` |

The measurements are in `evidence/main-suite-metrics.json`, under `tabs_and_switches.samples`. The same entries survive in `evidence/device-test-evidence.json`, which also includes the separate storage persistence and upgrade results. The raw instrumentation status log, parsed JUnit XML/JSON, WebView provider report, actual rendered fixture screenshot and diagnostic dumps are in the same artifact.

## Measured tab-switch workload

| Resident tabs | Switches | Measured wall time | App CPU time delta | CPU, one logical core = 100% | App/instrumentation PSS | PSS in MiB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 100 | 4,017 ms | 3,360 ms | 83.64% | 218,347 KB | 213.23 MiB |
| 2 | 100 | 4,627 ms | 4,998 ms | 108.02% | 220,950 KB | 215.77 MiB |
| 4 | 100 | 4,408 ms | 4,499 ms | 102.06% | 215,363 KB | 210.32 MiB |
| 8 | 100 | 4,389 ms | 4,799 ms | 109.34% | 220,271 KB | 215.11 MiB |

CPU is calculated from real `Process.getElapsedCpuTime()` deltas divided by monotonic `SystemClock.elapsedRealtime()` deltas. The interval includes the switching loop, a main-loop idle synchronization, and a 500 ms minimum settling interval. A process using more than one core can exceed 100% under this convention. These approximately four-second busy intervals cannot establish a sustained CPU average or battery cost.

PSS comes from `Debug.getMemoryInfo().totalPss`. MiB values divide the reported KB by 1024. PSS apportions shared pages and is sampled after each scenario's document-identity checks. It is not a peak allocation measurement. The rows are sequential observations in one process, with allocator reuse, caches and garbage collection; the four-tab row being lower than the two-tab row does not mean four tabs intrinsically use less memory.

The AndroidJUnitRunner operates in the target process, so these measurements include instrumentation overhead. Chromium's out-of-process renderers are excluded. The difference between the one-tab and eight-tab rows must **not** be used to estimate the memory cost of seven extra game tabs.

### Separate post-suite snapshot

After the suite and versionCode 1 → 2 update verification, the runner relaunched the controlled fixture and confirmed its visible UI text before capture. `evidence/app-memory-after.txt` reports main-process PSS of **144,358 KB (140.97 MiB)** and one WebView. `evidence/controlled-test-screen.png` shows the rendered fixture and browser controls.

This snapshot occurs in a different process phase and does not include the same active instrumentation workload. Its lower value is not an optimization result and is not compared with the switching table.

## Verification attached to these measurements

The ordinary device suite reports **14 tests: 10 passed, 0 failed, 4 skipped, with runner completion confirmed**. One skip is unsupported per-profile clearing on this WebView; three are upgrade methods that run only in their explicit phases. The seed, fresh-process preflight and higher-version install verification each separately report one passed test and zero skips.

The preflight and upgrade observations contain identical cookie, localStorage, IndexedDB and CacheStorage markers in the same actual isolated WebView profile. Encrypted tab/settings/favorite metadata also survived. The seed fixture remained alive for ten seconds before process termination because Chromium persists web storage asynchronously. This is an explicit durability-test condition, not a guarantee for writes immediately followed by a process kill.

The earlier run `48967744359` must not be used as a performance baseline: its UTP runner uninstalled the app before metric collection, so the supposed metric file contained a missing-file error. The corrected run above uses direct AndroidJUnitRunner invocation and collects app-private evidence before cleanup.

## Adaptive comparison: pending execution

| Measure | v0.1.0 baseline | Adaptive version |
| --- | --- | --- |
| Main-process busy-switch PSS/CPU | Actual samples above | Pending actual device run |
| Verified renderer PSS/CPU | Not collected in this baseline | Collector implemented; attribution must be verified from its actual output |
| Lazy metadata allocation | Baseline did not test the new budget | Dedicated integration case implemented, pending execution |
| Critical game protection / ordinary eviction | Baseline synthetic trim case only | Real WebView policy integration case implemented, pending execution |
| Twenty open/close cycles | Single ownership-release case only | Repeated-cycle measurements implemented, pending execution |
| Actual v0.1.0 → v0.1.1 source migration | Baseline seed and same-source versionCode bump passed | Separate pinned-source migration gate implemented, pending execution |
| 30 / 60 / 120 minute session | Not run | Not run |
| Physical low-memory phone / thermal throttling | Not run | Not run |
| Wolvesville login and gameplay performance | Not tested | Not tested |

The adaptive identity matrix preserves the baseline's local fixture and 100-switch sequence. It explicitly requests CUSTOM resident cap 8 so AUTO's conservative budget does not change the scenario. Each adaptive sample records the effective budget and measured pressure. A successful matched scenario can compare retained-view browser overhead under those conditions; it cannot by itself demonstrate AUTO memory savings.

The optional one-page official Wolvesville smoke retains `evidence/official-game-smoke/interval.json` for correlation with process samples. That interval includes navigation, rendering allowance and screenshot capture, with no login or gameplay. A CPU sampling interval can cross phase boundaries, and shared browser/renderer process costs are not attributed solely to the game.

To measure AUTO's effect, perform a separate matched workload with recorded hardware conditions, ordinary versus game-marked tabs, visibility, settings, admitted/deferred counts and thermal/power state. Do not protect a fixture in one run and leave it reclaimable in another without reporting that change. Keep any long-duration runs on the owned fixture.

## Main-process and renderer attribution

The adaptive runner includes `scripts/collect-process-metrics.py`, a read-only adb sampler with a ten-second interval. It retains raw process lists, service bindings, CPU dumps and per-PID memory dumps, plus `samples.jsonl`.

A renderer is attributed only when the same live service block names its app process and contains a client binding to the exact Wut Browser main-process PID. Process names must agree with `ps`, and `dumpsys meminfo` must independently identify the same PID and name before its memory value is accepted. An unrecognized dump format, absent binding, missing process or identity mismatch produces an unavailable value. A process name containing “WebView” alone is insufficient.

The collector keeps main and renderer samples separate. If `/proc/PID/stat` is readable and the device supplies `getconf CLK_TCK`, it calculates one-core CPU percentages from consecutive real user/system tick counters. The PID, process name and process start counter identify the same process lifetime. No tick frequency is assumed when the command is unavailable. The host's monotonic read midpoints define the observed interval, and adb read latency is recorded; these measurements have polling/transport overhead.

The separate dumpsys CPU value belongs to the interval printed by Android's `dumpsys cpuinfo`; that window can be stale and is not assumed to cover the collector's polling interval. In the baseline's post-suite dump, it describes an earlier boot interval and contains no current Wut process, so it supplies no additional app CPU sample. Polling can miss short peaks and changes between samples. The collector does not attribute a renderer to an individual tab, profile, game or JavaScript task.

The baseline lacks equivalent verified renderer samples, so a renderer before/after claim requires another matched baseline run. Neither a stable WebView count nor a flat PSS trend proves the absence of retained Activities, native leaks or renderer leaks. A physical-device heap/Perfetto investigation remains necessary for that conclusion.

## Reading performance labels

The app's Choreographer metric measures UI callback cadence only. It is not game FPS or a count of frames actually presented by the compositor. No game frame-rate number is inferred from the measurements above. Unsupported thermal, battery, renderer or frame measurements must remain unavailable instead of being filled with targets or illustrative values.
