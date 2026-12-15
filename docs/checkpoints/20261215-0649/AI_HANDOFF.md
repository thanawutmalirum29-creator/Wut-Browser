# Wut Browser — current handoff

Updated: 2026-12-15 06:49 Asia/Bangkok. Continue the existing PR; do not restart the project.

## Current source and release boundary

- Candidate: [PR #31](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/31), `feature/smart-streaming-host`. Frozen head `434f871de9c3c6f54036ac0fe4221cbccac7a4a2`, tree `27dc51f577d2c1bec47b9810baa6bf3ff89d3cbe`; new synthetic merge `36ee0920b6d81bb4ca52d61db6fde5af58c5597f` has the exact same tree and parents main `f38df59` + head `434f871`. [Publication identity](docs/evidence/qualification-434f871/publication.json) is bound to live GitHub data.
- Previous failed candidate: `48af8cdf02594d14f102d06cc6fbf337635c1f7f`, tree `8b097947776609e5db86ff4c050826031d964758`, tested PR merge `9c4943138fe23ad44732e45f5b5da7c77f3c5cf7`. Main/base remains `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e`. PR #29 and #30 are already ancestors; do not merge their work again.
- Published: [Stable v0.2.0](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.0), Android code 11, production Web 0.3.5. Candidate Android/Desktop/Cloud 0.2.1, code 12, Web 0.3.6 is not released.
- Merge and publication remain on hold. Preserve main, signed stable assets and `web/production-web.json` until the existing release gates pass.

## Latest state — read this before starting work

- **Current PR remains `434f871`; development title is `[qualify-shards]`.** Work branch contains reviewed peer assertion correction `a54b0f8`; product bytes are unchanged. Isolated full Cloud verification `49421523766` on `5f006bb` passes **150/150**, no skips, with all 38 file hashes and 31 tracked Cloud test files checked independently. Combine it with the proven Android repair for the next short-suite PR update.
- **Only unresolved Android failure:** API 35 `ProfileLocalizationDeviceTest.englishAndThaiExplainProfilesAndCancelDestructiveActions`; actual sheet disappears during scrolling. The isolated observation branch `diagnostic/api35-profile-panel-20261215` is published at `b17a571`, tree `242961bc`, run `49422529639`. It retains original gestures/assertions/deadlines and exact image/provider; its fresh isolated state differs from preceding full-suite state. Await originals before changing product or observer logic.
- **Canonical and every API 37 shadow/upgrade are independently validated:** exact 68 methods = 60 pass + 8 explicit skips, all eight shadow comparisons and all upgrade phases accepted. API 35 still has 39 pass / 1 fail / 2 explicit skips. Android originals survived cancellation.
- **User-requested intermediate endurance cancellation is complete.** After all Android jobs were terminal, only 30/60 were executing; the UI accepted cancellation. Both stopped at `2026-12-14T23:46:22Z`, run `49418134247` is cancelled, dependent aggregate was cancelled without running. Earlier cancellation was blocked while canonical was active; it was not bypassed. No cancelled work is a pass or forced reuse.
- Web `49418134377` is cancelled because static-web hit its existing 20-minute job timeout: APT downloaded 68.4 MB in 17m07s, leaving only 2m25s for product tests. Seven other jobs and Runtime originals passed, but the whole Web gate is not accepted. Preserve the infrastructure failure; use the next fresh short-source run, no deadline or validator relaxation.
- Desktop Linux/Windows each validate 72/72; Cloud Host 28/28 plus its actual package/image/Direct/TURN checks pass on 434. They remain source-scoped evidence, not release acceptance. Main and Stable stay unchanged.

## Progress — unchanged acceptance rubric

**Latest owner instruction (15 December): postpone 30/60-minute endurance during development; run it only when the final source is ready, before publication.** PR #31 now uses the existing `[qualify-shards]` title, which keeps native qualification shards and short suites while selecting the smoke channel. Do not start intermediate endurance again. Existing validators and final release requirements remain unchanged. The active mixed run has no individual-job cancel control; preserve its finishing Android originals before cancelling remaining endurance. Cancelled work is never a pass or forced reuse.

Overall **10/21 = 47.6% (48% rounded)**. A bug fix or a passing subset does not complete a delivery stage.

| Workstream | Accepted stages |
| --- | --- |
| Existing connection fixes | 2/3 |
| Smart Streaming | 2/3 |
| Update Center | 2/3 |
| Universal Host and Android recovery | 2/3 |
| Preview | 2/3 |
| Physical devices and networks | 0/3 |
| Stable release and final branch organization | 0/3 |

## Original candidate failures (48af8cd)

[Android/Desktop/Cloud run 49409267785](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49409267785), attempt 1, belongs to the candidate above. Read its latest status before using the table; an in-progress run is not qualified.

| Scope | Observed result |
| --- | --- |
| Web 49409267818 / Runtime 49409267754 | GitHub reports success; previous evidence remains tied to its own source |
| Build, Windows/Linux Desktop, Cloud Host, Cloud Play, smoke 1/2/4/6 | GitHub jobs report success; not a whole-release acceptance |
| Cloud smoke 8 | Failed at the unchanged exact ordered-input trace assertion; original report omitted the actual sequence |
| API 37 controls | Failed: rendered control for requesting the deferred tab through the tab strip |
| API 35 regression | 41 methods: 38 pass, 1 fail, 2 allowed unsupported-provider skips; same rendered-control failure |
| API 37 canonical | 67 methods: 58 pass, 1 fail, 8 deliberate skips; runner complete, same rendered-control failure; no timeout in this run |
| API 37 other primary shards and three isolated upgrade lanes | GitHub jobs report success; failed controls/canonical cannot be replaced by these |
| Cloud 8-stream 30/60 minutes | Original 30/60 reports both verified: 1,800,277 / 3,600,259 ms, 61 / 121 checkpoints. Historical 48af inputs only; neither certifies repaired input bytes |

Original job logs, artifact IDs, hashes and exact-source bindings are retained in the continuation evidence. A missing native trace remains unknown, even when a separate defect is reproduced.

## Reviewed integration published; fresh qualification running

The published integration includes all approved source and preserved evidence below. Fresh run IDs: Android/Desktop/Cloud `49418134247`, Web `49418134377`, Runtime `49418134289`, all first attempts on `434f871`. At this checkpoint Android source planning succeeded and product jobs are running/queued; no whole-run success is inferred. The old run remains failed and is never rewritten. Author commit IDs in local receipts identify worktree snapshots; GitHub publication uses an exactly equal Git tree with a new server-authored commit ID. The publication source map records those local source trees and the integrated blob hashes.

- Android SessionStore: reject callbacks no longer replace pending authorized retirement writes; source `f3f9640`. JVM 119/119, instrumentation 68-method compile; new native method still pending.
- Receiver: cancelled unsent old input, possible-hold ownership through unknown ACKs, immutable cleanup retries, and legacy drag input pause without closing/relaunching the session. Final author `8935ba8`, full evidence tip `9920eab`; independent 11/11. The early healthy-frame inference was corrected in its retained evidence.
- Legacy lease timer: predecessor `ee8f3bf` adopted; independent 11/11 and original failure trace retained.
- Desktop startup: preserve still-authorized encrypted sessions/profiles after real EADDRINUSE; author `ad979590`, independent 3/3, browser stub scope explicit. Three literal test names now satisfy the unchanged release inventory; no validator change.
- Android observation: author `d84511bb`, 15 test-only lines clear the public observer cache before the same native predicates. Both original and fixture-enabled diagnostics show missing cached B → fresh enabled/clickable B without input or metadata change. Corrected run `49415911793`, artifact `16820167674`, remains 2 pass/1 original failure; it is diagnosis, not qualification. All original selectors, assertions, physical taps and 45-second deadline remain unchanged.
- Integrated targeted input tests: 22/22; Desktop JUnit 3/3 accepted by the unchanged inventory validator. Integrated Web typecheck/build passed, shell `2ec516dafac1c93b106680a6`. Actual browser tests remain pending because local native launch was denied at socket creation; no sandbox reduction.
- Main, production pin, version numbers, original test inventories, canonical timeout and qualification title remain unchanged.

## Fresh qualification blocker — 434f871

- Android/Desktop/Cloud run `49418134247`, Cloud Play job `152111469583`: **149/150 pass**, one failure in authenticated recovery. The existing assertion expects one control RPC and observes two; original output lacks command bodies. Do not classify the extra call as replay or cleanup before examining actual trace and Host semantics.
- All original smoke 1/2/4/6/8 ZIPs pass the unchanged validator with all 37 input hashes, verified independently by QA and Root against GitHub digests. The successful native receiver subcases do not replace the failed suite.
- Runtime run `49418134289` originals independently validated by Agent 2; prototype scope only. Android build succeeds; canonical/API 35/controls/retirement and upgrade lanes are active or queued. Endurance remains pending.
- Isolated diagnostic branch `work/receiver-recovery-diagnostic-434`, remote `d5782a74433142615f31d882cd064bf98f3662c2`, exact tree `e54b91a77de1cbcbd151966ecc8589d16ad0f350`, matches author `24150dd`. Only sanitized owned-fixture logging and a dedicated push workflow; original assertions/deadlines retained. Root and Host independently reviewed it. It cannot qualify the candidate.
- [Original failure and smoke proof](docs/evidence/qualification-434f871-20261215/README.md); [source and diagnostic identity](docs/evidence/qualification-434f871/cloud-play-blocker.json). Candidate and main remain unchanged; further work must fix or correctly establish the cause before any candidate update.

## Reviewed short-suite follow-up and remaining Android failure

The receiver recovery diagnostic `49419622019` preserved the original failure and recorded one rejected KeyA-down followed by a single numbered release-only KeyA-up, both at sequence 8. No extra navigation/open occurred; profile identity, URL, saved score and allocation stayed intact. Reviewed test-only correction `a54b0f8` replaces a broad RPC count with the exact two full command bodies and full profile equality with explicitly acknowledged sequence 8. It permits no extra/down/navigation/open replay and changes no product bytes, sandbox or deadline. Isolated full-peer verification `49420668675` on `d058944` passed **9/9, no skips**; Root independently validated original ZIP `16823956462` and all eight bound source hashes. Full Cloud short-suite verification is next while the Android defect is investigated; this does not make old candidate 434 pass.

Fresh Android API 35 completed **42 = 39 pass / 1 fail / 2 allowed skips**. New retirement and all three GamingControls cases pass; the remaining failure is `ProfileLocalizationDeviceTest.englishAndThaiExplainProfilesAndCancelDestructiveActions`, where the actual Profiles sheet disappears during a scroll while seeking Thai Go to tab. PNG/XML agree the sheet is absent, so it is not classified as the earlier stale-cache problem. API 37 controls pass 9/9, and the other short shards/three upgrade lanes report success; canonical remains active at this checkpoint. Host agent is diagnosing the original localization failure without changing deadlines or dropping assertions.

## Actual four-agent team and isolated work

| Agent | Ownership / current state |
| --- | --- |
| Root | Published `434f871`, froze candidate, records status/evidence separately; inspect full evidence and control Preview merge/publication |
| `host_android` | Observer diagnosis and Desktop startup repairs complete; own fresh Android native lanes, SessionStore method, upgrade and canonical evidence |
| `web_streaming` | Receiver repair and independent Android review complete; own fresh Web/Runtime artifacts and exact built asset closure |
| `qa_security` | Independent source reviews complete; own fresh Desktop/Cloud smoke and 30/60-minute originals, with old-source endurance kept separate |

Use four agents total. Historical references to six agents in the archive describe the predecessor's run, not available concurrency now.

## Work completed in this continuation

- Read live branches, commits, PRs, Actions and releases through the owner GitHub connection; clone matched the current candidate SHA/tree. Preserved existing follow-up branches instead of rewriting them.
- Reviewed the existing input-lease timer repair. Exact original player source fails its new phase regression; the repaired targeted suite passes 11/11. Native/browser execution and new full CI are still required.
- Fixed rejected session saves replacing an earlier accepted retirement queued under the same coalescing key. Error delivery is now an ordered, noncoalescing barrier. Added a deterministic Android test for both malformed and stale rejection paths, authenticating real ciphertext with a fresh worker. Two independent source reviews approved it; local JVM 119/119 and instrumentation compilation passed, while device execution remains pending.
- Existing Python release/CI checks pass 70/70. This does not certify Android, browser, endurance or signed upgrade.
- Local browser installation initially failed because binaries were absent and the official Playwright download returned HTTP 403. Preserve setup failures separately from product failures. Recover only through supported project artifacts or CI; retain sandbox and TLS validation.

## Next actions

1. Observe the three fresh runs above. Publication used checked expected-head fast-forwards and exact-tree verification. Validate native inventories (canonical 68, API 35 42, controls 9) and the unchanged predicates against their actual originals; do not infer success from local compilation.
2. Freeze the candidate while collecting fresh originals. Keep diagnostic evidence and subsequent status-only checkpoints on the separate work branch so they do not restart qualification. Diagnose actual failures without changing deadlines or lowering assertions.
3. First complete repaired-source short suites and unchanged Android canonical/API 35/shards/upgrades, Web, Runtime, Desktop and Cloud. Per the latest owner instruction, defer independent 8-stream 30/60-minute Preview gates until the final source is ready. Then use the final qualification title/checkpoint and require both original reports before release. Reuse only when the existing planner and validators allow the exact inputs.
4. Only after all required gates pass: preflight main, PR, release/tag collisions and in-flight publication; merge #31 with `[publish-preview-v0.2.1]`. Freeze actual main through signing, production-signed 11→12 install-over and public-download verification.
5. Publish only `v0.2.1-preview`, prerelease, not Latest. Physical Android/iPad/Safari, real carrier changes/reboot/gameplay, authorized external hosts and Stable 120-minute acceptance remain separate pending requirements. No paid infrastructure or public relay.

## Durable history and governing documents

- [Previous complete handoff](AI_HANDOFF_ARCHIVE_20261215.md) preserves every prior checkpoint, failed result, source and original reference, including `work/qualification-48af8cd` at `7aa3aa8`.
- [Previous complete project status](PROJECT_STATUS_ARCHIVE_20261215.md); [current project status](PROJECT_STATUS.md).
- [Roadmap](ROADMAP.md), [master plan](docs/MASTER_PLAN.md), [release controls](docs/RELEASE_PIPELINE.md), [CI reuse](docs/CI_REUSE.md), [legacy handoff](HANDOFF.md).

Update this summary and the technical evidence when actual results change. Local commits and unqualified checkpoints are not releases.
