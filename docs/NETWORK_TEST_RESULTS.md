# Network Mode v0.1.2 — ผลทดสอบและขอบเขต

อัปเดต 12 ธันวาคม 2026 (Asia/Bangkok)

## สถานะการเผยแพร่

อยู่ระหว่างผ่านเกณฑ์เผยแพร่ v0.1.2 บน `feature/network-mode-v0.1.2` ข้อความนี้ไม่ประกาศว่าเป็น Stable และไม่ใช้เพียง Build สำเร็จแทนการทดสอบการทำงานจริง

เมื่อ Release ถูกเผยแพร่แล้ว ให้ดู `ci-evidence.json`, `version-and-signer-continuity.json`, `signed-upgrade.json`, ภาพ/UI hierarchy และ Release Notes ที่ workflow สร้างจากผลจริงใน assets ของ Release เครื่องมือเผยแพร่ปฏิเสธหลักฐานคนละ Commit, migration-only run, Network case ที่ข้าม, ลายเซ็นผิด และ signed install-r ที่ไม่ผ่าน

## ปัญหาที่ตรวจพบและแก้ไข

[CI 48975389358](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48975389358) ของ `7744c145aafc3a19c9b10705dba7b31fb188da5c` ผ่าน Build และ instrumentation 31/37 รายการ (ข้าม 6; ไม่ผ่าน 0 ในชุดหลัก) แต่ ordinary upgrade preflight ล้มเหลวก่อนเปลี่ยน APK เนื่องจาก CacheStorage ไม่พบ marker ส่วน Cookies/localStorage/IndexedDB และ Profile ID ยังตรงกัน

แก้กระบวนการทดสอบโดยตรวจ readback ทั้งสี่ประเภทก่อน teardown เก็บ Promise errors/ต้นทาง/Provider และเวลาปิด Activity รอ callback ของ app checkpoint และรักษา seed process ให้มีช่วงเขียน native index หลัง teardownตามขอบเขต scheduler ที่ตรวจจาก Chromium ไม่ลบหรือข้าม assertion และยังต้องผ่าน fresh-process preflight ก่อน install-r ทุกครั้ง

[รายละเอียดการตรวจสาเหตุและหลักฐาน upstream](CACHE_PERSISTENCE_INVESTIGATION.md)

## รอบตรวจชุดแก้ไข

- Source: `8a02e55282aec6979e5be1395f7f2160ea750a58`
- Run: [48978236350](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48978236350)
- Build job ผ่านแล้ว: Unit tests 37 ผ่าน, 0 ล้มเหลว/ข้าม; CI lint 0 errors, 48 warnings, 1 hint ตรวจ XML ใน artifact จริงแล้ว
- Device suite ผ่านและตรวจ artifact แล้ว: 37 รายการ, ผ่าน 31, ข้าม 6, ไม่ผ่าน 0; Network ทั้ง 12 กรณีผ่านจริง ไม่มี Network skip
- Same-source upgrade code 3 → 4 ผ่าน seed/preflight/verify; Cookies/localStorage/IndexedDB/CacheStorage มี marker ตรงกันทั้งก่อนและหลัง install-r
- Actual-source migration จาก source `33e56de09b5e8bc87579efe39e6ad55034e1d5b6` (v0.1.1/code 2) → code 3 ผ่านทั้งสาม phase และสี่ storage markers; กู้คืน 8 แท็บ, Profile ID, ภาษา, Performance settings และ SYSTEM route ได้
- Provider ที่ทดสอบ: Android API 35, WebView `124.0.6367.219`; device artifact SHA256 `9e191b5281f2a0a9a3fef3a261ed73d9b0188b0230ba4a874a34aba22535edef`
- 6 skips ในชุดหลักคือ Profile-clear API ที่ provider ไม่รองรับ, official-game smoke ที่ต้อง opt-in และ migration methods 4 รายการซึ่งรันแยกตาม phase ภายหลัง ทั้ง 6 migration phases ผ่าน 1/1 จริง ไม่ใช้ skip แทนผลผ่าน
- การตรวจ local ที่เสร็จแล้ว: syntax ของ JavaScript/Python/Shell, whitespace diff; behavioral checks ของ fixture ที่ cache/entry มีหรือไม่มี และ failure-path checks ของตัวตรวจ release evidence
- Full local Gradle validation ผ่าน: `:core:test` 34 และ `:app:testDebugUnitTest` 3, `:app:lintDebug`, `:app:assembleDebug`, `:app:assembleDebugAndroidTest`; local lint 0 errors, 37 warnings, 1 hint จำนวน warnings เป็นของ local run แยกจาก CI
- เพิ่ม `LocalizationDeviceTest` เพื่อตรวจ UI ภาษาอังกฤษ/ไทยหลังบันทึกภาษาและสร้าง Activity ใหม่ ตรวจเมนู/Network explanation และยืนยันว่าไม่มีการ apply Proxy หรือเริ่ม diagnostics โดยพลการ; รุ่นสุดท้ายคอมไพล์และ lint ผ่านแล้ว แต่ยังรอ device execution
- ไม่มี Android device หรือ KVM ในเครื่องพัฒนานี้ ผล emulator ต้องมาจาก GitHub Actions จริง ไม่มีการอ้าง local device test

CI ข้างต้นเป็นของ commit ที่แก้ persistence ก่อนเพิ่มชุดภาษาและปรับ release gate ต้องรัน full suite ของ source สุดท้ายอีกครั้งก่อนเผยแพร่ และ production signed upgrade ยังเป็น gate แยกที่ต้องผ่าน ไม่ใช้ debug migration แทนผล signed APK

### การตรวจ source สุดท้ายพร้อม UI สองภาษา

Source `b00b7511fc3d17978045762b6473f888a6bad4f0` ผ่าน Build/Unit 37 และ lint แต่ [push CI 48979891971](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48979891971) และ [PR CI 48979956492](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48979956492) ไม่ผ่านชุดภาษา: instrumentation 38 รายการ ผ่าน 31/ไม่ผ่าน 1/ข้าม 6 ในทั้งสองรอบ Network ทั้ง 12 ยังผ่าน

Push run เลื่อนไม่ถึงหัวข้อ diagnostics ภาษาอังกฤษ ส่วน PR run ผ่านอังกฤษครบและติดที่หัวข้อเดียวกันภาษาไทย ทั้งสองรอบบันทึก/กู้คืนภาษาและเมนูได้ และคืน session เดิมแล้ว ภาพ failure อยู่กลางแบบฟอร์ม Proxy ไม่ใช่จุดท้ายแผง จึงต้องแก้การนำทาง/สังเกตการเลื่อนของ test harness โดยตรวจ state ที่เห็นจริง ไม่ใช้เพียงค่าบูลีนของคำสั่ง scroll เป็นข้อสรุปว่าเลื่อนไม่ได้ ไม่มีการตัด assertion ของข้อความหรือเปลี่ยนเป็น skip

รอบที่ล้มเหลวทั้งสองหยุดก่อน ordinary upgrade และ source migration จึงไม่นำผล migration ของรอบเก่ามาอ้างว่ารอบนี้ผ่าน หลังแก้ต้องรัน full suite และทุก migration phase ใหม่ก่อนรวม [PR #1](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/1)

PR build job ยังพบ Maven Central ตอบ HTTP 429 ขณะดาวน์โหลด `mockwebserver:4.12.0` เป็นอีกปัญหาแยกจากชุดภาษา: push build ของ source เดียวกันผ่าน และ PR device job คอมไพล์/รันได้จริง ปรับ trigger มาตรฐานเป็น PR checks และ push บน main เพื่อลดการรันซ้ำของ feature push+PR; ยังตรวจ main หลัง merge และยังเรียก workflow_dispatch บน branch ได้ ไม่ปิด test/build gate หรือเปลี่ยน dependency เพื่อหลบข้อผิดพลาด

ชุดแก้ scroll อ่าน hierarchy/ขอบเขตปัจจุบันก่อนทุก gesture ใช้ native swipe และตรวจ text/bounds หลังเลื่อนจนคงที่ จึงยืนยันการเคลื่อนจริงก่อนเปลี่ยนทิศทาง เก็บ progression ไว้ใน `scrollGestures` คงกรอบจำนวน gesture และทุก assertion เดิม รุ่นแก้คอมไพล์ instrumentation APK และ lint ผ่านแล้ว; ยังต้องยืนยัน runtime ใหม่

## Acceptance ที่บังคับใน Release

| ขอบเขต | สิ่งที่ต้องตรวจผ่าน |
| --- | --- |
| Build | Unit tests, lint, Debug APK, Android test APK, Release APK |
| Main suite | ทุก test method จาก source ปัจจุบันต้องมีผลใน XML; failure/incomplete runner ทำให้ gate ล้มเหลว |
| Network 12 กรณี | HTTPS/WSS route, Profile stores during route changes, HTTP subresource, main TLS rejection, subresource TLS rejection, no direct fallback, native TLS, native untrusted TLS, diagnostic cancellation, updater route, updater cancellation, saved unavailable mode |
| UI ไทย/อังกฤษ | บันทึกภาษา → Activity recreation → เมนูและ Network explanation ที่ render จริง; เก็บ screenshots/UI hierarchy และ JSON ของทั้งสองภาษา; ผู้ตรวจต้องดูภาพประกอบด้วย |
| Process persistence | Seed readback → Activity teardown/grace → force-stop/new process → all-four-store preflight |
| Same-source upgrade | Code 3 → 4 ผ่าน install-r; สี่ storage values และข้อมูลแอปคงอยู่ |
| Published-source migration | Unmodified v0.1.1 source/code 2 → v0.1.2/code 3; ใช้ signer debug ที่ตรงกัน; Profile/tab/settings/favorites และ storage คงอยู่ |
| Signed production upgrade | Published v0.1.1 APK → candidate signed APK; package/signer/version/bytes ตรวจจริง และ UI ของ fixture ตรวจสี่ markers ก่อน/หลัง restart และ install-r |
| Packaging | Release/debug ปกติไม่มี fixture trust หรือ private test keys; opted-in test buildจำกัด trust ที่ loopback |

ผลที่เป็น skip ไม่ใช่ pass โดยเฉพาะ release gateกำหนดให้ทั้ง 12 Network cases ต้องผ่านจริงบน provider ที่ใช้รับรองรุ่นนี้

## ขอบเขตที่ยังไม่ยืนยัน

- Wolvesville Android login, match, game audio, long-running play, background return/reconnect ครบวงจร: **Not Tested ในรอบนี้**
- VPN จริง, system PAC/Proxy หลายผู้ให้บริการ, mobile network transitions: ยังต้องทดสอบเพิ่มเติม ไม่สรุปจาก loopback fixtures
- DNS timing บนระบบจริง: fixtures ส่วนใหญ่ใช้ loopback IP; numerical endpoints แสดง skipped และการ resolve ผ่าน Proxy แสดง unavailable ตามจริง
- Certificate mismatch ทุกชนิดและ rejected WSS certificate เพิ่มเติม: ไม่กล่าวอ้างเกิน case ที่มีในรายงาน
- อุปกรณ์ Android จริงหลายรุ่น/หลาย WebView version, 30/60/120-minute gameplay, battery/thermal sustained load: ยังไม่ยืนยัน
- RAM/CPU จาก main process ไม่รวมทุก renderer และไม่ใช่ RAM/FPS/Ping เกม ค่าใดที่ API เข้าถึงไม่ได้ต้องแสดง unavailable

## ขอบเขต Storage

การผ่าน process/upgrade fixture เป็นผลภายใต้เงื่อนไขให้ระบบบันทึกข้อมูลแล้ว ไม่รับประกัน write ล่าสุดเมื่อ process ถูกฆ่าทันที, CacheStorage eviction, พื้นที่เต็ม หรือผู้ใช้ล้างข้อมูล SessionStorage, JavaScript heap และ WebSocket เดิมไม่อยู่ในคำรับประกันการกู้คืน
