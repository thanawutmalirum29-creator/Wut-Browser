# Web Edition test results

Checkpoint: **12 December 2026**. These are executed results, not a feature wish list. The local acceptance build is Web **0.1.0**, shell build `639d1c2675a1028ef41f0419`. GitHub CI and production deployment results will be added after they execute.

## Current evidence

| Gate | Actual result | Evidence |
| --- | --- | --- |
| TypeScript and static production build | Passed on Node24.24.0; Vite8.4.2/TypeScript7.0.2 locked dependencies | Build output; [source/build verification](evidence/2026-12-12/verification.json) |
| Real product UI, Chromium Headless Shell151.0.7922.34 | **62 assertions passed**, zero page errors/off-origin requests | [Product report](evidence/2026-12-12/browser-report.json) |
| Real product UI, Playwright Firefox153.0 | **62 assertions passed**, zero page errors/off-origin requests | Same report |
| Actual IndexedDB integration | **7 cases per engine passed** on both desktop engines | [Storage report](evidence/2026-12-12/storage-report.json) |
| Actual service-worker lifecycle | Passed both engines, including failed/held downloads and real30-second timeout | [PWA report](evidence/2026-12-12/pwa-lifecycle-report.json) |
| Pages-style HTML redirects and stopped-server offline routes | **109 assertions passed**:51 per engine plus7 shared checks | [Hosting report](evidence/2026-12-12/hosting-report.json) |
| Separate Firefox Containers prototype | **1,159 assertions passed**, official Firefox162.0, GeckoDriver0.37.1 | [Extension evidence](../../extensions/firefox-containers/tests/evidence/firefox-162-2026-12-12/summary.json) |
| GitHub Web CI | Pending at this checkpoint | No CI-pass claim yet |
| Cloudflare production HTTPS/PWA smoke | Pending at this checkpoint | No deployment URL claimed yet |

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
5. Cloudflare Pages redirects HTML filenames to clean routes. Precaching `/index.html` or `/lab/index.html` with `redirect: 'error'` would therefore fail on that host. The build now hashes the same exact HTML bytes under canonical `/` and `/lab/` keys. Both real engines installed all12 cache entries through a server issuing actual301 redirects, without requesting either redirecting alias. After the server stopped and every socket closed, fresh-query root and Playground navigations returned the exact built offline documents; an uncached request failed. Redirect refusal and integrity enforcement remain enabled. The live deployment still requires its own verification.

The storage suite also checks concurrent independent fields/settings/history, broadcast synchronization, pinned-group order, corrupted URLs, unknown schema rows and an already newer database version. The PWA suite preserves old hashed assets for existing clients, exercises simultaneous activation requests, tests failed first installation, and holds an actual required asset response for30seconds to verify timeout and late retry. Successful offline readiness of the old shell remains independent of a failed newer update.

### Firefox offline harness observation

Playwright Firefox's combination of `route('**/*')` interception and `setOffline(true)` rejected a navigation with `NS_ERROR_OFFLINE` even with an activated controller and complete cache. The same controlled page passed after the interception was removed. Chromium passed both variants. The report preserves the failed variant rather than hiding it.

To verify actual cache behavior independently, the lifecycle suite **stopped the owned HTTP listener and destroyed all its sockets**. Both engines then reloaded the shell successfully with no server response or request mocking. The product suite uses browser offline emulation without interception for that navigation, and restores the network guard before returning online. No worker policy was weakened to accommodate the harness.

## Browser and device limits

| Environment or scenario | Status |
| --- | --- |
| Headless Chromium151/Linux owned app | Tested as described above |
| Playwright Firefox153/Linux owned app | Tested as described above |
| Official Firefox162/Linux Containers prototype | Tested separately; temporary unsigned developer add-on |
| Live Cloud Chrome production app | Pending deployment smoke |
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
