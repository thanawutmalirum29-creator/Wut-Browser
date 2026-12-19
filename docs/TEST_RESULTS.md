# Wut Browser — actual verification record

## Profile work before the 0.6.2 packaging run

The owner requested no additional application tests on the merged release and omitted 30, 60 and 120 minute runs. No skipped scenario is credited. The following are earlier development observations from owned fixtures. Final UI and packaging changes are outside this evidence.

[Android CI on f567fac](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/50442203852) passed both jobs. API 37 emulator, WebView 145.0.7632.218. Ten focused instrumentation cases completed without skips. The shared and independent runs used a fixed origin, cookies, localStorage, per-tab sessionStorage, IndexedDB, CacheStorage and service worker readback. The two-profile comparison also covered HTTP cache reuse, Web Locks, BroadcastChannel and storage events. SharedWorker was unsupported. Synthetic authentication, logout, opener messaging, a retained location, host tabs and rejection of invalid mappings were exercised. Gecko sessions used the production context builder on loopback with WebView before and after. This exercised same-origin cookies and local storage across engines, without testing a full user-driven settings switch.

| Independent WebViews | Switches | App and verified renderer PSS in KiB | App CPU ms | Switch interval ms |
| ---: | ---: | ---: | ---: | ---: |
| 2 | 100 | 476032 | 10425 | 9116 |
| 4 | 100 | 509400 | 12378 | 9725 |
| 8 | 100 | 532686 | 11770 | 9598 |
| 16 | 100 | 665001 | 11909 | 9681 |

The 16-view run actually used a cap of 16. A stale requested-cap label of 8 in that artifact has been corrected in the recorder. CPU is cumulative across app threads and excludes renderers. These short samples cannot establish absence of leaks or capacity on other devices.

The upgrade job used 8 profiles and a same-source disposable debug APK, code 38 to 39. Seed, process stop, fresh-process preflight, install -r and readback completed without skips. The production release uses code 38 and preserves the signing identity. A signed 37 to 38 install and physical-device testing remain unverified.

| Earlier local observations | Scope and limitations |
| --- | --- |
| Desktop and host | 65 focused checks passed. Linux Chromium 156.0.8078.79 ran 2, 4, 8 and 16 concurrent persistent host profiles. Each reopened its own local data in a fresh process. A process restart may restore its own sessionStorage. No cross-profile marker was accepted. Windows runtime behavior remains unverified. |
| Cloud Chromium | 20 focused checks passed. The capture context factory ran 2, 4, 8 and 16 contexts with an owned page route in Chromium 151. Service workers and popups are restricted. HTTP cache reuse and real remote permissions were unverified. |
| Firefox Containers | Firefox 162.0.1 and GeckoDriver 0.37.1, 2192 assertions passed on a temporary extension and disposable profile. 2, 4, 8 and 16 active containers, retained registry of 30, shared controls, mock auth and browser restart. Distribution signing was outside the check. |
| Web and PWA | English and Thai panel controls at 390 × 844 worked on Chromium, Firefox and WebKit. Wut localStorage was shared in the positive control. Playwright contexts were separate reference environments, never proof of PWA isolation. |
| WebKit 26.5 Linux | All four reference sizes failed CacheStorage retention on reopening after the last page closed. The account, local storage, IndexedDB and worker registration remained. This is a missing value, with no observed foreign marker. No Safari or iPad result is inferred. |

Reproduction sources include web/tests/strict-site, web/tests/strict-profiles.mjs, web/tests/strict-ui.mjs, desktop/host/test/strict-matrix.mjs and extensions/firefox-containers/tests/run_firefox.py. No game site was used for the load checks.

## Earlier reports

Latest verified release: 2026-12-13 (Asia/Bangkok). This report separates executed checks from planned or unavailable validation. A compiled test is not a passed device test. Earlier dated checkpoints remain below as history.

## Verified v0.1.3 preview release — 13 December 2026

**v0.1.3 was published as a Preview at 02:35:22 Asia/Bangkok on 13 December 2026.** The immutable release tag points to `f878fd6e770963c336ff9739f97ca1493b086d7b`. [Full Android CI 49013782478](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49013782478) and [signed release 49016293729](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49016293729) both completed successfully on that exact source. Their original evidence was independently downloaded and checked; earlier failed runs below retain their original outcomes.

| Gate | Executed result |
| --- | --- |
| Source identity | All 110 tracked file contents matched the immutable Git tree `49f6f5b6bc4668745b714444cacc5c4c28b224af`. The six uploaded repair/checkpoint files matched the reviewed local source. CI explicitly restored two shell scripts' executable modes. |
| Debug build and JVM tests | 45 passed, 0 failed, 0 skipped; both test tasks executed and all 88 Gradle tasks ran. Debug lint had 0 errors, 46 warnings and 1 hint. |
| API35 / WebView 124.0.6367.219 | Focused regression: 35 tests = 33 passed, 0 failed, 2 capability skips. Scoped native clear operations remain unsupported on this provider and were not counted as a pass. |
| API37 / WebView 145.0.7632.218 | Canonical suite: 60 tests = 52 passed, 0 failed, 8 skips, runner completed with no incomplete tests. Seven upgrade methods were executed successfully in their separately orchestrated stages; one opt-in official-game smoke was not run. |
| Network behavior | All 12 required owned-fixture scenarios passed, including HTTPS/WSS routes, proxy failure without silent direct fallback, certificate rejection, subresource isolation, profile storage across route changes and updater routing/cancellation. |
| Independent profiles | Shared/independent 2, 4 and 8-view populations passed with exact native profile identities, synthetic login/logout, five persistent stores including Service Worker data, live document retention and actual split-pane checks. |
| Profile operations | On API37, scoped clearing completed twice with durable completion before success, while unrelated profile data remained intact. Loaded deletion remained pending until the exact requested profile could be safely deleted; unknown native profiles were preserved. English/Thai confirmation cancellation passed. |
| Popup, fullscreen and resource controls | Both lanes passed all three GamingControls cases with 22 physical actions and 11 PNG/XML pairs per lane. A single trusted native tap opened the owned popup; opener/return identity and the external-browser limitation explanation passed. Fullscreen selection, remembered choice and resource-warning cancellation/acceptance passed. |
| Eight-profile debug upgrade | Code 4 seed, fresh-process preflight and code 5 `install -r` passed for eight profiles and five persistent stores. Retained closed profile, exact pending deletion, unknown native profile and remembered fullscreen choice were preserved as specified. |
| Published-source migration | Unmodified v0.1.2 source `a3e712cb0b453e82c5f61dc9fef2f998c54c7012`, code 3 → exact v0.1.3 source/code 4 passed; four stores and encrypted metadata/eight tabs survived. |
| Ordinary same-source upgrade | Code 4 → code 5 passed with separate seed, fresh-process preflight and four-store readback. |
| Signed build and release checks | 45 fresh JVM tests passed, all 87 Gradle tasks executed, release lint had 0 errors/46 warnings/1 hint. Production APK contained no test fixture CA/config or private fixture key. |
| Actual production-signed update | Published v0.1.2/code 3 → signed v0.1.3/code 4 passed `adb install -r` on API35. Baseline restart and post-update reads retained Cookies, localStorage, IndexedDB, CacheStorage and the selected owned fixture tab, with no uninstall or app-data clear. |
| Published distribution | APK, SHA256SUMS and Release Notes were downloaded from the public release. All 11 release assets' sizes and API digests matched the verified distribution; the APK was independently checked with `apksigner`. |

The signed APK is `dev.wut.browser`, version `0.1.3`/code `4`, non-debuggable, minimum API26 and target API36, **12,350,508 bytes**. Its SHA-256 is `d8a4a294e116e2c5b54865db0e2dbe98ce8d9149ed746d51ad7cb4cf3372caae`; its production certificate SHA-256 is `ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71`, matching the published v0.1.2 APK.

The production update uses 35 seconds of live fixture settling and 5 seconds in background before the preflight stop. The complete four-key responses were independently read from three fresh, distinct UI hierarchies. All three original screenshots were inspected; part of the rendered response extends below the viewport, so the images alone are not presented as proof that all four values are simultaneously visible. This gate uses production APKs without a test APK, target debugging or app-private-data reads. It is not an immediate-crash durability guarantee.

### Popup observer repair and preserved failure

[Earlier exact-main run 49010665795](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49010665795), source `1ca8f4f3b9d9d46c5ef9512f14877ec329b54e63`, **failed overall**: API35 had 32 passes, one failure and two capability skips, although build and API37 passed. Its original PNG showed the owned popup button, while the accessibility hierarchy had no HTML descendants. The failure happened before any tap; it did not demonstrate that the app's popup operation itself failed.

The reviewed test/harness repair observes the owned document's actual layout and hit target after a visual-state checkpoint, maps WebView/root coordinates to screen coordinates, and performs exactly one native tap. A passive event witness verifies `isTrusted`, transient user activation, document identity and the physical click. Popup/opener assertions stayed intact; there was no JavaScript click, replay, blind timeout increase or production-code change in this repair. Both new device lanes exercised the repaired test successfully. [Original failure diagnosis](evidence/v0.1.3-main-api35-popup-observer.json) remains available.

The owner cancelled the disable-zoom feature. Natural WebView zoom behavior applies; no-zoom assertions are excluded by that explicit scope decision. This is not a claim that pinch or double-tap zoom is disabled.

### Evidence and remaining scope

Compact, redacted proof receipts are in [evidence/v0.1.3-release/manifest.json](evidence/v0.1.3-release/manifest.json). The [public controlled evidence archive](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.1.3/controlled-device-evidence.zip) retains all 1,112 original canonical files and 740 API35 files byte-for-byte. The [signed update archive](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.1.3/signed-upgrade-evidence.zip) and [release build reports](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.1.3/release-build-reports.zip) retain the production proof beyond temporary Actions retention.

**Not Tested in this release qualification:** physical phones/tablets, real Google account sign-in, completed Wolvesville startup/login/gameplay, physical-device heat or OS low-memory killing, and sustained gameplay. Owned redirect/popup evidence does not establish external-browser cookie transfer. SessionStorage and live JavaScript state are not promised after process death or APK replacement. The measured RAM values in [RAM_CPU_REPORT.md](RAM_CPU_REPORT.md) describe owned fixtures and instrumentation, not a game benchmark. The release remains Preview.

## Historical v0.1.2 and early v0.1.3 checkpoints

The following was the recorded state before the final v0.1.3 qualification above. Pending or failed outcomes in this historical table are preserved as history, not current blockers.

| Scope | Executed result |
| --- | --- |
| Published v0.1.2 exact-source CI | [48985050071](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48985050071): JVM37 passed, lint0 errors, full instrumentation38 =32 passed/6 phase or optional skips/0 failed; network12/12; EN/TH controls and same-source/actual-source migration phases passed. |
| v0.1.2 production signer/update | [48986475735](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48986475735): actual published signed v0.1.1/code2 → signed v0.1.2/code3 in-place update passed. Old-APK seed, fresh-process preflight and installed-candidate verification retained Cookies/localStorage/IndexedDB/CacheStorage through actual UI. No test APK was installed in this production gate. |
| v0.1.3 build after JSON reader repair | [48993579257](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48993579257), head `059170aa`: build/JVM41 passed, lint0 errors/46 warnings/1 hint. This is not a full-run pass. |
| v0.1.3 canonical full suite already executed | [48991152329](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48991152329), source `207e1ef3`, API37/WebView145.0.7632.218:55 cases =47 passed/8 phase or optional skips/0 failed/0 incomplete. All five independent-session cases, both native clear/delete cases,11 encrypted SessionStore cases and EN/TH profile controls passed. A later profile-upgrade seed assertion failed before data seeding because equivalent JSON URL encodings were compared literally; that run did not pass overall. |
| Older-provider v0.1.3 regression | API35/WebView124.0.6367.219 in run48991152329:30 cases =28 passed/2 unsupported scoped-operation skips/0 failed. In newer run48993579257:27 passed/2 skips/1 UiAutomator stale-node failure in English profile UI before Thai was reached. The four selected independent-session cases passed again. The failure is preserved and a bounded observer repair is being reviewed. |
| Eight-profile process and upgrade | Run48993579257 canonical completed its full suite55=47 passed/8 phase or optional skips/0 failed, then profile4→5, actual published-source3→4 and ordinary4→5. The eight-profile result records exact IDs, all five stores, retained closed profile, exact pending deletion and unknown-profile preservation, with three distinct phase PIDs. Its artifact16625861156 is retained for exact-source verification. Overall workflow acceptance remains blocked by the separate API35 UI observation failure. |
| Signed v0.1.3 production update | Pending full PR acceptance, exact-main CI and the production v0.1.2→v0.1.3 gate. No signed v0.1.3 release claim yet. |

The successful canonical independent-session matrix used **shared and independent 2/4/8 resident WebViews**,100 switches per population (600 total), exact native profile identities and the same owned HTTPS origin and storage keys. Cookies, localStorage, IndexedDB, CacheStorage and Service Worker behavior were checked with fresh worker challenges; SessionStorage/document identity was checked only while those documents remained alive. Synthetic HttpOnly-auth logout revoked only the intended profile's account. Actual user-gesture popups shared their opener's profile as documented. Close/reopen retained the stored profile; duplicate created a fresh one.

Native clear tests executed twice with distinct journal tokens and checked durable completion before success callbacks. Other profiles retained their markers. Loaded-profile deletion remained pending until its exact requested ID could be processed safely; unknown native profiles were retained. UI tests cancel destructive confirmations and separately prove that a provider's disabled clear control does nothing; those UI tests do not substitute for native operation tests.

The matched matrix and process-attributed RAM observations are described in [RAM_CPU_REPORT.md](RAM_CPU_REPORT.md). One/two-pane rendering passed; a requested four-pane configuration was limited to two by the measured budget. This is not a four-pane-rendering pass. Physical-device heat/low-memory kills,30/60/120-minute gameplay and fully authenticated Wolvesville behavior remain untested. No game-RAM or FPS improvement is claimed.

## Historical v0.1.1 evidence

## Local v0.1.1 checks

| Check | Recorded outcome |
| --- | --- |
| Core JVM tests | **25 passed, 0 failed** (8 browser policy, 7 adaptive policy, 10 pressure tracker) |
| APK-update JVM tests | **3 passed, 0 failed** |
| Debug and dedicated-key signed release assembly | **Passed** |
| Debug and release Android Lint | **Passed with 0 errors, 35 warnings and 1 hint** in both variants; reports retain the warnings |
| Android test APK compilation | **Passed** for adaptive, retained-view, profile, file-picker, process-recovery and upgrade cases, including the pinned-source migration method |
| Local Android instrumentation execution | **Not run**: this host has no KVM; the bounded software-emulator attempt did not finish booting |
| Adaptive Android CI execution | Main suite **17 passed / 6 skipped / 0 failed**; same-source upgrade passed. The first pinned-source migration preflight failed on baseline CacheStorage before adaptive installation; targeted recheck recorded separately below. |

The local signed build uses the same dedicated Wut certificate intended for both preview releases. Public SHA-256 certificate fingerprint: `ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71`. The Release asset checksum is independent and must be read from that Release's `SHA256SUMS`.

## Android v0.1.1 controlled-suite results

[Run 48970014105](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48970014105), source `21e4a0869f8701ad9190a276bd6b175776a97b2f`, used API 35 / WebView 124.0.6367.219. The build job passed. The device job failed later in the separate source-migration preparation; this report does not relabel the overall run as green.

The ordinary suite completed **23 cases: 17 passed, 6 skipped, 0 failed**. Skips comprise the unsupported full-profile-clearing API, four separately invoked upgrade/migration methods, and the separately opted-in official game-page smoke.

| Executed behavior | Result and scope |
| --- | --- |
| 1/2/4/8 live fixture tabs, 100 switches at each count | Passed: 400 total switches; original WebViews and page instance IDs retained. CUSTOM cap 8 kept the retention scenario intact. |
| Eight tab records with lazy admission | Passed: 1 resident WebView before explicit load, 2 after the requested load. |
| Critical-pressure game protection | Passed with injected policy pressure and real WebViews: ordinary pinned/keep-running tab reclaimed; two protected documents retained; no automatic reload on recovery. This is not physical heat or an OS memory kill. |
| Manual suspension and settings persistence | Passed; manual suspension remains intentional and adaptive settings survive encrypted save/recreation. |
| Repeated open/close | Passed over 20 cycles with ownership checks. This is not proof of absence of native/long-session leaks. |
| Profiles | Cookies, Local Storage, IndexedDB and CacheStorage isolation and same-profile sharing passed on the supported provider. Full profile clearing was skipped because its API was unavailable. |
| Split and rotation | One/two-pane changes and rotation passed. A four-pane request was gated to two by the measured pane budget; four-pane rendering is not claimed as tested. |
| File-picker cancel | Actual Android picker opened, checkpoint completed, cancel returned no URI and retained the page instance. |
| File-picker selection | Actual Android Downloads selection returned one content URI; fixture DOM and accessibility XML confirmed `wut-upload-fixture.txt` (54 bytes). Contents were not uploaded to a server. |
| Renderer recovery | Actual renderer termination through the AndroidX API and explicit recovery passed. This is not a naturally occurring native crash. |
| Process stop and restart | Host `am force-stop` ended the process and a later launch rendered the persisted fixture. This is separate from Activity recreation and does not simulate all low-memory-killer conditions. |
| Same-source package upgrade | Seed, fresh-process preflight and install-r verification each passed separately; adaptive code used versionCode 2 then 3 with the same debug signer. Metadata, eight tabs, settings and four storage markers survived. |

**Picker capture caveat:** `select-final.png` was captured before the selected filename was rendered and still shows the previous frame. The subsequent `select-final.xml`, callback and DOM assertions confirm selection. The selection PNG alone is not visual evidence of the filename. `cancel-open.png` shows the Android picker shell. These observations are retained instead of replacing an inconvenient image with a fabricated result.

### First actual-source migration probe

The pinned baseline `1f26ac68cc362e54413c23938d0af0d133d7319e` (v0.1.0/code 1) was built with its original app and test sources. Its seed passed. Its **same-version preflight failed on a CacheStorage marker**, while preceding cookies, Local Storage, IndexedDB, profile and app-metadata assertions passed. The adaptive APK had **not** been installed, and the official-page smoke was consequently not run in this artifact.

The baseline Activity was destroyed approximately 253 ms before instrumentation killed its process. The fixture had operated for 10 seconds. Inspection of the matching Chromium 124 source found asynchronous cache-index/close work with foreground index delays of about 20 seconds. This makes a bounded settling experiment reasonable; it does not establish the exact native cause of this missing entry. No production cache-clearing call was involved in the inspected lifecycle path.

### Targeted migration recheck

[Run 48971207344](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48971207344) reruns only the pinned-source migration and the optional single official-page smoke; the successful controlled stress suite is not repeated. The unchanged baseline app/test APK uses runner `delay_msec=30000` **only for seeding**: 30 seconds before the test and 30 seconds of process lifetime after test teardown, in addition to the original 10-second live fixture interval. All four marker assertions and the mandatory same-version preflight remain intact.

**Result: build and device jobs both passed.** Source `e94c89c6364460fa1f1a42ca04cfd2200fdfbced` produced one passing baseline seed, one passing baseline preflight, and one passing adaptive migration verification. The actual package changed from baseline v0.1.0/code 1 to adaptive v0.1.1/code 2 using matching debug signatures. All four storage markers matched; profile identity, encrypted metadata, favorites, old English/light/BALANCED preferences and new default fields passed their checks.

This establishes migration from that settled state. It does not guarantee immediate process-kill durability or fix WebView's native persistence behavior. The only production change since the ordinary-suite commit is explicit tab-title/profile line heights to correct clipping; the targeted build and actual page screenshot verify that change.

Artifact SHA-256: `ebe3c953d63d910818ac2eec831aea1a7e4c4bf578b0f004b0a5c85e7dfc821b`. The first full-suite artifact remains separately recorded with SHA-256 `7e532932b83d0eecb46658b7b70f2c6d88c2581f137a2a6e536bcefaf1e50a10`. See [EVIDENCE_V0_1_1.json](EVIDENCE_V0_1_1.json) for compact evidence from both runs.

Primary implementation references for the diagnostic inference: [CacheStorage scheduling/lifecycle in Chromium 124](https://chromium.googlesource.com/chromium/src/+/124.0.6367.219/content/browser/cache_storage/cache_storage.cc#869) and [SimpleCache index scheduling](https://chromium.googlesource.com/chromium/src/+/124.0.6367.219/net/disk_cache/simple/simple_index.cc#40). The exact installed AndroidX runner 1.7.0 bytecode was inspected to confirm `delay_msec` runs both before the run and after a test.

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

The targeted run executed the official Android smoke separately: **1 test passed** for a single navigation to `https://www.wolvesville.com/?play`, title Wolvesville, progress 100 and no reported main-frame error. It captured the page after approximately **13.19 seconds**. Visual review shows **“Loading sounds”**, not a login form, lobby or match. This is evidence of initial game-page/resource loading, not completed application startup or authenticated gameplay. No credentials, clicks, game JavaScript or automated game actions were used.

![Actual Android WebView screenshot showing Wolvesville at Loading sounds](screenshots/wolvesville-loading-android.png)

The tab's profile label is fully visible after the line-height fix. The official-page process measurements are scoped to this loading interval in [RAM_CPU_REPORT.md](RAM_CPU_REPORT.md); they are not per-game memory or signed-in gameplay averages.

## Remaining acceptance work

- Real low-end phones, physical thermal/battery behavior and real OS low-memory killing.
- Sustained 30/60/120-minute game sessions, memory-leak analysis, cumulative CPU/battery comparison and game reconnect after actual network loss.
- Android game login, completed matches, provider-specific Google/OAuth and native callback flows.
- Full camera/microphone/location acceptance, external mouse/keyboard and accessibility coverage.
- Additional provider and physical-device coverage beyond the actual WebView145 scoped-clear passes recorded above.
- Production-release-signer in-place upgrade on a physical device. The current signed API35 emulator gate passed and does not substitute for physical-device testing.

No synthetic metric is displayed as a real measurement. Injected pressure states test policy decisions; they do not simulate physical heat. UI frame callbacks do not measure game FPS, and main-process PSS/CPU do not include every renderer or establish per-game attribution.
