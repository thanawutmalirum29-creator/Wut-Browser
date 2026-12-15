# Wut Browser · Universal Host development

Owner update 15 Dec 2026. [Feature scope, QA and release](FEATURE_PROGRESS.md) supersedes percentages and pending steps below. Work continues on [feature/universal-host-next](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/universal-host-next). No change to main, Stable, Web Production or WutOS. Do not merge or publish while final gates are outstanding. No intermediate 30/60 minute runs. Preserve the Stable 120 minute gate.

PR #31 already merged at `eefcbb0`. Its [main run](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49436365369) belongs to the previous source. Do not repeat its publication steps here. The new source removes Host audio capture, tracks and reservations. Keep Local playback and keyboard sounds intact.

* [3fd5067](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/3fd5067) covers video-only negotiation, custom encoder limits and durable Desktop grants. Chrome for Testing 151 passed the real publisher and receiver tests after system Chromium returned no ICE candidates and headless shell lacked tab capture. These are local, isolated fixtures.
* [9aaabb8](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/9aaabb8) adds Host monitor, one-command installer UI, region receiver, cadence, WUT1 scaling and input sequence retirement. Native lease tests passed directly and through the local authenticated Agent gateway. A format-specific header check misread a WebP size. Chrome decoded JPEG and WebP to the intended 320×180. Both formats passed.
* Server-authorized snapshot regions use the last acknowledged hash. Chrome on the local desktop fixture returned 3,297 JSON bytes instead of 122,197 for one 24×24 pixel change, 28 ms encoding. The composed image matched every pixel of the full JPEG. Large changes and lost bases fell back to full frames. This single fixture is not a general compression ratio. Reproduce with `cd desktop && node --test host/test/region.test.mjs`.
* Channels now cover Android, Desktop and Web. Android 4 updater JVM checks, Desktop 6 receipt/channel checks with the pinned Stable manifest, TypeScript and the Chromium channel compatibility/offline rollback fixture passed. Web can change cached builds on the same origin. Desktop offers a user-confirmed previous Stable **download** with revalidation, no automatic downgrade. Android preserves data and checks the chosen channel only. APK signature, package, tag, digest and increasing version code remain mandatory. Android blocks in-place downgrades.
* Android now offers an explicit resident budget beyond 16 while keeping pressure protections. The dashboard has independent per-tab preview scheduling, saved-tab management, opt-in region frames and disconnect cleanup. Validate on device before making screen-off, boot or thermal claims.
* WUT2 can group up to eight non-overlapping crops. A captured two-corner edit took 5,491 JSON bytes compared with 122,325 full, 29 ms encoding. Desktop persisted the retired input sequence across an actual tab process restart. The API rejects mixed sync and command requests. The Android installer now locks channel changes through the data checkpoint.
* Linux user-mode native installation lives in `cloud/deploy/install-native.sh`. Pin a published reviewed Git SHA before using it. A sandboxed local listener was exercised separately from public reachability. Do not publish a development installer as Stable.
* Root integrates protocol, Update Center, scope and release. Android owns background recovery and dashboard. Streaming owns the shared receiver, Web and multi-screen controls. Platform owns native installers, startup, security and platform QA. Keep real-device and authorized VPS checks separate.

---

## Prior PR #31 handoff (historical)

# Wut Browser — current handoff

Updated: 2026-12-15 08:01 Asia/Bangkok. Continue PR #31 and the existing plan. Earlier complete checkpoints and original failed/cancelled evidence remain preserved.

## Owner instruction and release boundary

**No intermediate 30/60-minute endurance. Run both only on the final frozen candidate before release.** Development used the existing `[qualify-shards]` mode with the complete short/native gates unchanged. All short qualification is now accepted. The next documentation head must pass the short PR gates; final endurance will run exactly once on the frozen, normally merged main source before release. See the reviewed sequencing decision below.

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

**Reviewed sequencing correction:** the existing main verifier accepts only `mode=test` PR receipts. An incremental final Preview PR would pass its own gates but cannot supply main release reuse, so it would cause a second30/60 run. Root, Web, Host and independent QA reviewed the unchanged code. Under the owner's later final-before-release instruction, use a short PR followed by one full actual-main Preview qualification. This changes scheduling only; all durations, suites, assertions, validators and protected release gates remain required.

1. Publish this reviewed documentation/evidence head under `[qualify-shards]` and wait for its actual short PR gates. All7 component input fingerprints match8e4; reuse only when the unchanged planner validates original files, suites, current environment, lineage and producer identities. Do not change ROADMAP.md or docs/RELEASE_NOTES.md to force cache invalidation.
2. Before merge, recheck actual head/base, successful short runs, active release/recovery/publication work, overlapping PRs and tag/release collisions. Follow the existing repository operational guard: never advance main while exact-SHA publication is active. Then normal merge31 with genuine commit prefix `[publish-preview-v0.2.1] ` and the exact expected head.
3. Freeze that actual main SHA. Verify its existing planner selects full `mode=test`, Preview channel and independent8-stream **30/60-minute** jobs. Full native canonical/API35/all8 shadows/upgrades, JVM, Cloud150, five smokes, Host/Desktop/packages and applicable Web/Runtime all remain required on this release source. Never mark a queued/skipped job as passed. The expected full main run is the single final endurance stage.
4. Only after successful exact-main CI and original evidence verification can the existing release workflow proceed through protected signing, certificate continuity, production-signed11→12 install-over, package assembly/verification and public downloads. Native fixture upgrades do not replace the signed upgrade gate. Keep all later status/evidence commits on the continuation branch so main stays frozen.
5. Publish **v0.2.1-preview, prerelease, not Latest**; independently read back StableLatestv0.2.0 and the production Web0.3.5 pin. Physical Android/iPad/Safari, real carrier/reboot/gameplay/external-host and Stable120-minute acceptance remain pending. No paid infrastructure or public relay.

Old run49418134247 is cancelled, not qualified. All native jobs completed before its two intermediate endurance jobs stopped at2026-12-14T23:46:22Z. Its cancelled aggregate and old48af endurance are not acceptance of this candidate.

## Progress and team

**10/21 =47.6%, rounded48%.** Original rubric remains: connection fixes, Smart Streaming, Update Center, Universal Host/recovery and Preview each2/3; physical devices/networks0/3; Stable/final organization0/3. Partial tests do not advance a stage.

Root: exact-tree integration, final qualification, release. Host/Android: native/Host/Desktop provenance and signed-upgrade readiness. Web: Web/Runtime reuse and public Web asset acceptance. QA: independent Cloud/final endurance/aggregate and producer validation. Four actual agents including Root; reassign completed workers immediately. Root alone moves refs, merges or releases.

## Evidence and history

- [Native complete originals](docs/evidence/android-native-8e4-20261215/), [short-CI closure and producer proofs](docs/evidence/qualification-8e4a54b-retry-20261215/), [component originals](docs/evidence/qualification-8e4a54b-20261215/).
- [Cloud retry](docs/evidence/cloud-retry-8e4-20261215/) and [final planning](docs/evidence/final-preview-planning-20261215/), [independent readiness snapshot](docs/evidence/preview-readiness-8e4-20261215/), [final freeze publication receipts and independent one-final-main confirmation](docs/evidence/final-preview-freeze-20261215/).
- [Web/Runtime originals and review](docs/evidence/web-review-20261215/), [source publication and original Cloud failure](docs/evidence/qualification-8e4a54b/).
- [Complete previous handoff](docs/checkpoints/20261215-0754/AI_HANDOFF.md) and [previous status](docs/checkpoints/20261215-0754/PROJECT_STATUS.md); earlier archives/checkpoints remain intact.
- [Roadmap](ROADMAP.md), [master plan](docs/MASTER_PLAN.md), [release controls](docs/RELEASE_PIPELINE.md), [reuse policy](docs/CI_REUSE.md), [current status](PROJECT_STATUS.md).
