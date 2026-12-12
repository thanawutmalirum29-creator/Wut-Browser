# Web 0.1.0 preview

Development checkpoint:12December2026. Publication status and URLs are recorded in [DEPLOYMENT.md](DEPLOYMENT.md), after actual deployment.

The first Web Edition adds a local Thai/English launcher, safe external website links, saved sites, pins, favorites, reordering and launcher-known request history. It includes light/dark/system appearance, responsive controls, two optional iframe panes, a controlled Playground and launcher-only performance modes.

Local data uses transactional IndexedDB with multi-window synchronization, strict schema validation and preservation on incompatibility. The PWA has manifest/icons, an integrity-checked owned app shell and explicit manual updates. Open external game tabs and other launcher windows are never forcibly reloaded.

The separate Firefox Containers developer prototype has controlled real-browser isolation evidence. It remains unsigned and must be loaded temporarily; the ordinary website/PWA does not create independent external-game cookie stores.

This is a preview. Complete Wolvesville gameplay/embedding and physical Safari/iPadOS/Android-browser compatibility are not established. There is no game RAM/FPS/ping measurement, background-throttling prevention, server-side game processing or reverse proxy. Read [test results](TEST_RESULTS.md) and [session limits](SESSION_OPTIONS.md).
