# Wut Browser — current handoff

Updated: 2026-12-15 07:00 Asia/Bangkok. Continue the existing project and PR. This summary governs current state; original evidence and earlier complete checkpoints remain linked below.

## Owner instruction and release boundary

**Postpone 30/60-minute endurance during development; run it on the final frozen source before release.** PR #31 uses the existing `[qualify-shards]` title: short Cloud smoke plus unchanged Android canonical/API 35/shards/upgrades. No validator, assertion or timeout was relaxed. Do not restart intermediate endurance.

Run `49418134247` is **cancelled, not qualified**. All Android jobs were terminal before cancellation was accepted; both remaining endurance jobs stopped at `2026-12-14T23:46:22Z`. The dependent aggregate never ran. An earlier cancellation was blocked while canonical was active and was not bypassed. Never force reuse of cancelled work.

Stable remains [v0.2.0](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.0), Android code 11; production Web 0.3.5. Candidate Android/Desktop/Cloud 0.2.1, code 12, Web 0.3.6 is unreleased. Preserve main, signing assets and production Web pin.

## Source identity

| Item | Exact source / state |
| --- | --- |
| [PR #31](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/31) | Frozen `feature/smart-streaming-host` head `434f871de9c3c6f54036ac0fe4221cbccac7a4a2` |
| Tested PR merge | `36ee0920b6d81bb4ca52d61db6fde5af58c5597f`; same tree `27dc51f577d2c1bec47b9810baa6bf3ff89d3cbe` |
| Main/base | `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e`; PR #29/#30 are already ancestors |
| Durable continuation | `work/continuous-20261215`; last confirmed `2cce642e63e3b0e9f16a351061d3214fdaa16509`, tree `8d00440d580821422919f21d8a57ad83f2681cec` |
| Evidence publication pending | Local `7c4b1fb06b5841e71b2aa98bfd475a36973da437`, tree `77d90b318d29ef27ac56340687af167d7afad1ce`; later docs imports are a separate delta |
| API 35 isolated diagnostic | `diagnostic/api35-profile-panel-20261215` at remote `b17a57103137cd2e9e30a2c31c48b67d9c00306f`, tree `242961bc481cc53a0f5b11321ead64da12b3c9cb` |

Server-authored commit IDs differ from local commits: require full Git tree equality and expected-head fast-forward. Root alone moves refs. Keep evidence checkpoints off the candidate during qualification.

## Actual results and remaining blockers

| Scope | Evidence and implication |
| --- | --- |
| API 35 original lane | **42 = 39 pass, 1 fail, 2 explicit provider skips.** Remaining failure is `ProfileLocalizationDeviceTest.englishAndThaiExplainProfilesAndCancelDestructiveActions`: Profiles sheet disappears during Thai scrolling, confirmed in PNG and XML. Retirement regression and all three GamingControls cases pass. |
| API 35 isolated diagnostic | Run `49422529639`, artifact `16825690041`: original method passes both languages, but **zero swipes, zero panel snapshots, 42 lookup observations**, one restored profile versus three in the failing lane. This is non-reproduction, not a repair. Optional TAR contains an absent-directory error; normal original captures remain valid. |
| API 37 | Canonical **68 = 60 pass + 8 explicit skips**. Unchanged evidence/input validators and all eight shadow comparisons pass, including every upgrade phase. Does not cure API 35 or qualify the cancelled run. |
| Cloud original / correction | Original434 is **149/150**. Actual diagnostic proves one rejected KeyA-down and one numbered release-only KeyA-up; no extra navigation/open. Reviewed test-only `a54b0f8` (root `0403957`) checks both exact full commands/bindings and full acknowledged profile at sequence8. Product/deadlines/sandbox unchanged. Isolated peer file **9/9** and full Cloud **150/150**, no skips/cancels, on `5f006bb`, run `49421523766`, artifact `16823782691`. Root/QA verified all38 bound hashes and31 Cloud test files. Correction remains off PR head. |
| Desktop / Host / smoke | Linux and Windows **72/72 each** with original package validation; Host **28/28** plus Direct/Caddy/TURN/restart/image/archive checks. Actual original smoke1/2/4/6/8 reports independently pass unchanged source/input validators. |
| Web / Runtime | Runtime originals pass. Seven Web jobs pass; static-web reached its existing20-minute timeout after APT took17m07s for68.4MB, leaving2m25s for product tests. Whole Web gate remains unaccepted. Run next combined short-source candidate; do not extend timeout. |

API 35 source review: a downward swipe at a list boundary can dismiss Material3 1.4.0's sheet. A fresh viewport already contains the owned profile before another swipe, but the helper does not repeat its target lookup between viewport and swipe. This is a hypothesis; cache/layout/owner clipping is not established. Do not make a speculative product repair.

## Next actions

1. Host prepares a state-focused diagnostic using four unchanged original methods at actual raw-order positions2/29/30/31: Browser storage isolation, Network route isolation, Localization, ProfileLocalization. Use one instrumentation invocation, validate actual order/all four outcomes and capture pre-Profile profile/retirement/journal state. Web/QA review supports this shortest prelude; omitted native load/timing remains explicit. Use original42 if this does not faithfully reproduce. Preserve original assertions/selectors/gestures/deadlines.
2. Publish pending original evidence on the continuation branch with exact tree equality, then publish later docs delta. Immutable blobs are uploaded separately; no ref moves before all referenced objects exist.
3. Combine a proven Android repair with approved Cloud correction in one `[qualify-shards]` update. Validate all fresh original short suites: Android canonical/API35/shadows/upgrades, Web, Runtime, Desktop, Host and Cloud. Reuse only if existing planner/validators permit exact inputs.
4. After short-source qualification, freeze final source; restore `[qualify-preview-v0.2.1]` before the final checkpoint push, then run unchanged independent8-stream30/60-minute gates at that final stage.
5. Only after required gates: recheck main/PR/tag/release collisions; normal merge#31 with `[publish-preview-v0.2.1]`; freeze actual main through exact-main/signing/certificate continuity/production-signed11→12 install-over/public-download checks. Publish **v0.2.1-preview, prerelease, not Latest**.
6. Physical Android/iPad/Safari, real carrier/reboot/gameplay/external-host acceptance and Stable120-minute acceptance remain pending. No paid infrastructure or public relay.

## Progress and actual team

**10/21 = 47.6%, rounded48%.** Original rubric: connection fixes, Smart Streaming, Update Center, Universal Host/recovery and Preview each2/3; physical devices/networks0/3; Stable/final branch organization0/3. Partial tests do not advance a stage.

| Agent | Current responsibility |
| --- | --- |
| Root | Integration/source review, exact-tree publication, compact handoff, release gates |
| host_android | Reproduce and repair remaining API35 failure; original native evidence |
| web_streaming | Independent native state/scroll review; Web/Runtime and corrected Cloud proof |
| qa_security | Independent source/result review; immutable evidence blob publication |

Four concurrency slots total. Reassign completed agents immediately; no fifth agent or duplicated work. Keep user chat brief and technical detail in the repository.

## Evidence and preserved history

- [434 publication/qualification](docs/evidence/qualification-434f871/), [independent Cloud originals](docs/evidence/qualification-434f871-20261215/), [native originals](docs/evidence/android-native-434-20261215/).
- [API35 diagnostic/non-reproduction](docs/evidence/api35-profile-panel-diagnostic-20261215/), [receiver trace/corrected tests](docs/evidence/receiver-recovery-434/), [Web/Runtime originals](docs/evidence/web-runtime-434/).
- [Complete previous06:49 handoff](docs/checkpoints/20261215-0649/AI_HANDOFF.md), [previous status](docs/checkpoints/20261215-0649/PROJECT_STATUS.md): historical intermediate states, not current instructions.
- [Earlier complete handoff](AI_HANDOFF_ARCHIVE_20261215.md), [earlier status](PROJECT_STATUS_ARCHIVE_20261215.md), [legacy handoff](HANDOFF.md).
- [Roadmap](ROADMAP.md), [master plan](docs/MASTER_PLAN.md), [release controls](docs/RELEASE_PIPELINE.md), [CI reuse](docs/CI_REUSE.md), [current status](PROJECT_STATUS.md).
