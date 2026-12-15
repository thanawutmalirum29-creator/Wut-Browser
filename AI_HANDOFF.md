# Wut Browser — current handoff

Updated: 2026-12-15 07:54 Asia/Bangkok. Continue PR #31 and the existing plan. Earlier complete checkpoints and original failed/cancelled evidence remain preserved.

## Owner instruction and release boundary

**No intermediate 30/60-minute endurance. Run both only on the final frozen candidate before release.** Development used the existing `[qualify-shards]` mode with the complete short/native gates unchanged. All short qualification is now accepted. The next candidate publication is the final Preview qualification, not another development endurance run.

Stable remains [v0.2.0](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.0), Android code11; production Web0.3.5. Candidate Android/Desktop/Cloud0.2.1 code12 and Web0.3.6 remain unreleased. Target **v0.2.1-preview, prerelease, not Latest**. Keep production Web pin and signing assets unchanged.

## Verified identities

| Item | Identity |
| --- | --- |
| [PR #31](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/31) short-qualified head | `8e4a54b947ee63d32b8259fc19135c77eb197c6e` on `feature/smart-streaming-host` |
| Actual tested merge / exact tree | `a1db52f94668656eac8ab89f61745c38ac028282` / `d6bcaded77a253b497ef6c8922e10b3913d3cb4d`; merge parents mainf38 + head8e4 |
| Main/base | `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e`; PR29/30 already ancestors |
| Complete native evidence published | `work/continuous-20261215` at `633d480bc80c4a64e311ae34d8598190f0fa63ce`, tree `ee27688c31500ab4e2b7ecb13fd00e1230874431` |
| API35 evidence predecessor | `8bdc5688d304b0389b25770ac54f6aac39bbb633`, tree `04947acb979774b3dbf3f20ad6430220cc3ff832` |
| All shadow/Web/Runtime originals | Earlier continuation checkpoints `057eece`, `384b040`, `ccffddc`; preserved ancestors, not substitute results |

Server-authored IDs differ from local author IDs. Verify exact full tree equality and live expected-head leases. Root alone moves refs. Final publication must descend from remote8e4 and preserve continuation history; use the latest continuation commit as an additional parent if necessary. A stale CLI mirror is not authority for a remote ref. Final head/run identity will be recorded after publication; this document does not invent that future SHA.

## Accepted short qualification

| Scope | Actual accepted originals |
| --- | --- |
| [Main CI49426996803](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49426996803) | **Attempt2 SUCCESS**, aggregate152158271627 success; all24 jobs terminal |
| JVM | 119 pass: App53 + Core66, zero skips; actual17 XML originals and immutable build-input ZIP verified |
| Android API35 | 42 complete: **40 pass +2 exact allowed provider skips**, zero failures. Corrected profile case passes EN/TH, owned Go-to-tab search needs zero swipes |
| Android canonical / shadows | 68 complete: **60 pass +8 explicit phase skips**; all8 shadow comparisons and9 upgrade phases pass unchanged validators |
| Desktop | Linux72/72 and Windows72/72; original installer/package and actual launch records validated |
| Host | 28/28; Direct/Caddy/TURN, restart, image and source/archive proofs validated |
| Cloud smoke | All five original 1/2/4/6/8-stream samples pass unchanged input/source validators |
| Cloud Play | Retry job152157206359: **150/150**, zero fail/skip/cancel; same150-case inventory and unchanged source, concurrency, sandbox and launch deadline |
| [Web49426996777](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49426996777) | All8 required jobs and unchanged full gate pass; all9 original ZIPs verified |
| [Runtime49426996765](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49426996765) | All4 required jobs and unchanged full gate pass; all5 original ZIPs verified; prototype scope only |

**One selective retry, fully preserved:** attempt1 failed only because the initial sandboxed Chromium launch exceeded its existing12s before the native lease scenario began (149/150). Root waited until every native job was terminal and retained actual originals before retrying that exact Cloud job once. Attempt2 passes150/150. Aggregate independently resolves20 carried executions and all18 input artifacts to their original producer attempt1; only Cloud and aggregate actually ran in attempt2. Do not relabel carried jobs or erase the original failure. Retry log SHA256 `8f8699347809b051d7de380d518d6a412bc1a74d6212e1cdbe27ada83c9dd22e`.

Short-source changes are only the two independently reviewed test corrections plus the previously owner-directed ROADMAP scheduling update: Android rechecks the same exact owned target after a newer viewport observation before swiping; Cloud checks the observed rejected-down plus release-only-up and exact bindings/profile acknowledgement. Product code, selectors, assertions, deadlines and validators were not relaxed. Full fresh qualification above now validates the combined source. Earlier diagnostics remain scoped diagnostics.

## Final qualification and release

1. Publish this reviewed documentation/evidence checkpoint with all7 component input fingerprints unchanged from8e4. **Do not change ROADMAP.md or docs/RELEASE_NOTES.md:** both are universal qualification inputs.
2. Before the final head push, set PR title `[qualify-preview-v0.2.1] Smart Streaming, Android Host recovery and verified Web updates`. Title-only edits do not start the normal PR workflow. Freeze the resulting source through qualification.
3. Verify the actual planner selects Preview and independent8-stream **30/60-minute** runs, plus fresh Cloud150 and the five short smokes. Existing policy intentionally forces Cloud fresh with `Endurance requested`; reuse other groups only when the actual unchanged planner validates original files, suites, environment, lineage and producer identities. A local fingerprint match alone is not reuse acceptance.
4. Once all final gates pass, recheck main, PR, tags/releases and active runs; normal merge31 with `[publish-preview-v0.2.1]` and exact expected head. Preserve actual main through exact-main CI, protected signing, certificate continuity, production-signed11→12 install-over and public asset download checks. Native fixture upgrades are not the production signed upgrade gate.
5. Publish v0.2.1-preview as prerelease/notLatest. Physical Android/iPad/Safari, real carrier/reboot/gameplay/external-host and Stable120-minute acceptance remain pending. No paid infrastructure or public relay.

Old run49418134247 is cancelled, not qualified. All native jobs completed before its two intermediate endurance jobs stopped at2026-12-14T23:46:22Z. Its cancelled aggregate and old48af endurance are not acceptance of this candidate.

## Progress and team

**10/21 =47.6%, rounded48%.** Original rubric remains: connection fixes, Smart Streaming, Update Center, Universal Host/recovery and Preview each2/3; physical devices/networks0/3; Stable/final organization0/3. Partial tests do not advance a stage.

Root: exact-tree integration, final qualification, release. Host/Android: native/Host/Desktop provenance and signed-upgrade readiness. Web: Web/Runtime reuse and public Web asset acceptance. QA: independent Cloud/final endurance/aggregate and producer validation. Four actual agents including Root; reassign completed workers immediately. Root alone moves refs, merges or releases.

## Evidence and history

- [Native complete originals](docs/evidence/android-native-8e4-20261215/), [short-CI closure and producer proofs](docs/evidence/qualification-8e4a54b-retry-20261215/), [component originals](docs/evidence/qualification-8e4a54b-20261215/).
- [Cloud retry](docs/evidence/cloud-retry-8e4-20261215/) and [final planning](docs/evidence/final-preview-planning-20261215/), [independent readiness snapshot](docs/evidence/preview-readiness-8e4-20261215/), [final freeze publication receipts](docs/evidence/final-preview-freeze-20261215/).
- [Web/Runtime originals and review](docs/evidence/web-review-20261215/), [source publication and original Cloud failure](docs/evidence/qualification-8e4a54b/).
- [Complete previous handoff](docs/checkpoints/20261215-0754/AI_HANDOFF.md) and [previous status](docs/checkpoints/20261215-0754/PROJECT_STATUS.md); earlier archives/checkpoints remain intact.
- [Roadmap](ROADMAP.md), [master plan](docs/MASTER_PLAN.md), [release controls](docs/RELEASE_PIPELINE.md), [reuse policy](docs/CI_REUSE.md), [current status](PROJECT_STATUS.md).
