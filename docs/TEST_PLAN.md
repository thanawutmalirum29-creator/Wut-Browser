# Test plan and evidence boundaries

This document describes executable tests and manual acceptance work. A test appearing here is **not** a test result. See the version's test report and the exact GitHub Actions run for actual pass/fail/skip evidence.

## Controlled fixture

Open `https://appassets.androidplatform.net/test/index.html` through the app's test-page menu. AndroidX WebViewAssetLoader serves bundled assets from the app; it is not an external server. The fixture contains a per-document instance ID, timer counter, Canvas animation, WebGL capability check, cookie/localStorage/IndexedDB/CacheStorage markers, a popup, a file input, a Service Worker registration control, and opt-in audio/permission checks. JavaScript used by instrumentation is confined to this owned test page.

Never run tab stress tests against Wolvesville. Do not create game accounts, accept contractual terms, solve challenges or send messages as part of automation. Real-game login testing must use the player's own permitted login channel, with any age/terms/account steps completed by the player. Browser-origin access to the official game page is not proof of Android WebView login compatibility.

## Automated checks

| Layer | Executable check | What a pass proves | What it does not prove |
| --- | --- | --- | --- |
| JVM | Core URL/resource/tab policy tests | Deterministic policy invariants | A game ran in WebView |
| JVM | Updater version and URL tests | Correct numeric version ordering and exact repository asset checks | Download/install succeeded on device |
| Android | 1, 2, 4, 8 local tabs, 100 switches at each count | Same WebView and document instance retained | Eight Wolvesville sessions are allowed or stable |
| Android | Same/different profile storage markers | Supported provider shares same-profile storage and isolates four tested storage types | Every device/provider supports profiles |
| Android | Per-profile clearing | Clearing one profile removes its four storage markers and preserves the other profile's markers and document | Providers without the clearing API can do the same |
| Android | Visibility 1/2/4, orientation changes | Engine retains instances across visibility/configuration changes | Four panes are visually usable on a phone |
| Android | Background/resume | View/document survives an Activity lifecycle transition | OS will keep the app alive indefinitely |
| Android | Critical trim callback | Policy protects visible and keep-alive views under a synthetic memory warning | Actual OS low-memory-killer survival |
| Android | Activity recreation | Persisted tab IDs, profile IDs, pin and keep-alive metadata restore | Arbitrary JavaScript heap or WebSocket reconnect survives process death |
| Android | Renderer termination/recovery | Real renderer death is handled and explicit recovery constructs a replacement | Every native renderer crash has the same cause |
| Android | SessionStore roundtrip and tamper tests | App-owned session state is encrypted and authenticated | WebView's own data files have additional app-layer encryption |
| Android, two APK installs | In-place upgrade fixture test | Actual higher versionCode APK with the same debug signer preserves tested persistent state through `adb install -r` | The production release signer and every real game have been verified |

Feature-dependent tests use JUnit assumptions. A skipped `MULTI_PROFILE` or renderer test must be reported as **unsupported/skipped**, not passed. Keep the WebView package/version and Android API level with the evidence.

## Run commands

```sh
chmod +x gradlew scripts/*.sh
./gradlew :core:test :app:testDebugUnitTest :app:lintDebug :app:assembleDebug :app:assembleDebugAndroidTest
./gradlew :app:connectedDebugAndroidTest
# Or collect device evidence and diagnostics:
bash scripts/device-tests.sh
```

Browser-based source uploads may not preserve Unix executable mode bits. The explicit `chmod` above and matching CI steps restore them. The evidence scripts additionally invoke the Gradle wrapper through Bash, so their operation does not depend on the wrapper's stored mode bit.

The evidence script assembles and installs the app/test APKs, then invokes the same AndroidJUnitRunner through `adb am instrument`. It parses actual test status records into JUnit XML, preserving skipped/failed counts and rejecting incomplete runs. This avoids AGP UTP's observed automatic package uninstall, which would erase app-private metric files before collection. The ordinary `connectedDebugAndroidTest` command remains useful for tests alone, but should not be used to collect persistent-data evidence after runner cleanup.

After the main suite, the script runs an explicit upgrade seed phase, keeps the owned fixture alive for 10 seconds to allow asynchronous Web Storage persistence, and performs a **fresh-process, same-version preflight**. All four storage markers must survive that preflight before the script builds a second debug APK with `-PwutVersionCode=N+1`, installs it with `adb install -r` without clearing/uninstalling, and runs the verification phase. It checks the version really increased, the actual WebView profile matches the saved profile ID, and encrypted tab/settings/favorite state plus cookie/localStorage/IndexedDB/CacheStorage markers survive. The three phase-only methods are skipped in the ordinary suite and executed individually with strict pass/no-skip validation.

Web Storage has no public synchronous disk-flush API in this app's WebKit contract. A storage write immediately followed by an operating-system/instrumentation force-kill can be lost before the engine commits it. The 10-second fixture seed interval and fresh-process preflight are part of this test's explicit conditions; they are not a promise that arbitrary last-millisecond writes survive every kill. CookieManager.flush covers cookies, and WebView.saveState covers navigation history; neither is an arbitrary web-storage durability guarantee.

The CI device job uses an Android 35 x86_64 emulator with Google APIs on an Ubuntu KVM runner. All stress traffic stays in the local fixture. The runner may have a different WebView version from a user's phone. Record exact versions from `evidence/webview-provider.txt` instead of assuming equivalence.

## Performance measurements

The device test records actual `Debug.MemoryInfo.totalPss` for the application/instrumentation process and CPU time deltas from `Process.getElapsedCpuTime()` over measured wall time. CPU percentage uses **one logical CPU as 100%**; a multithreaded process may exceed 100%. Instrumentation adds overhead. PSS is a sample, not a peak or a complete allocation trace.

WebView's separate renderer processes are not included in the in-app main-process PSS/CPU measurements. The CI artifacts also retain `dumpsys meminfo`, `dumpsys cpuinfo` and logcat for further inspection. These are snapshots, not measured average game-session performance.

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
