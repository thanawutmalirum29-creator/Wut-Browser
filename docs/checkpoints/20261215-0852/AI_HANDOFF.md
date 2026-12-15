# Wut Browser — current handoff

Updated: 2026-12-15 08:16 Asia/Bangkok. **PR31 is merged. Main is frozen at `eefcbb041b2a285bc1145794867d6aa33c948ba8` through qualification and publication. Do not advance main.** Save subsequent evidence/status on `work/continuous-20261215`.

## Owner instruction and release boundary

No intermediate30/60-minute endurance. The owner's final-only instruction is now implemented: after all required short PR gates passed, Root normally merged the reviewed source with `[publish-preview-v0.2.1] `. The unchanged main workflow is running the single final Preview30/60 stage, with all other required qualification. No duration, assertion, validator or signing gate was weakened.

Stable remains [v0.2.0](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.0), Android code11; production Web0.3.5. Candidate Android/Desktop/Cloud0.2.1 code12 and Web0.3.6 remain unreleased. Target **v0.2.1-preview, prerelease, not Latest**. Keep production Web pin and signing assets unchanged.

## Frozen source and live final qualification

| Item | Actual identity / checkpoint state |
| --- | --- |
| [PR31](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/31) | Merged normally from head `d6f4434eee0ff04870ed79a8e4fa00e530828809` |
| Frozen main | `eefcbb041b2a285bc1145794867d6aa33c948ba8` |
| Exact tree / merge parents | `26aef40623b7afb5bad8d280fa76d1f26ba35428`; parents `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e` + d6f4434 |
| [Main CI49436365369](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49436365369) | Push on frozen main; actual CI/Linux/Windows source originals all `mode=test`, no reuse; Cloud150/150 and all5 smoke originals independently accepted; fresh build and remaining qualification running |
| Final endurance | Real8-stream30-minute job152174496346 and60-minute job152174496311 are running in parallel; job starts2026-12-15T01:14:28Z/01:14:27Z, not completion evidence |
| [Main Web49436365378](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49436365378) | Fresh required Web qualification running |
| [Main Runtime49436365366](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49436365366) | Workflow success through direct PR reuse; Web/QA must verify exact original producer/tree/environment before acceptance |
| Latest published continuation before this checkpoint | `d6f4434` on `work/continuous-20261215`; code/head remains fixed independently of evidence-only continuation updates |

Main, tree, literal publication prefix and both parents were checked against live GitHub immediately after merge. Fresh premerge checks found no active in-progress/queued/waiting/requested/pending workflow, no v0.2.1/v0.2.1-preview tag or release collision, and LatestStablev0.2.0. Live PR29/30 heads are already ancestors of d6, proven using the complete server parent graph; do not merge duplicate work. Local shallow-clone ancestry failure was inconclusive, not evidence that work was absent.

## Accepted premerge evidence and corrections

| Scope | Accepted original source / result |
| --- | --- |
| d6 PR CI49435734990 | SUCCESS, actual tested merge `bf13d1eec3eb499d077d9f62700a5a355a4c11ff`, tree26aef406; unchanged component reuse verified independently |
| d6 PR Web49435735002 | SUCCESS; exact8-job/9-original-archive proof from49426996777 validated; skipped current product jobs are verified reuse, not fresh executions |
| d6 PR Runtime49435735048 | **Fresh SUCCESS**, all4 required jobs/5 original ZIPs; full unchanged gate and all3 browser engines validated by Web and independent QA |
| Original accepted combined source8e4 | Main49426996803 attempt2 + aggregate SUCCESS; JVM119; API35=40pass+2 unchanged provider skips; canonical=60pass+8 explicit phase skips; all8 shadows/9 upgrade phases; Desktop72 per OS; Host28; Cloud150/150 and five1/2/4/6/8-stream smokes |
| Earlier e4 docs head | CI49434619448 and Web49434619473 passed, but applicable Runtime workflow was omitted by path filtering. This head was not approved for merge |

The two prior test corrections remain unchanged: recheck the same exact owned Android target after the newer viewport observation before swiping; assert the observed rejected-down and release-only-up Cloud commands with exact bindings/profile acknowledgement. Full original short qualification accepted both. One unchanged selective Cloud retry on8e4 followed a12s initial Chromium startup timeout before the lease scenario; original149/150 failure remains retained, retry150/150 passes, carried producers retain actual attempt1.

**Runtime trigger repair:** reviewed author5b3bdba7 (rootcf6c911; publishedd6) removes only two five-line `paths` blocks in `.github/workflows/web-experiments.yml`. GitHub's current3,000-file filter limit omitted applicable package changes in the4,361-file PR. The main branch restriction, jobs, planner, permissions, pins and deadlines are unchanged. Existing30 policy tests and actionlint pass. Six other component fingerprints remain equal; only Runtime CI changed and received the genuine fresh4-job run above. Main Runtime can reuse that direct `mode=test` PR evidence when the unchanged validators approve it.

**Why final endurance runs on main once:** existing `verify_pr` requires direct `mode=test` receipts. An incremental Preview PR would otherwise rerun30/60 on main. Root, Host, Web and QA approved short PR → normal publish-marker merge → full final actual-main qualification. `docs/RELEASE_PIPELINE.md` records this owner-directed scheduling change. No manual-event substitution or forced reuse was added.

## Required next actions

1. Keep main eefcbb04 fixed. Collect final original CI evidence once per artifact; verify exact source, complete suites, environment, producer attempts, ZIP digests, native source/input bundle, actual sampler durations and all30/60 gates. Previous short success does not replace newly required main results.
2. Main Runtime may legitimately reuse fresh d6 originals; independently validate its source receipt and origin. Main Web/native/Cloud/Host/Desktop are required fresh under their actual `mode=test` receipts. Do not infer success from skipped/queued jobs.
3. After complete exact-main success, the existing release workflow may proceed automatically: validate evidence, build unsigned packages, protected signing, certificate continuity, production-signed11→12 install-over, assemble/verify and protected publish. Native fixture upgrades do not replace the production signed gate.
4. Validate public HTTPS asset downloads, exact sizes/hashes and Preview flags. Independently read back LatestStablev0.2.0 and production Web0.3.5; Preview must not promote them. Recheck tag/draft state before any retry; do not upload over conflicting assets.
5. Evidence/status commits stay on continuation while publication is active. Physical Android/iPad/Safari, real carrier/reboot/gameplay/external-host and Stable120-minute acceptance remain pending. No paid infrastructure or public relay.

GitHub may clear original run.pull_requests after merge; retain original snapshots but verify actual immutable execution/source/artifact identities. Do not relabel carried producer attempts. Old run49418134247 is cancelled, not qualified; its intermediate endurance and old48af results do not qualify current main.

## Progress, team and storage

**10/21 =47.6%, rounded48%.** Existing rubric remains unchanged; a merged PR or partial CI result does not advance a delivery stage.

Root: frozen-main coordination, evidence publication and release. Host/Android: sole fresh APK/JVM/input-bundle/native downloads, native validation and signed upgrade. QA: sole initial Desktop/Host image downloads, Cloud150/smokes/30/60 and aggregate; Host independently reviews their shared originals. Web: Web/Runtime and eventual public Web archive/assets. Four actual agents, immediately reassigned; Root alone changes refs/releases.

Disk is bounded. Preserve original archives. Only audited generated base64 buffers and byte-identical derived extractions/redundant clean worktrees may be recovered, with exact ZIP/Git/source hashes and receipts. Do not remove the dirty negative-control worktree. Share downloaded originals and extract one large package at a time.

## Evidence and preserved history

- [Frozen-main identity, merge guards, parent graph and scoped approvals](docs/evidence/final-main-eefcbb04-20261215/).
- [Source freeze and independent final-main decision](docs/evidence/final-preview-freeze-20261215/), [release controls](docs/RELEASE_PIPELINE.md), [reuse policy](docs/CI_REUSE.md).
- [Complete previous handoff](docs/checkpoints/20261215-0816/AI_HANDOFF.md) and [previous status](docs/checkpoints/20261215-0816/PROJECT_STATUS.md); all earlier checkpoints/original failure/cancellation evidence remain intact.
- [Roadmap](ROADMAP.md), [master plan](docs/MASTER_PLAN.md), [current status](PROJECT_STATUS.md). Preserve the existing plan and never treat prototype or controlled-fixture acceptance as real-device/game acceptance.
