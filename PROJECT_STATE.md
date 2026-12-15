# Wut Browser 0.3.7 Stable · Waiting for Android canonical verification

2026-12-15 06:13:52 UTC · [PR #32](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/32) · [Resume record](release-0.3.7.json)

The 294f9f1 Windows and Linux jobs passed 88/88 each and launched both installers. Both official PR artifact digests and all four installer checksums matched. The Web archive identifies Stable 0.3.7 with 64 matching asset digests. Recovery returned both tabs to the original sessions. The source-compatible run 49474194796 passed Cloud Play 165/165, Cloud Host 28/28, five short measurements, API 35 and the eight isolated API 37 lanes. Its Windows failure predates the repair. Wait for the current PR aggregate to validate the canonical Android result and all exact input bindings before merging.

[Current status, exact references and next action](AI_HANDOFF.md)

<!-- v037-current-end -->

## 15 December 2026 · [PR #32 qualification](AI_HANDOFF.md)

The signed [v0.2.1 Preview](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.1-preview) shipped with Web 0.3.6. Stable remains v0.2.0 and production Web remains 0.3.5. The 11/21 milestone count is **52.4%**. [PR #32](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/32) is a separate unreleased Desktop and Cloud fix. Run 49453037479 failed in Cloud Host and Cloud Play. The Linux and Windows jobs were cancelled. See [the current handoff](AI_HANDOFF.md) for evidence, owners and next steps.

## Preview 0.2.1 · 15 Dec 2026, 05:31 Bangkok · merge on hold

[PR #31](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/31) now points to `48af8cdf02594d14f102d06cc6fbf337635c1f7f` from `checkpoint/preview-021-integration-20261215`. Its synthetic merge `9c4943138fe23ad44732e45f5b5da7c77f3c5cf7` has main `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e` first and that head second. Both trees match `8b097947776609e5db86ff4c050826031d964758`. #29 and #30 are ancestors. No release or change to Stable 0.2.0 / production Web 0.3.5.

- [Android, Desktop, Cloud 49409267785](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49409267785), [Web 49409267818](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49409267818), [Runtime 49409267754](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49409267754) started 22:30 UTC. Read the latest attempt and source decisions before drawing conclusions.
- Includes accepted/committed save ordering, toolbar notice placement, timed localization drags, runner resource measurements, legacy input leases and stricter Cloud ordered-input checks. Old `bc3960a` Cloud 30 and 60 passed, but its API 35 failures and canonical API 37 timeout remain failures. Never promote old measurements to changed inputs.
- New hold. The unified receiver sent queued pre-disconnect input after a delayed ACK across offline/online in both capability fixtures. Verify cancellation on reconnect, legacy down retry and auto-repeat, and whether a rejected stale save can replace queued profile retirement before approving.

# WutOS integration status · 14 December 2026

## Web 0.3.6 preview · [PR 29](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/29)

[Guide, Android comparison and evidence](docs/WEB_DIRECT_036.md) · [Preview](https://fix-web-direct-recovery.wut-browser-web.pages.dev/)

The initial checked preview build was `8bcd0f61ee06be1894282910` from `32572a842784539daad8b4895bbb409c7cfa00f1`. Both Pages hosts served all 62 shell routes byte-for-byte. The follow-up build `ae827c4b66cc0f6a6855f557` rechecks the machine list when a live tab reconnects. In an isolated HTTPS test both Chromium and WebKit recovered from a concurrent directory and session outage, reopened the verified picker and used two independent profiles. Production remains Web 0.3.5. The Direct installer at `4da5271c300c9431cea8cb3a2587209a73317664` uses an integrity-checked released image and pinned source fixes. The old VPS and its address are retired permanently.

Local and CI tests covered interrupted pairing recovery, Direct input and frames, isolated Caddy TLS, one 360p Host fixture with enforced 1 vCPU and 1024 MiB, paced 64/128/512 kbps image responses, live WebKit preview, and 8 retained local panes in three engines. The old external failure remains unattributed. A new owner-authorized public endpoint, physical iPad, manual Wolvesville check and endurance evidence are still pending. Keep release gates closed.

[Project status](PROJECT_STATUS.md) tracks the product and release history. [PR 25](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/25) integrates Wut Keyboard 1.0.0 and HTTP/HTTPS intents. The public [v0.2.0](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.0) is code 11 and predates this integration. Keep its signed bytes and the verified Web 0.3.5 production pin unchanged.

## Verified integration

[PR 25](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/25) merged at [73dca10](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/73dca107f046115851d8911869b28a5b6eff4e2d). The reviewed head was `fae0810`, the base was `558c798` and GitHub tested `354c969`. The tested merge, the aggregate report, the branch and the resulting main commit all have tree `a56a03050896a37730f68c7747d1eef52187b0e0`.

| Source | Observations |
| --- | --- |
| [Android CI](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49231581418) | The build, desktop Linux and Windows, Cloud smoke and [aggregate verification](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49231581418/job/151469520636) passed. The aggregate records the smoke channel with no reused results. |
| [API 37](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49231581418/job/151459383639) | 56 of 64 passed, 8 skipped, no failures or unfinished cases. One live network test is opt-in. The remaining skips are methods selected by separate upgrade and migration commands. All nine separate single-case results passed across upgrade, profile upgrade and source migration. |
| [API 35](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49231581418/job/151459383580) | 36 of 38 passed, no failures or unfinished cases. Two tests require a provider with MULTI_PROFILE. Reviewed menu and network PNGs and XML for English and Thai on both APIs. Each language reported six menu and fourteen network labels. Both fixtures restored the session with no network probe or proxy change. |
| [Web CI](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49231581501) | Static Web, PWA, local file, owned runtime and Cloud Play checks passed. Production release assets stay separate. |
| API 26 local emulator | With the debug APK, package-scoped BROWSABLE intents for HTTP and HTTPS resolved to .MainActivity. Launching the HTTPS intent with no active WebView displayed the enable-or-update dialog. No Browser crash or ANR was logged. WutOS correctly refused the debug signer even though the package version matched the stable APK. |
| [WutOS PR 3](https://github.com/thanawutmalirum29-creator/WutOS/pull/3) | Wut Keyboard 1.0.0 matched across both trees. The [WutOS Android 15 installer test](https://github.com/thanawutmalirum29-creator/WutOS/actions/runs/49233768179) separately downloaded the official v0.2.0, canceled twice, installed after Android confirmation, compared installed bytes to the signed release and launched from Home. That release predates PR 25. |

The post-merge [Android run](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49235864534) and [Web run](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49235864394) passed by verifying and reusing matching PR evidence. They did not repeat the full device runs. The [signed release job](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49235992157) was skipped. Release endurance at 30, 60 and 120 minutes remains untested for this change.

## Development verification

- Combined PR head `8dff3b0` with main `558c798`. A pending web link now waits for an existing New tab draft to close. The URL policy strips the entire explicit HTTP port when upgrading port 80, including leading zeroes, and rejects empty ports.
- [API 35 attempt 1](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49225554999/job/151438799454) failed one of 38 selected cases. In artifact `16723477268`, the English network panel stayed at the same position after four swipes. The test now retries a stalled swipe through the matching panel's accessibility scroll action. It still requires real movement or a visible target, both translations, screenshots, unchanged proxy settings and no probe.
- [Attempt 2](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49225554999/attempts/2) passed 36 API 35 cases with two provider-dependent skips. Both languages rendered 14 network labels and restored the fixture. The aggregate failed on missing `source-2`. GitHub copied the first attempt's successful jobs with new IDs but original execution times. Replaying the real run metadata with the changed verifier selected `source-1`, `android-inputs-1`, the original full suite and the fresh API 35 archive. The failed aggregate remains rejected. See [retry rules](docs/CI_REUSE.md).
- Local tests on the integrated change passed 52 core and 16 Android JVM tests. The debug APK and instrumentation APK assembled and lintDebug passed. The versioned generator matched WutOS. The Web build, Chromium and WebKit keyboard tests, unified tabs and five Cloud keyboard tests passed. The local Cloud fixture needed `WUT_TEST_NO_SANDBOX=1`. WebKit loaded Debian libraries from a private directory after checking them with the loader. Keep the normal sandbox and dependency checks in CI.

A new signed release requires a higher version code, same signer, upgrade tests, channel qualification and a fresh WutOS import check. Real default-app role, cold and warm navigation and data retention on an upgraded physical phone remain open.
