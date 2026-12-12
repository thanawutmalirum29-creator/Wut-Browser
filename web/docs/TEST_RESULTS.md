# Web 0.2.0 preview acceptance — 13 December 2026

**The primary website is deployed and passed live acceptance.** [PR #7 CI 49017062468](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49017062468) passed all **5/5 jobs** at source `48473ddee336d0b4510f72700c93f7c4b26dc7e7`. The tested PR merge `be3e208fd0332caf4dd29a8af182ff51653e4e8f` and actual main merge `15812c74963aa6b8aca86dd3089c73c90b6b759a` have the same full tree, `6986b562e6175b0bc6d05862bb1066448de9d370`. Their Web tree is `5ba9b10b9fefd402f0df27ae3123e5234ffecc69`; product shell is **`b8d8d5df3e8be268ac7de208`**.

The independently downloaded CI artifacts contain **31 checked raw reports**. All **38 distribution files** match the reviewed build. These are actual final remote results; repeated common assertions within separate CI shards must not be added up as distinct user scenarios.

| Final PR CI report | Chromium 151.0.7922.34 | Firefox 153 | Linux Playwright WebKit 26.5 |
| --- | --- | --- | --- |
| Owned runtime | 65 passed | 64 passed | 65 passed |
| Retained Launcher/runtime integration | 25 passed | 25 passed | 25 passed |
| Adaptive product UI, including native fullscreen entry/exit | 37 passed | 37 passed | 37 passed |
| Adaptive policy and actual pressure diagnostic | 122 passed | 122 passed | 122 passed |
| Owned Session lab | 535 passed | 535 passed | 535 passed |
| Root/narrow-worker coexistence | 82 passed | 82 passed | 82 passed |
| Real three-version update migration | 454 passed | 454 passed | 454 passed |

The separate static lane passed product UI **124**, hosting **223**, PWA compatibility **172**, local-files core **306** and local-files UI **188** assertions across Chromium/Firefox, plus the actual storage and manual worker-lifecycle protocols. The dedicated WebKit PWA/file lane passed compatibility **87**, file core **125** and file UI **94** assertions. See the [exact gate bundle](../../docs/evidence/web-release-0.2.0/handoff.json), [runtime/PWA report verification](../../docs/evidence/web-release-0.2.0/runtime-pwa-verification.json) and [static artifact verification](../../docs/evidence/web-release-0.2.0/static-artifact-verification.json).

## Current primary HTTPS acceptance

Cloudflare deployment `252d12ae-f7d6-42da-834d-9bf7d546e0ad` succeeded from the exact main merge above. [The primary site](https://wut-browser-web.pages.dev/) passed **259 assertions** on **13 December 2026, 02:44:25–02:45:02 Asia/Bangkok**. The [immutable URL](https://252d12ae.wut-browser-web.pages.dev/) identifies that deployment. The live report SHA-256 is `8f06f4ae213c9f6b74d99410e2099750dec1ac6d68dd90a15742a18cde4ed967`.

Chromium 151.0.7922.34 and Firefox 153 used strict TLS validation. All **37 HTTP resources** matched the qualified CI artifact; actual owned-game Workers/WASM, retained views, local binary files, saves, backup, offline reads and restored instances passed with no page errors or off-origin requests. The same-origin file checks and worker states are owned-fixture evidence, not external-game isolation. Cloud Browser separately performed an explicit 0.1.0 → 0.2.0 update with no iframe open and observed Thai/dark/Auto plus one saved item preserved.

[Main push CI 49017891008](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49017891008) has observed failures in the Firefox runtime lane (hidden plain-fullscreen menu) and WebKit migration lane (`timeOrigin` observation differing by 1 ms while the document/token/frame identities remained the same). Root-cause review and the new static artifact binding are still in progress. These observations are not yet a diagnosed product or harness cause. The completed primary test uses the independently verified PR artifact whose tested full tree exactly equals the actual main merge; the later push run is not reported as passed, and the deployed preview is not labeled Stable.

The final CI fixes preserve earlier failures: runs 49013794231 and 49014867834 exposed the sparse native-callback policy gap; run 49015807264 exercised the repaired policy but failed later fullscreen observation readiness. The final source waits for the real fullscreen event and layout predicate while retaining the original native transition and Worker-retention assertions. No failed run is relabeled as successful.

## Historical integrated candidate `2981…`

The earlier candidate shell **`2981ffb659953e247ba73067`** had the local combined acceptance below. Its CI and live HTTPS promotion were still pending at that checkpoint. These reports remain bound to those earlier bytes, not the deployed `b8d8…` shell. Every report is indexed with exact SHA-256 in [the evidence manifest](evidence/runtime-integration/manifest.json); prior failures and earlier checkpoint reports are retained.

| Historical candidate check | Executed result | Scope |
| --- | --- | --- |
| Full retained game runtime | 192 assertions passed | Chromium 151.0.7922.34, Firefox 153, Linux WebKit 26.5 |
| Launcher/runtime/file integration | 73 passed | Same three engines; retained documents and real downloads |
| Adaptive product UI | 109 passed | Actual Canvas drawing counts, manual modes and retained Workers |
| Adaptive policy and real pressure diagnostic | 107 passed | Pure bounded traces plus native rAF/Canvas sampling; separate from game benchmark |
| Three-version manual update migration | 866 passed | Real 0.1.1→0.1.2→0.2.0, three browser processes per engine, cold offline readback |
| Root/narrow Service Worker coexistence | 224 passed | Exact root document/controller/cache preservation and scoped nested-worker reset |
| Existing product regression | 124 passed | Current candidate, Chromium/Firefox |
| Current hosting/offline routes | 223 passed | Current generated assets, Chromium/Firefox |
| Current PWA compatibility | 172 passed | Chromium/Firefox; Linux WebKit runs in its separate CI lane |
| Current local file core/UI | 306/188 passed | Chromium/Firefox; previous unchanged module three-engine evidence431/281 retained separately |
| Existing transactional storage and manual worker lifecycle | Passed both engines | All7 storage cases per engine and actual manual/failed/held update protocols |

The combined `npm test` command exited0 against that historical distribution. The prior full Session lab suite passed1,601 assertions on its unchanged source; the224-assertion coexistence suite tested that lab integrated into that candidate. These counts overlap in feature coverage and are not a number of distinct user scenarios or a whole-project completion percentage.

Physical iPhone/iPad, installed iOS PWA, macOS Safari, Edge, real Google login, sustained Wolvesville gameplay, audible device output and hardware gamepad operation remain **Not Tested/Not Verified**. WebKit automation is labeled separately. No current result demonstrates general APK/EXE execution, Roblox in Wut, independent external-game cookies, device-total RAM, GPU utilization or external-game FPS.

## Historical Web 0.1.0 evidence

### First Web Edition test checkpoint

Historical checkpoint: **12 December 2026**. Web **0.1.0 preview**, shell build `639d1c2675a1028ef41f0419`, passed local acceptance and GitHub Web CI and was first deployed at [wut-browser-web.pages.dev](https://wut-browser-web.pages.dev/). The initial deployed source was `19e256f829336e5f09534bf6f657b5b2c1e305df`; these results do not replace the newer source-bound acceptance above.

## Historical 0.1.0 evidence

| Gate | Actual result | Evidence |
| --- | --- | --- |
| TypeScript and static production build | Passed on Node24.24.0; Vite8.4.2/TypeScript7.0.2 locked dependencies | Build output; [source/build verification](evidence/2026-12-12/verification.json) |
| Real product UI, Chromium Headless Shell151.0.7922.34 | **62 assertions passed**, zero page errors/off-origin requests | [Product report](evidence/2026-12-12/browser-report.json) |
| Real product UI, Playwright Firefox153.0 | **62 assertions passed**, zero page errors/off-origin requests | Same report |
| Actual IndexedDB integration | **7 cases per engine passed** on both desktop engines | [Storage report](evidence/2026-12-12/storage-report.json) |
| Actual service-worker lifecycle | Passed both engines, including failed/held downloads and real30-second timeout | [PWA report](evidence/2026-12-12/pwa-lifecycle-report.json) |
| Pages-style HTML redirects and stopped-server offline routes | **109 assertions passed**:51 per engine plus7 shared checks | [Hosting report](evidence/2026-12-12/hosting-report.json) |
| Separate Firefox Containers prototype | **1,159 assertions passed**, official Firefox162.0, GeckoDriver0.37.1 | [Extension evidence](../../extensions/firefox-containers/tests/evidence/firefox-162-2026-12-12/summary.json) |
| GitHub Web CI | **Passed**; all 14 output files match the local acceptance build; UI124/hosting109/storage14 and both PWA lifecycle runs passed | [Run48991873507](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48991873507); [verified CI artifact](evidence/2026-12-12/ci-48991873507.json) |
| Cloudflare HTTPS and deployed bytes | **Passed** for 13 primary URL resources and 4 immutable URL resources, including required headers | [Deployment observation](evidence/2026-12-12/deployment-initial.json) |
| Live Cloud Chrome UI | Opened actual deployed app, offline-ready indicator observed, Thai/dark persisted after reload; fullscreen denied with correct message | Same deployment observation; physical installation and live offline navigation not inferred |
| Live HTTPS app and offline smoke, Chromium151/Firefox153 | **102 assertions passed** in total, including 18 UI assertions per engine plus shared HTTP/asset checks; actual root and Playground load offline, uncached request fails | [Executed deployed-site report and captures](evidence/2026-12-12/deployed-smoke.json) |

The final product UI run finished at **15:25:10.008UTC /22:25:10.008 Asia/Bangkok**. Storage ran15:14:36–15:14:43UTC against the unchanged model; final PWA lifecycle ran15:24:48–15:25:59UTC and hosting ran15:24:49–15:24:53UTC. These runs used owned loopback documents in disposable browser contexts. Playwright's Chromium launch has its usual headless test sandbox setting; it was used only for these owned fixtures, never for account sessions or public games.

## Product behaviors actually exercised

The UI suite opens the built app through its real headers and drives actual controls. It verifies official Wolvesville link initialization without requesting that game; unsafe/credential-bearing URL refusal; saving, pinning, favorites and reorder; an actual owned external popup with `window.opener === null`; truthful launch-attempt metadata; English/Thai and light/dark persistence; actual reduced launcher effects; and committed settings visible in another launcher window.

Two real Playground iframe documents use different document IDs. The suite writes and reads cookie/localStorage/IndexedDB/CacheStorage markers across those same-origin panes and explicitly verifies the **shared** durable data and sessionStorage behavior. Settings changes and navigation preserve document IDs. A third pane is refused, cancelling close preserves both frames, and confirmed close removes only the chosen one. Removing a saved launcher card leaves the external tab open.

Exports contain only launcher data. Invalid/future imports and cancelled imports preserve existing records. Responsive layouts at390×844,844×390 and1024×1366 are checked for horizontal overflow and captured. These dimensions are **not** real mobile, Safari or iPadOS tests.

Actual shell cache entries belong only to the owned origin. Offline navigation loads the real shell and saved settings while an uncached request fails. Browser-reported connectivity is recorded separately; `navigator.onLine` is not treated as proof of Internet reachability.

A second owned static revision produces a real waiting worker. Neither launcher nor its pane reloads automatically; cancelling an update preserves the documents. Explicit acceptance reloads only the requesting launcher, retains its data, closes its panes as disclosed, and preserves the other launcher and external page. A further update succeeds even when the database reader is blocked by an unsupported record; exact original rows remain unchanged and writes stay blocked afterward.

## Storage and update bugs found and repaired

1. A subscriber closing the store during commit notification could close `BroadcastChannel` before a pending mutation promise resolved. Persistence completion now resolves independently from best-effort broadcast; actual close-on-commit tests pass.
2. A late transaction or initial read could clear a `versionchange` blocker after another window upgraded the database. Blockers are now permanent for that store instance; both controlled lock/upgrade races pass with exact newer rows preserved.
3. `registration.update()` could resolve while the worker was still installing. The controller now waits for actual terminal worker state, retains failed installers observed through `updatefound`, reports redundant/download failure, and bounds waits with explicit retry messaging.
4. The UI's explicit update previously required a successful refresh of potentially newer storage. It now allows code activation without reading or rewriting incompatible launcher data; actual UI coverage verifies this path.
5. Cloudflare Pages redirects HTML filenames to clean routes. Precaching `/index.html` or `/lab/index.html` with `redirect: 'error'` would therefore fail on that host. The build now hashes the same exact HTML bytes under canonical `/` and `/lab/` keys. Both real engines installed all12 cache entries through a server issuing actual301 redirects, without requesting either redirecting alias. After the server stopped and every socket closed, fresh-query root and Playground navigations returned the exact built offline documents; an uncached request failed. Redirect refusal and integrity enforcement remain enabled. The initial deployed worker and its offline-ready indicator were verified separately as recorded below.

The storage suite also checks concurrent independent fields/settings/history, broadcast synchronization, pinned-group order, corrupted URLs, unknown schema rows and an already newer database version. The PWA suite preserves old hashed assets for existing clients, exercises simultaneous activation requests, tests failed first installation, and holds an actual required asset response for30seconds to verify timeout and late retry. Successful offline readiness of the old shell remains independent of a failed newer update.

## CI and first deployed-site verification

[Web CI48991873507](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48991873507) tested checkout `c8e34f05ab646fe809789fd0c5d692bed8b75594`, whose root tree exactly matches branch head `19e256f829336e5f09534bf6f657b5b2c1e305df`. Artifact16623764785 has SHA-256 `a6ce5d2d163279ca10d82c077329795867d39c3eaba110b88225f43eb698cafc`. Its 14 static files match the frozen local output; its extension archive matches the separately validated prototype. The verification report records engine versions and individual storage cases.

The dedicated Cloudflare deployment completed at **22:35:22 Asia/Bangkok /15:35:22 UTC**, with the same shell build, exact worker and manifest. A separate strict-HTTPS HTTP check compared the served files with the CI artifact and verified the response headers. A real Cloud Chrome visit confirmed app rendering, the offline-ready indicator and Thai/dark persistence after reload. That indicator is not a substitute for a network-off offline navigation test. The browser denied a fullscreen request; the app reported the denial without claiming success.

The first disposable CLI live-browser attempts stopped before UI actions: Chromium returned `ERR_EMPTY_RESPONSE`, and Firefox rejected an untrusted issuer. Those failed attempts remain recorded as environment-blocked. The managed CLI HTTP transport uses a CA already trusted by the host OS. Configuring that same existing CA only in fresh task-local browser trust databases, alongside the current environment proxy, qualified strict HTTPS on both engines. Both rejected an unrelated self-signed owned endpoint before any HTTP request reached it; `ignoreHTTPSErrors` remained false. No account profile, global trust store or repository runtime was changed. See [qualification evidence](evidence/2026-12-12/strict-tls-qualification.json).

The subsequent single live smoke ran **15:44:42–15:45:09 UTC /22:44:42–22:45:09 Asia/Bangkok** against the primary Pages URL and passed **102 total assertions**. It verified English/Thai persistence, two actual owned Playground documents retained through a language change, all12 exact same-origin shell cache entries, and fresh-query root/Playground navigation with browser networking disabled and interception removed. Uncached network requests failed. Chromium still reported `navigator.onLine=true` in that test environment; the test correctly relies on the failed uncached request and actual offline navigations rather than that hint. Both engines had zero page errors and zero off-origin page request attempts. The owned Playground drew its WebGL triangle in Chromium but reported WebGL unavailable in headless Firefox; neither observation establishes game compatibility. Physical installation and real mobile behavior remain untested.

### Firefox offline harness observation

Playwright Firefox's combination of `route('**/*')` interception and `setOffline(true)` rejected a navigation with `NS_ERROR_OFFLINE` even with an activated controller and complete cache. The same controlled page passed after the interception was removed. Chromium passed both variants. The report preserves the failed variant rather than hiding it.

To verify actual cache behavior independently, the lifecycle suite **stopped the owned HTTP listener and destroyed all its sockets**. Both engines then reloaded the shell successfully with no server response or request mocking. The product suite uses browser offline emulation without interception for that navigation, and restores the network guard before returning online. No worker policy was weakened to accommodate the harness.

## Browser and device limits

| Environment or scenario | Status |
| --- | --- |
| Headless Chromium151/Linux owned app | Tested as described above |
| Playwright Firefox153/Linux owned app | Tested as described above |
| Chromium151 and Firefox153, actual deployed HTTPS preview | 102 combined assertions passed; real owned UI, HTTPS byte checks and offline root/lab |
| Official Firefox162/Linux Containers prototype | Tested separately; temporary unsigned developer add-on |
| Live Cloud Chrome deployed preview | Real app/Thai/dark/reload/offline-ready indicator tested; fullscreen request denied; engine version not captured |
| Microsoft Edge | **Not Tested** |
| Safari/macOS | **Not Tested** |
| Safari/iPhone/iPadOS/Home Screen installation | **Not Tested** |
| Physical Android browser/installed PWA | **Not Tested** |
| Real mobile audio output, fullscreen and background continuity | **Not Tested** |
| Wolvesville authenticated gameplay, login persistence, audio/WSS/WebGL and sustained match | **Not Verified** |
| Wolvesville iframe/security-header compatibility | **Not Verified**; observed challenge document is not the game response |
| External-game FPS/RAM/GPU/ping or performance improvement | **Not Measured**; no such metric is displayed as real |

See [platform boundaries](PLATFORM_BOUNDARIES.md) for exact public-game observations. No game automation, stress load or security-policy bypass was used. See [session options](SESSION_OPTIONS.md) for the difference between ordinary web contexts and real Firefox cookie stores.

## Evidence integrity

`verification.json` records each executed source/test hash, all four report hashes, the actual service-worker hash and shell manifest. The storage report identifies the exact `model.ts`; the lifecycle report identifies `pwa.ts` and worker source; the UI and hosting reports identify the generated worker they exercised. Test-only static revisions retain exact local asset integrity and are explicitly labelled as fixtures, not Cloudflare deployments.

These files contain disposable fixture IDs and local filesystem/origin paths, not user credentials or game sessions. Reproduction commands are in [README](../README.md). A later source change requires the relevant tests again; an old report is not proof for an untested release.
