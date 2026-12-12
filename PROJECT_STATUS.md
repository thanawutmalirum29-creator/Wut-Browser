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
| v0.1.2 | รอบแก้ผ่าน debug process/upgrade/source migration แล้ว; รอ full CI ของ source สุดท้ายและ production signed upgrade; ยังไม่เผยแพร่ |
| Pull requests เมื่อรับช่วง | ไม่มี |
| Independent Tab Session ค่าเริ่มต้น | ยังไม่ได้ดำเนินงานรุ่นใหม่; รุ่นเดิมมี Multi-Profile แบบเลือกใช้ ต้องตรวจและต่อยอด |
| Web Edition / Cloudflare | ยังไม่ได้เริ่มพัฒนา/Deploy |

[v0.1.1 Release](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.1)

## CI และ CacheStorage ที่กำลังแก้

รอบที่ล้มเหลว: [48975389358](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48975389358), source `7744c145aafc3a19c9b10705dba7b31fb188da5c`

- Build สำเร็จ; ชุด instrumentation หลัก 37 รายการ: ผ่าน 31, ข้าม 6, ไม่ผ่าน 0; Network 12 กรณีมีหลักฐานผ่านในรอบนั้น
- Seed ผ่าน 1 รายการ แต่ยังไม่ได้ตรวจ returned readback ก่อนปิด Activity
- **Preflight ของ APK เดิม versionCode 3** ล้มเหลว: Cookies, localStorage, IndexedDB มี marker ตรงกัน แต่ CacheStorage เป็น `null`
- ยังไม่ถึงการ Build/ติดตั้ง APK ใหม่หรือ source migration จึงไม่ใช่หลักฐานว่าการอัปเดต v0.1.2 ทำข้อมูลหาย
- Logcat: Activity STOPPED `12:46:42.517 UTC`, DESTROYED `12:46:42.565`, AndroidJUnitRunner จบและสั่งหยุดโปรเซส `12:46:42.622` — เพียง 57 ms หลัง destroy
- Chromium/WebView 124 ใช้ asynchronous CacheStorage/index writes; ไม่มี public WebView API ยืนยันว่าทุก native cache write flush ลงดิสก์แล้ว การรอ metadata หรือ CookieManager ไม่ยืนยัน CacheStorage
- งานแก้: assert seed readback ทั้ง 4 stores, เก็บข้อผิดพลาด Promise/เหตุการณ์ teardown, แยกข้อความ preflight/update, ให้ seed runner มีช่วงหลัง teardown ตามขอบเขต scheduler ของ provider แล้วบังคับตรวจซ้ำในโปรเซสใหม่ **ไม่ลบหรือข้าม assertion**
- `scripts/source-migration-device-test.sh` มี seed runner delay 30,000 ms อยู่ก่อนแล้ว แต่ ordinary upgrade path ไม่มี กำลังทำให้เงื่อนไขทั้งสองสอดคล้องและบันทึกข้อจำกัดให้ชัดเจน

## ความคืบหน้ารอบแก้ไข 12 ธันวาคม 2026

- Commit `8a02e55282aec6979e5be1395f7f2160ea750a58`: ส่ง seed readback, Promise/teardown evidence, non-mutating CacheStorage read และ seed runner grace เข้า Branch จริงแล้ว
- [CI 48978236350](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48978236350): ตรวจ artifact แล้ว Build ผ่าน, Unit tests 37 ผ่าน, lint 0 errors/48 warnings/1 hint; instrumentation 37 รายการ ผ่าน 31/ข้าม 6/ล้มเหลว 0; Network ทั้ง 12 ผ่าน ไม่มี Network skip
- รอบเดียวกันผ่าน seed → fresh-process preflight → same-source code 3→4 และ actual-source v0.1.1/code 2→3; Cookies/localStorage/IndexedDB/CacheStorage markers ตรงกัน รวมถึงข้อมูล 8 แท็บ/Profiles/settings; Android API35/WebView124.0.6367.219
- Local Gradle ผ่านครบ Debug APK, instrumentation APK, unit tests 37 และ lint (0 errors/37 warnings/1 hint); ไม่มี local device/KVM จึงใช้ผล GitHub emulator เป็น acceptance
- Commit `85593acc1bc5319f6a5fd423fba82d672e33247c`: Release workflow และ scripts บังคับ full CI ของ exact source SHA, package/version/signer/checksum และการอัปเดต signed production APK จาก v0.1.1 ผ่าน UI ก่อนเผยแพร่
- เพิ่มการตรวจ UI ไทย/อังกฤษจริงพร้อม screenshots, ทดสอบการ persist/restore ภาษา และตรวจว่าเปิด Network panel ไม่เปลี่ยน route/เริ่ม probe; คอมไพล์และ lint ผ่าน แต่ final-head CI พบ harness เลื่อนไม่ถึง diagnostics heading ต้องแก้และรันใหม่
- Cloudflare Dashboard มี authorized session อยู่แล้ว ยังไม่ได้สร้าง project/deployment; เก็บโปรเจกต์อื่นทั้งหมดไว้ตามเดิม
- v0.1.2 ยังไม่เผยแพร่ ไม่มีการประกาศ stable; debug migration ที่ผ่านไม่แทนการทดสอบ production signed APK

เปิด [PR #1](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/1) แล้ว Source `b00b7511fc3d17978045762b6473f888a6bad4f0` ใน [push CI 48979891971](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48979891971) และ [PR CI 48979956492](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48979956492) ผ่าน unit/network แต่ไม่ผ่าน LocalizationDeviceTest ตอนเลื่อนลงหลังเปิด manual-proxy draft; รอบหนึ่งภาษาอังกฤษผ่านครบ อีกครั้งติดภาษาอังกฤษ จึงกำลังแก้การสังเกต/นำทาง scroll ของ harness โดยคงทุก assertion ไม่มีการ merge/publish หลังรอบล้มเหลว

ขั้นตอนถัดไป: แก้ harness ตามภาพ/hierarchy จริง, ส่ง full CI ของ source สุดท้าย, รวมผ่าน PR แล้วใช้ผลของ exact release commit ใน Signed Android release workflow ซึ่งเก็บหลักฐาน controlled device และรายงาน build ไว้ใน Release ระยะยาว หาก gate ไม่ผ่านต้องแก้ก่อน publish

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
