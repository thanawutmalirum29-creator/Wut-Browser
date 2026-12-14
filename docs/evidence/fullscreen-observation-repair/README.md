# Android fullscreen observation repair

Checkpoint 15 December 2026 03:17 Asia/Bangkok. This is an isolated instrumentation-fixture correction approved for new exact-source CI. It is not a passing device report or release approval.

## Original failure and observed chronology

Candidate `e8f1865254747eedafc91aae21e75458a8c97391`, synthetic merge `abfa0ea4c3b632026102905c2cb7ca8a68dcfc30`, full tree `0bd2d5b1fe9e7e67634b1d74b088df4d8a5cc8c6` failed its [canonical Android job151960506092](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49374819338/job/151960506092). Original artifact16803936464 is14,940,546bytes, SHA256 `91f4715bc9cd3eece4c3d51597fe919a8c8c31a9262a9f4d79bd5dc0ebf73bb4`. All1,150 original extracted members, source, shared APKs, signer, image and provider were checked. The unchanged parser reports29 completed methods:28pass,1failure,0skip, an incomplete runner and one active method at the1200-second cutoff. Later logcat events do not repair that incomplete instrumentation snapshot.

The failed method is `AdaptiveDeviceTest.fullscreenWithTabsSwitchesLiveDocumentsAndPlainModeHidesControls`. It fails inside `SystemFullscreenNotice.awaitAcknowledged`, before the app's fullscreen assertions. Device logcat records the real Got-it tap at19:47:03.366, the platform confirmation-change notification at19:47:05.505, and an observation lookup continuing to19:47:16.151. The original code reads the setting before this expensive observation and uses the earlier value afterward. Four later GamingControls entries are already confirmed with no new taps. Independent image review sees the same document with advancing counters and no tutorial in the failure capture.

This supports a stale-read race, but the exact failed loop readback value was not persisted. Preserve that inference boundary. The original helper failure and the overall suite cutoff remain genuine failed gates.

## Narrow correction and review

Author commit `9023b8c5e03c0226b69aa240e103de9bcc78babb` changes only `app/src/androidTest/java/dev/wut/browser/fixtures/SystemFullscreenNotice.kt`. The final source SHA256 is `d79a53e07bbe7bb49f343d97a0c05cebef75d49a8dc3e34cb23b8d1aafc8d8ae`. The exact confirmation read now follows the completed notice observation. The15-second deadline still bounds starting observation attempts; one in-progress observation already had its existing completion semantics. There is no deadline increase, extra gesture, platform-setting write, fake acknowledgement, changed success predicate or new skip.

Failure-only diagnostics preserve actual raw reads, last completed observation, phase/stage, partial capture files and action timestamps/delivery. They catch `AssertionError` as well as other throwables and rethrow the original error; a failed journal never stands in for a successful result. Old same-phase failure journals must be removed before a new invocation. Existing collectors already archive this directory, so no workflow, collector, or validator change is needed.

Offline `:app:compileDebugAndroidTestKotlin` passed in57seconds/33executed tasks. The independent reviewer matched source before/after compile, the original compile log and actual compiled helper classes. Root inspected the diff, unchanged validator and original evidence and verified exact integration equality. These are source/compile approvals; fresh device evidence is still required.

## Separate slowdown finding

The original8620 canonical archive and e8f artifact contain identical118 app/core sources and ten relevant harness/build files, plus equal emulator/provider/fingerprint. Across27 matched, originally completed passing methods, elapsed time totals783.750seconds before versus1077.894seconds now, a1.3753ratio. Several test classes slow by more than that. This does not establish one infrastructure cause or justify increasing the1200-second bound. The helper correction does not claim to solve the whole-suite timeout.

## Other results retained with exact source

- e8f API35 passes38methods:36passed and two specifically allowed unsupported-profile skips. Root independently revalidated all859 original members, input/source/provider binding and raw inventory. English/Thai visual reviews are scope-specific; the offscreen explanatory text is supported by the original fixture observation and is not falsely described as visible in saved screenshots.
- e8f30minutes passes8streams/61checkpoints/1,800,255ms with all37source hashes, stable identities and frame/byte progress. The original report and root/reviewer receipts agree. Its60-minute job continues independently.
- Old8620 completes its own60minutes at3,600,265ms/121checkpoints. All seven original Cloud workloads validate, but its Windows/API35 failures remain historical and these reports do not automatically qualify new source.
- Windows/Linux69cases, Host28, CloudPlay112, e8f Web8+Runtime4 and live Preview byte proofs remain in the preceding [e8fcheckpoint](../qualification-e8f1865/README.md). They are not rewritten as device success.

## Release and next-source boundaries

The unchanged Preview title explicitly requests fresh30/60-minute jobs on the new head. The actual planner decides other reuse; matching hashes alone do not authorize it. An incremental PR receipt is not accepted by the exact-main `verify_pr` path, which then performs the required fresh checks. Preserve main and CI attempts during eventual signing/publication. Fresh main packages, production signing, install-over11→12 and public asset hashes still apply. No0.2.1release is claimed here.

The separate dashboard wording branch `work/host-dashboard-wording-20261215` is pushed as `f26adafcea8c842738274f993772262f38876ac7`, with the exact tree of local author `c65e9bb`. It is not included in this fixture repair. The remaining-work audit maps actual implemented controls and explicitly leaves physical device/carrier/power tests, full4–1000kbps shaping, additional image protocols and build-specific changelog work outstanding.

`files.json` preserves exact copied receipt bytes. Large historical text-log duplicate extractions were removed only after full equality against retained, digest-verified original ZIP members; all original log bytes remain recoverable from the recorded archives. Current candidate evidence and source remain intact.
