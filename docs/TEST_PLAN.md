# Test plan and evidence boundaries

This document describes executable tests and manual acceptance work. A test appearing here is **not** a test result. See the version's test report and the exact GitHub Actions run for actual pass/fail/skip evidence.

## Controlled fixture

Open `https://appassets.androidplatform.net/test/index.html` through the app's test-page menu. AndroidX WebViewAssetLoader serves bundled assets from the app; it is not an external server. The fixture contains a per-document instance ID, timer counter, Canvas animation, WebGL capability check, cookie/localStorage/IndexedDB/CacheStorage markers, a popup, a file input, a Service Worker registration control, and opt-in audio/permission checks. JavaScript used by instrumentation is confined to owned test pages, including the separate loopback network fixture described below.

Never run tab stress tests against Wolvesville. Do not create game accounts, accept contractual terms, solve challenges or send messages as part of automation. Real-game login testing must use the player's own permitted login channel, with any age/terms/account steps completed by the player. Browser-origin access to the official game page is not proof of Android WebView login compatibility.

## Automated checks

| Layer | Executable check | What a pass proves | What it does not prove |
| --- | --- | --- | --- |
| JVM | Core URL/resource/tab policy tests | Deterministic policy invariants | A game ran in WebView |
| JVM | Updater version and URL tests | Correct numeric version ordering and exact repository asset checks | Download/install succeeded on device |
| Android | 1, 2, 4, 8 local tabs, 100 switches at each count, CUSTOM resident cap 8 | Same WebView and document instance retained within the tested resource conditions | AUTO admits eight resident views on low-memory hardware, or eight Wolvesville sessions are allowed/stable |
| Android | Same/different profile storage markers | Supported provider shares same-profile storage and isolates four tested storage types | Every device/provider supports profiles |
| Android | Per-profile clearing | Clearing one profile removes its four storage markers and preserves the other profile's markers and document | Providers without the clearing API can do the same |
| Android | Visibility requests 1/2/4, orientation changes | Admitted requests match their pane count, budget-gated expansion preserves existing panes, and documents retain identity | A gated request proves four panes rendered or are visually usable on a phone |
| Android | Background/resume | View/document survives an Activity lifecycle transition | OS will keep the app alive indefinitely |
| Android | Critical trim callback | Policy protects visible and game-marked fixture views under a synthetic memory warning | Actual OS low-memory-killer survival |
| Android | Injected critical policy scenario | Real ordinary background WebView is released despite pin/keep-alive when necessary; visible/game documents retain identity; unloaded tabs do not silently reload | Synthetic policy inputs are measured device pressure |
| Android | Lazy admission, explicit load, manual suspension | Unselected metadata allocates no view, full protected budgets defer new views, manual suspension survives policy recovery | Every tab can always fit in RAM |
| Android | Twenty open/close cycles | Engine releases owned WebViews/deferred state and retains the remaining document | Absence of all Activity/native/renderer memory leaks |
| Android | Adaptive settings persistence | Custom cap, theme, language, reduced effects, 60 Hz preference and game flags survive encrypted save/recreation | The display necessarily supports 60 Hz |
| Android | File picker cancel and controlled Downloads selection | Real fixture input gesture invokes the production durable checkpoint; cancel returns null; a host-seeded file returns a content URI and its name reaches the local page | Camera capture, every document provider or upload to a remote game has been tested |
| Android | Activity recreation | Persisted tab IDs, profile IDs, pin and keep-alive metadata restore | Arbitrary JavaScript heap or WebSocket reconnect survives process death |
| Android | Renderer termination/recovery | Real renderer death is handled and explicit recovery constructs a replacement | Every native renderer crash has the same cause |
| Android | SessionStore roundtrip and tamper tests | App-owned session state is encrypted and authenticated | WebView's own data files have additional app-layer encryption |
| Android, two APK installs | In-place upgrade fixture test | Actual higher versionCode APK with the same debug signer preserves tested persistent state through `adb install -r` | The production release signer and every real game have been verified |
| Android, pinned old/new source | v0.1.0 → v0.1.1 source migration | Baseline encrypted metadata and real profile storage survive the new code; existing explicit preferences remain and newly added fields receive their defaults | Every future migration or production-signer install path has been tested |
| Android, pinned old/new source | v0.1.1 → v0.1.2 source migration | Published adaptive source's eight tab records, game protection, profile data and settings survive; an absent network field becomes SYSTEM | An untested future schema or every production-signer install path works |
| Android, opted-in fixture build | Real HTTPS and WSS through SYSTEM / manual CONNECT / SYSTEM | Fresh connections use the acknowledged route, encrypted records traverse the owned proxy, existing page/view/storage remain | Existing sockets migrate to the new route or a game permits its use |
| Android, opted-in fixture build | Profile stores during route changes | Four supported stores stay isolated across two profiles while both documents and views retain identity | Proxy settings are per profile; they are process-wide |
| Android, opted-in fixture build | Failed HTTP subresource and untrusted TLS | A real 404 does not disconnect the page; an untrusted server never receives HTTP content requests | Every remote failure or certificate chain has been exercised |
| Android, opted-in fixture build | Rejecting CONNECT and native updater routing | Proxy rejection fails the request without contacting the owned target; updater sends its GitHub CONNECT to the selected rejecting fixture | Reachability of any real proxy or public GitHub API through that proxy |
| Android, opted-in fixture build | Native diagnostics TLS success/rejection/cancellation | Actual TCP/CONNECT/TLS stages, strict trust and cancellation of a stalled socket | Game ping, WebSocket latency, packet loss, DNS performance or full browser network parity |
| Android | Authenticated malformed session-schema fixtures | Fractional/overflowing/string ports, non-string host, unknown/missing mode and non-object network fields fail closed; absent legacy field preserves SYSTEM | Tampered ciphertext is accepted; its separate authentication test still rejects it |

Feature-dependent tests use JUnit assumptions. A skipped `MULTI_PROFILE` or renderer test must be reported as **unsupported/skipped**, not passed. Keep the WebView package/version and Android API level with the evidence.

### Opt-in local network fixtures

`NetworkDeviceTest` uses Square MockWebServer 4.12.0 from `androidTestImplementation` to serve real HTTPS and WSS on `127.0.0.1`, with no game server or external backend. A separate test-only HTTP CONNECT relay forwards **only** an explicit allowlist of these loopback ports. It records CONNECT authorities, aggregate byte counts and TLS record prefixes; it does not decrypt or retain payload. Rejecting and stalled variants never connect to any upstream. The updater case asks the rejecting relay for `api.github.com:443`, then expects failure; the fixture does not contact GitHub.

These cases require `-PwutNetworkFixtures=true`. A build task generates a disposable two-day CA and trusted/untrusted server leaves below `app/build`, reusing still-valid output across the same job's in-place update. The one-hour remaining-validity check avoids an expiring fixture mid-run. The CA private keys are deleted after generation. Only the public trusted CA enters the opted-in **debug** application, through a Network Security Config scoped to `localhost` and `127.0.0.1`; server leaf keys enter only the instrumentation APK. There is no global `debug-overrides` trust anchor. Ordinary debug and release APKs do not include this source-set overlay or fixture CA, and no test ever calls `SslErrorHandler.proceed` or replaces the production trust manager.

`scripts/device-tests.sh` enables this fixture build explicitly and copies public PKI provenance, packaging checks and `network-test-evidence.json` before any migration reset. The regular build job produces ordinary debug APKs and verifies that fixture trust/key files are absent. `scripts/verify-network-fixture-packaging.py` also supports release APK inspection. The raw AndroidJUnitRunner statuses remain authoritative; the presence of a proposed test in this file is not a pass.

The route-retention test starts with direct loopback HTTPS/WSS, applies the manual proxy, and uses a **previously unused destination port** for HTTPS/WSS to avoid mistaking a preexisting socket for a new routed connection. After clearing the override, another fresh port must work without a new CONNECT appearing at the fixture proxy. The original WebView object, JavaScript document ID and four storage markers are checked throughout. Named DNS, real Android VPN/PAC configurations, proxy authentication, physical-network handovers and game login/gameplay remain outside this controlled loopback evidence.

### Opt-in official-page smoke

The workflow's manual `real_game_smoke` input enables one Android WebView navigation to the official `https://www.wolvesville.com/?play` URL after the controlled suite passes. Its separate test is skipped on ordinary pushes. Locally, `WUT_REAL_GAME_SMOKE=1 bash scripts/device-tests.sh` opts into the same phase. No credentials, terms acceptance, clicks, game JavaScript, account creation or gameplay are performed, and only one game tab is opened.

The smoke observes the engine's URL, load progress and main-frame error state, permits a bounded render interval, and saves an actual UiAutomator screenshot plus hierarchy for human review. `official_url_completed_loading` means those navigation checks completed; it does not prove the rendered game is playable or that login works. An external network/provider failure is retained as a separate failed smoke result and does not rewrite the controlled suite's pass/fail outcome. Review `evidence/official-game-smoke/` and report **login/gameplay not tested** even when the official page loaded. Its `interval.json` records host start/end timestamps for correlation with raw process samples; an overlapping CPU interval may include neighboring phases, and no sample is labelled game-only memory.

For v0.1.2 this explicitly requested smoke also performs one observational `ManualNetworkDiagnostics` probe to the same official HTTPS origin after the navigation. It uses the acknowledged SYSTEM route, requests no HTTP game content, and records real named-DNS/TCP/TLS stage status and duration where available. Failures, unsupported/PAC routing, cancelled or unavailable stages remain separate observations and never become made-up latency or a controlled-test failure. The public-page sample interval therefore includes this single probe as well as page rendering and screenshot capture.

## Run commands

```sh
chmod +x gradlew scripts/*.sh
./gradlew :core:test :app:testDebugUnitTest :app:lintDebug :app:assembleDebug :app:assembleDebugAndroidTest
./gradlew :app:connectedDebugAndroidTest
# The network cases skip in ordinary builds. Disposable debug fixture builds only:
./gradlew -PwutNetworkFixtures=true :app:assembleDebug :app:assembleDebugAndroidTest
# Collect raw-runner evidence, controlled network cases, updates and diagnostics:
bash scripts/device-tests.sh
```

Browser-based source uploads may not preserve Unix executable mode bits. The explicit `chmod` above and matching CI steps restore them. The evidence scripts additionally invoke the Gradle wrapper through Bash, so their operation does not depend on the wrapper's stored mode bit.

The evidence script assembles and installs the app/test APKs, then invokes the same AndroidJUnitRunner through `adb am instrument`. It parses actual test status records into JUnit XML, preserving skipped/failed counts and rejecting incomplete runs. This avoids AGP UTP's observed automatic package uninstall, which would erase app-private metric files before collection. The ordinary `connectedDebugAndroidTest` command remains useful for tests alone, but should not be used to collect persistent-data evidence after runner cleanup.

The adaptive runner seeds only a synthetic text file named `wut-upload-fixture.txt` in the test emulator's Downloads folder and opts the controlled selection test in with `wutUploadFixture=true`. The local HTML fixture displays selected file metadata without transmitting contents. The cancellation test always runs; the selection test is explicitly skipped when its host fixture was not seeded. Picker screenshots and UI hierarchies are retained under `evidence/file-picker/` so provider-specific failures can be diagnosed instead of counted as passes.

After the main suite, the script runs an explicit upgrade seed phase, keeps the owned fixture alive for 10 seconds to allow asynchronous Web Storage persistence, and performs a **fresh-process, same-version preflight**. All four storage markers must survive that preflight before the script builds a second debug APK with `-PwutVersionCode=N+1`, installs it with `adb install -r` without clearing/uninstalling, and runs the verification phase. It checks the version really increased, the actual WebView profile matches the saved profile ID, and encrypted tab/settings/favorite state plus cookie/localStorage/IndexedDB/CacheStorage markers survive. Phase-only methods are skipped in the ordinary suite and executed individually with strict pass/no-skip validation.

In the adaptive version, that preflight additionally launches the production Activity, waits until UI hierarchy evidence identifies the controlled fixture, records its live main-process PID, invokes `adb shell am force-stop dev.wut.browser`, and verifies the PID disappears. The preflight then checks eight restored tab records, exactly one materialized WebView, seven deferred records, the game flag and all new performance settings. `evidence/process-restart.json` records the stop operation and PID observation. This is an explicit external process-stop/relaunch test, not an Android low-memory-killer test; JavaScript heaps and sockets are not expected to survive it.

### Actual source-version migration

The current v0.1.2 script pins published v0.1.1 source `33e56de09b5e8bc87579efe39e6ad55034e1d5b6`, builds its unchanged app and instrumentation in a disposable worktree, and requires metadata **0.1.1/code 2 → 0.1.2/code 3** with matching debug signing certificates. All ordinary-suite and same-source-update evidence is copied before resetting only the two test app packages. The baseline's own seed and fresh-process preflight run first. Only then does `adb install -r` replace app/test APKs, without an intervening clear or uninstall. The verifier checks all four profile stores, eight restored tab records, the selected tab's game/pin/keep-alive flags, the saved favorite, explicit English/light/CUSTOM/cap 3/reduced-effects/60 Hz preferences, one materialized view plus seven deferred records, and the newly introduced network setting's default SYSTEM route. `source-migration/provenance.json`, `baseline-seed.*`, `baseline-preflight.*` and `network-verify.*` record the distinct phases. The current debug APK explicitly contains only loopback-scoped fixture trust; the released APK does not.

The rest of this subsection preserves the earlier v0.1.1 migration history and its failed first probe. In that version, after ordinary suite and same-source-update evidence was copied, the script fetched baseline commit `1f26ac68cc362e54413c23938d0af0d133d7319e`, built that source and its own instrumentation APK, and verified matching debug certificate sets with metadata v0.1.0/versionCode 1 and v0.1.1/versionCode 2.

This phase **resets only `dev.wut.browser` and `dev.wut.browser.test` on the disposable test device**, installs the baseline, seeds through the baseline's own test, and verifies same-version durability first. It then installs the saved current v0.1.1 app and test APKs with `adb install -r`, with no intervening clear/uninstall, and invokes the dedicated migration verifier. The verifier checks four profile storage markers, exact profile ID, tab/favorite/pin/keep-alive state, retained explicit language/theme/performance preferences, and defaults for newly introduced game/performance fields. `evidence/source-migration/` retains build logs, signer fingerprints, APK hashes, exact old/new source commits, raw/parsed phase results and actual observed storage/settings. A same-source versionCode bump and this actual source migration are distinct tests and must be reported separately.

The first adaptive run 48970014105 passed the 17 ordinary cases but stopped at the pinned baseline's same-version preflight: CacheStorage was null before the adaptive APK was installed. Local storage, cookies and IndexedDB passed their earlier assertions. That failed attempt remains part of the evidence. Its seed kept the fixture alive 10s, then instrumentation killed the app about 253 ms after Activity teardown. Chromium 124's SimpleIndex/CacheStorage scheduled index writes can wait 20s/20.05s, and Activity-stop flushing is asynchronous; these timings make a post-teardown grace period a reasonable diagnostic condition, without establishing the exact cause of this missing cache entry.

The follow-up source-migration seed therefore adds the supported AndroidJUnitRunner argument `-e delay_msec 30000`. The exact AndroidX Test 1.7.0 runner delays both before the test run and after `testFinished`; the baseline's live fixture wait stays 10s, followed by 30s of process lifetime after test/Activity teardown. Both baseline production and test sources remain unchanged. All four storage assertions and the preflight gate are retained. This timing condition is recorded in provenance and is **not** a promise that arbitrary cache writes survive immediate termination.

The workflow's manual `migration_only` input selects `scripts/targeted-migration-smoke.sh` to rerun just this migration gate plus the optional one-page smoke. Its default is false, so push/PR builds retain the full controlled suite. A targeted artifact states that the previous 23-case suite was not rerun; it must not be presented as a new full-suite pass. Failure cleanup now collects preflight observations and disk availability even when the verifier stops early.

Actual follow-up run 48971207344 passed baseline seed, same-version preflight and adaptive source verification individually, with all four storage assertions retained. The opt-in official URL navigation also passed its bounded navigation checks; its screenshot was still at “Loading sounds.” Login, lobby readiness and gameplay were not tested. See `RAM_CPU_REPORT.md` and `EVIDENCE_V0_1_1.json` for exact run/artifact/source provenance, the preserved first failure and measured scopes.

Web Storage has no public synchronous disk-flush API in this app's WebKit contract. A storage write immediately followed by an operating-system/instrumentation force-kill can be lost before the engine commits it. The 10-second fixture seed interval and fresh-process preflight are part of this test's explicit conditions; they are not a promise that arbitrary last-millisecond writes survive every kill. CookieManager.flush covers cookies, and WebView.saveState covers navigation history; neither is an arbitrary web-storage durability guarantee.

The CI device job uses an Android 35 x86_64 emulator with Google APIs on an Ubuntu KVM runner. All stress traffic stays in the local fixture. The runner may have a different WebView version from a user's phone. Record exact versions from `evidence/webview-provider.txt` instead of assuming equivalence.

## Performance measurements

The device test records actual `Debug.MemoryInfo.totalPss` for the application/instrumentation process and CPU time deltas from `Process.getElapsedCpuTime()` over measured wall time. CPU percentage uses **one logical CPU as 100%**; a multithreaded process may exceed 100%. Instrumentation adds overhead. PSS is a sample, not a peak or a complete allocation trace.

WebView's separate renderer processes are not included in the in-app main-process PSS/CPU measurements. The CI artifacts also retain `dumpsys meminfo`, `dumpsys cpuinfo` and logcat for further inspection. These are snapshots, not measured average game-session performance.

The adaptive device runner additionally samples read-only adb process evidence every 10 seconds with `scripts/collect-process-metrics.py`. It verifies the main PID against `ps`, and associates a renderer only when a live ServiceRecord identifies its process and a Client AppBindRecord links it to that exact Wut Browser main PID. Process names must agree with `ps` and `dumpsys meminfo`; raw service bindings, process lists, CPU reports and memory reports are retained. If the device's dump format cannot establish the association, renderer attribution is **unavailable** and no renderer total is inferred. When process stat files are readable, consecutive user/system tick counters and a measured device `CLK_TCK` yield one-core CPU percentages, with process-start identity, actual host monotonic interval and adb read latency recorded. Missing counters or tick frequency remain unavailable. A separate dumpsys CPU value retains the interval printed by Android, which can be stale. Main and renderer samples remain separate and are not labelled game-only or per-tab memory.

The 1/2/4/8 identity matrix has the same owned fixture and switching sequence as v0.1.0, with CUSTOM cap 8 explicitly set in the adaptive version so AUTO's lower budget does not change the scenario. This supports a limited retained-view overhead comparison when both runs provide usable evidence; it does not demonstrate savings from AUTO, a matched physical-device benchmark, or a renderer before/after comparison when the baseline lacks verified renderer samples. Record effective budget and measured pressure with each sample. Repeated-open/close PSS trends are diagnostic data and have no arbitrary pass/fail memory threshold.

The app's UI callback metric counts Choreographer frame callbacks. It is labelled accordingly. It is not the game's FPS, a guarantee that frames were presented, or a GPU render-time measurement. No target such as 60 FPS is filled in when no data exists.

For a representative performance acceptance run, use at least a physical midrange phone and tablet, hold each tab-count scenario for 5 minutes, record device model/RAM/Android/WebView versions, measure thermal state, collect app plus renderer RSS/PSS and CPU with Perfetto, and report medians/p95/peak along with sample duration. Keep the test fixture load constant. Do not extrapolate emulator results to real-device gaming.

## Manual/device acceptance still required where no matching evidence exists

1. **Official game compatibility:** Follow the official Wolvesville Play-in-browser link, verify the rendered game, and complete a supported login manually. If a provider rejects embedded WebView, preserve the error and use only a provider-permitted route. A Custom Tab has separate browser storage; do not claim its login transfers into Wut Browser.
2. **Real gameplay:** One permitted session, normal input, WebSocket connection/reconnect, Canvas/WebGL and audio. No stress load, bot, macro, fingerprint spoofing or multi-account competitive play.
3. **Visual layout:** Phone and tablet in both orientations, two panes and four panes where allowed, divider dragging, pane focus, floating-menu dragging and large-font accessibility. Inspect screenshots for cropped toolbar controls.
4. **Popup/OAuth:** User-initiated popups and callback return paths, profile consistency, popup close, unsupported-provider messages. Third-party cookie requirements must remain a user choice.
5. **Upload/permissions:** Document picker single/multiple selection, cancel, MIME restrictions, camera/microphone/location prompts, deny and allow, navigation while a prompt is outstanding.
6. **Network loss:** Disable all emulator/device network transports while a controlled WebSocket is connected, re-enable them, and observe disconnected/error/recovery behavior. Site reconnect behavior belongs to the site.
7. **Process death:** Background the app, force-stop its process externally, relaunch, and verify the encrypted tab metadata and per-profile storage survive. Live JavaScript and sockets are expected to end.
8. **Memory/leaks:** Repeated open/close and profile switching over a prolonged session, heap dumps/Perfetto, retained Activity and WebView inspection. A stable view count or one memory sample alone is not a leak verdict.
9. **Update:** Install version N, populate tabs/settings/profile fixtures, install N+1 with `adb install -r` signed by the same key, verify data remains. Verify wrong package, old version, checksum mismatch and wrong signing key are rejected. Never uninstall between the two builds.
10. **External input:** Hardware keyboard shortcuts, mouse focus/scroll/secondary click, Android Back and game-specific text entry.

## Evidence to retain

Keep the exact source commit, build logs, unit XML/HTML, lint report, instrumented test XML, device fingerprint, WebView version, metric sample JSON, crash logs, screenshots, APK SHA-256 and `apksigner verify --print-certs` output. Signing private keys and player credentials must never appear in evidence.
