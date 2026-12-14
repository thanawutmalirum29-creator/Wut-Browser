# WutOS integration status · 14 December 2026

## Web 0.3.6 preview · [PR 29](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/29)

[Guide, Android comparison and evidence](docs/WEB_DIRECT_036.md) · [Preview](https://fix-web-direct-recovery.wut-browser-web.pages.dev/)

The checked preview build is `8bcd0f61ee06be1894282910` from `32572a842784539daad8b4895bbb409c7cfa00f1`. Both Pages hosts served all 62 shell routes byte-for-byte. Production remains Web 0.3.5. The Direct installer at `4da5271c300c9431cea8cb3a2587209a73317664` uses an integrity-checked released image and pinned source fixes. The old VPS and its address are retired permanently.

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
