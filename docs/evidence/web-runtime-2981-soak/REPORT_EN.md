# Historical 2981 runtime: real 30-minute soak

**This evidence belongs to build `2981ffb659953e247ba73067`. It does not qualify the later `b8d8d5df3e8be268ac7de208` build containing the sparse frame-pressure fix.** Keep this historical receipt separate from the current product gate.

On 13 December 2026, 02:01:44–02:31:45 Asia/Bangkok, eight running owned game instances completed **1,800,715.554 ms** of observed wall-clock soak time: 30 minutes and 0.716 seconds. The process exited 0 with **2,014 assertions passed**, including preparation and retention checks. These are assertions, not 2,014 separate test cases.

## Actual operations

The harness opened 1, 2, 4 and 8 Orbit Catch instances through the real UI. It associated each new product UUID with a distinct actual Worker object. The observed browser hint recommended four instances; requests five through eight each required and received their own real confirmation.

It then performed 100 actual tab clicks across two- and four-pane layouts. Paused save data and all existing Worker identities stayed unchanged. After explicitly resuming all eight games, it recorded 30 minute checkpoints, verifying the same Worker objects and UUIDs, actual responding Worker contexts and advancing per-game simulation values obtained from real UI save downloads.

There were no page errors, console errors, unexpected Worker closures or off-origin requests. The original harness verified all 38 distribution-file hashes and its own source hash after completion. The browser was Chromium 151.0.7922.34 in a desktop headless environment, with the owned page foreground. No public game server received stress traffic.

## Limits

This was **30 minutes, not 60 or 120**. It is not physical iOS/iPadOS, installed-PWA or real-game/account qualification. Background eviction, crash recovery and cold process restart are outside this run; separate migration reports cover their own scope.

Process RAM, renderer RAM, total device RAM, CPU and GPU usage remain `null`: no verified process-attributed resource sampling was performed. The displayed 65,536 bytes is **WASM linear memory per instance, not total RAM**. Browser device hints are not measured resource consumption. Native rAF gap and synchronous drawing duration describe this owned page, not external game FPS or GPU time.

Separate Workers and owned saves do not create independent cookie stores for outside websites, and this sample does not demonstrate APK or Roblox execution.

## Files

The original [raw report](evidence/report.json), [event log](evidence/events.ndjson), [final screenshot](evidence/soak-30-minutes.png), byte-identical harness and immutable input manifest are retained. The screenshot is illustrative; actual identity and save assertions provide the retention evidence. See [MANIFEST.json](MANIFEST.json) for hashes and [REPRODUCE.md](REPRODUCE.md) for an isolated rerun without replacing the original receipt.
