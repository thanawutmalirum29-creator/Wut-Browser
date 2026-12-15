# Wut Browser 0.3.7 Stable · Diagnosed the Android file picker wait

2026-12-15 06:37:16 UTC · [PR #32](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/32) · [Resume record](release-0.3.7.json)

Main API 37 browser-cloud job 152318614635 stopped on file selection. Verified artifact 16851241493 includes the final screenshot and XML. The owned file is selected, DocumentsUI still shows a clickable Select action with resource action_menu_select, and the test at BrowserDeviceTest.kt lines 351–355 checks only OPEN and SELECT. The same test returned the correct filename before merge. No product crash is established. Keep the candidate frozen while the remaining device jobs finish.

- [Run 49478505632](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49478505632) · 15 success, 2 skipped, 5 in progress, 1 failure
- [Run 49478505616](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49478505616) · 1 success, 5 skipped
- [Run 49478505615](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49478505615) · 5 success, 1 skipped

**Next action**

Inspect all remaining job conclusions in run 49478505632. For the intermittent picker confirmation state, re-run only failed jobs in that same workflow run on unchanged 6061427, keeping the original assertion and file fixture. Compare fresh JUnit, XML and rendered fixture filename. If the same failure persists, address the system action selector on a separate branch and requalify before release. The automatic signed workflow requires successful main CI. Continue through upgrade, publication and verification as recorded below.

## การทำงานเบื้องหลังบน Android รุ่น 0.3.7

| วิธีใช้งาน | พฤติกรรมและข้อจำกัด |
| --- | --- |
| เล่นในแท็บ Local แล้วสลับแอป | ในเมนูแท็บ เลือก **ตั้งเป็นแท็บเกม** แล้วกด Home เมื่อต้องการออกชั่วคราว แอปจะพยายามรักษาแท็บเกม ส่วนตัวเลือก **คงการทำงาน** เพิ่มความสำคัญของแท็บทั่วไป ระบบยังอาจจำกัดงานเมื่อหน่วยความจำเหลือน้อยหรือเครื่องร้อน |
| ปัดแอปออกจากรายการล่าสุด | เมื่อ Android ทำลายหน้าต่าง แอปจะพยายามบันทึกข้อมูลแล้วปิด WebView ของแท็บ Local เมื่อเปิดใหม่อาจต้องโหลดหน้าและต่อเกมใหม่ |
| ใช้โทรศัพท์เป็น Cloud Host | ต้องใช้ Android 13 ขึ้นไปและ WebView ที่รองรับ เปิด **Cloud Host** ในเมนูหลัก อนุญาตการแจ้งเตือนและตรวจให้ขึ้น **พร้อม** บริการนี้ทำงานแยกจากหน้าต่างแอป เฉพาะแท็บที่เปิดผ่านโฮสต์เท่านั้น แท็บ Local ยังทำงานตามเดิม |
| ล็อกหน้าจอเครื่องโฮสต์ | ที่ **จัดการโฮสต์ · รหัสและอุปกรณ์** เลือก **ให้ CPU ทำงานขณะล็อกจอและมีแท็บใช้งาน** การเปิดใช้จะกินแบตเพิ่ม แอปปล่อย Wake Lock เมื่อประหยัดแบตหรือเครื่องร้อนจัด |
| เครื่องลูกขาดการติดต่อกับ Android Host | หากไม่มีคำขอถึงแท็บราว 3 นาทีและไม่มีงานค้าง โฮสต์จะปิดหน้าและเก็บข้อมูลแท็บที่จับคู่ไว้สำหรับการเชื่อมใหม่ เกมอาจหลุด การกด **หยุด** ที่แจ้งเตือนจะล้างสิทธิ์จับคู่และข้อมูลกู้คืน การบังคับหยุดจาก Android จะหยุดบริการด้วย |

[ผลทดสอบก่อนรวมโค้ด](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49474554911) ผ่านการจำลองพักและเปิดแอปซ้ำ การใช้หน่วยความจำสูง และการสร้างหน้าต่างใหม่ ยังไม่ได้วัดการปัดทิ้ง การล็อกจอระยะยาว หรือการเล่นเกมต่อเนื่องบนโทรศัพท์จริง

ตรวจสอบได้จาก [เมนูโฮสต์](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/606142767c960583c3378e7864df99093dca2c2c/app/src/main/java/dev/wut/browser/ui/CloudHostSwitch.kt#L105-L167) · [การปิดหน้าต่าง](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/606142767c960583c3378e7864df99093dca2c2c/app/src/main/java/dev/wut/browser/MainActivity.kt#L174-L196) · [การเก็บแท็บ](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/606142767c960583c3378e7864df99093dca2c2c/app/src/main/java/dev/wut/browser/engine/BrowserEngine.kt#L1218-L1240) · [การปิด WebView](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/606142767c960583c3378e7864df99093dca2c2c/app/src/main/java/dev/wut/browser/engine/BrowserEngine.kt#L1293-L1320) · [บริการโฮสต์](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/606142767c960583c3378e7864df99093dca2c2c/app/src/main/java/dev/wut/browser/host/CloudHostService.kt#L105-L143) · [ระยะพักเมื่อขาดการติดต่อ](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/606142767c960583c3378e7864df99093dca2c2c/app/src/main/java/dev/wut/browser/host/HostSessions.kt#L305-L319)

## Source and release scope

- Implementation branch `fix/desktop-p0-20261215` at [`294f9f1798a0c7f89ffecb46d328de11e38ba92d`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/294f9f1798a0c7f89ffecb46d328de11e38ba92d), tree `d65d69e3037015139291061a46618cdb834383b7`. The continuation branch contains checkpoints only.
- Observed main `606142767c960583c3378e7864df99093dca2c2c`. Freeze this commit through the signed release. The Web pin may advance automatically during post-verification.
- The owner approved a single Stable 0.3.7 release for Android (code 13), Windows x64, Linux x64, Web and Cloud after short checks pass. No 30, 60 or 120 minute tests. The report must show `cloudEndurance=not_run` and five short measurements. Preserve production signing, install-over, device and download checks.
- Windows automation uses OS input. No physical Thai IME, real phone reconnect, continuous video or field account acceptance is claimed. Desktop update metadata is signed during release. The EXEs lack Authenticode.

## Diagnostics and fixes

- [646931f](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/646931f56c25fe4779c7694e5968a5822e868de4) fixed the Docker runtime lock allowlist, Cloud keyboard targeting, IME composition and the native process wait. [Run 49471579948](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49471579948) passed Cloud Play 165/165, Host and Linux. The old Windows baseline failed to build under an encoded temporary path.
- [8572317](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/85723173ffb0fac64b36787795b45c7baae76053) corrected missing F11 key-up handling, desktop version labels, Vite paths and Web save acknowledgement. [Web 49472790854](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49472790854) passed. Windows reproduced the original Escape failure but counted a retained listener twice.
- `e6048c1` aligned release versions and short measurement checks. `049b3fc` fixed repeated overlay observation. [Windows job 152299860834](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49473645641/job/152299860834) reproduced stuck Escape on the original build and passed all 20 repaired cycles (10 Escape, 6 F11, 4 overlay). All 40 PNG hashes matched. Local Unicode passed, but Cloud click two used the old split-pane width.
- `2f8029f` binds the actual Web channel to the released ZIP. `294f9f1` waits for a matching Cloud image and host viewport. The Linux X11 probe reproduced the stale second click at x=347 and verified x=100 after Auto Fit. Both fields, isolated edits and a two-route outage recovery passed with the original tabs. Offline CI tests passed 71/71 and native Linux tests 88/88. Check current GitHub results before acting.

<!-- v037-current-end -->

# Wut Browser · continuation

## 15 December 2026 · 04:44 UTC · PR #32 first qualification

**52.4% by the original 11/21 milestone count.** Hotfix, Smart Streaming, Update Center and Universal Host each have 2/3. Preview has 3/3. Physical devices and networks have 0/3. Stable release and branch cleanup have 0/3. The percentages describe milestone coverage, not hours or CI pass rates.

- [Preview v0.2.1](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.1-preview) was published at 02:34 UTC from `eefcbb041b2a285bc1145794867d6aa33c948ba8`. The [release job](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49446128395) completed all ten stages including signed upgrade and public download checks. GitHub lists 19 files and marks the release as a prerelease. Latest is v0.2.0 and the production Web pin stays at 0.3.5.
- [Draft PR #32](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/32) head `a9635ea92ec9784d3614b7f810255d5d619b4da4`, merge `b3c8772e088924586ab8728621e1cd6384fce7a6`. [Run 49453037479](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49453037479) failed. Build, API 35, canonical API 37, all eight isolated lanes and five Cloud smoke jobs succeeded. [Web](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49453036963) and [Runtime](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49453036995) passed. The aggregate did not run. No intermediate endurance jobs were requested.
- Cloud Host job `152231227416` failed during container startup and discovery. Cloud Play `152231227449` failed two Desktop keyboard cases during pointer targeting. Both Linux `152231002089` and Windows `152231002336` were cancelled at the job deadline in the native test step. Both last printed a supervisor test result. Windows fullscreen comparison has no acceptance result. Diagnose with the original logs before changing code.

### Active work

Root coordinates integration, exact-tree comparisons and GitHub checkpoints on `work/continuous-20261215`. Six subagents use separate worktrees. Cloud Host checks Docker contents, Cloud Play checks the receiver input surface, Desktop checks supervisor exit and the Linux runner, QA reviews Windows and source safety, Android checks recovery and Streaming checks benchmark reproducibility. The previous ownership table is historical.

Run `gh run view 49453037479` and inspect each failed or cancelled job above. Fetch the current PR head before integration. Review and test the repairs, then use the existing short checks on the new source. Keep PR #32 in draft pending native and physical acceptance. Preserve all original failures and published bytes.

---

## Earlier handoff at 11456e4

# Wut Browser — current handoff

Updated: 2026-12-15, after opening P0 PR32 (Asia/Bangkok). Root owns refs, PR integration and release. Main remains `eefcbb041b2a285bc1145794867d6aa33c948ba8` (tree `26aef40623b7afb5bad8d280fa76d1f26ba35428`).

## Current decision

**Preview 0.2.1 is published and independently verified.** [Release](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.1-preview), [completed release run](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49446128395). Public prerelease has 19 assets; Stable Latest remains v0.2.0, production Web remains 0.3.5. This is not a Stable promotion.

The owner's urgent Desktop/Cloud report takes priority: Windows Host a6eabf/session 6, hardware keyboard default, reliable Escape/F11/exit overlay. Combined, independently source-reviewed changes are now published in **draft [PR32](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/32)** on `fix/desktop-p0-20261215`. Actual short qualification [CI49453037479](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49453037479), Web49453036963 and runtime49453036995 have started. Endurance matrix is skipped as requested. These remain **unaccepted P0 fixes**, not part of the published Preview. Do not merge or call them fixed until actual acceptance is complete. No new release version has been selected.

Frozen remote source is `a9635ea92ec9784d3614b7f810255d5d619b4da4`, tree `0e547821b00238981f9981ce52b50c7b8177cafb`, exactly matching local integration `a6bbc87731420f512bc9a6346726dda1938b3cb0` (43 changed files). Keep evidence-only checkpoint updates on `work/continuous-20261215` while qualification runs. Original/fixed source blobs and local logs are preserved in [PR32 checkpoint](docs/evidence/p0-pr32-qualification/checkpoint.json). The superseded partial local branch `fix/desktop-cloud-p0-20261215` must not be published or mistaken for this candidate.

## Actual release evidence

- Main CI49436365369 attempt2 passed. The only retry was localization input-download setup failure: original zero cases; fresh job152204962748 executed 1/1 successfully. Aggregate152207356709 passed unchanged validators.
- The **single final** actual-main 30/60-minute pair passed with original producer attempt1. No endurance retry occurred. No intermediate30/60 tests; retain final release criteria.
- Signed production APK code11→12 in-place upgrade passed; production signer matched and four persistent stores survived. Candidate APK SHA256 `b6b9639241081544f86f4a17295d01a2bde64a2edc78c3a1e9bdf36a1a59d066`.
- Host and QA independently viewed all12 ordinary Thai/English menu/network PNGs from localization2, canonical and API35 originals. No physical phone claim.
- Source/build/package/sign/upgrade/verify/post receipts agree. All19 public downloads matched; Web0.3.6 ZIP independently downloaded and hash/CRC/member checked. Desktop signing here means update-metadata signing, not Authenticode.
- Details and originals: [closure evidence](docs/evidence/release-v0.2.1-preview-49446128395/release-closure.json), [Web independent review](docs/evidence/release-v0.2.1-preview-49446128395/web/independent-review.json), [QA provenance](docs/evidence/release-v0.2.1-preview-49446128395/qa/release-49446128395/release-provenance-independent-review.json).
- The prior09:18 checkpoint is archived at [handoff](docs/handoffs/2026-12-15-0918-AI_HANDOFF.md) and [status](docs/handoffs/2026-12-15-0918-PROJECT_STATUS.md); earlier evidence/history is retained.

## Active team / ownership

4/4 real agents, no fifth agent. Base is exact eefcbb04; do not edit main.

| Agent | Isolated branch | Active work |
| --- | --- | --- |
| Root | fix/desktop-p0-20261215 | Integrated and published the exact reviewed tree; owns concrete CI fixes/integration, publication guard and persistent checkpoints. |
| host_android | fix/host-recovery-p0 | Owns actual Linux Desktop, Cloud Host and Android CI originals; verify durable authority, native recovery and runtime lock. Source tip27535ca integrated. |
| web_streaming | fix/desktop-hardware-keyboard-p0 | Owns Cloud/Web originals, receiver focus/IME and complete loopback-route outage recovery. Source tip762d53c integrated. |
| qa_security | work/qa-p0-review-evidence-20261215 | Owns Windows Desktop original artifacts, independent baseline/fixed20-cycle classification and native input review. Source tip6e63d7e integrated. |

Host source-function suite11/11 and bounded TCP/startup4/4 passed; QA independently confirmed old frame replay is rejected by repaired real-AES authority. An eight-stream checkpoint microbenchmark processed960 frames with two durable writes at16,000 nonces; this is not browser/network performance. The combined Host/receiver focused group passed22/22. Desktop unit and Web TS/Vite/WASM checks passed within their recorded source scope. Independent keyboard/focus/privacy negative controls and corrected outputs are retained. Do not add these partly overlapping counts or treat them as native acceptance.

Evidence: [Host](docs/evidence/p0-host-recovery-20261215/README.md), [keyboard](docs/evidence/desktop-input-p0-20261215/README.md), [keyboard follow-up](docs/evidence/desktop-input-p0-20261215/FOLLOWUP.md), [independent QA](docs/evidence/desktop-p0-qa-20261215/README.md), [required acceptance](docs/DESKTOP_P0_ACCEPTANCE.md). The native comparison requires original-source behavioral failure and repaired20-cycle success with original PNG/video/logs; setup failure is not an accepted negative control.

Shared fresh workspace has exact locked Web/Desktop dependencies; Electron binary downloaded normally. Official Playwright Chromium provisioning failed; installed Chromium wrapper has no real binary. An authenticated local Xorg test display failed to open listening sockets. These are setup failures, not behavioral passes. Use approved Linux/Windows CI; do not bypass sandbox or TLS. First Root unit attempt lacked Cloud dependencies and is also a setup failure, not a code verdict.

## Required P0 acceptance / next steps

1. Inspect the first actual CI49453037479 outputs and fix concrete failures; all three specialists own non-overlapping original artifact retrieval. Source review/integration is complete for the first candidate. Preserve pairing protocol, consent/revoke/replay boundaries and selected tab/profile identity.
2. Keep PR32 draft and qualify only the exact current source with short shards (no intermediate30/60). Retain unchanged gates plus actual native tests. Do not reuse Preview results as changed-source P0 acceptance.
3. Run actual Windows app20 fullscreen cycles with focused native game, Escape/F11 and reachable overlay. Verify toolbar/menu/bounds/split/tab/profile/document identity and all durable stores remain unchanged. Do not use DOM-only exit as acceptance.
4. Verify physical Thai/English keyboard/IME, no duplicate/wrong-target typing, Local and Cloud, Android/iPad unchanged.
5. Complete network outage/recovery, firewall/network changes, expired/revoked/lost/offline distinctions, real authorized Windows↔Android path. Existing gateway failover alone is insufficient. User versions and copied diagnostics are requested asynchronously; continue useful work meanwhile.
6. Keep screenshots/video/logs and source bindings in repository evidence. Do not merge/release until required actual behavior is accepted.

Known open limits: Cloud advanced undo/redo/Home/End/Delete or unsupported modified navigation is explicitly blocked by the existing semantic edit protocol; do not claim all standard shortcuts. Runtime lock contains a dead-daemon/blocked-orphan competing-writer scenario, but autonomous orphan termination is not established. Actual user Host a6eabf/session6 remains undiagnosed without authorized device access and the requested redacted report; unreachable does not establish that the physical machine is powered off. Native CI OS-synthesized Unicode input is not a physical keyboard or installed IME test.

## Progress / preservation

Original rubric unchanged: 11/21 = **52%** after verified Preview. No Hotfix completion credit while urgent P0 acceptance is open. Earlier48% snapshot remains historical.

Continuation ref before this checkpoint: `4511736684bf3b5e8720e891f1c43a13b6f84d3d`. Its09:45 handoff/status are preserved under [pre-PR32 archive](docs/handoffs/20261215-before-p0-pr32/AI_HANDOFF.md). PR31 merged; PR29/30 included by ancestry. Product main stayed frozen through publication. Optional transport benchmark proposal is preserved at `work/transport-benchmark-current-20261215` / `845124b6331b49f606ee53c0c506e12499edea95`, untested and paused for P0.

Executor returned with a fresh filesystem. Old unpublished local commits4126/bee50436/508f557d/fea3ae5c/5c8006f2 are absent; do not claim byte-for-byte recovery. Durable source/checkpoints survived on GitHub, and relevant original release/native proof was rehydrated and checked. No current CUA activity or manual takeover is pending.
