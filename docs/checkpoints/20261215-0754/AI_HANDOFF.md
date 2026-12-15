# Wut Browser — current handoff

Updated: 2026-12-15 07:20 Asia/Bangkok. Continue the existing project and PR. This summary governs current state; original evidence and earlier complete checkpoints remain linked below.

## Owner instruction and release boundary

**Postpone 30/60-minute endurance during development; run it on the final frozen source before release.** PR #31 uses the existing `[qualify-shards]` title: short Cloud smoke plus unchanged Android canonical/API 35/shards/upgrades. No validator, assertion or timeout was relaxed. Do not restart intermediate endurance.

Run `49418134247` is **cancelled, not qualified**. All Android jobs were terminal before cancellation was accepted; both remaining endurance jobs stopped at `2026-12-14T23:46:22Z`. The dependent aggregate never ran. An earlier cancellation was blocked while canonical was active and was not bypassed. Never force reuse of cancelled work.

Stable remains [v0.2.0](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.0), Android code 11; production Web 0.3.5. Candidate Android/Desktop/Cloud 0.2.1, code 12, Web 0.3.6 is unreleased. Preserve main, signing assets and production Web pin.

## Source identity

| Item | Exact source / state |
| --- | --- |
| [PR #31](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/31) | Frozen `feature/smart-streaming-host` head `8e4a54b947ee63d32b8259fc19135c77eb197c6e`, tree `d6bcaded77a253b497ef6c8922e10b3913d3cb4d`; runtime434 plus reviewed test corrections3bbd577/a54b0f8 |
| Previous tested PR merge | `36ee0920b6d81bb4ca52d61db6fde5af58c5597f`; same tree `27dc51f577d2c1bec47b9810baa6bf3ff89d3cbe` |
| Main/base | `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e`; PR #29/#30 are already ancestors |
| Durable continuation | `work/continuous-20261215`; verified evidence checkpoint `8beb1ed8f2c003043af1674ea9508ca7d5febd40`, tree `32f0a210332fc6304a8a6974063b26a5501859d4` |
| Original evidence published | Local `7c4b1fb` exactly matches remote `f5688dec`, tree `77d90b318d29ef27ac56340687af167d7afad1ce`; later local `b682d931` exactly matches `8beb1ed8` |
| API 35 isolated diagnostic | `diagnostic/api35-profile-panel-20261215` at remote `b17a57103137cd2e9e30a2c31c48b67d9c00306f`, tree `242961bc481cc53a0f5b11321ead64da12b3c9cb` |

Server-authored commit IDs differ from local commits: require full Git tree equality and expected-head fast-forward. Root alone moves refs. Keep evidence checkpoints off the candidate during qualification.

Four-method state diagnostic is now published at `179de6bf4990681929c065c2fc6a37a06c85723f`, exact tree `9fd6efd6a03a008aad73505407d38ec576242513`, on `diagnostic/api35-profile-state-20261215`. Run `49424709129` passed all four original methods in order; artifact `16827525712` restores the relevant three profiles/three tabs and two retirement operations. It records 12 English and three Thai swipes, 30 snapshots. Required fixture-enabled instrumentation compilation passed in 54 seconds. Diagnostic only; its extra capture time can change timing and it did not reproduce the final sheet dismissal.

## Fresh qualification — source frozen

Fresh qualification uses frozen head `8e4a54b`; tested merge `a1db52f94668656eac8ab89f61745c38ac028282` has the identical tree `d6bcaded77a253b497ef6c8922e10b3913d3cb4d` and parents main `f38df59` + head `8e4a54b`. [Publication identity](docs/evidence/qualification-8e4a54b/publication.json) is bound to live GitHub data.

| Workflow | Run | State at this checkpoint |
| --- | --- | --- |
| Android/Desktop/Cloud | `49426996803` | Cloud Play149/150: initial Chromium startup timed out before its native lease scenario. Other jobs continue; main run status can say queued while jobs run. |
| Web | `49426996777` | All eight required jobs success; nine original ZIPs/source/producer checks and unchanged full gate validated. Static tests completed in178s; APT68.9MB/5s. |
| Runtime | `49426996765` | Four required jobs success; five original ZIPs/source bindings and unchanged merge_evidence gate validated by Web agent. |

**Current Cloud blocker:** original job152142134708 has149/150, zero skips/cancels,82.482s. The first raw sandboxed Chromium launch at `nativeLease` line28 exceeded its existing12000ms before any lease setup/scenario executed. The authenticated Agent native lease and corrected peer cases pass. Root/QA raw log SHA256 `d49a7398f928d7b3fc86477b0c95ec71c84c1a58d343f4e0370491b88b1109b9` matches. DBus/fontconfig text is not a proven cause. Existing evidence collectors support one unchanged failed-job retry **after attempt1 is terminal**. Root alone will rerun job152142134708 then; dependent aggregate will rerun too. Prior successful job originals retain producer attempt1; new Cloud/aggregate retain attempt2. Do not relabel evidence or interleave attempts while native jobs run. No retry has occurred and no timeout/concurrency/sandbox/gate changes are proposed. Keep Android jobs running. [Original failure](docs/evidence/qualification-8e4a54b/cloud-play-startup-failure.json).

The actual Web/Runtime source planners report **no reuse**, with dependency/test inputs changed. In addition to the two test corrections, the owner-directed `ROADMAP.md` endurance scheduling update is classified as universal by the unchanged planner. The earlier test-only reuse analysis was conditional; do not force reuse or change the planner. Previous results below remain scoped to their original source.

## Actual results and remaining blockers

| Scope | Evidence and implication |
| --- | --- |
| API 35 original lane | **42 = 39 pass, 1 fail, 2 explicit provider skips.** Remaining failure is `ProfileLocalizationDeviceTest.englishAndThaiExplainProfilesAndCancelDestructiveActions`: Profiles sheet disappears during Thai scrolling, confirmed in PNG and XML. Retirement regression and all three GamingControls cases pass. |
| API 35 isolated diagnostic | Run `49422529639`, artifact `16825690041`: original method passes both languages, but **zero swipes, zero panel snapshots, 42 lookup observations**, one restored profile versus three in the failing lane. This is non-reproduction, not a repair. Optional TAR contains an absent-directory error; normal original captures remain valid. |
| API 37 | Canonical **68 = 60 pass + 8 explicit skips**. Unchanged evidence/input validators and all eight shadow comparisons pass, including every upgrade phase. Does not cure API 35 or qualify the cancelled run. |
| Cloud original / correction | Original 434 is **149/150**. Actual diagnostic proves one rejected KeyA-down and one numbered release-only KeyA-up; no extra navigation/open. Reviewed test-only `a54b0f8` (root `0403957`) checks both exact full commands/bindings and full acknowledged profile at sequence 8. Product/deadlines/sandbox unchanged. Isolated peer file **9/9** and full Cloud **150/150**, no skips/cancels, on `5f006bb`, run `49421523766`, artifact `16823782691`. Root/QA verified all 38 bound hashes and 31 Cloud test files. The correction is included in this combined source; formal combined short CI remains required. |
| Desktop / Host / smoke | Linux and Windows **72/72 each** with original package validation; Host **28/28** plus Direct/Caddy/TURN/restart/image/archive checks. Actual original smoke 1/2/4/6/8 reports independently pass unchanged source/input validators. |
| Web / Runtime | Runtime originals pass. Seven Web jobs pass; static-web reached its existing 20-minute timeout after APT took 17m07s for 68.4 MB, leaving 2m25s for product tests. Whole Web gate remains unaccepted. Run next combined short-source candidate; do not extend timeout. |

**Observed Android test race and reviewed correction:** in the four-method original diagnostic, the exact owned-action lookup misses at 258993 ms; the already existing viewport XML 80 ms later contains that same owned card and its fully visible enabled clickable Go-to-tab button. The helper then performs six DOWN and three UP searches without rechecking before its first swipe. Root, Web and QA verified ownership, bounds and the original screenshot. Clean author `3bbd577` adds only a comment and the same `find()` predicate after the newer viewport observation, before any gesture. All original selectors, ownership checks, bounds, taps, deadlines and assertions remain; product code is unchanged. This corrects acting on an older absence. Persistent cache staleness and the exact prior final-dismissal mechanism are not claimed; fresh full native qualification is still required.

## Next actions

1. Keep head8e4a54b frozen under `[qualify-shards]`; inspect and retain fresh original short CI: Android build/canonical/API 35/all eight shadows/upgrades, Cloud full suite and five smokes, Host, Desktop Linux/Windows and all eight Web jobs. Source approval is not native acceptance.
2. The two changed test files are `ProfileLocalizationDeviceTest.kt` (same-predicate recheck) and `peer-session-recovery.test.mjs` (exact cleanup/binding/profile assertions). No diagnostic logging enters the candidate; no product, gate, selector, assertion or deadline is weakened. Do not spend another isolated four-method run without a concrete remaining risk: the required full lane is the next validation.
3. All current groups are selected fresh by the unchanged actual source planner because the combined source also changes ROADMAP.md. Cancelled434 additionally cannot supply reuse. Keep diagnostic, failed/cancelled and fresh accepted evidence on the continuation branch while the candidate is frozen; do not restart it for status-only commits.
4. After short-source qualification, freeze final source; restore `[qualify-preview-v0.2.1]` before the final checkpoint push, then run unchanged independent 8-stream 30/60-minute gates at that final stage.
5. Only after required gates: recheck main/PR/tag/release collisions; normal merge #31 with `[publish-preview-v0.2.1]`; freeze actual main through exact-main/signing/certificate continuity/production-signed 11→12 install-over/public-download checks. Publish **v0.2.1-preview, prerelease, not Latest**.
6. Physical Android/iPad/Safari, real carrier/reboot/gameplay/external-host acceptance and Stable 120-minute acceptance remain pending. No paid infrastructure or public relay.

## Progress and actual team

**10/21 = 47.6%, rounded 48%.** Original rubric: connection fixes, Smart Streaming, Update Center, Universal Host/recovery and Preview each 2/3; physical devices/networks 0/3; Stable/final branch organization 0/3. Partial tests do not advance a stage.

| Agent | Current responsibility |
| --- | --- |
| Root | Integration/source review, exact-tree publication, compact handoff, release gates |
| host_android | Reproduce and repair remaining API 35 failure; original native evidence |
| web_streaming | Independent native state/scroll review; Web/Runtime and corrected Cloud proof |
| qa_security | Independent source/result review; immutable evidence blob publication |

Four concurrency slots total. Reassign completed agents immediately; no fifth agent or duplicated work. Keep user chat brief and technical detail in the repository.

## Evidence and preserved history

- [Fresh8e4 publication/run identity](docs/evidence/qualification-8e4a54b/), [planner/APT/native independent reviews](docs/evidence/web-review-20261215/).
- [Continuation publication identity and blob coverage](docs/evidence/continuation-publication-20261215/), [state-prelude diagnostic source/compile reviews](docs/evidence/api35-profile-state-diagnostic-20261215/).
- [434 publication/qualification](docs/evidence/qualification-434f871/), [independent Cloud originals](docs/evidence/qualification-434f871-20261215/), [native originals](docs/evidence/android-native-434-20261215/).
- [API 35 diagnostic/non-reproduction](docs/evidence/api35-profile-panel-diagnostic-20261215/), [receiver trace/corrected tests](docs/evidence/receiver-recovery-434/), [Web/Runtime originals](docs/evidence/web-runtime-434/).
- [Complete previous 06:49 handoff](docs/checkpoints/20261215-0649/AI_HANDOFF.md), [previous status](docs/checkpoints/20261215-0649/PROJECT_STATUS.md): historical intermediate states, not current instructions.
- [Earlier complete handoff](AI_HANDOFF_ARCHIVE_20261215.md), [earlier status](PROJECT_STATUS_ARCHIVE_20261215.md), [legacy handoff](HANDOFF.md).
- [Roadmap](ROADMAP.md), [master plan](docs/MASTER_PLAN.md), [release controls](docs/RELEASE_PIPELINE.md), [CI reuse](docs/CI_REUSE.md), [current status](PROJECT_STATUS.md).
