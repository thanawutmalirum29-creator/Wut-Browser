# Web release notes

## 0.2.0 preview — Local library and owned game runtime

Deployment checkpoint: **13 December 2026, Asia/Bangkok**. The [primary website](https://wut-browser-web.pages.dev/) serves shell `b8d8d5df3e8be268ac7de208` from main `77bdf15b382770bb06b3157335887b9f81a60c4c`, deployed at [immutable `9f8ccbe4`](https://9f8ccbe4.wut-browser-web.pages.dev/). [main CI 49019346726](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49019346726) passed **5/5 jobs**. All five artifact digests, **31 raw reports** and **38 build files** were verified; the current primary URL passed **37 exact HTTPS asset and 7 header checks**. The earlier primary functional run passed **259 assertions** on identical product bytes and retains its original source identity. See [DEPLOYMENT.md](DEPLOYMENT.md) and [current gate receipts](../../docs/evidence/web-release-0.2.0/main-ci-49019346726/handoff.json). **GitHub Preview release [`web-v0.2.0`](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/web-v0.2.0) was published on 13 December 2026 at 03:09:03 Asia/Bangkok**, targeting that exact tested source; [project status](../../PROJECT_STATUS.md) records the broader work.

- Add Safari/Home Screen guidance, current-window display reporting, safe-area layout and a local owner diagnostic page, preserving Thai and English.
- Add an OPFS/IndexedDB local file library with hashes, exact revisions, atomic commits, scoped game deletion, validated backup/import and truthful storage limits.
- Add the original Orbit Catch sample: checked WebAssembly in separate Workers, retained one/two/four-pane views, plain/fullscreen-with-tabs, actual input, local saves and bounded exports. Downloaded files and APKs remain inert.
- Add adaptive presentation based on real owned-page timings. It reduces sample drawing work when selected or when sustained observations justify it; it does not claim external-game FPS/RAM control or OS background guarantees.
- Add the owned Session lab and distinguish origin sharing, namespaces and real browser cookie-store isolation.
- Preserve user-controlled app-shell updates and old live clients. Actual three-version migration, browser process restarts and cold offline recovery passed in the three tested desktop engines.

The current main CI includes three separate runtime/Session/migration engine lanes, the Chromium/Firefox static-product lane and the Linux WebKit PWA/file lane. Each runtime lane passed all **37 adaptive UI assertions** and **486 three-version migration assertions**, with real native Document retention and reload negative controls. Shared integrity and policy assertions repeat between shards; totals are not distinct user scenarios. Exact runtime and storage counts are in [TEST_RESULTS.md](TEST_RESULTS.md). Historical PR #7, `2981…` local reports and failed attempts remain bound to their original source and bytes.

The failed main run [49017891008](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49017891008) is retained. Six reviewed test-only repairs added native fullscreen readiness and exact Document-handle identity while preserving the real transitions, geometry, Worker IDs, file/save bytes and process/offline checks. The fresh main gate now passes on unchanged product bytes. The original Firefox event sequence remains unproven; WebKit's recorded 1 ms clock difference is retained rather than hidden. This remains a **preview**, with the platform limits below.

Physical iPhone/iPad, installed iOS PWA, macOS Safari, real Google login and complete Wolvesville gameplay remain **Not Tested/Not Verified**. General Android/Windows emulation, Roblox execution, WebGPU and arbitrary package installation are not supported. The restricted WASI experiment lives on a separate developer branch and is excluded from this production build.

## Public release verification

The published release has 10 assets with API sizes/digests matching the reviewed frozen files. The static ZIP, evidence ZIP and SHA256SUMS were independently downloaded through actual browser download events and checked: 38 static files, 116 evidence entries, 31 raw CI reports and nine checksum entries match. See the [postpublication receipt](../../docs/evidence/web-release-0.2.0/publication/independent-postpublication-verification.json), SHA-256 `bb9dbac6e3fc0c94109570328f6ad7ab2effef218be015d7ce856a3d41774a71`. This verifies public delivery; it adds no new functional, physical-device or external-game test claim.

## 0.1.0 preview

Development checkpoint:12December2026. Publication status and URLs are recorded in [DEPLOYMENT.md](DEPLOYMENT.md), after actual deployment.

The first Web Edition adds a local Thai/English launcher, safe external website links, saved sites, pins, favorites, reordering and launcher-known request history. It includes light/dark/system appearance, responsive controls, two optional iframe panes, a controlled Playground and launcher-only performance modes.

Local data uses transactional IndexedDB with multi-window synchronization, strict schema validation and preservation on incompatibility. The PWA has manifest/icons, an integrity-checked owned app shell and explicit manual updates. Open external game tabs and other launcher windows are never forcibly reloaded.

The separate Firefox Containers developer prototype has controlled real-browser isolation evidence. It remains unsigned and must be loaded temporarily; the ordinary website/PWA does not create independent external-game cookie stores.

This is a preview. Complete Wolvesville gameplay/embedding and physical Safari/iPadOS/Android-browser compatibility are not established. There is no game RAM/FPS/ping measurement, background-throttling prevention, server-side game processing or reverse proxy. Read [test results](TEST_RESULTS.md) and [session limits](SESSION_OPTIONS.md).
