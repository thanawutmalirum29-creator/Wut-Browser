# Web release notes

## 0.2.0 preview — Local library and owned game runtime

Deployment checkpoint: **13 December 2026, Asia/Bangkok**. The [primary website](https://wut-browser-web.pages.dev/) now serves shell `b8d8d5df3e8be268ac7de208` from main merge `15812c74963aa6b8aca86dd3089c73c90b6b759a`. [PR #7 CI 49017062468](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49017062468) passed all five jobs on a tested merge tree identical to that main merge. The actual primary URL passed **259 strict-HTTPS assertions** in Chromium and Firefox, with all 37 served resources matched to the qualified artifact. See [DEPLOYMENT.md](DEPLOYMENT.md) for the immutable deployment and exact evidence.

- Add Safari/Home Screen guidance, current-window display reporting, safe-area layout and a local owner diagnostic page, preserving Thai and English.
- Add an OPFS/IndexedDB local file library with hashes, exact revisions, atomic commits, scoped game deletion, validated backup/import and truthful storage limits.
- Add the original Orbit Catch sample: checked WebAssembly in separate Workers, retained one/two/four-pane views, plain/fullscreen-with-tabs, actual input, local saves and bounded exports. Downloaded files and APKs remain inert.
- Add adaptive presentation based on real owned-page timings. It reduces sample drawing work when selected or when sustained observations justify it; it does not claim external-game FPS/RAM control or OS background guarantees.
- Add the owned Session lab and distinguish origin sharing, namespaces and real browser cookie-store isolation.
- Preserve user-controlled app-shell updates and old live clients. Actual three-version migration, browser process restarts and cold offline recovery passed in the three tested desktop engines.

Final PR CI includes three separate runtime/Session/migration engine lanes, the Chromium/Firefox static-product lane and the Linux WebKit PWA/file lane; **31 raw reports** were independently checked. Each runtime lane passed all 37 adaptive UI assertions, including actual fullscreen entry/exit and retained Worker identities, and 454 real three-version migration assertions. Shared integrity and policy assertions repeat between shards; totals are not distinct user scenarios. The source-bound counts are in [TEST_RESULTS.md](TEST_RESULTS.md). Earlier `2981…` local reports and original failed CI attempts remain historical evidence for their own bytes.

The later main push run [49017891008](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49017891008) has observed failures in the Firefox runtime and WebKit migration lanes and is under investigation. That does not erase the completed PR CI or live acceptance, and this preview is **not a Stable release**. Final post-merge qualification remains open until the failure is explained and repaired with its required evidence.

Physical iPhone/iPad, installed iOS PWA, macOS Safari, real Google login and complete Wolvesville gameplay remain **Not Tested/Not Verified**. General Android/Windows emulation, Roblox execution, WebGPU and arbitrary package installation are not supported. The restricted WASI experiment lives on a separate developer branch and is excluded from this production build.

## 0.1.0 preview

Development checkpoint:12December2026. Publication status and URLs are recorded in [DEPLOYMENT.md](DEPLOYMENT.md), after actual deployment.

The first Web Edition adds a local Thai/English launcher, safe external website links, saved sites, pins, favorites, reordering and launcher-known request history. It includes light/dark/system appearance, responsive controls, two optional iframe panes, a controlled Playground and launcher-only performance modes.

Local data uses transactional IndexedDB with multi-window synchronization, strict schema validation and preservation on incompatibility. The PWA has manifest/icons, an integrity-checked owned app shell and explicit manual updates. Open external game tabs and other launcher windows are never forcibly reloaded.

The separate Firefox Containers developer prototype has controlled real-browser isolation evidence. It remains unsigned and must be loaded temporarily; the ordinary website/PWA does not create independent external-game cookie stores.

This is a preview. Complete Wolvesville gameplay/embedding and physical Safari/iPadOS/Android-browser compatibility are not established. There is no game RAM/FPS/ping measurement, background-throttling prevention, server-side game processing or reverse proxy. Read [test results](TEST_RESULTS.md) and [session limits](SESSION_OPTIONS.md).
