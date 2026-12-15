# Original progress rubric: bounded post-Preview interpretation

Current score remains **10/21 = 47.6%, rounded 48%**. This is an evidence-stage score, not elapsed effort or a new percentage estimate.

## Authority and provenance

The earliest preserved scoring definition is `40fba4e0d552fad8ba0ce88678445fbc1070c0cf:AI_HANDOFF.md`, authored 14 December 2026 at23:41:27 +07. Its parent `f402b08` has no AI_HANDOFF.md. The original percentage section is byte-identical in `AI_HANDOFF_ARCHIVE_20261215.md` on frozen main eefcbb04 (section-body SHA256 `8eb9df9ac16139a8b53001b3142960cb30a04c336c00fd5816797376c3699a9c`).

It defines seven equally weighted categories, each with three stages: (1) reviewable implementation/deliverable exists, (2) preliminary category tests pass, (3) all category acceptance criteria pass. Baseline vector: **[2,2,2,2,2,0,0]**. No fractional stages are specified.

The owner-derived master plan preserves the same delivery categories in `docs/MASTER_PLAN.md`; detailed requirements remain in `docs/plan/01-browser-release.md`, `02-streaming-host.md`, and `03-android-recovery.md`. Owner issue3 (created12 December2026, latest body update13 December2026) supplies broader development/CI/physical-proof constraints but contains no 21-point or seven-by-three scoring formula. Do not describe the numeric rubric as an owner-authored issue checklist.

## Bounded changes after fully verified signed/public Preview

| Original category | Current | After fully verified Preview | Remaining condition |
| --- | --- | --- | --- |
| Hotfix and existing connections | 2/3 | 3/3 only after explicit exact-source closure | Original missing condition is complete tests and SHA-bound evidence: ZXing/QR, Windows network recovery/AutoFit, API35/37 and all applicable checks. Preserve failures and distinguish carried producer attempts. Publication alone is not the closure record. |
| Smart Streaming | 2/3 | Keep2/3 | Complete required speed/screen/multi-Host and capability/measurement acceptance is not implied by Cloud smoke/endurance. Owner matrix includes4–512kbps and1Mbps,1/2/4/6/8 screens; the full14 criteria remain. |
| Update Center | 2/3 | Keep2/3 | Actual deployment switching, cross-version installed PWA/iPad and insufficient-storage cases remain separate from three desktop engines and a downloadable verified ZIP. |
| Universal Host including Android Always-On | 2/3 | Keep2/3 | Windows/Linux installer proof may close those subitems. Physical Android↔Web, screen-off/background/battery/network/real-phone restart conditions remain unproven by emulators. |
| Preview | 2/3 | 3/3 when its whole published delivery is verified | Actual frozen-source qualification, signed APK and complete Preview set, real production-signed install-over and public asset checks. A green subset, draft, signing alone or published tag alone is insufficient. |
| Real devices and networks | 0/3 | Keep0/3 | No actual authorized phone/iPad/new-VPS/external-network/gameplay evidence is created by a controlled signed release. The original row already scored plans/simulation0. |
| New Stable and final branch organization | 0/3 | Keep0/3 | Stable-channel acceptance/publication, WutOS and deployment checks plus final branch-by-branch organization remain. Main merge or safe duplicate-worktree cleanup is not this category's completion. |

**After all Preview conditions pass, the clearly attributable increase is Preview +1:11/21 =52.4% (52% rounded). If the independent Hotfix closure is also explicitly documented,12/21 =57.1% (57% rounded) is justified.** Do not award more from the release event itself. Do not change today's48%.

Ambiguity: the original stages are qualitative, not a machine-readable per-category checklist. The original missing-condition column is the narrowest preserved basis for Hotfix closure. No authoritative rule permits advancing every preliminary-tested category on one release. Preserve this bounded interpretation and the individual evidence rather than silently redefining the rubric.

References: original handoff commit40fba4e0; frozen-main archived rubric; docs/MASTER_PLAN.md delivery table; plan01 sections2,7,9–11; plan02 FINAL ACCEPTANCE CRITERIA1–14; plan03 physical lifecycle evidence; https://github.com/thanawutmalirum29-creator/Wut-Browser/issues/3 . This review adds no tests or source changes and does not claim future release success.
