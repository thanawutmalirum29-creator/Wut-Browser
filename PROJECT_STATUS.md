# Wut Browser — สถานะและเอกสารรับช่วงงาน

อัปเดต: 12 ธันวาคม 2026 (Asia/Bangkok)

## เป้าหมายและลำดับที่ได้รับอนุญาต

แก้และเผยแพร่ Android v0.1.2 ก่อน → Independent Tab Session บน Branch แยก → ทดสอบและเผยแพร่ Android รุ่นถัดไป → Web Edition ใน `web/` บน `feature/web-edition` → ทดลอง session isolation ที่แพลตฟอร์มรองรับ → Cloudflare static Free Plan → ตรวจและส่งมอบ

เกมประมวลผลบนอุปกรณ์และเชื่อมต่อเว็บไซต์เกมโดยตรง ไม่มี Wut backend, remote browser, cloud gaming, reverse proxy หรือการข้าม TLS/security policy ไม่มีการซื้อบริการหรือแก้ไขโปรเจกต์อื่นในบัญชี

## สถานะที่ตรวจสอบแล้ว

| รายการ | สถานะและหลักฐาน |
| --- | --- |
| Repository | `thanawutmalirum29-creator/Wut-Browser`; ตรวจและ clone โค้ดจริงแล้ว |
| main เมื่อรับช่วง | `33e56de09b5e8bc87579efe39e6ad55034e1d5b6` |
| Branch งานค้าง | `feature/network-mode-v0.1.2`; รับช่วงจาก `7744c145aafc3a19c9b10705dba7b31fb188da5c` |
| v0.1.0 / v0.1.1 | เผยแพร่เป็น **prerelease/experimental preview** ทั้งคู่ ไม่ใช่ stable |
| v0.1.1 APK | มี APK, SHA256SUMS, apk-signature.txt อยู่จริง ไม่ต้องสร้างใหม่ |
| v0.1.2 | PR #1 รวมเข้า main `6f877da115af4cffaabaad34c58c331fb1c08f8a` แล้ว; PR และ exact-main CI ผ่าน; production signed build ผ่าน แต่ UI helper ล้มเหลวก่อน seed ใน release gate ยังไม่เผยแพร่ กำลังแก้ harness และต้องรัน exact-source CI/gate ใหม่ |
| Pull requests เมื่อรับช่วง | ไม่มี |
| Independent Tab Session ค่าเริ่มต้น | กำลังเตรียมงานย่อยใน checkout/branch แยก `feature/independent-sessions-v0.1.3`; ยังไม่รวม main หรือเผยแพร่; รุ่นเดิมยังเป็น Multi-Profile แบบเลือกใช้ |
| Web Edition / Cloudflare | ยังไม่ได้เริ่มพัฒนา/Deploy |

[v0.1.1 Release](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.1)

## ประวัติการแก้ CI และ CacheStorage ของ v0.1.2

รอบที่ล้มเหลว: [48975389358](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48975389358), source `7744c145aafc3a19c9b10705dba7b31fb188da5c`

- Build สำเร็จ; ชุด instrumentation หลัก 37 รายการ: ผ่าน 31, ข้าม 6, ไม่ผ่าน 0; Network 12 กรณีมีหลักฐานผ่านในรอบนั้น
- Seed ผ่าน 1 รายการ แต่ยังไม่ได้ตรวจ returned readback ก่อนปิด Activity
- **Preflight ของ APK เดิม versionCode 3** ล้มเหลว: Cookies, localStorage, IndexedDB มี marker ตรงกัน แต่ CacheStorage เป็น `null`
- ยังไม่ถึงการ Build/ติดตั้ง APK ใหม่หรือ source migration จึงไม่ใช่หลักฐานว่าการอัปเดต v0.1.2 ทำข้อมูลหาย
- Logcat: Activity STOPPED `12:46:42.517 UTC`, DESTROYED `12:46:42.565`, AndroidJUnitRunner จบและสั่งหยุดโปรเซส `12:46:42.622` — เพียง 57 ms หลัง destroy
- Chromium/WebView 124 ใช้ asynchronous CacheStorage/index writes; ไม่มี public WebView API ยืนยันว่าทุก native cache write flush ลงดิสก์แล้ว การรอ metadata หรือ CookieManager ไม่ยืนยัน CacheStorage
- งานแก้: assert seed readback ทั้ง 4 stores, เก็บข้อผิดพลาด Promise/เหตุการณ์ teardown, แยกข้อความ preflight/update, ให้ seed runner มีช่วงหลัง teardown ตามขอบเขต scheduler ของ provider แล้วบังคับตรวจซ้ำในโปรเซสใหม่ **ไม่ลบหรือข้าม assertion**
- `scripts/source-migration-device-test.sh` มี seed runner delay 30,000 ms อยู่ก่อนแล้ว แต่ ordinary upgrade path ไม่มี กำลังทำให้เงื่อนไขทั้งสองสอดคล้องและบันทึกข้อจำกัดให้ชัดเจน

## ประวัติ checkpoint ก่อนเผยแพร่ v0.1.2 — 12 ธันวาคม 2026

- Commit `8a02e55282aec6979e5be1395f7f2160ea750a58`: ส่ง seed readback, Promise/teardown evidence, non-mutating CacheStorage read และ seed runner grace เข้า Branch จริงแล้ว
- [CI 48978236350](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48978236350): ตรวจ artifact แล้ว Build ผ่าน, Unit tests 37 ผ่าน, lint 0 errors/48 warnings/1 hint; instrumentation 37 รายการ ผ่าน 31/ข้าม 6/ล้มเหลว 0; Network ทั้ง 12 ผ่าน ไม่มี Network skip
- รอบเดียวกันผ่าน seed → fresh-process preflight → same-source code 3→4 และ actual-source v0.1.1/code 2→3; Cookies/localStorage/IndexedDB/CacheStorage markers ตรงกัน รวมถึงข้อมูล 8 แท็บ/Profiles/settings; Android API35/WebView124.0.6367.219
- Local Gradle ผ่านครบ Debug APK, instrumentation APK, unit tests 37 และ lint (0 errors/37 warnings/1 hint); ไม่มี local device/KVM จึงใช้ผล GitHub emulator เป็น acceptance
- Commit `85593acc1bc5319f6a5fd423fba82d672e33247c`: Release workflow และ scripts บังคับ full CI ของ exact source SHA, package/version/signer/checksum และการอัปเดต signed production APK จาก v0.1.1 ผ่าน UI ก่อนเผยแพร่
- เพิ่มการตรวจ UI ไทย/อังกฤษจริงพร้อม screenshots, ทดสอบการ persist/restore ภาษา และตรวจว่าเปิด Network panel ไม่เปลี่ยน route/เริ่ม probe; คอมไพล์และ lint ผ่าน แต่ final-head CI พบ harness เลื่อนไม่ถึง diagnostics heading ต้องแก้และรันใหม่
- Cloudflare Dashboard มี authorized session อยู่แล้ว ยังไม่ได้สร้าง project/deployment; เก็บโปรเจกต์อื่นทั้งหมดไว้ตามเดิม
- v0.1.2 ยังไม่เผยแพร่ ไม่มีการประกาศ stable; debug migration ที่ผ่านไม่แทนการทดสอบ production signed APK

[PR #1](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/1) รวมเข้าสู่ main แล้วที่ `6f877da115af4cffaabaad34c58c331fb1c08f8a` หลังตรวจ artifact ของ [PR CI 48981228313](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48981228313) สำเร็จ:

- Unit 37/37; lint 0 errors/48 warnings/1 hint
- Instrumentation 38 รายการ: ผ่าน 32, ข้าม 6 ด้วยเหตุผลที่บันทึกไว้, ล้มเหลว/ไม่จบ 0; Network 12/12 ผ่าน
- ภาษาอังกฤษและไทยผ่าน persisted/restored locale, menu 5 labels และ Network 14 labels ต่อภาษา; ตรวจ screenshot จริงแล้ว; SYSTEM/IDLE, WebView/document เดิม และ original session คงอยู่
- Same-source code 3→4 และ published-source v0.1.1/code 2→3 ผ่านทั้ง 6 phases; all-four-store markers ตรงกันและ metadata 8 แท็บคงอยู่
- Checkout ของ PR คือ `571acded4d06995f379a67f904faa93aa644b3cb`, tree `3adfe434beb810785f6cfbd843e6486d8e5af046` ตรงกับ branch head `7189626a8288dd8ed76841da76b60641ccc1ef00` และ main ที่รวมแล้ว
- Device artifact `16619653610`, SHA256 `46f79cdb70d547bf0fe66576fa2aa85bfdc00bf52c4530941e058effcc3b71dd`; checksum ของไฟล์ดาวน์โหลดตรงกับ GitHub

เก็บรอบล้มเหลวเดิม [48979891971](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48979891971) / [48979956492](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48979956492) ไว้ในประวัติ ปัญหาเป็นการเลื่อนของ harness ที่อ้าง view เก่า/กลับทิศทางจาก boolean ที่ไม่ยืนยันขอบเขตหน้าจอ แก้ด้วย hierarchy และ bounds สด ตรวจการเคลื่อนจริงและการนิ่งของข้อความ คง assertions ทุกข้อ ไม่ได้นับรอบล้มเหลวเป็นผลผ่าน

ตรวจผ่านแล้ว [exact-main CI 48982640917](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48982640917), event `workflow_dispatch`, full suite (ไม่ใช่ migration-only) และเปิด official-page smoke หนึ่งครั้งแยกจากผลทดสอบควบคุม Auto-push run ถูกแทนผ่าน concurrency ของ main ตามเดิม ห้ามใช้ PR evidence แทน exact-source release gate

### Production release gate รอบแรกและงานแก้

[Signed release 48984193061](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48984193061), source `6f877da`, รับ exact-main evidence `48982640917` ผ่าน สร้าง signed APK, package/version/checksum/production signer และ absence of test trust ผ่าน แต่หยุดก่อน seed ที่การอ่าน accessibility ครั้งแรก (`app_process` exit 137, `Killed`) จึงไม่มี seed/preflight/install-r result และ **ไม่ได้เผยแพร่ v0.1.2**

- Failure capture ถัดมาอ่าน hierarchy และ screenshot ได้จริง จึงไม่ใช่หลักฐานว่า shell helper ใช้งานไม่ได้ทั้งหมด แต่รอบแรกไม่เก็บ Java stack/logcat จึงยังระบุ exception ต้นเหตุแน่ชัดไม่ได้
- AOSP `RuntimeInit.KillApplicationHandler` สามารถ kill process เมื่อมี uncaught Java exception ได้; exit 137 เพียงอย่างเดียวจึงไม่ยืนยัน OOM
- แก้ harness ให้จับ Throwable และรายงาน stderr/nonzero, รอเงื่อนไข active accessibility root ที่มองเห็นและมี bounds จริงในขอบเขต 5 วินาที, เก็บ first-failure logcat โดยคง nonce/selected fixture/complete four-store assertions ทั้งหมด
- ภาพ failure พบหน้า Security Check ของเว็บไซต์ทางการ แม้สั่งปิด Wi-Fi/data แล้ว จึงเพิ่ม normal airplane-mode settings และตรวจ `Active default network: none` ให้สำเร็จก่อนเปิด APK รุ่นเดิม ไม่มีการโต้ตอบกับ challenge
- Candidate ของรอบล้มเหลว SHA256 `0c1e9e9d5351965ec5c102a6af08605cdd4ce1cf2459f2a56efc8d4b015c43b2` เป็น artifact สำหรับตรวจสอบ ไม่ใช่ APK ที่ปล่อยแล้ว
- Java/D8 ของ helper ที่แก้คอมไพล์ผ่านในเครื่อง แต่ runtime และการอัปเดต signed APK ยังต้องผ่าน gate จริง

ขั้นตอนถัดไป: บันทึกเฉพาะ harness/เอกสารแก้ v0.1.2 → รัน full CI ของ main SHA ใหม่ → ตรวจ artifact → สั่ง Signed Android release อีกครั้ง → ผ่าน production signed install-r/checksum/signer จึงเผยแพร่ preview → กลับไปทดสอบ Independent Session รุ่นถัดไป

## งานย่อยคู่ขนานที่แยกจาก v0.1.2

`feature/independent-sessions-v0.1.3` เริ่มจาก main `6f877da`; ยังไม่รวม main/เผยแพร่ งานเตรียมใน checkout แยกไม่แก้ source ของ release ที่รอ CI:

- พัฒนา default new-tab profile, durable tab/profile mapping, retained closed profiles และ operation journal ของ scoped clear/delete แล้วใน Branch แยก; ยังรอ device acceptance
- UI เพิ่มชื่อแท็บ, เปิดโปรไฟล์คืน, สถานะการบันทึก/ล้าง/รอลบ, หน้าหยุดเมื่ออ่าน metadata ไม่ได้ และทางเลือกใช้ Default ร่วมกันอย่างชัดเจนเมื่อ provider ไม่รองรับแล้ว
- ปรับ tests เดิมให้แยก shared-Default control จาก independent profile จริง และเพิ่ม encrypted-wire journal/migration tests 6 รายการ; local compilation, JVM 37/37 และ lint 0 errors/35 warnings/1 hint ผ่าน ชุด Android tests คอมไพล์แล้วแต่ยังไม่ได้รันบนอุปกรณ์สำหรับ source ใหม่นี้
- Web Edition ยังไม่เริ่ม source/build/deploy; เตรียม toolchain และตรวจข้อจำกัดด้วย owned loopback fixture เท่านั้น: Chromium headless shell151.0.7922.34 กับ Playwright Firefox153.0 ผ่าน 34 assertions ต่อ engine ว่าสองแท็บใน context เดียวแชร์ Cookies/localStorage/IndexedDB/CacheStorage แต่แยก SessionStorage ผลนี้ไม่ใช่ isolation support ของผลิตภัณฑ์
- Chrome Cloud Browser เปิด Wolvesville ทางการหนึ่งครั้งและแสดงหน้าข้อตกลง/การยินยอมแล้ว ยังไม่ได้ยอมรับข้อตกลง, Login หรือเล่นเกม; ไม่ใช้ผลนี้ประกาศว่าเล่นได้ครบ

## เกณฑ์ก่อนเผยแพร่ v0.1.2

1. Debug build, unit tests, lint, instrumentation และ Network tests ผ่านพร้อมรายงานจริง
2. Seed → fresh-process preflight → higher-version install-r → all-four-store verification ผ่าน
3. Source v0.1.1/code 2 → v0.1.2/code 3 ผ่านโดยไม่ uninstall ระหว่าง seed กับ verify
4. Release APK ใช้ `dev.wut.browser`, versionCode 3, versionName 0.1.2; certificate ตรงกับรุ่นเดิม และมี SHA256
5. เพิ่ม gate ตรวจ CI evidence ของ source ที่เผยแพร่ ไม่ใช้ targeted migration-only run แทน full suite
6. ตรวจ signed production install-r จริงบน emulator ก่อน publish และบันทึกสิ่งที่ยังทดสอบไม่ได้
7. Release notes ต้องเป็นของ v0.1.2 และแยก game compatibility ที่ยังไม่ยืนยันออกจาก controlled fixture tests

Public release certificate SHA-256 (ไม่ใช่ secret): `ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71`

## Roadmap หลัง v0.1.2

- Android: แต่ละแท็บใหม่มี Profile อิสระเมื่อ MULTI_PROFILE รองรับ; บันทึก Tab/Profile ID; ปิดแท็บไม่เท่ากับลบข้อมูล; ตั้งชื่อ, เปิดคืน, ล้างและลบเฉพาะ Profile พร้อมป้องกัน Profile ที่กำลังใช้งาน
- ทดสอบ 2/4/8 Profiles, Cookies/localStorage/IndexedDB/CacheStorage/Service Worker, logout เฉพาะ Profile, split view, restart, migration และ RAM ที่ระบุขอบเขต
- รักษาการป้องกันแท็บเกม; ใช้เครื่องมือวัดจริง ไม่อ้าง main-process RAM เป็น RAM เกมทั้งหมด
- Web: TypeScript/Vite/PWA; launcher, favorites, known history, local settings, TH/EN, dark/light, responsive, offline shell และการอัปเดตที่ผู้ใช้กดเอง
- ตรวจ Wolvesville iframe/CSP/X-Frame-Options/authentication ตามจริง; ใช้ launcher เปิดเว็บทางการถ้า embedding ไม่รองรับ
- เว็บไซต์ทั่วไปไม่มี API แยก cookie store รายแท็บของเกมภายนอก; แสดงข้อจำกัดและทำ extension prototype แยกเฉพาะเมื่อมี API จริง
- Cloudflare: โปรเจกต์ Wut Browser แยกใหม่, static-only Free Plan, แยก Web CI/CD จาก Android; ห้ามทับโปรเจกต์อื่น

## ข้อจำกัดที่ต้องรักษาในรายงาน

ผลทดสอบเดิมไม่ใช่ผลทดสอบใหม่ การจำลอง viewport ไม่ใช่อุปกรณ์จริงหรือ Safari จริง Wolvesville บน Android เคยตรวจได้ถึง Loading sounds แต่ยังไม่ยืนยัน login/เล่นแมตช์/เสียง/ความต่อเนื่องครบถ้วน ไม่ใช้เกมสาธารณะทำ stress test

CacheStorage/ข้อมูลเว็บอยู่ภายใต้นโยบาย quota, eviction และ lifecycle ของ WebView/OS การผ่าน settled-state process/upgrade test ไม่รับประกันว่าการเขียนล่าสุดจะรอดจากการฆ่าโปรเซสทันที SessionStorage, JavaScript heap และ WebSocket เดิมไม่รับประกันการกู้คืน

## วิธีรับช่วงต่อ

อ่านไฟล์นี้กับ `docs/NETWORK_TEST_RESULTS.md`, `docs/TEST_RESULTS.md`, `docs/TEST_PLAN.md`, `docs/UPDATES.md` แล้วตรวจ remote branch/head และ Actions ใหม่ก่อนแก้ไข เก็บหลักฐาน failure ไว้ ใช้ fixture ในเครื่องสำหรับการทดสอบซ้ำ ห้ามบันทึก token, cookies, password หรือ signing material ในเอกสาร/artifact สาธารณะ


## Checkpoint งานโปรไฟล์แยก (Branch รุ่นถัดไป)

12 ธันวาคม 2026 เวลา 21:31 น. Asia/Bangkok — Branch `feature/independent-sessions-v0.1.3`, checkpoint โค้ดหลัก `a117d18946c00c63c2115fc40e9b73b44ee0132c`:

- เผยแพร่ source ของ default independent profile, durable operation journal, scoped clear/delete, retained profiles, UI และ legacy-test adaptations บน Branch จริงแล้ว ยังไม่รวม main หรือเผยแพร่รุ่นใหม่
- Build ของโค้ดและชุด instrumentation ใหม่ผ่านจริง (14:28:40–14:30:36 UTC): Debug APK, instrumentation APK, lint 0 errors/35 warnings/1 hint; ตรวจ packaging ปกติแล้วไม่มี fixture CA/config/private keys
- APK ที่ทดสอบ compile รอบนี้ยังใช้ 0.1.2/code 3 จึงเป็น development build เท่านั้น ไม่ใช่ APK ของ Release v0.1.2 และไม่ใช่ Release v0.1.3
- เพิ่มเว็บทดสอบ origin เดียวและ Service Worker จริงสำหรับ 2/4/8 profiles, synthetic login/logout, lifecycle, game protection, scoped clear และ loaded-profile deletion; instrumentation ใหม่คอมไพล์แล้ว แต่ยังไม่ได้รันบน Emulator
- เพิ่ม protocol แยก 8 profiles (7 เปิด + 1 ปิดเก็บไว้), code 4 seed → fresh-process preflight → code 5 install-r; ตรวจ 5 persistent stores, pending deletion แบบระบุ ID และคง native profile ที่ไม่อยู่ใน registry ไม่ใช้ broad cleanup
- ไม่มีการรับประกัน SessionStorage/document/WebSocket หลัง process restart และไม่มีผลผ่านด้านเกมจริงหรือ performance benefit ของรุ่นใหม่
- งานถัดไปหลัง v0.1.2 เผยแพร่: ตั้ง version 0.1.3/code 4, canonical provider ที่รองรับ scoped clear, API35 regression, full runtime/upgrade evidence, production signed update และ Release preview เมื่อ gate ผ่าน


## v0.1.2 เผยแพร่สำเร็จแล้ว — 12 ธันวาคม 2026

- [Release v0.1.2](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.2) เผยแพร่เวลา 21:43:37 น. Asia/Bangkok, public/non-draft/prerelease
- [Signed release run 48986475735](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48986475735) สำเร็จ; source/tag `a3e712cb0b453e82c5f61dc9fef2f998c54c7012`
- [Full exact-source CI 48985050071](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48985050071): Unit 37 ผ่าน; lint 0 errors/48 warnings/1 hint; instrumentation 38 = ผ่าน 32/ข้าม 6/ล้มเหลว 0/ไม่จบ 0; Network 12/12; locale en/th และ migration ทั้ง 6 phases ผ่าน
- Device artifact `16622290137` ขนาด 6,354,887 bytes; SHA256 `84fb62df17d6c144048227516cab13e488529d895352d13ec2f8ea865a2375a9` ตรงกับ API และตรวจด้วย verifier จาก source เดียวกันแล้ว
- [APK v0.1.2](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.1.2/wut-browser-0.1.2.apk) ขนาด 12,295,833 bytes; SHA256 `622d40651975e0f5c47f76d9e0f65f0fbf8d234166b10541db29984aaa7e1d91`
- Release มี APK, SHA256SUMS, apk-signature.txt, ci-evidence.json, controlled-device-evidence.zip, signed-upgrade.json/zip, production-network-security.json, version-and-signer-continuity.json, release-build-reports.zip และ Release Notes
- Gate ใช้ APK production ของ v0.1.1/code 2 seed → restart/preflight → `install -r` v0.1.2/code 3; ตรวจ Default fixture ที่เลือกและ Cookies/localStorage/IndexedDB/CacheStorage ผ่าน UI จริง ไม่ติดตั้ง instrumentation APK ใน production gate
- ตัวช่วย UI ที่แก้ root-readiness พร้อม fresh capture และการยืนยันไม่มี default network ก่อนเปิดแอปผ่าน gate จริงแล้ว รอบล้มเหลวเดิมยังเก็บไว้ ไม่ใช้ผลเก่าที่ล้มเหลวเป็นผลผ่าน
- **ห้ามเผยแพร่ v0.1.2 ซ้ำ** งานถัดไปเป็น Independent Sessions รุ่น 0.1.3/code 4 บน Branch แยก

## Checkpoint เตรียม CI ของ v0.1.3

- โค้ดโปรไฟล์/fixtures/compiled tests ชุดแรกอยู่บน remote ถึง `93dac4111fe30943285293db768a38c4442bee06` และตรวจ SHA ของไฟล์ที่ upload ตรงกับ local แล้ว
- เพิ่ม actual user-gesture popup test, UI โปรไฟล์ภาษาไทย/อังกฤษพร้อมยกเลิกคำสั่งล้าง/ลบ, canonical API37.0 และ focused API35 ที่แยก artifact
- Gate ใหม่ต้องเก็บหลักฐาน 2/4/8 profiles, five-store/worker isolation, synthetic logout, scoped clear, 8-profile fresh-process/install-r และ UI captures ก่อน reset disposable fixture package สำหรับ source migration
- ลำดับ canonical: full suite → profile code4→5 → published-source code3→4 → คืน input APK/testAPK/metadata code4 ที่ตรวจ hash → ordinary code4→5; ไม่ใช้ downgrade และไม่ล้างข้อมูลระหว่าง seed/preflight/update ของแต่ละ proof
- Version, source baseline และ checksum ของ release gate ปรับเป็น v0.1.3/code4 โดย pin v0.1.2 ที่เผยแพร่จริงด้านบนแล้ว ยังไม่รวม main/ยังไม่เผยแพร่ v0.1.3 และยังไม่อ้าง device-pass ของฟังก์ชันใหม่


### ผล Build ของ v0.1.3 ก่อนส่ง device CI

ตรวจ local combined gates หลังเพิ่ม popup/Profile UI และตั้งรุ่นจริง 0.1.3/code4: Debug APK และ instrumentation APK ผ่าน; Unit core34 + app3 ผ่าน (core outputs ใช้ cache ที่ input ไม่เปลี่ยน, app3 executed); lint 0 errors/35 warnings/1 hint; 64 Gradle input files ไม่เปลี่ยนระหว่าง Build; packaging ปกติไม่มี fixture CA/config/private keys

App SHA256 `abf5ce8ec85d41dcfbb196068caff463e1ec720a4c24ec94f0deea2bbf0d314d`, instrumentation SHA256 `60d6a1f0139e61ffbd984699680c1e1259215f8bc63e422a2c3c59c50978f51e`; aapt และ output metadata ยืนยัน 0.1.3/code4 จริง ชุดเต็มจาก source มี 55 methods และ API35 focused 30 methods ตัวเลขนี้เป็น inventory/compile ไม่ใช่ runtime-pass
