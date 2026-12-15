# Wut Browser — current handoff

Updated: 2026-12-15 09:18 Asia/Bangkok. **Main is frozen at `eefcbb041b2a285bc1145794867d6aa33c948ba8`, tree`26aef40623b7afb5bad8d280fa76d1f26ba35428`. Do not advance main or rerun successful CI during qualification/publication.** Root alone changes refs, retries jobs and manages releases.

## Current decision and actual state

The owner's instruction is implemented: no intermediate30/60-minute tests. The **single final actual-main Preview30 and60 runs have finished successfully**. Root retried only the known localization setup failure once; no endurance job was rerun. Required raw-artifact aggregate and independent release gates remain unchanged.

[Main CI49436365369](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49436365369) is now **attempt2 in progress** on exact frozen main. The original attempt1 completed with25terminal jobs:22success, only localization failure, and retire/aggregate skipped. Its complete structured API snapshot and original failure log are preserved. The overall attempt1 remains failed; its successful components retain their actual producer1 identities.

| Current item | Actual evidence / remaining condition |
| --- | --- |
| Final30 | Original job152174496346 SUCCESS01:45:15UTC, artifact16832894002/18,311bytes, SHA256`4bba503c41887c93fa55d02cf5c9476cd0b86e89a2d7dcc8064b798b83c30b59`. Log sampler action1,825,079ms,8streams/30min/preview. |
| Final60 | Original job152174496311 SUCCESS02:15:08UTC, artifact16835525448/31,196bytes, SHA256`958fe4aa4338d6108caba67f96385948f96d254b65adf03f1c3b290d0cf05f31`. Log sampler action3,618,401ms,8streams/60min/preview. |
| Localization attempt1 | Job152177352703 failed at unchanged300-second input download before native execution;0cases, no lane artifact. Underlying transport cause is unproven. Original log preserved; failure is not rewritten. |
| One retry | Root's specific-job API request accepted02:16:22UTC; attempt2 started02:16:23. Fresh job **152204962748** started02:16:29. Its immutable-input download now succeeded and the actual native step is running. No native pass/count is claimed yet. |
| Carried jobs | Latest API labels copied jobs attempt2 with new IDs, including30=152204963380 and60=152205040915. Their original execution timestamps/steps remain identical. **Actual successful producers/artifacts remain attempt1**; use unchanged Evidence.for_job resolution, not the synthetic API label. QA independently checked22carried successes and all25original artifact identities. |
| Aggregate | Still required after real localization success. It must download/hash/reparse originals, canonical/API35/all8 lanes and all7 Preview Cloud workloads, with actual producer attempts. No raw pass is inferred from logs alone. |
| Release | Failure wrapper49445171565 completed SKIPPED, not publication. Wait for actual attempt2+aggregate success and the new automatic signed-release event. |

## Accepted components and explicit limits

Before the executor outage, original exact-main evidence was independently validated for JVM119; API35=40pass+2 exact allowed skips; controls9/9; network/profiles13/13; isolation7/7; browser/cloud30pass+8 explicit phase skips; three upgrade lanes/nine phases; Cloud150/150 and all five1/2/4/6/8-stream smokes; Host28; Linux72 and Windows72; input bundle and image/package gates.

Canonical job152177352780 succeeded01:39:49UTC. Host and Web independently fetched identical original log bytes:68=60pass+8 explicit skips plus nine1/1 upgrade phases. Artifact16833595005 is22,405,502bytes/digest`f119c5148374738d5cd1daab68e238a504e30e2b110c8256206b27a7920bdc62`. Supplementary local ZIP/full-validator replay is unavailable because the executor is offline; the unchanged hosted aggregate and independent release verification must perform those required predicates.

[Main Web49436365378](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49436365378): fresh8jobs/9originalZIPs/full gate independently PASS before outage. [Main Runtime49436365366](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49436365366): legitimate direct PR reuse of fresh d6 run49435735048/attempt1/testedbf13d1ee,4jobs/5originalZIPs and exact source/tree/environment independently accepted. Do not relabel these Runtime originals fresh main.

The Preview Web ZIP is721,887bytes/SHA256`c442dda99526786084ba34c7ef1a9c52d55a2ed6adaeb339c073fbfca2918a6c`;74members match the fresh Web build, including63SRI assets and3 UpdateCenter snapshots. Original package/member checks passed before outage; public verification remains required.

## Unchanged release boundary

Stable remains **v0.2.0/code11**, production Web **0.3.5**. Target **v0.2.1-preview/code12**, Web **0.3.6**, prerelease and not Latest; not published at this checkpoint.

1. Require genuine localization and complete-evidence success on eef. Preserve the original one-time failure/retry and actual producer identities. A new failure requires investigation; no automatic second retry.
2. Existing release validation independently downloads/hashes/reparses the same originals and verifies aggregate identities, related Web/Runtime and Desktop/Host packages.
3. Keep existing protected sign/publish environments, certificate continuity, real production-signed11→12 install-over, assembly and verification. Observe actual access live; never bypass a platform gate.
4. Existing post downloads every one of19public assets through canonical HTTPS URLs and verifies actual bytes/size/SHA256. Check actual source-bound execution, sealed producer chain and complete success. The offline executor prevents additional independent ZIP-member enumeration of post/downloads.json; explicitly distinguish remote validation from unavailable local receipt readback.
5. Independently read Latest before/after: baseline v0.2.0/release481178775. Preserve production Web0.3.5 pin. A draft, successful sign or skipped wrapper is not a published Preview.
6. After successful validation pins corrected attempts, **do not rerun CI or advance main during publication**; required provenance correctly rejects that drift.

Root, Host and QA independently reviewed the shipped remote validators and source boundaries. [Decision](docs/evidence/final-main-eefcbb04-remote-20261215/remote-validation-decision.md), [QA review](docs/evidence/final-main-eefcbb04-remote-20261215/remote-validation-fallback-review.json), [release provenance](docs/evidence/final-main-eefcbb04-remote-20261215/release-provenance-risk-review.json), [public asset plan](docs/evidence/final-main-eefcbb04-remote-20261215/public-preview-asset-verification-plan.json), [receipt access limit](docs/evidence/final-main-eefcbb04-remote-20261215/public-stage-receipt-access-gap.json). No test, assertion, timeout, workflow or release predicate changed.

## Team and preserved next work

Root coordinates source freeze/retry/release and durable checkpoints. Host/Android owns fresh localization and signed upgrade. QA owns original60, actual producer continuity and aggregate. Web owns actual release Web/Runtime/public asset review. Four actual agents; immediately reassign useful work, never create a fifth concurrent agent.

A concrete isolated continuation is now preserved on **work/transport-benchmark-current-20261215**, commit`845124b6331b49f606ee53c0c506e12499edea95`, tree`2ca23193db0103b053a7f6bde58b3ce4e2dde4f9`, parent eef. It adds exactly the five existing reviewed benchmark files plus a provenance note; no runtime, package script or workflow changes. Root and QA independently verified the full tree and exact predecessor blobs. **No PR or test run was started.** Existing CI does not invoke these opt-in files: six existing Node cases, original native warmup controls and45current-source observations are explicitly pending. A successful unrelated CI would not prove they ran.

Twelve of16 original benchmark inputs are identical to main, but unified.js changed. The original matrix stays42measured/3setup failures; its later reviewed guard and three focused observations do not overwrite those failures or qualify the new receiver. Resume retained work; do not rebuild it or blindly repeat a matrix.

The separate f26 Host-dashboard wording branch is **already incorporated by content**: its sole file equals frozen main's20,172-byte Git blob46a28fdb46f44fabc981ac60b831db2f28d7ae17. No duplicate patch/PR is needed. PR29/30 are closed/merged by ancestry; source branches remain preserved.

## Progress and durability

**10/21=47.6%, rounded48%**, unchanged original rubric. [Hotfix mapping](docs/evidence/final-main-eefcbb04-remote-20261215/host/hotfix-closure-map-pending.json) and [independent review](docs/evidence/final-main-eefcbb04-remote-20261215/hotfix-map-independent-review.json) remain pending overall closure. Preview may earn its own stage only after complete signed/public delivery; publication alone does not complete other categories. Physical Android/iPad/Safari/carrier/reboot/gameplay/external-host and Stable120-minute acceptance remain pending.

Prior durable continuation: `4e99b61bd3133d41c799310dff3a763008d1cf8a`. All latest checkpoint changes stay on `work/continuous-20261215`; main stays eef. Previous handoff/status are archived with this update. Original logs,25-artifact terminal snapshot and independent reviews are retained;12 original Web/Runtime/package blobs totaling37,656,102bytes were already durably referenced.

The executor remains offline (websocket502); no browser namespace is available. Do not repeatedly probe or claim local success. Latest local Root`4126d608d8837309bed03c5473096119f5e2bf0f`/tree2d6deacc is **not fully published**. Additional pending local commits: QAbee50436, Host508f557d, Webfea3ae5c/5c8006f2. Full inventory is [outage recovery](docs/evidence/final-main-eefcbb04-remote-20261215/outage-recovery.json). If restored, preserve those commits and reconcile their documentation with newer cloud checkpoints; do not force-reset either history. All product source is safely on GitHub.

[Roadmap](ROADMAP.md) · [master plan](docs/MASTER_PLAN.md) · [original scoring](docs/evidence/final-main-eefcbb04-remote-20261215/progress-rubric.md) · [current status](PROJECT_STATUS.md) · [release controls](docs/RELEASE_PIPELINE.md).
