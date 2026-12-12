# Released b8: actual 30-minute eight-Worker continuity qualification

This is a new execution against the released b8 product, separate from the historical 2981 result.

Build: `b8d8d5df3e8be268ac7de208`. Release source: `77bdf15b382770bb06b3157335887b9f81a60c4c`. Browser: Chromium 151.0.7922.34, headless desktop. Actual monotonic duration: **1,800,711.381 ms**. Original-protocol assertions: **2,014**. Exit code: **0**. Local time: **2026-12-13 03:16:20.643–2026-12-13 03:46:21.355 Asia/Bangkok**.

The unchanged protocol opens 1/2/4/8 real owned Orbit Catch Workers through the actual UI, accepts each actual over-recommendation warning, compares paused saves, performs 100 dedicated tab switches with 2/4 panes, resumes all eight, and retains the same Worker objects/UUIDs through 30 real one-minute checkpoints. Each of 240 downloaded checkpoint saves advances from the preceding state. Subsequent checkpoint/save selections are additional to the 100 dedicated switches. No page/console errors, unexpected Worker closures or off-origin requests were recorded. All 38 product files and the running harness were unchanged at completion.

Only the snapshot-directory literal differs from the original 173-line harness. [The patch](provenance/target-only.patch), [release-byte provenance](provenance/prior-publication-binding.json), [raw report](evidence/report.json), [events](evidence/events.ndjson), [post-run evidence verification](provenance/verified-evidence.json), and [30-minute image](evidence/soak-30-minutes.png) are included. The snapshot was originally created at source0277; independent later CI/publication proof binds its exact 38 product bytes to release77bdf15. Historical test-input entries in that snapshot are not relabelled as the later CI harnesses.

Native visibility was checked at start and at every checkpoint; the historical protocol does not record every visibilitychange between observations. Continuous page-error, Worker-close and request listeners remained active. A separately approved 16.420-second library suite and 0.537-second two-blank-page visibility probe overlapped this run; their exact windows and the surrounding healthy soak checkpoints are retained in [the concurrency record](provenance/concurrent-qa.ndjson). No soak setting, source, timer or assertion was changed.

This qualifies 30 minutes only, not 60/120 minutes. It is an owned sample on local loopback/headless desktop Chromium, not public games, physical Safari/iPhone/iPad, installed PWA, background survival, OS memory pressure, crash recovery or an external-account isolation claim. Process/renderer/device RAM and CPU/GPU usage remain null. Executor memory availability was inspected only to coordinate short QA; WASM linear memory, browser hints and page callback timings are not game RAM or external-game FPS. No APK/Roblox execution claim is made. No disposable browser profile or game-account data is packaged.

See [REPRODUCE.md](REPRODUCE.md) and [MANIFEST.json](MANIFEST.json).
