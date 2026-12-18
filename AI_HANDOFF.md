# Native Multi-Instance · work/native-multi-instance

ทำต่อจาก HEAD ของสาขานี้บน [Wut-Browser](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/work/native-multi-instance) ฐานรับช่วงล่าสุดคือ `ec5893b81d9606590301f142ef4a228645f822f1` อ่าน [ผลตรวจ](native/RESULTS.md), [คู่มือ](native/README.md), [ข้อกำหนดโครงการ](AGENTS.md), [สถานะ 7 ด้าน](PROJECT_STATUS.md), [แผนงาน](ROADMAP.md) และ [ระบบเผยแพร่](docs/RELEASE_PIPELINE.md) ก่อนแก้

## ผลต่อจากรอบโควตา · 18 ธันวาคม 2569

- ล่าสุด [9343260](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/50312070175) ผ่านผัง 18 → 16 → 12 → 8 → 4 → 2 → 1 → 18 ทั้ง Chromium และ WebKit โดย 18 ชุดทำงานต่อเนื่อง ไม่พบ marker ข้ามจอ ทดสอบสั้นทั้งหมดของสาขานี้เสร็จแล้ว ดูขอบเขตและข้อจำกัดใน PROJECT_STATUS.md เจ้าของอนุมัติให้รวมและเผยแพร่ Stable 0.5.7 โดยข้ามชุดทดสอบรอบเผยแพร่ คงการตรวจไฟล์และลายเซ็นตาม [ขั้นตอนเผยแพร่](docs/RELEASE_PIPELINE.md)
- ตรวจสองงานเดิมแล้ว 50304548845 ที่ fdec8ce ผ่าน Counter 16 ชุดถึง broker ส่วน 50304953815 ที่ 472863e หยุดก่อนทดสอบเมนู Android เพราะ input service ยังไม่พร้อม ลำดับการแก้และหลักฐานอยู่ใน native/RESULTS.md
- ตรวจถึงเครื่องรับจริงด้วยแอปทดสอบ Counter บน Android 11 จำนวน 16 ชุดที่ 22810f3 และ 18 ชุดที่ ec4dc50 ดู [ตัวเลขรายจอ](native/counter-scale.json) และข้อจำกัด Android 11 ที่ระบุ UID ผู้รับอินพุตไม่ได้ จึงควบคุมได้เฉพาะ Counter ที่ตรวจไฟล์ตรงกัน ส่วนแอปอื่นดูอย่างเดียว
- Android 15 ระบุ UID ได้ในรอบ b352753 รอบ c714769 บน Android 11 ผ่านการหยุดและเปิดโปรไฟล์ใหม่ การบังภาพต่าง UID และบริการอ่านค่ารูทของ AOSP รอบ cd5e0b6 ผ่านสอง broker ในผังเดียวด้วย Counter บน Linux Chromium กับ WebKit การตรวจ Windows ใช้ภาพจำลอง เครื่องรับขนาด iPad เป็น Linux WebKit
- งานย่อย API 35 ที่ c88cc0b ผ่านเมนูแอป Debug ถึงช่องเชิญในโปรไฟล์ Local ใหม่ งาน API 37.0 รอบแรกหยุดที่ SurfaceFlinger ก่อนติดตั้งแอป แล้วผ่านเมนูเดียวกันที่ 0a6df95 โดยใช้ ANGLE และการนำทางสามปุ่มเฉพาะ AVD ใหม่ ใน f0572f5 ใช้ Chromium ต่อ Counter บน Android 15 ยืนยันการรีบูต AVD และกู้ข้อมูลเดิมโดยจอที่สองไม่เปลี่ยน launch
- 786522e ผ่านการจำกัดจอและ RAM ใน AVD และตรวจ 4/4 UID บน Android 15 ส่วน 2921e79 ตรวจ Electron Linux เปิดภาพ Counter 2 จอพร้อมกันและ Windows สลับ 1–18 จอด้วยภาพจำลอง หลักฐานแยกตามระบบใน native/RESULTS.md
- ใช้ Emulator และการตรวจสั้นเท่านั้น ข้ามเครื่องจริงและ 30/60/120 นาที ไม่นำผลของงานเดิม 50297543331 มารวม ไม่มีผลเกมจริง ห้ามแก้ APK เกมหรือหลบระบบป้องกัน ห้ามเก็บรหัสหรือส่งออก userdata กุญแจ หรือ APK
- ส่งงานขึ้นสาขานี้เป็นระยะ ตรวจ HEAD และ tree ทุกครั้ง เก็บ Local/Cloud, ข้อมูลโปรไฟล์, dev.wut.browser, ลายเซ็น ระบบอัปเดต และ production pin เดิม รุ่นฐานคือ Stable 0.5.6 (32) รุ่น 0.5.7 (33) ได้รับอนุมัติให้ข้ามชุดทดสอบก่อนรวมและเผยแพร่ ข้อยกเว้นนี้ไม่ครอบคลุมรุ่นอื่น

## ประวัติคำสั่งส่งต่อก่อนทราบผลสองงานเดิม · 18 ธันวาคม 2569

ทำ Wut Native Multi-Instance ต่อจาก HEAD ล่าสุดของ `work/native-multi-instance` บน thanawutmalirum29-creator/Wut-Browser เริ่มจากฐานเดิม cc520622653813d3b46e5007cd12c8414cc09439 รอบนี้ทำงานต่อถึง 472863eda9fe0e7433f1e3ddfd8c198ad1d1ec8a ก่อนบันทึกคำสั่งนี้ ห้ามย้อนสาขาไปฐานเก่า ห้ามเริ่มใหม่ ก่อนแก้ให้อ่าน native/RESULTS.md, native/README.md, AGENTS.md, PROJECT_STATUS.md, ROADMAP.md, docs/RELEASE_PIPELINE.md ตรวจสถานะ GitHub และรักษางานคนอื่น

1. ตรวจผล Actions สองงานที่ยังรันตอนส่งต่อก่อนสั่งซ้ำ [16 ชุด fdec8ce](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/50304548845) และ [เมนู Android 472863e](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/50304953815) บันทึกผลจริงพร้อม SHA ใน native/RESULTS.md และปรับ PROJECT_STATUS.md ห้ามนับว่างานผ่านเพราะเปิด job ได้
2. ล่าสุดยืนยัน 12 ชุดด้วย Counter บน 6 AVD และแยกโปรไฟล์ รอบ 16 ชุดบน 8 AVD เคยภาพขาดที่ 6/14 และเจอปัญหาอ่าน UUID ก่อนเขียนเสร็จตอนเริ่มพร้อมกัน แก้การสร้างรหัสด้วย lock และ atomic move แล้ว ตรวจ log ของรอบล่าสุด โดยเฉพาะ Interrupted, จำนวนจอที่รับภาพต่อได้ และผล restart ห้ามลดเงื่อนไขเพื่อให้ผ่าน การรันซ้ำเฉพาะจำนวนสุดท้ายใช้ commit ที่แก้ไฟล์ตาม paths ของ workflow พร้อมข้อความ `[counter] [eight] [profiles] [final-only]` ไม่มีการทดสอบยาว
3. Android 15 ผ่านการระบุ UID และตรวจ 2 จอ รวม Chromium, WebKit และ 2 broker บน loopback ที่ 53ce60c แอป Android หลักบิลด์ Debug ผ่าน แต่การตรวจผ่านเมนูจริงบน API 37 รอบแรกติด settings service ระหว่างบูต ดูผลรอบแก้ด้านบนก่อน เมนูนี้ต้องเปิด Local WebView โปรไฟล์ใหม่ถึงช่องรหัส HTTPS ด้วย CA ทดสอบชั่วคราวเฉพาะ Debug การตรวจนี้ไม่ได้ทดสอบการเล่นเกม
4. งานต่อเนื่องคือ 16+ จอถึงฝั่งผู้รับ การกู้ ADB เมื่อเครื่องหลุด การจำกัดทรัพยากรและบริการ Root ที่เจ้าของอนุญาต ฝั่ง Non-root ยังคงใช้ ADB และใช้ดูอย่างเดียวหากไม่รองรับ UID ยกเว้น Counter ที่ตรวจ APK แล้ว ตรวจ Desktop Windows และ Multi-Host ข้ามเครื่องตามทรัพยากร ตรวจ Web/PWA ขนาด iPad ชุด Linux WebKit แยกจาก iPadOS จริง ดูงาน 7 หัวข้อที่ PROJECT_STATUS.md ประมาณ 60% ยังไม่มี Master Task ราย Phase ฉบับเต็มใน repo
5. ทำตามคำสั่งล่าสุดของเจ้าของ ใช้การตรวจสั้นบน Emulator ข้ามเครื่องจริงและ 30/60/120 นาที ไม่รอหรือนับงานเก่า 50297543331 ที่เริ่มก่อนเปลี่ยนขอบเขตและยกเลิกผ่าน CLI ได้ HTTP 403 ไม่แก้ APK เกม ไม่หลบการป้องกัน ไม่อ้างผลจำลองหรือ Counter เป็นผลเกม คงลายเซ็น ข้อมูลผู้ใช้ Local/Cloud และระบบอัปเดตเดิม ส่ง checkpoint รวมงานค้างขึ้น GitHub เฉพาะสาขานี้เป็นระยะ ห้าม merge main, tag, publish, ปรับ production pin หรือออก Stable จนกว่าจะผ่านตรวจรับและเจ้าของอนุมัติ
6. สภาพแวดล้อมเดิมปิด Wut1/Wut2 แล้ว หากใช้ Cloud เดิมมี /workspace/env และบันทึกส่วนตัว /workspace/scratch ในสภาพแวดล้อมใหม่ให้ตั้งเครื่องมือตาม native/README.md ไม่ส่งกุญแจ token, userdata, APK หรือไฟล์ build ขึ้น GitHub หาก CLI เขียนไม่ได้ รอบนี้ใช้ GitHub connector ของเจ้าของอัปเดต ref แบบไม่ force พร้อมตรวจ SHA และเทียบ tree หลัง fetch

# Wut Browser 0.4.7 · PR #52

Start with the [handoff](docs/HANDOFF_047.md) for the Android multi-screen fix, shared-app simulation, deployment status and release checks.

# Wut Browser 0.4.6 · Stable

The [focused report](docs/CLOUD_HOST_046.md) covers QR pairing, the isolated scanner, menus, persistent keyboard choices and known limitations. Keep dev.wut.browser, code 22 and the production signing identity. Publish Android, Windows, Linux, Web/PWA and Cloud Host together for every Stable release. The [primary site](https://wut-browser-web.pages.dev/) uses the verified Web archive of the same release. The deployment rules below for older versions are historical.

## 0.4.5

Cloud Host and Android pairing corrections are documented in [the local report](docs/CLOUD_HOST_045.md). Android dev.wut.browser code 21 uses the existing production signer and five signed 0.4.4 (20) patch bases. Keep production Web on its existing v0.4.3 pin. No Cloudflare deployment. The owner authorized the exact packaging-only main commit for this version. No GitHub test suites or signed installation test. Check [Latest](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest) for publication status.

## Previous release

# Wut Browser 0.4.4 · Stable

[PR #46](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/46) adds native startup, an optional bundled GeckoView runtime on supported chips, native cloud reception, a provider-independent update center and persistent split panes. Android uses dev.wut.browser, code 20, the existing production signer and five 0.4.3 (19) patch bases. Keep the live Web pin at v0.4.3. The 0.4.4 static archive is a downloadable asset.

See [local results and device work](docs/MULTI_ENGINE.md). Only this exact main packaging commit uses the scoped skip for GitHub suites and on-device upgrade checks. Signing and distribution verification remain required.

## Previous release

# Wut Browser 0.4.3 · Stable

Android code 19 uses the existing application ID and production signing key. Its five patch bases come from 0.4.2 (18). The draggable menu applies each game command once to all visible panes with a matching button. Cloudflare confirmation stays manual. See [room controls and local checks](docs/HANDOFF_043.md).

For [PR #45](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/45), the owner requested only local checks of the new features. GitHub packages the exact main commit, signs and verifies the distribution, and promotes Web after publication. GitHub test suites, live play and signed installation were skipped. See [release controls](docs/RELEASE_PIPELINE.md) and [Latest](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest).

## Previous release

# Wut Browser 0.4.2 · Stable only

The owner authorized Stable 0.4.2 with all five Cloud smoke measurements, no physical-device requirement and the 30/60/120 minute tests recorded as not run. Future releases must use the main app and Stable only. No Lab, trial APK or Preview publication. Keep the [signing and emulator upgrade checks](docs/RELEASE_PIPELINE.md). Android code 18 upgrades 0.4.1 (17) in place. See [Smart Multi-Screen and Workspace](docs/PERFORMANCE_042.md) for Android profile restoration, automatic drawing budgets, paired game measurements and WebRTC recovery. Game performance and consent-based single-app capture are part of the main package. See [Update Center](docs/UPDATE_CENTER.md) for delta selection and bootstrap. Verify live status on [Latest](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest).

## Previous release

# Wut Browser 0.4.0

Android versionCode 16 upgrades the signed 0.3.9 APK in place. Windows, Linux, Web and Cloud use 0.4.0. See [Update Center](docs/UPDATE_CENTER.md) for platform-specific installation, recovery and trust boundaries. The owner approved Stable publication after qualification with only the three continuous Cloud runs waived. See [release controls](docs/RELEASE_PIPELINE.md) and [Latest](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest) for actual publication status.

## Previous release

# Wut Browser 0.3.9

Android code 15 upgrades the signed [0.3.8 APK](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.3.8) in place. Windows, Linux, Web and Cloud use 0.3.9. Follow the [release controls](docs/RELEASE_PIPELINE.md) for the short Stable 0.3.9 qualification (five Cloud measurements, endurance recorded as `not_run`) and check [the published files](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest) for the live version.

The paired Android Host can negotiate silent WebRTC video for one private tab. Snapshot remains the default and the fallback. The [paired emulator checks](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49630609332) cover JPEG reconnect and revocation on two Android emulators and a separate software VP8 loopback. Hardware-encoded 15/30 FPS, battery, temperature, physical lock and real mobile network performance remain unmeasured. Track field tests in [#36](https://github.com/thanawutmalirum29-creator/Wut-Browser/issues/36).

## Previous release

# Wut Browser 0.3.8 Stable

Android code 14 upgrades the signed [0.3.7 release](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.3.7) in place. Cold launch keeps saved tabs unloaded. The signed upgrade harness must select the existing offline tab before checking the four stores. Android Host distinguishes a missing draw from a dormant session. See `host-frames.json` in the full Android suite for foreground, stopped Activity and resumed JPEG capture measurements. The separate loopback receiver test counts canvas paints. Neither measures a physical phone pair or locked-screen play.

Use [the release controls](docs/RELEASE_PIPELINE.md) and check [Latest](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest) for actual publication status. Owner requested only short checks for this release. Record 30/60/120-minute endurance as `not_run`.

## Previous release

# Wut Browser 0.3.7 Stable

The owner requested a single version for Android (code 13), Windows, Linux, Web and Cloud. [PR #32](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/32) must pass short CI before merge. [Release controls](docs/RELEASE_PIPELINE.md) require all five Cloud smoke measurements and record continuous testing as `not_run` for this version. No 30, 60 or 120 minute workload is scheduled for this release.

Check [the published release](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest) and its signed upgrade evidence for the actual distribution status. Windows automation covers OS input. Physical Thai/English IME and reconnecting the original Windows and Android pair on a real network remain separate field checks.

## Historical checkpoint before 0.3.7

# Wut Browser — Desktop / Cloud P0 handoff

Updated: 2026-12-15 10:09 Asia/Bangkok. This is an isolated candidate, not accepted or released.

## Current state

Progress remains **52% (11/21 original rubric)**. Root plus three real agents are active. The published [v0.2.1-preview](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.1-preview) is complete at `eefcbb041b2a285bc1145794867d6aa33c948ba8`; release run49446128395 succeeded with19 verified public assets. Stable Latest v0.2.0 and production Web0.3.5 remain unchanged. Release provenance and prior checkpoints are preserved on [continuation commit4511736](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/4511736684bf3b5e8720e891f1c43a13b6f84d3d/docs/evidence/release-v0.2.1-preview-49446128395).

The owner reported Windows Host a6eabf/session6 unable to reconnect, Desktop keyboard interference and trapped fullscreen. Exact user-device diagnosis is still pending their versions/copied connection report. Do not attribute the reported incident solely to the source defects found here.

## Candidate changes and ownership

- Root: main-process Escape/F11 for shell and native game WebContents, independent native/website fullscreen state, sandboxed exit surface above games, restored bounds/menu/focus/floating split state. No game navigation, reload, profile replacement or data clearing to exit.
- Host agent: consent-bound encrypted WUT2 authority survives an authorized runtime restart. Grants and mutation replay reservations commit before dispatch. Stateful frame suspend/resume replay is fenced by a durable per-device one-second timestamp reservation. Runtime lifetime lock prevents an old worker from writing over a replacement worker's state.
- Web agent: native Desktop keyboard/IME default; optional Wut Keyboard retained. Cloud input targets retire on blur, reject delayed stale focus ACKs and preserve composition ownership. Thai/English status text distinguishes authenticated recovery/refusal/busy and unconfirmed reachability without inventing power-off or session loss. Android/iPad default policy is retained. Passive sticky private-field classification remains active.
- QA: independent replay/focus/security reviews; actual Windows SendInput/fullscreen20-cycle harness, original-eef negative control, composite PNGs, bounded GDI video if available, Local/Cloud Unicode input and isolation, both-gateway outage and exact-identity recovery. Existing CI gates are retained; new native comparison is additive.

## Evidence obtained so far

Source-level and bounded tests are real but are not Windows/device acceptance. Independent Host replay/state suites11/11 passed; real AES/TCP bounded fixture and startup controls4/4 passed with browser/interface stubs explicitly labelled. Desktop focused tests/build and input-policy/focus/status cases passed. Failed original cases are preserved by the agents; do not relabel them as passes.

A short eight-stream AES/fsync benchmark covered960 frames at136 and16000 mutation nonces, using exactly2 durable reservations. Near-cap p95 was14.66ms versus204.5ms before the reservation optimization. This measures encrypted checkpoint overhead, not game rendering or physical-network performance.

Local actual Chromium/display and runtime-lock setup are unavailable in this executor (missing Chromium binary/CDN failure and denied native Unix sockets). Do not use sandbox/TLS bypasses or substitute those setup failures for actual test results. CI must run the real Windows/Linux/native/browser paths on the exact candidate.

## Acceptance still required

See [Desktop P0 acceptance](docs/DESKTOP_P0_ACCEPTANCE.md). Before merge/release, inspect raw current-source CI evidence, native20-cycle result, both-route outage recovery, per-tab storage/document identity and update/install checks. Actual Windows↔Android on an authorized user network, physical Thai/English keyboard and installed IME are still pending. OS SendInput Unicode is useful additional evidence, not a physical keyboard/IME claim. Missing video stays pending rather than being replaced by a PNG sequence.

Local Desktop retains standard Chromium shortcuts. Cloud supports the tested text/navigation and semantic A/C/X/V path; legacy Hosts do not advertise Z/Y/Home/End/Delete. Unsupported edits are blocked explicitly; full support for those advanced remote edits remains open. No blanket shortcut-completion claim.

The runtime lock contains the combined dead-daemon/blocked-orphan case, but there is no new autonomous orphan-reaper path. A manually killed fixture proves lock release after actual process exit, not autonomous recovery of that combined fault. Release targets here are Linux/Windows; no macOS recovery claim.

## Next action / preservation

Open the isolated `fix/desktop-p0-20261215` candidate as a draft PR with short `[qualify-shards]` qualification. Inspect and fix actual failures before further scope. Do not merge while acceptance is incomplete. Root alone writes refs, integrates and publishes. Keep main separate from this candidate.

The owner cancelled intermediate30/60-minute tests. The original final Preview pair passed once; this candidate starts no intermediate endurance. A later release still needs its unchanged final gates on its own source.

Earlier main handoff/status are preserved in [this archive](docs/handoffs/20261215-desktop-p0/). Source component reviews: Root86f6c87 + later fullscreen ownership fix; Web cb5e239/e90664d/b9fb120/6994977/ced9162; Host7d5aee1/552bdac/27535ca; QA be439c8/d763500/b88f28c/8355349/6e63d7e. Root integrated these in one isolated worktree. Current GitHub CI head/PR will be recorded on the durable continuation branch after opening.
