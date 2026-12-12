# RAM and CPU evidence

## Released v0.1.3 observations — 13 December 2026

These observations belong to the exact release source `f878fd6e770963c336ff9739f97ca1493b086d7b` in successful [full CI 49013782478](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49013782478). Its canonical lane used API37 / WebView145.0.7632.218, Google APIs x86_64, a Pixel2 emulator and configured 4096M RAM. The full suite passed 52 of 60, with seven separately exercised upgrade methods and one opt-in official-game smoke skipped in the ordinary suite. Both device lanes and [signed release 49016293729](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49016293729) subsequently passed; this section supersedes the older unqualified-run measurements as the current release checkpoint.

The same owned HTTPS fixture ran 100 switches in each shared/independent 2/4/8-view population, 600 switches total. Every row recorded NORMAL measured pressure, requested/effective resident cap 8, the requested resident view count, and retained native views/document identities. Memory reads were independently reconciled with every included PID's original process list, `meminfo` identity/PSS and exact app-client service binding. The public [controlled evidence archive](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.1.3/controlled-device-evidence.zip) preserves the raw inputs under `canonical/evidence/independent-session-metrics/`; the compact [memory receipt](evidence/v0.1.3-release/memory-provenance.json) contains the reported values and provenance.

| Profile arrangement | Resident views | App plus instrumentation PSS, MiB | Verified renderer PSS, MiB | Observed sum, MiB | Verified renderer PIDs | Main CPU, one core = 100% |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Shared | 2 | 271.95 | 168.71 | 440.66 | 6 | 104.19% |
| Shared | 4 | 265.27 | 126.57 | 391.84 | 3 | 99.51% |
| Shared | 8 | 289.34 | 89.05 | 378.39 | 1 | 99.37% |
| Independent | 2 | 277.60 | 121.92 | 399.52 | 3 | 114.01% |
| Independent | 4 | 264.79 | 153.64 | 418.43 | 5 | 124.22% |
| Independent | 8 | 272.17 | 190.48 | 462.64 | 8 | 109.22% |

Underlying KiB tuples `(main, renderer, sum)` in table order are `(278472,172760,451232)`, `(271635,129609,401244)`, `(296288,91183,387471)`, `(284261,124844,409105)`, `(271144,157328,428472)` and `(278699,195048,473747)`. MiB is KiB divided by 1024. Each memory capture spans approximately 333–1814 ms rather than one atomic instant. Main CPU percentages are the recorded process CPU-time delta divided by each 100-switch wall interval: `(6520/6258)`, `(6329/6360)`, `(6262/6302)`, `(7934/6959)`, `(9036/7274)` and `(8317/7615)` milliseconds, multiplied by 100. They include instrumentation and switching work; renderer CPU and game-only CPU are not inferred.

These are sequential warm-process observations with allocator/GC history, preceding fixtures and some still-bound renderer processes. The number of attributed renderer PIDs therefore need not equal the number of live tabs. The sum includes only the main process and the renderer PIDs actually verified through service/process identity; it is not total-device RAM, a peak, or all graphics/driver costs. The non-monotonic shared rows do not demonstrate optimization, a fixed cost per profile or memory savings for a game.

The separate game-protection fixture recorded main/renderer/sum PSS of **267.76 / 138.84 / 406.60 MiB before** its controlled policy transition and **266.60 / 140.21 / 406.82 MiB after**, with four verified renderer PIDs in each observation. Its lifecycle/storage assertions passed. These numbers are supporting observations of protected owned documents, not a RAM-reduction result, a physical thermal test or an actual Android low-memory kill.

The original kernel report gives device `MemTotal` **4,007,040 KiB (3,913.125 MiB)**, separate from process PSS. The initial device-wide `dumpsys meminfo` timed out and is explicitly **unavailable**, not zero. Emulator thermal HAL values are recorded in the raw archive but do not measure physical-device heat or establish thermal/battery gains. The in-app UI callback metric does not measure game FPS. Physical-device memory pressure, sustained Wolvesville performance, GPU use, battery improvement and per-game RAM reduction remain **Not Tested / not established**.

## Historical independent-session observations — 12 December 2026

[CI48991152329](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48991152329), source `207e1ef3b7a839a1111c8ac506f89369db63998b`, ran the matched profile matrix on API37/WebView145.0.7632.218, Google APIs x86_64, Pixel2 emulator, configured4096M RAM. Its canonical full suite passed47 of55 with8 phase/optional skips; a later separate profile-upgrade seed failed before data writes. These measurements belong to the successful matrix, **not to an overall successful release run**.

Every row used the same owned HTTPS fixture and100 tab switches, checked exact profile/document/storage identities, and had measured NORMAL pressure with all requested2/4/8 views resident. The sample joins main-process PSS and only renderers whose live service binding, PID/process identity and meminfo identity agree. MiB divides Android's reported KB by1024.

| Profile arrangement | Resident views | App plus instrumentation PSS, MiB | Attributed renderer PSS, MiB | Observed sum, MiB | Attributed renderer PIDs |
| --- | ---: | ---: | ---: | ---: | ---: |
| Shared | 2 | 263.38 | 121.52 | 384.90 | 3 |
| Shared | 4 | 279.50 | 83.05 | 362.54 | 1 |
| Shared | 8 | 272.20 | 86.77 | 358.97 | 1 |
| Independent | 2 | 272.18 | 123.77 | 395.96 | 3 |
| Independent | 4 | 274.22 | 127.72 | 401.94 | 4 |
| Independent | 8 | 278.48 | 185.17 | 463.66 | 8 |

The underlying KB tuples `(main, renderer, sum)` are `(269700,124437,394137)`, `(286203,85043,371246)`, `(278732,88853,367585)`, `(278714,126744,405458)`, `(280798,130786,411584)`, `(285168,189616,474784)`. Raw process lists, service bindings and per-PID meminfo files were independently reconciled with all60 collected inputs.

These are sequential warm-process observations, with instrumentation and measurement overhead, allocator/cache history and some previously bound renderer processes. Thus two resident views can have three attributed renderer PIDs. The sum covers only processes verified by the collector; it is not total device RAM, every possible WebView cost, a peak, or the cost of a particular tab. The higher eight-profile observation demonstrates additional measured memory in this workload. It does not establish a fixed per-profile cost or any game-memory saving.

Device `totalMem` was4,103,208,960 bytes, with available memory approximately1.994–2.153GB across samples. Those OS-wide figures are separate from the process PSS columns. Native thermal status was0; headroom0.9033333659 remained below the observed LIGHT threshold0.9333333373 (MODERATE0.9666666389,SEVERE1.0). [THERMAL_CALIBRATION.md](THERMAL_CALIBRATION.md) explains validation and fallback. No emulator exemption or test replacement of the measured pressure was used.

One/two-pane changes passed with persistent document identities. A four-pane request admitted two because the measured pane budget was two. The critical-pressure fixture test preserved both protected game-marked documents and their stores while reclaiming an ordinary view; its policy input was controlled and is not evidence of an actual OS low-memory kill. **Actual Wolvesville gameplay, physical-device memory/heat, sustained sessions, battery gain, game FPS and game RAM reductions remain unmeasured.**

## Historical v0.1.0/v0.1.1 conclusion

Both the v0.1.0 baseline and the adaptive v0.1.1 controlled suite have usable measurements from actual Android emulator runs. The ordinary adaptive suite passed 17 cases. A first source-migration attempt stopped at the old baseline's CacheStorage preflight; a separately recorded targeted follow-up passed that preflight and the actual v0.1.0 → v0.1.1 migration under a documented teardown-grace condition. One official Wolvesville URL navigation also passed its loading checks, with the screenshot still showing **“Loading sounds.”** **No RAM reduction, CPU improvement, battery saving, thermal improvement or game-FPS gain is claimed.**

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

## Adaptive observed samples

The adaptive run is [48970014105](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48970014105), source `21e4a0869f8701ad9190a276bd6b175776a97b2f`. Its build job succeeded. Its device job failed later in the separate baseline-source preflight; the ordinary suite and same-source update had already passed and their evidence was copied before that reset.

The [adaptive device artifact 16615177727](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48970014105/artifacts/16615177727) is 4,366,967 bytes, SHA-256 `7e532932b83d0eecb46658b7b70f2c6d88c2581f137a2a6e536bcefaf1e50a10`. Its API 35 emulator reports the same WebView version, `124.0.6367.219`. `main-suite-metrics.json` records NORMAL pressure and an effective CUSTOM budget of 8 for every matrix row.

| Tabs, 100 switches each | Baseline PSS | Adaptive PSS | Baseline one-core CPU | Adaptive one-core CPU | Adaptive wall time / CPU time |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 218,347 KB | 226,441 KB | 83.64% | 75.67% | 3,868 / 2,927 ms |
| 2 | 220,950 KB | 229,085 KB | 108.02% | 110.82% | 4,500 / 4,987 ms |
| 4 | 215,363 KB | 225,666 KB | 102.06% | 113.33% | 4,630 / 5,247 ms |
| 8 | 220,271 KB | 227,707 KB | 109.34% | 108.44% | 4,742 / 5,142 ms |

These are observed samples, **not a causal before/after benchmark**. The fixture and 100-switch sequence match, but adaptive uses an explicit CUSTOM cap of 8, executes additional tests before this matrix, and runs an adb collector. Process history, allocator/cache state, warm-up and collector overhead differ. PSS is higher in these adaptive observations; CPU changes in both directions. These results do not support a resource-saving claim, and they do not measure AUTO's admission savings. They do prove that the requested resident views and document identities survived the tested switching sequence under NORMAL measured pressure.

### Repeated open/close observations

The adaptive case completed 20 controlled open/close cycles in 9,980 ms, repeatedly returning to one owned WebView and retaining the protected fixture document. PSS samples after 5/10/15/20 cycles were 220,594 / 222,064 / 221,046 / 220,584 KB. The corresponding CPU time totals were 2,535 / 5,315 / 7,769 / 10,466 ms.

These CPU totals and percentages are cumulative from the start of the cycle test, not separate five-cycle intervals. The ownership assertions passed. Ten seconds and four PSS samples cannot establish absence of native, Activity, renderer or long-duration leaks.

### Independently attributed renderer samples

The collector retained 26 mixed-pipeline snapshots. Sixteen include a verified main-process PSS value and fourteen contain a verified service binding; **the last two are baseline APK processes after the migration reset**, not adaptive observations.

For the ordinary adaptive suite specifically, main PID `4497` is observed in samples 1–9. Its nine PSS observations range from 221,872 to 235,651 KB across different tests. Seven renderer PSS values in that interval passed both service-binding and memory-identity checks, ranging from 38,707 to 61,997 KB (37.80–60.54 MiB). Sample 5 has no verified renderer binding; sample 8 has a binding but the process identity is no longer valid when memory is read, so its PSS stays null. These are observed renderer samples, not complete browser totals or a per-tab cost model.

Only one stable-renderer CPU interval spans two samples in that ordinary suite: PID `5543`, samples 6 → 7. User/system CPU ticks increased from 60 to 136, the measured device tick frequency was 100 Hz, and the measured read-midpoint interval was 10,126.7497 ms. That yields **7.5049% of one logical CPU**. Other renderer lifetimes have only one observation, so no CPU delta is invented for them. Raw bindings, process names, start counters, memory reports and read timings support this attribution. It is controlled-fixture renderer activity, not Wolvesville gameplay.

The adaptive post-suite ready-state snapshot, taken before the source-migration reset, belongs to main PID `7060` and reports 145,939 KB (142.52 MiB) PSS. As with the baseline's post-suite snapshot, it is a separate process phase and is not an optimization comparison.

## Verification attached to these measurements

The ordinary device suite reports **14 tests: 10 passed, 0 failed, 4 skipped, with runner completion confirmed**. One skip is unsupported per-profile clearing on this WebView; three are upgrade methods that run only in their explicit phases. The seed, fresh-process preflight and higher-version install verification each separately report one passed test and zero skips.

The preflight and upgrade observations contain identical cookie, localStorage, IndexedDB and CacheStorage markers in the same actual isolated WebView profile. Encrypted tab/settings/favorite metadata also survived. The seed fixture remained alive for ten seconds before process termination because Chromium persists web storage asynchronously. This is an explicit durability-test condition, not a guarantee for writes immediately followed by a process kill.

The earlier run `48967744359` must not be used as a performance baseline: its UTP runner uninstalled the app before metric collection, so the supposed metric file contained a missing-file error. The corrected run above uses direct AndroidJUnitRunner invocation and collects app-private evidence before cleanup.

## Adaptive verification status

| Measure | v0.1.0 baseline | Adaptive version |
| --- | --- | --- |
| Main-process busy-switch PSS/CPU | Actual samples above | Actual samples above; confounded observational comparison |
| Verified renderer PSS/CPU | Not collected in this baseline | Seven usable ordinary-suite PSS samples and one CPU interval; no baseline renderer comparison |
| Lazy metadata allocation | Baseline did not test the new budget | Passed: eight records, one resident view until explicit load |
| Critical game protection / ordinary eviction | Baseline synthetic trim case only | Passed using an injected policy input and real lifecycle actions; measured metrics were not replaced |
| Twenty open/close cycles | Single ownership-release case only | Passed ownership/document checks; short cumulative observations above |
| Same-source update | Code 1 → 2 passed | Code 2 → 3 passed, including new settings and eight-record lazy restore |
| Actual v0.1.0 → v0.1.1 source migration | Baseline seed and same-source versionCode bump passed | First attempt blocked before install; targeted run 48971207344 passed baseline preflight and actual adaptive verification with all four storage assertions |
| 30 / 60 / 120 minute session | Not run | Not run |
| Physical low-memory phone / thermal throttling | Not run | Not run |
| One official Wolvesville page | Not part of baseline stress tests | Targeted navigation checks passed; screenshot shows “Loading sounds,” not a login/lobby/gameplay state |
| Wolvesville login and gameplay performance | Not tested | Not tested |

The ordinary adaptive suite reports 23 cases: **17 passed, 0 failed, 6 skipped**. Skips are unsupported profile clearing, four phase-only upgrade/migration methods, and the phase-only official smoke. Separate seed, external-process-stop preflight and same-source update verification each passed once. Real file-picker cancellation and controlled selection passed; selection is supported by the content-URI callback, DOM filename/length checks and the updated UI hierarchy. Its PNG preceded the updated rendered frame and must not be cited as visual proof of the filename.

Split requests admitted one and two panes; a four-pane request retained two because the measured pane budget was two. This is a successful budget-gate test, not a four-pane rendering pass. The external process-stop evidence records the live PID disappearing after force-stop and a subsequent passing persistence preflight; it is not an actual low-memory-killer event.

The initial source-migration failure happened on the old baseline before an adaptive APK replacement: localStorage, cookies and IndexedDB assertions passed, then CacheStorage was null. Planned `afterVersionCode:2` in that first provenance file is not an observed successful install. Both APK signatures were verified and matched; that alone was not a migration pass. The original failed attempt is retained.

### Targeted follow-up and actual source migration

[Targeted run 48971207344](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48971207344) completed successfully. The baseline seed, baseline same-version preflight and adaptive migration verifier each report **1 passed, 0 failed, 0 skipped**. The old source is `1f26ac68cc362e54413c23938d0af0d133d7319e`; the installed adaptive source is `e94c89c6364460fa1f1a42ca04cfd2200fdfbced`, version 0.1.1/code 2. The full ordinary suite remains the earlier source 21e4a086 run; the targeted source additionally contains the two-line tab-label line-height correction and test-runner changes, with no engine/core/storage changes.

The [targeted device artifact 16614939738](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48971207344/artifacts/16614939738) is 1,749,907 bytes with SHA-256 `ebe3c953d63d910818ac2eec831aea1a7e4c4bf578b0f004b0a5c85e7dfc821b`. `source-migration/observations.json` records matching cookie/localStorage/IndexedDB/CacheStorage markers after the actual code 1 → 2 update. Explicit English, light theme, keep-screen-on and BALANCED preferences were preserved; new fields had their tested defaults (custom cap 4, reduced effects false, 60 Hz preference false, ordinary fixture flag false). The APKs used the same verified debug signer within this run; this is distinct from a production-signer on-device upgrade test.

Both baseline production and test sources stayed unchanged. Its original 10-second live-fixture settle was followed by a supported AndroidJUnitRunner 30-second post-test teardown grace before process termination. The argument also introduces a 30-second delay before the test begins; both intervals are recorded in provenance. All four storage assertions remained active. The successful follow-up establishes this tested migration condition, not a guarantee that arbitrary last-millisecond CacheStorage writes survive immediate termination, nor a conclusive diagnosis of the first failure.

### One official-page loading observation

The targeted official smoke reports 1 passed case: URL `https://www.wolvesville.com/?play`, title Wolvesville, progress 100, no reported main-frame error, and actual PNG/XML capture after 13,190 ms. Visual inspection of `official-game-smoke/official-page.png` shows the game's **Loading sounds** panel and the browser toolbar, with the corrected tab title/profile labels fully visible. It does not show a completed login, lobby or match. No game clicks, credentials or game-script probes were performed.

The host recorded an official-navigation phase from epoch 1797076856003 to 1797076872645 ms (16.642 s). Two verified main-process samples and one usable associated-renderer sample fall inside that interval:

| Sample | Main-process PSS | Associated renderer PSS | Main one-core CPU | Renderer CPU |
| ---: | ---: | ---: | ---: | --- |
| 14 | 210,697 KB (205.76 MiB) | 51,696 KB (50.48 MiB) | First observation: no delta | First observation: no delta |
| 15 | 216,745 KB (211.67 MiB) | Unavailable during teardown | 60.52% over 10,393.3833 ms | Unavailable; process counters could not be read |

The main process was PID 5217 and the verified renderer was PID 5245. The CPU delta is 629 real ticks at 100 Hz, with matching process-start identity. These observations include instrumentation, browser UI, page loading, screenshot work and teardown. They are not signed-in gameplay, steady-state game CPU, per-game memory, a peak, or a game-FPS measurement. The second renderer value stays unavailable instead of reusing the prior sample. No additional page loads or stress runs were performed for these numbers.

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
