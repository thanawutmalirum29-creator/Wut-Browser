# Wut Browser — actual verification record

Date: 2026-12-12 (Asia/Bangkok). This report separates executed checks from planned or unavailable validation. A compiled test is not a passed device test.

## Current release and v0.1.3 acceptance status

**v0.1.2 is published as an experimental preview. v0.1.3 remains under acceptance testing.** Read [PROJECT_STATUS.md](../PROJECT_STATUS.md) for the latest immutable source and run identifiers; the older v0.1.1 evidence below is retained as history.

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
- Modern WebView full-profile-clearing capability on a provider that supports the API.
- Production-release-signer in-place upgrade on a physical device. Debug-signer emulator migrations answer narrower questions.

No synthetic metric is displayed as a real measurement. Injected pressure states test policy decisions; they do not simulate physical heat. UI frame callbacks do not measure game FPS, and main-process PSS/CPU do not include every renderer or establish per-game attribution.
