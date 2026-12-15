# Wut Browser 0.3.7 Stable · Waiting for Android canonical verification

2026-12-15 06:13:52 UTC · [PR #32](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/32) · [Resume record](release-0.3.7.json)

The 294f9f1 Windows and Linux jobs passed 88/88 each and launched both installers. Both official PR artifact digests and all four installer checksums matched. The Web archive identifies Stable 0.3.7 with 64 matching asset digests. Recovery returned both tabs to the original sessions. The source-compatible run 49474194796 passed Cloud Play 165/165, Cloud Host 28/28, five short measurements, API 35 and the eight isolated API 37 lanes. Its Windows failure predates the repair. Wait for the current PR aggregate to validate the canonical Android result and all exact input bindings before merging.

- [Run 49474554911](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49474554911) · 1 in progress, 2 success
- [Run 49474555093](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49474555093) · 10 success
- [Run 49474554962](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49474554962) · 1 success, 3 skipped

**Next action**

Read the current PR head and all three run links below. The checked merge ref at this checkpoint was 87f39053464b60a13dd46c15cf79dc7d02f3efe5. Resolve failures on the PR branch. Once the checks pass, recheck main, concurrent PRs and publication jobs, then mark ready and merge the exact approved head with title beginning `[publish-stable-v0.3.7] `. Keep main fixed until post-verification and the automated Web pin update. Confirm Latest, all 19 public assets and the live Web version. Record each milestone here.

<!-- v037-current-end -->

# Wut Browser · project status

## 15 December 2026 · 04:44 UTC · PR #32 first qualification

**52.4% by the original 11/21 milestone count.** Hotfix, Smart Streaming, Update Center and Universal Host each have 2/3. Preview has 3/3. Physical devices and networks have 0/3. Stable release and branch cleanup have 0/3. The percentages describe milestone coverage, not hours or CI pass rates.

- [Preview v0.2.1](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.1-preview) was published at 02:34 UTC from `eefcbb041b2a285bc1145794867d6aa33c948ba8`. The [release job](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49446128395) completed all ten stages including signed upgrade and public download checks. GitHub lists 19 files and marks the release as a prerelease. Latest is v0.2.0 and the production Web pin stays at 0.3.5.
- [Draft PR #32](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/32) head `a9635ea92ec9784d3614b7f810255d5d619b4da4`, merge `b3c8772e088924586ab8728621e1cd6384fce7a6`. [Run 49453037479](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49453037479) failed. Build, API 35, canonical API 37, all eight isolated lanes and five Cloud smoke jobs succeeded. [Web](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49453036963) and [Runtime](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49453036995) passed. The aggregate did not run. No intermediate endurance jobs were requested.
- Cloud Host job `152231227416` failed during container startup and discovery. Cloud Play `152231227449` failed two Desktop keyboard cases during pointer targeting. Both Linux `152231002089` and Windows `152231002336` were cancelled at the job deadline in the native test step. Both last printed a supervisor test result. Windows fullscreen comparison has no acceptance result. Diagnose with the original logs before changing code.

## Prior checkpoint at 11456e4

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
