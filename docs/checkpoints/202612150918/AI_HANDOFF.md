# Wut Browser — current handoff

Updated: 2026-12-15 09:08 Asia/Bangkok. **Main remains frozen at `eefcbb041b2a285bc1145794867d6aa33c948ba8` through final qualification and Preview publication. Do not advance main.** This checkpoint changes only documentation/evidence on `work/continuous-20261215`.

## Owner instruction, source and release boundary

The owner cancelled intermediate 30/60-minute tests. Short PR qualification completed before the normal merge of PR31. The single final actual-main Preview30/60 stage is now running; do not start another intermediate or duplicate endurance run. No assertion, duration, deadline, validator, signing or publication gate has been weakened.

- Frozen tree: `26aef40623b7afb5bad8d280fa76d1f26ba35428`; merge parents `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e` and `d6f4434eee0ff04870ed79a8e4fa00e530828809`.
- PR31 merged with literal title `[publish-preview-v0.2.1] Smart Streaming and reliable session recovery (#31)`.
- Stable remains **v0.2.0/code11**, production Web **0.3.5**. Candidate **v0.2.1-preview/code12**, Web **0.3.6** remains unpublished; Preview must be prerelease and not Latest.
- Main freeze and existing signing assets/production pin remain unchanged. Root alone moves refs, retries jobs and manages release.

## Actual final-main evidence

| Scope | Current evidence and limits |
| --- | --- |
| [Main CI49436365369](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49436365369) | Exact eef source, attempt1 still in progress at01:48UTC. Source/Linux/Windows receipts are actual `mode=test`, not reused. |
| Accepted before executor outage | JVM119; API35=40pass+2 exact allowed skips; controls9/9; network/profiles13/13; isolation7/7; browser/cloud30pass+8 explicit phase skips; three upgrade lanes/nine phases; Cloud150/150; five1/2/4/6/8-stream smokes; Host28; Linux72 and Windows72; input bundle, image/package gates. Originals were independently reviewed before outage; later local text receipts remain partly unpublished. |
| Canonical job152177352780 | SUCCESS01:39:49UTC. Host original log and Web's separately fetched byte-exact original confirm68=60pass+8 explicit skips plus nine completed1/1 upgrade phases. Original artifact16833595005 digest `f119c5148374738d5cd1daab68e238a504e30e2b110c8256206b27a7920bdc62`,22,405,502bytes. **Local ZIP/full unchanged validator replay remains unavailable**, not falsely recorded as passed. |
| Final30 job152174496346 | SUCCESS01:45:15UTC. Original log records real8-stream/30-minute Preview sampler action1,825,079ms. Artifact16832894002,18,311bytes,digest `4bba503c41887c93fa55d02cf5c9476cd0b86e89a2d7dcc8064b798b83c30b59`. Log/API observation is separate from pending raw-JSON aggregate/release validation. |
| Final60 job152174496311 | Still running at last fresh check; started01:14:27UTC. No success or duration acceptance claimed yet. |
| Localization job152177352703 | Sole observed failure: unchanged300-second artifact download timeout before native execution; zero native cases, no lane artifact. This lane remains unaccepted. See retry boundary below. |
| [Main Web49436365378](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49436365378) | Fresh8jobs/9originalZIPs, full unchanged gate and independent review PASS before outage. |
| [Main Runtime49436365366](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49436365366) | SUCCESS by legitimate direct PR reuse of fresh d6 run49435735048/attempt1/tested bf13d1ee; exact source/tree/environment/parents and4jobs/5ZIPs verified independently. Do not relabel them fresh main results. |
| Preview Web archive |721,887bytes; SHA256 `c442dda99526786084ba34c7ef1a9c52d55a2ed6adaeb339c073fbfca2918a6c`;74members exactly match fresh main Web dist; CRC,63SRI assets and3 UpdateCenter snapshots accepted. Public asset verification remains pending. |

## Executor outage and unchanged remote validation

The shared executor became offline and returned websocket502. GitHub Actions and the authorized owner connector continue to work. Product code and frozen main are durable on GitHub. Do not repeatedly probe the offline filesystem or use the removed browser namespace.

Root, QA and Host independently reviewed exact frozen-source validation. **Required acceptance continues through the shipped GitHub aggregate followed by independently repeated release validation.** Both download original artifacts, verify SHA256 and source/producer identities, reparse native records, verify the immutable APK input bundle and canonical/API35/all-eight comparison, and validate all required Cloud workloads. Release signing depends on successful validation/build/package. This changes the location of additional review, not any predicate; no source, test, deadline or workflow was modified. Local supplementary archive replay remains explicitly unavailable.

The exact source is documented in [remote validation decision](docs/evidence/final-main-eefcbb04-remote-20261215/remote-validation-decision.md), QA's immutable review and Host's hosted-release feasibility receipt. An Actions success flag alone is insufficient: inspect the unchanged aggregate/release gate execution, actual artifact identities and native results. No required gate may be skipped because of the outage.

## One selective localization retry — not yet performed

Original failure152177352703/attempt1 occurred at the input-download setup step. The command `gh api repos/thanawutmalirum29-creator/Wut-Browser/actions/artifacts/16831758434/zip` exceeded the existing300s limit. Native execution was skipped;0cases is not a test failure or pass. The same original input ZIP was subsequently downloaded and verified by Host and QA. The underlying transport cause is unproven; do not label it a proven GitHub outage.

After the entire attempt1 is terminal, Root may perform **one unchanged retry of this specific failed job**, only after fresh checks confirm exact main/run/source, sole known setup failure, no conflicting fresh producers and retained successful originals. Do not rerun30/60 or the whole workflow. Preserve attempt1 failure and actual attempt1 producers. Then require real localization native acceptance and the dependent complete-evidence aggregate. Release validation must independently re-download/revalidate the same originals before signing. Investigate any new failure; no automatic repeated retries.

## Next actions and team

1. Keep main eef fixed. Observe terminal60 and capture its actual original log/artifact. Recheck whole attempt1 and the selective-retry conditions.
2. Root performs the one authorized setup-only retry if conditions hold. Host verifies genuine localization and production-input lineage; QA independently checks aggregate/endurance/producer identities; Web independently reviews remaining native log and eventual public Web evidence.
3. After exact-main CI success, the existing automatic release pipeline must validate evidence, build/package, use the protected signing environment, verify certificate continuity, perform actual production-signed11→12 install-over, assemble/verify/publish and check public downloads.
4. Observe protected environment access live. Never bypass an approval/secret gate. Verify public assets and Preview flags, StableLatestv0.2.0 and production Web0.3.5. A draft or successful build is not a release.
5. Preserve later evidence/status only on continuation. Physical Android/iPad/Safari, carrier/background/reboot/gameplay/external-host and Stable120-minute acceptance remain pending. No paid infrastructure or new public relay.

Four actual agents: Root coordinates freeze/retry/release; Host/Android owns native/signing; Web owns Web/Runtime/public archive and independent review; QA owns Cloud/Host/Desktop/endurance/aggregate. Reassign completed work without creating a fifth concurrent agent.

## Durable and pending checkpoint identities

Previous durable continuation `4f078e3d32e2fbee2c17e2c1c59c34c58584eb8a`, tree`a8f9bb73ff2e065e6bb7cc9e17fbecad01cc73ae`, is this checkpoint's parent. This **partial cloud-only checkpoint is not the exact local4126 tree**.

Latest local Root commit `4126d608d8837309bed03c5473096119f5e2bf0f`, tree`2d6deacc213cc3ced37a1db20b2afcfc1c6a9128`, and its173-file publication payload are inaccessible offline and not fully published. Additional local commits pending import: QA`bee50436aa592d3ac22284cf6d5acaf8840b025c`; Host`508f557d770ffaf609fb1661e8f05d740b7fe294`; Web`fea3ae5ce5872cbb9864e6bedc9494c296bbeaab` and`5c8006f258f716c2e9016be49c16e77c74a237a0`. Preserve them if executor returns; merge documentation/evidence with this newer cloud checkpoint, never force-reset away either side.

This checkpoint durably references12 already-uploaded original Web/Runtime/package blobs totaling37,656,102bytes and preserves original canonical/localization/endurance logs, independent reviews, rubric and current status. Earlier original failures/cancellations/history remain intact. Full pending-commit inventory and recovery constraints are in [outage recovery](docs/evidence/final-main-eefcbb04-remote-20261215/outage-recovery.json).

## Additional independent review (2026-12-15 09:08 Asia/Bangkok)

- Checkpoint `ac3ce5a785ac0e842da74cae02b7305183face6b` was independently approved:29 documentation/evidence paths;23 non-document root entries unchanged;12 original Web blobs total37,656,102bytes. Current checkpoint extends it without changing main.
- GitHub now reports PR29 and PR30 closed/merged at01:13:54UTC, immediately after PR31. Their actual source heads remain preserved; no duplicate manual merge/closure/deletion was performed.
- [Public asset verification plan](docs/evidence/final-main-eefcbb04-remote-20261215/public-preview-asset-verification-plan.json) binds19 expected assets. The shipped hosted post step actually downloads each canonical HTTPS public URL and verifies bytes, size and SHA256. Preview's unchanged Latest requires the separate before/after API observation: baseline v0.2.0/release481178775. The production pin remains Web0.3.5. No public download has been claimed before publication.
- [Hotfix closure mapping](docs/evidence/final-main-eefcbb04-remote-20261215/host/hotfix-closure-map-pending.json) and [independent review](docs/evidence/final-main-eefcbb04-remote-20261215/hotfix-map-independent-review.json) bind real QR/ZXing, Windows480p network recovery, WUT1/WUT2 and native evidence. Missing localization/aggregate/release predicates remain open; no score is awarded. The API35 visual continuity attestation records a previously completed review and **does not reconstruct the offline original receipt**.
- **Avoid duplicate work:** retained `work/host-dashboard-wording-20261215` has different ancestry, but its only proposed file `CloudHostSwitch.kt` already exactly matches frozen main: Git blob`46a28fdb46f44fabc981ac60b831db2f28d7ae17`,20,172bytes. Root and Host independently verified both versions. No patch or PR is needed. This supersedes any unfinished-content implication in the earlier branch inventory; commit ancestry alone does not establish missing file content.
- [Existing benchmark compatibility](docs/evidence/final-main-eefcbb04-remote-20261215/benchmark-current-source-compatibility.json):12 of16 bound inputs match current main; `unified.js` changed, and driver/pacer/documentation plus two existing tests remain absent. Original45-case result stays42 measured/3 setup failures; later reviewed guard and three focused observations do not replace those cells or qualify the changed receiver. Resume existing5file work in an isolated proposal; do not rerun the matrix blindly or modify this release candidate.
- The existing release provenance guard pins current CI/Web/Runtime attempts and sealed dependencies. **After successful validation pins the corrected CI attempt, do not rerun CI or advance main during publication.** Protected gates and real signed install-over remain mandatory.

## Progress and history

**10/21=47.6%, rounded48%**, unchanged original rubric. Preview can add one stage only after all signed/public delivery conditions pass; a separate explicit Hotfix closure may add another. SmartStreaming, UpdateCenter, UniversalHost physical acceptance, real devices and Stable remain separate. See [original rubric interpretation](docs/evidence/final-main-eefcbb04-remote-20261215/progress-rubric.md).

- [Previous handoff](docs/checkpoints/20261215-0852/AI_HANDOFF.md), [previous status](docs/checkpoints/20261215-0852/PROJECT_STATUS.md), and all older archives remain.
- [Frozen source/merge proof](docs/evidence/final-main-eefcbb04-20261215/), [release controls](docs/RELEASE_PIPELINE.md), [reuse policy](docs/CI_REUSE.md), [roadmap](ROADMAP.md), [master plan](docs/MASTER_PLAN.md).
- Earlier Runtime omission was **consistent with GitHub's documented3,000-file path-filter limit** and a4,361-file PR; internal filter ordering is not directly observable. The reviewed10-line trigger fix received fresh required Runtime proof. Do not convert this inference into a directly observed cause.
- Earlier PR29/30 heads are included in d6 by the complete server parent graph; do not merge duplicate work. Shallow local ancestry failure was inconclusive.
