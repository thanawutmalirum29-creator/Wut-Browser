# Owned local runtime preview

Status on 13 December 2026 (Asia/Bangkok): the owned runtime is deployed in **Web 0.2.0 preview** at [the primary site](https://wut-browser-web.pages.dev/), shell `b8d8d5df3e8be268ac7de208`, exact main `77bdf15b382770bb06b3157335887b9f81a60c4c`. [main CI 49019346726](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49019346726) passed **5/5 jobs**; all 31 raw reports and 38 build files were verified. Current Production `9f8ccbe4` passed 37 HTTPS asset and 7 header checks, preserving the identical product bytes from the earlier 259-assertion primary browser run. GitHub Preview release [`web-v0.2.0`](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/web-v0.2.0) is published at that exact tested source; see [project status](../../PROJECT_STATUS.md) for the broader work. Physical iPhone, iPad, Safari, Home Screen installation, audible output and hardware gamepad operation remain **Not Tested**.

## What runs

Orbit Catch is an original Wut sample. Its included 143-byte WebAssembly module exports bounded arithmetic used by one dedicated Worker per live game. Each instance has its own WebAssembly memory and state. The module has no host imports. The build script checks the exact binary against its readable reference and exercises the exported operations.

The reviewed module SHA-256 is `aba2ac162bff4e37eb6ac38218e7bab97fe1661a2ff41081a85611a01a1d7209`. The Worker verifies that hash before compilation. A mismatched module is rejected. The page permits WebAssembly compilation through the specific CSP `wasm-unsafe-eval` token; JavaScript `unsafe-eval`, inline script and arbitrary downloaded programs remain prohibited.

This is not an APK loader, Android emulator, WASI implementation, Roblox runtime or Wolvesville runtime. Downloading a file into Local files never executes it. The sample's separate Worker memories do not isolate the cookie stores of external websites.

## Views and resources

- One, two or four visible game panes retain their existing Workers when tabs, layouts and fullscreen modes change.
- Fullscreen has plain and tab-strip modes, an optional remembered choice and a visible exit. Browser permission determines whether fullscreen succeeds.
- Canvas 2D is the default. The explicit WebGL/WebGL 2 selector only replaces the current renderer after the new context is created; an unsupported renderer leaves the live game intact.
- Only the sample's drawing cadence is adjustable. Presentation targets of 15, 30 and 60 are requested rates, not measured FPS. There is no claim to change third-party game quality.
- Auto observes native rAF gaps before applying that cadence and times actual synchronous drawing submissions. Sustained pressure reduces its target; recovery requires fresh stable observations. Manual modes take precedence, and visibility changes reset the measurement window. The separate budget readout never replaces a save/error result. See [the exact resource policy](OWNED_RESOURCE_POLICY.md).
- Hidden panes retain state. The document stops requesting simulation steps while the browser reports it hidden. Browser and operating-system suspension or termination still apply.
- A device-memory hint controls an advisory count, with an explicit user option to continue. No fixed maximum silently destroys another game.
- The displayed 65,536 bytes describe one WebAssembly linear memory. They are not process RAM, renderer RAM or total device memory.

## Explicit local saves

“Save locally” takes a snapshot from the actual Worker and stores a bounded JSON file at `saves/orbit-v1.json` through the reviewed Local files module. Each first save receives a new game-folder ID in the `local-owner` namespace. Subsequent writes use the last displayed operation's exact file revision, so a stale writer cannot silently overwrite a concurrent change. A failed write preserves the existing file and reports the failure.

“Open saved game” validates stored bytes, their hash, the listed revision and the strict sample save schema. It opens a **new paused instance**. The original saved file and any other live instances remain unchanged. Saving that copy allocates a separate folder. Closing a live game does not delete a saved folder. The integrated Launcher’s Local files screen supplies file deletion and backup management.

Reloading or losing the runtime document does not restore a running Worker automatically. Only explicitly saved state can be reopened. Browser storage can be evicted or cleared; export a separate backup for valuable data. Importing a save checks its 16 KiB bound and schema before creating a new game. Invalid or future versions are rejected without changing existing games.

## Reproducible evidence

The initial runtime passed 129 assertions across Chromium 151.0.7922.34, Firefox 153 and Linux Playwright WebKit 26.5. After merging the reviewed PWA shell and adding local saves, the exact combined build `710f669ff3adcbb30a8b20b9` passed **153 assertions** on 13 December 2026 (Bangkok): Chromium 51, Firefox 50, WebKit 51, plus one before/after source-parity assertion.

The full machine-readable report is `evidence/runtime-local-saves-report.json`, SHA-256 `d9df46bae46f74cd49345c33a3d4c448f926f2c76afee0b7100f6cd665c06ec1`. It records input hashes, actual engine versions, fullscreen geometry, screenshots, local file IDs and exact stopped-origin offline controls. These are synthetic owned-game data, not account information.

The cases include an actual moving-orb hit, four separate Worker states, switching without state loss, both fullscreen modes, pointer coordinates after resizing, visible keyboard cursor, JSON export/import, corrupt WASM rejection, two independent local save folders, exact paused restore after document reload and exact restore while the origin listener and sockets are stopped. An uncached request must fail during the offline case. The local-files module has separate whole-browser restart evidence; this runtime UI case does **not** itself claim a whole-browser or operating-system restart.

Actual WebGL 2 drawing was verified through composited screenshot pixels in Chromium and WebKit. Firefox did not expose the tested context and retained Canvas 2D. The requested compact fullscreen window size was honored in Chromium/WebKit and was not honored by Firefox; the report retains the actual Firefox viewport. No engine is relabeled as an iOS device.

Run `node scripts/build-owned-wasm.mjs --check`, `npm run build`, and `node tests/runtime.mjs` from `web/` with the three Playwright engines installed. Runtime evidence defaults to `web/test-results/runtime`; `WUT_RUNTIME_EVIDENCE` selects a different output folder. Existing PWA, storage, hosting and product tests remain required when integrating this branch.

## Integration history and current delivery

### Reviewed integration checkpoint

The saved-game dialog was additionally corrected after a held-delivery regression reproduced six failures in the old implementation, across all three engines. A closed or replaced dialog now invalidates its generation; late list/read results cannot close the newer dialog, launch an older request or enable newer controls. Commit `3c3e543aba2433bae4e01b8123f213d164e0109e` passed 192 runtime assertions, preserving the earlier 153 checks and the new real-storage delivery cases.

The Launcher now opens one retained first-party runtime iframe. Moving to Local files or Settings and returning preserves its document and Workers, alongside the earlier Playground panes. A source-and-origin checked return message changes only the Launcher view. The runtime's language is the choice at its first opening; changing the Launcher language does not reload an active game.

Actual integration exposed a Firefox/WebKit CSP interaction: a Blob download initiated within the iframe was treated as a frame load and rejected by the existing `frame-src` policy. A controlled reproduction retained all failures; attached anchors, a synchronous click and popup permissions did not resolve it. The implementation keeps that policy and sandbox unchanged. A bounded, source-and-origin checked parent request validates the owned save format, copies only its numeric fields and prepares a top-level download. The reply says only that a download was prepared, not that the user saved a file. It accepts no arbitrary URL, path or uploaded program. The first corrected product integration passed 64 assertions across Chromium, Firefox and Linux WebKit, including exact Worker-to-file-manager bytes, retained documents, delegated fullscreen and actual downloads. The source-bound report is recorded separately from the earlier direct-runtime evidence.

### Historical integrated candidate — 13 December 2026

The earlier shell `2981ffb659953e247ba73067` integrated the retained Launcher, Local files UI, final Session lab and adaptive policy. Full runtime checks passed **192 assertions**, retained Launcher/export checks **73**, real adaptive UI checks **109**, and the bounded policy plus actual Canvas pressure/recovery diagnostic **107** across Chromium 151.0.7922.34, Firefox 153 and Linux WebKit 26.5. These four receipts are stored under `evidence/runtime-integration/`; they distinguish actual product checks from the separate pressure diagnostic and remain bound to the earlier shell.

In comparable two-second windows with two owned Workers and one game paused, actual full-canvas drawing calls were Battery/Performance: Chromium **27/81**, Firefox **25/66**, WebKit **25/67**. Both exact Worker identities and the paused save were retained. These are observed drawing calls of this sample, not game FPS, GPU time or a RAM benchmark.

The real 0.1.1 → 0.1.2 → 0.2.0 update protocol passed **866 assertions** with three independent process launches per engine, preserved live old clients, exact local files/archives and a migrated paused WASM save, including a cold offline restart. See [PWA_UPDATE_MIGRATION.md](PWA_UPDATE_MIGRATION.md). At that historical checkpoint CI and HTTPS promotion were still pending; the deployed shell and later gates are recorded separately below.

The current evidence does not qualify arbitrary games, physical Safari/iOS, Android emulation, WebGPU, SIMD, SharedArrayBuffer, WASI, gamepad hardware or audible playback. These remain separately tracked work rather than implied capabilities.

### Final product bytes and direct production migration

The slow-native-callback policy correction produces shell
`b8d8d5df3e8be268ac7de208`, remote source `d767a60c470b80e914c4dacdb3bb2d301a705f31`.
Its actual runtime 192, retained Launcher 73, root/Session-lab coexistence 224 and
three-version migration 866 assertions all passed across the three desktop
engines. The standard `npm test` suite also passed in Chromium and Firefox:
product UI 124, hosting 223, PWA compatibility 172, local-files core 306 and
local-files UI 188 assertions, plus the separate storage and manual PWA lifecycle
protocols. These are test assertions, not a count of independent user features.

The actual deployed 0.1.0 does not have to visit intermediate releases. A separate
direct 0.1.0 → 0.2.0 test passed **370 assertions**. The old build's 13 HTTP
resources match its existing strict-HTTPS production/CI proof byte for byte.
Each engine launched three real browser processes. Real UI settings, favourites,
pinning, one owned-site launch/history entry and the exact exported data survived
the manual update, process restart and cold offline restart. Cancellation and
update discovery retained both live documents; accepting the update reloaded
only the requesting document. Its old sibling pane and old hashed asset stayed
available. In the cold case the origin listener and sockets were stopped, the
new document had the activated root controller, and that controller acknowledged
the exact ready candidate shell. Both host and browser uncached controls failed.

The direct test preserves three durable owned-lab stores across process death.
Cookies and SessionStorage are checked in the same-process stage only; it makes
no general promise about login cookies or SessionStorage surviving termination.
Report: [`production-direct-upgrade-report.json`](evidence/runtime-sparse/production-direct-upgrade-report.json)
(`6f88c21ea57dfd4d60c3fbc38378b8a2babbfac04acb76da9cf03d3e92e2aec1`).
The separate peer review and baseline binding are preserved alongside it.

Run `node tests/production-launcher-upgrade.mjs` with explicit absolute
`WUT_PRODUCTION_UPGRADE_BASE_DIST`, `WUT_PRODUCTION_UPGRADE_CANDIDATE_DIST`,
`WUT_PRODUCTION_UPGRADE_EVIDENCE` and the 24-character
`WUT_PRODUCTION_UPGRADE_CANDIDATE_BUILD`. The baseline is pinned to the actual
published `639d1c2675a1028ef41f0419` shell; never replace it with a fabricated
older-looking document. Use an empty evidence directory to preserve failed runs.

The earlier [real HTTPS Preview](https://18b76618.wut-browser-web.pages.dev/) passed
259 assertions in Chromium and Firefox with strict certificate validation and
37 served resources matched to the actual CI artifact. CI 49015807264 still
failed its later fullscreen-readiness checks on Firefox and WebKit. The older `2981…` reports above
remain historical and are not relabeled as this new product build.

### Historical PR acceptance and initial 0.2.0 production — 13 December 2026

The completed [PR #7 CI 49017062468](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49017062468) passed **5/5 jobs**. Its source is `48473ddee336d0b4510f72700c93f7c4b26dc7e7`; the tested merge `be3e208fd0332caf4dd29a8af182ff51653e4e8f` and actual main merge `15812c74963aa6b8aca86dd3089c73c90b6b759a` have the identical full tree `6986b562e6175b0bc6d05862bb1066448de9d370`. Product shell remains `b8d8d5df3e8be268ac7de208`. All 31 raw reports were independently checked, including actual fullscreen event/layout readiness, native entry/exit and retained Worker assertions in each engine. Per-shard counts and receipt hashes are in [TEST_RESULTS.md](TEST_RESULTS.md) and [the gate bundle](../../docs/evidence/web-release-0.2.0/handoff.json).

The dedicated Pages deployment `252d12ae-f7d6-42da-834d-9bf7d546e0ad` succeeded from that main merge. The primary site passed **259 strict-HTTPS assertions** in Chromium/Firefox, including all 37 served resources, two real Workers/WASM, retained views, local file/save/backup operations, offline reads and a restored owned instance. These results establish the stated owned-runtime preview scope; they do not establish Wolvesville or Roblox gameplay.

The subsequent [failed main push run 49017891008](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49017891008) is preserved. Its Firefox fullscreen interaction and WebKit clock-as-identity observations led to six reviewed test-only repairs. Native fullscreen readiness, existing game identities/saves and actual retained Document handles remain strict; real reloads must invalidate those handles. The exact historical Firefox event sequence remains unproven. The new source passed the complete main gate below without changing the product build.

### Current main qualification

[main CI 49019346726](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49019346726) at `77bdf15b382770bb06b3157335887b9f81a60c4c` passed 5/5 jobs. Runtime reports passed **71 Chromium / 70 Firefox / 71 Linux WebKit assertions**, with retained Documents and real reload negative controls. Each engine also passed launcher 25, adaptive UI 37, policy/pressure 122, Session lab 535, root/narrow-worker coexistence 83 and migration 486 assertions. The fresh three-engine local runtime result is 210; the local direct production update is 382. These are separate suites, not additive unique scenarios. All five artifact digests, 31 raw reports and 38 distribution files match the source-bound [current gate receipts](../../docs/evidence/web-release-0.2.0/main-ci-49019346726/handoff.json). Current Production `9f8ccbe4` matches 37 HTTPS assets and 7 header checks; the original 259 browser assertions retain their earlier provenance.
