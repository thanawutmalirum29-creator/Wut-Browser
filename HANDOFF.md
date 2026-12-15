# Wut Browser 0.3.7 Stable · Waiting for Android canonical verification

2026-12-15 06:13:52 UTC · [PR #32](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/32) · [Resume record](release-0.3.7.json)

The 294f9f1 Windows and Linux jobs passed 88/88 each and launched both installers. Both official PR artifact digests and all four installer checksums matched. The Web archive identifies Stable 0.3.7 with 64 matching asset digests. Recovery returned both tabs to the original sessions. The source-compatible run 49474194796 passed Cloud Play 165/165, Cloud Host 28/28, five short measurements, API 35 and the eight isolated API 37 lanes. Its Windows failure predates the repair. Wait for the current PR aggregate to validate the canonical Android result and all exact input bindings before merging.

[Current status, exact references and next action](AI_HANDOFF.md)

<!-- v037-current-end -->

## 15 December 2026 · [PR #32 qualification](AI_HANDOFF.md)

The signed [v0.2.1 Preview](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.1-preview) shipped with Web 0.3.6. Stable remains v0.2.0 and production Web remains 0.3.5. The 11/21 milestone count is **52.4%**. [PR #32](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/32) is a separate unreleased Desktop and Cloud fix. Run 49453037479 failed in Cloud Host and Cloud Play. The Linux and Windows jobs were cancelled. See [the current handoff](AI_HANDOFF.md) for evidence, owners and next steps.

# Wut Browser integration handoff · 14 December 2026

## Autonomous development resumed · 15 December 2026 (Thailand)

The owner has authorized continued implementation, testing and verified publication. Read the current section of [AI_HANDOFF.md](AI_HANDOFF.md) before the historical emergency stop below. Root and three actual subagents have integrated reviewed Library click retention, Android durable replay guards and dormant-close tombstones, PixelCopy ownership, authenticated receiver recovery, late snapshot byte accounting and Update Center CI evidence. Python 68/68 and actionlint pass. Integrated Android Core 52 + App 45 = 97 tests, Debug/test APKs and lint pass, with unchanged Android input hashes. These are not signed release APKs.

[PR #31](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/31) now qualifies the consolidated Preview at `31b286e` / tree `d762d8b752f8772eb5495771e1d46d544bff9fe5`. Android/Cloud run `49346227841` has passed Cloud 84/84, Host 28/28, Linux Desktop 45/45 and all five smoke sizes; its 30/60-minute jobs continue. API37 primary shards match all 64 source methods (56 passed, 8 deliberate skips); upgrade/canonical evidence is still being checked. API35 has one localization scroll-container failure, and Windows closes a page during navigation. Preserve those actual failures; do not call the candidate green.

Web run `49346227873` exposed ambiguous disclosure selectors, a runner sandbox binary mismatch, a WebKit native pressed-Text-node defect and a missing-cache iframe recovery defect. All now have reviewed candidate fixes. Final Web source `6403c7c` is integrated locally as `0b7742f`, with matching Web tree `1f694e3d07e57447f7d30a977c3c248bfd29bd7b` and shell `078b2da0a4186bd3494bc3c0`. Three engines pass 229 Local Runtime assertions each, including real 503/manual retry and eleven verified-cache recovery controls. Update Center passes eight scenarios per engine, with all 74 frozen distribution files independently verified. All seven Web suites also pass, with source and distribution hashes unchanged. Source is frozen unless a real failure needs a repair.

API 37 canonical plus all eight isolated lanes have now been independently validated from ten digest-checked original ZIPs: 64 methods = 56 passed + 8 expected skips, equivalent inventories, valid storage/profile and 12→13/11→12 upgrade evidence. API 35's original failure remains; its narrow observation repair `432e683` is integrated as `38bf4ac` and the instrumentation APK compiles with valid ZIP CRC. Exact labels, real gestures, the one-container invariant and the five-second deadline remain. Fresh CI must prove that fix and the Desktop health repair, which retains its eight-second watchdog and has real navigation/frozen-renderer regression evidence.

The original shell064 live HTTPS assets match 66/66, and a real Cloud Browser roundtrip Preview → Stable → Preview retained visible settings and entries. This is not evidence for the newer shell078 deployment, physical Safari/iPad or installed PWA acceptance. Read the latest PR #31 head/run after the next checkpoint push; do not substitute the old source's CI results. All prior failures and local full-Chrome EPERM constraints are preserved in AI_HANDOFF.md.

Keep main `f38df59` unchanged during the new feature Preview qualification. PR #29 and #30 are ancestors; preserve their work and running endurance, but never use their older binary results to qualify new feature files. The original #30 run has passed 30/60 minutes and still awaits 120 minutes plus aggregation. No new release or production promotion has happened. The detailed test limits, local source commits, agent ownership and next steps are recorded in AI_HANDOFF.md.

## Phase 2 and 3 · feature/smart-streaming-host

- After `f402b08` · **STOP · Emergency handoff** Read [AI_HANDOFF.md](AI_HANDOFF.md) and [the 50-branch and changed-file inventory](docs/plan/CHECKPOINT_2026-12-14.md) first. Last source is f402b08. Update Center passed three engines. Full Web regression on this source FAILED in Firefox at `web/tests/local-files-ui.mjs:217` after restart (selected exact game timed out). Six prior suites passed. Next reproduce with `npm --prefix web run test:local-files-ui` when work is authorized again. #29 remains Draft. #30 is separate and still awaiting 60/120-minute runs and final verification. No merge or release.

- After `c3178b9` · Emergency checkpoint on the existing feature branch. [AI_HANDOFF.md](AI_HANDOFF.md) is the next starting point. Saved the same-origin Update Center and rollback tests. `WUT_STABLE_ARCHIVE=/absolute/path/wut-web-0.3.5-static.zip npm --prefix web run build` and `cd web && node tests/update-center.mjs chromium,firefox,webkit` passed locally with the production pin. Full Web regression was still running at checkpoint. No merge, new publication or Production change. Read the handoff and recheck pending jobs before continuing.

- After `15739ba` · Android Dashboard supports owner-confirmed HTTPS Relay and disable, public-only DNS/TLS policy and explicit Host ID registration. Journal interruptions before disconnect or revoke cannot reopen earlier rights. `bash gradlew :core:test :app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest :app:lintDebug` passed (52 + 27). Sandboxed desktop full Node suite 43/43 with Electron 45.7.0. [Web staging for 15739ba](https://0c8a7292.wut-browser-web.pages.dev) matched 63/63 live responses and its manifest. Update Center in progress. Phone, iPad and authorized external networks still untested. Next test process recovery and release gates.

- After `d42261b` · Web WUT2 now requires a separate trusted HTTPS relay and a seeded one-use invitation. Browser relay access requires allowed Origins and Host IDs. `npm --prefix web run build`, `npm --prefix desktop run sync`, `node cloud/public/test/direct-e2e.mjs`, `node --test desktop/host/test/peer.test.mjs` (4) and `npm --prefix cloud/public test` (23) passed locally. Chromium and Desktop host exercised UI pairing, dropped ACK, reload, frame, probe, forget and revocation over TLS loopback. Android owner UI and interrupted-revoke tests in progress. No public relay configured and no external-device claim. PR #30 on 1e2e203 passed 30 minutes, 60/120 still running.

- After `1ee5a61` · Android Host opt-in reboot recovery, encrypted authorized grants and tabs, backoff, notification and owner dashboard. Local :core:test 52 and :app:testDebugUnitTest 26 passed. Debug APK, test APK and lint passed. No physical phone test yet. Next validate device gates and complete Web peer transport.

- After `b01a456` · The shared receiver now negotiates V2 capture size, probes 64p hashes, controls global snapshot pacing, separate streaming focus and per-pane profiles. `node cloud/public/test/direct-e2e.mjs` passed two real loopback tabs including 96p, freeze, manual refresh, independent rotation, gateway-free pairing, lost replies and revocation. Android debug + test APKs built. Rebuild Web before the next test. This is source only. No traffic claim for headers, audio, controls, or internet links. Next test throttling across 1–8 panes and implement opt-in Android restart and encrypted Host state.

- After `dbd753d` · Shared snapshot scheduler and focus rules. `node --test cloud/test/stream-budget.test.mjs` passed 5/5, including dropped frames, UTC caps and stale lease release. No receiver UI connected in this checkpoint. Next wire into the existing receiver with isolated input and compatibility checks.

Read the [complete owner plan](docs/MASTER_PLAN.md) before continuing. This phase starts at [1e2e203](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/1e2e203) and keeps the hotfix under test on #30. It includes #29 at 39685fd. Confirm with `git merge-base --is-ancestor 39685fd HEAD` and `gh pr checks 30`. Record the exact checkpoint with `git log -1 --format=%H`.

The [new run](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49328541180) passed Android build, Windows (including 480p after failover), Linux and Cloud Host. Web CI and Runtime passed. Device and endurance results were pending at the plan checkpoint. Next implement and test the shared scheduler, channel selection, Android service recovery and supported Host transports. Preview first. Stable must wait for physical acceptance and the release gate. No new VPS is authorized.

## 0.2.1 · Android versionCode 12, Desktop, Cloud and Web 0.3.6

Branch `release/connections-021` starts at PR 29 head `39685fd`, including main `f38df59`. The published v0.2.0 APK matched SHA256SUMS, release metadata and the pinned source `fb8f893`. Preserve its certificate and application ID. Track work here and in [release controls](docs/RELEASE_PIPELINE.md). No release is implied by a version bump.

### Connection work and qualification

- [PR 30](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/30) is the current release candidate. [Its first run](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49327230670) had a missing ZXing 3.5.3 POM and Windows failed to receive a 480p frame after gateway failover. A new Direct regression timed out on the old receiver when two selections raced Auto Fit. The receiver now applies the last choice once the resize settles. Keep the Windows 480p assertion, inspect only its redacted geometry on failure. The scoped Maven Central mirror served byte-identical ZXing POMs and JAR.
- Core 52/52 and Android JVM 21/21 passed after Android Auto Fit. Repeated the Cloud tests with Chromium sandboxed, 63/63 passed. A local JVM and Node smoke test exchanged real WUT2 packets in both directions with a dropped pairing response, ten times each. The WutOS keyboard generator checked browser bindings against WutOS 0360021. Use the newest CI run for publication.

- [Desktop and Web recovery](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/990ea43) and [Android recovery](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/ce4f190) follow the [shared WUT2 vector](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/5754209). The encrypted stores keep pending and active grants separate. Older hosts require their first pairing reply. See [usage, limits and tests](docs/CONNECTIONS_021.md).
- At the recovery checkpoint, local results were Core 52/52, Android JVM 20/20, desktop unit 33/33, sandboxed Host 8/8, public gateway 23/23, Cloud 63/63 and Python 62/62. The Cloud fixture used WUT_TEST_NO_SANDBOX=1 locally. Chromium Direct HTTPS/WSS covered QR recovery, two profiles, reconnection, input and revocation. This predates the additional Android viewport test. Linux WebKit used privately staged Debian libraries. Repeat the full canonical checks on the release tree.
- [PR 29 Windows](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49314500027/job/151740691801) timed out after the Auto Fit test failed. The test now closes Chromium before removing its locked profile. Keep all viewport, pixel and page identity assertions.
- The [installer pin](web/public/direct-host.json) binds setup and the read-only overlay to one commit. Keep the verified v0.2.0 runtime digest until a new runtime is independently qualified. The shell checks the bootstrap hash before execution. Review the public GitHub release, signer and asset receipts separately from the Web production pin.
- Check [Actions](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions) for the exact branch head. Use `[qualify-cloud-v0.2.1]` on the release PR, then the matching authorized main marker only after the complete gate. Keep main fixed while signing, installing over 0.2.0, publishing and checking public downloads. Follow [recovery instructions](docs/RELEASE_PIPELINE.md). Never rerun signing to replace verified signed bytes.
- Still requires a newly authorized endpoint for external device checks. Do not probe the old address. No physical iPad, carrier switch, owner gameplay or WutOS import is attested by loopback or emulator evidence.

## Earlier Web-first handoff · 0.3.6 preview

Start with [the Thai setup guide, screenshots and test boundary](docs/WEB_DIRECT_036.md) and [draft PR 29](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/29). The old VPS was permanently deleted. Its former address belongs to someone else. Never test it or reuse old codes. Do not provision paid infrastructure. Leave the production archive, APK identity, desktop releases and WutOS keyboard source unchanged.

1. Use the [branch preview](https://fix-web-direct-recovery.wut-browser-web.pages.dev/) consistently when copying the installer and pairing. The command includes its exact Origin. Check `web/public/direct-host.json` against the immutable installer before every promotion. The prebuilt amd64 runtime and read-only mounts in `cloud/compose.prebuilt.yaml` must remain compatible with the locked packages. Publish a fresh immutable Host pin if their contents change.
2. Rebuild with Node 24 and the locked dependencies. Run `npm --prefix web run build`, `npm --prefix web test`, `npm --prefix web run test:direct-ui`, `npm --prefix web run test:tabs`, `npm --prefix web run test:keyboard`, `npm --prefix cloud/public test`, `node --test cloud/test/smart-network.test.mjs`, `node cloud/public/test/direct-e2e.mjs` and the Python tests below. Direct E2E requires Linux sandboxed Chromium, OpenSSL, certutil and Host dependencies. Use `bash cloud/deploy/direct-tls-smoke.sh` for private Caddy TLS with a built Host or `WUT_PREBUILT=1` after staging the verified runtime and Caddy images. The separate `bash cloud/deploy/direct-low-memory.sh` requires enforced cgroups and the source-built image.
3. Test the first clean Ubuntu installation only on a newly authorized machine. Verify swap and permissions, repeated installation, status, update, reboot, certificate issuance and renewal. Check iPad camera, image, code, external Wi-Fi and cellular, owned input, reconnection, independent storage, and manual owner gameplay. Keep QR and grants out of logs. Record the duration gates and full build identity. Web first, then the native clients.

[PR 25](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/25) merged at `73dca10` after [Android](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49231581418) and [Web](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49231581501) passed. See [tested revisions and counts](PROJECT_STATE.md) and [wider product status](PROJECT_STATUS.md). The API 35 scroll failure and copied-job aggregate failure belong to the earlier `8dff3b0` attempt. Use the merged verifier and [retry rules](docs/CI_REUSE.md). Do not retry that old workflow to qualify current code.

## Reproduce locally

Use adjacent WutOS and Wut-Browser checkouts. Run from Wut-Browser with the Android SDK and JDK available.

```bash
python3 ../WutOS/keyboard/generate.py --check --browser .
python3 -m unittest discover -s scripts -p 'test_*.py'
bash gradlew :core:test :app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest :app:lintDebug
```

Follow [keyboard checks](docs/KEYBOARD_OVERLAY.md) for Web, Compose, Cloud and Desktop. The [WutOS IME fixture](https://github.com/thanawutmalirum29-creator/WutOS/blob/main/docs/keyboard.md) checks Thai composition, password and PIN controls and multi-touch repeat cancellation across UIDs. Keep synthetic inputs private. Review screenshots and XML for both languages under localization in both Android artifacts.

## Remaining release checks

1. Check the existing [release workflow and recovery jobs](docs/RELEASE_PIPELINE.md). Keep published v0.2.0 code 11 and the production Web pin unchanged. The merged branch is still a development build with the old version number. Select a new version and a higher code before qualifying a signed release with the existing key.
2. Check default-app selection and reversal, cold and warm HTTP and HTTPS intents, a link received during a New tab draft, and independent local tabs on physical hardware with an active WebView. The API 26 fallback only establishes the unsupported-provider behavior and scoped intent resolution.
3. Run the channel-specific endurance and signed upgrade checks, retain profile data and retest cancellation and upgrade through [Wut Update Center](https://github.com/thanawutmalirum29-creator/WutOS/blob/main/docs/update.md). WutOS imports only verified public stable APKs. Do not copy a PR build into System Edition.
