# Wut Browser — project status

Updated: 2026-12-15, after opening P0 PR32 (Asia/Bangkok).

**Progress: 52% (11/21, original rubric). Agents: 4/4.** Preview release credit earned; urgent P0 Desktop/Cloud acceptance remains open.

| Area | Verified state |
| --- | --- |
| Product main | `eefcbb041b2a285bc1145794867d6aa33c948ba8`; unchanged through publication |
| Preview | [v0.2.1-preview](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.1-preview), public prerelease,19 assets verified |
| Stable / production Web | v0.2.0 /0.3.5 unchanged |
| Main qualification | CI49436365369 attempt2 success; one localization setup retry, no endurance rerun |
| Final endurance | Original actual-main30/60 passed; intermediate long tests cancelled per owner |
| Release | Run49446128395 success; signed11→12 persistence upgrade, independent native UI and public-download review passed |
| P0 candidate | [DraftPR32](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/32), `fix/desktop-p0-20261215`, `a9635ea92ec9784d3614b7f810255d5d619b4da4`; exact tree matches reviewed local integration |
| P0 CI | CI49453037479, Web49453036963, runtime49453036995 running; short qualification, intermediate endurance matrix skipped |
| P0 Host/client | Durable encrypted WUT2 authority/replay fences and runtime writer lock implemented/reviewed;11/11 focused and4/4 TCP/startup passed; native recovery pending, actual user case unconfirmed |
| P0 keyboard | Hardware default/optional panel, focus ownership and privacy regression corrected; focused negative controls preserved; actual native/physical IME pending |
| P0 fullscreen | Main-process Escape/F11 and native exit view integrated; packing and smoke reviewed; original/fixed native20-cycle acceptance pending |
| Local verification | Combined focused22/22; Desktop unit and Web build checks passed within recorded source scope; local native setup blocked and not counted |
| Required real-device checks | Windows↔Android authorized network, physical Thai/English IME, full outage recovery, profile/account retention pending |

No P0 merge, new release, or claim of actual user-case resolution. Cloud advanced editing shortcuts and autonomous blocked-orphan termination remain limited. Full current ownership, evidence links and next actions are in [AI_HANDOFF.md](AI_HANDOFF.md). Technical evidence: [P0 source/CI checkpoint](docs/evidence/p0-pr32-qualification/checkpoint.json), [release closure](docs/evidence/release-v0.2.1-preview-49446128395/release-closure.json). Prior status preserved in [pre-PR32 archive](docs/handoffs/20261215-before-p0-pr32/PROJECT_STATUS.md).
