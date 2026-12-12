# Web release notes

## 0.2.0 candidate — Local library and owned game runtime

Development checkpoint: 13 December 2026, Asia/Bangkok. This section describes the tested branch; it does not assert that production has been updated. See [DEPLOYMENT.md](DEPLOYMENT.md) for verified URLs and source.

- Add Safari/Home Screen guidance, current-window display reporting, safe-area layout and a local owner diagnostic page, preserving Thai and English.
- Add an OPFS/IndexedDB local file library with hashes, exact revisions, atomic commits, scoped game deletion, validated backup/import and truthful storage limits.
- Add the original Orbit Catch sample: checked WebAssembly in separate Workers, retained one/two/four-pane views, plain/fullscreen-with-tabs, actual input, local saves and bounded exports. Downloaded files and APKs remain inert.
- Add adaptive presentation based on real owned-page timings. It reduces sample drawing work when selected or when sustained observations justify it; it does not claim external-game FPS/RAM control or OS background guarantees.
- Add the owned Session lab and distinguish origin sharing, namespaces and real browser cookie-store isolation.
- Preserve user-controlled app-shell updates and old live clients. Actual three-version migration, browser process restarts and cold offline recovery passed in the three tested desktop engines.

New product evidence includes runtime 192, retained integration 73, adaptive UI 109, adaptive policy/diagnostic 107 and full update migration 866 assertions. Reports include hashes, engine versions and their exact scope. Physical iPhone/iPad, installed iOS PWA, macOS Safari, real Google login and complete Wolvesville gameplay remain unqualified. General Android/Windows emulation, Roblox execution, WASI, WebGPU and arbitrary package installation are future work.

## 0.1.0 preview

Development checkpoint:12December2026. Publication status and URLs are recorded in [DEPLOYMENT.md](DEPLOYMENT.md), after actual deployment.

The first Web Edition adds a local Thai/English launcher, safe external website links, saved sites, pins, favorites, reordering and launcher-known request history. It includes light/dark/system appearance, responsive controls, two optional iframe panes, a controlled Playground and launcher-only performance modes.

Local data uses transactional IndexedDB with multi-window synchronization, strict schema validation and preservation on incompatibility. The PWA has manifest/icons, an integrity-checked owned app shell and explicit manual updates. Open external game tabs and other launcher windows are never forcibly reloaded.

The separate Firefox Containers developer prototype has controlled real-browser isolation evidence. It remains unsigned and must be loaded temporarily; the ordinary website/PWA does not create independent external-game cookie stores.

This is a preview. Complete Wolvesville gameplay/embedding and physical Safari/iPadOS/Android-browser compatibility are not established. There is no game RAM/FPS/ping measurement, background-throttling prevention, server-side game processing or reverse proxy. Read [test results](TEST_RESULTS.md) and [session limits](SESSION_OPTIONS.md).
