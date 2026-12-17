# รับช่วง Wut Browser 0.4.7

[PR #52](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/52) บน `codex/047-android-cloud` แก้จอดำเมื่อเครื่องรับเปิดเว็บเดิมเพิ่มอีกแท็บในโฮสต์ Android ที่เคยแสดง “โหมดจอเดียว”

## พฤติกรรมที่ต้องรักษา

- สร้างหน้าจอตามที่ขอได้ตลอดการเปิดโฮสต์ ไม่มีโควตาต่อรอบหรือเพดานจำนวนจอในแอป WUT2 ส่งจำนวนที่ใช้อยู่พร้อม `unbounded=true` และ `capacity=null` อุปกรณ์และระบบปฏิบัติการเป็นตัวกำหนดจำนวนที่ทำงานได้จริง
- แต่ละแท็บมีรหัส สิทธิ์ควบคุม ลำดับคำสั่ง ประวัติ และภาพของตัวเอง การขอภาพซ้อนจะรอภาพถัดไป การเปิดซ้ำด้วยรหัสเดิมใช้แท็บเดิม
- FULL แยกโปรไฟล์และรองรับการกู้คืน GUEST ใช้โปรไฟล์แยกในพื้นที่ชั่วคราวบน WebView ที่ยังไม่มี API ลบข้อมูลเว็บแบบใหม่ COMPAT สำหรับ WebView ที่แยกโปรไฟล์ไม่ได้จะผูกพื้นที่ชั่วคราวกับเครื่องรับที่ยืนยันตัวตนและเปิดเว็บเครื่องแรกตลอดรอบนั้น แท็บของเครื่องนี้ใช้คุกกี้และข้อมูลเว็บไซต์ร่วมกัน ไม่มีเครื่องอื่นหรือเกตเวย์สาธารณะเข้าใช้พื้นที่นี้ได้ TEXT เปิดหลายหน้าแบบข้อความได้
- เมื่อเลือกแท็บ แบ่งจอ เปิดชุดจอ หรือเปิดป๊อปอัปด้วยการแตะจริง ให้เปิดทันทีหลังบันทึกข้อมูลแท็บโดยไม่ถามยืนยันความเสี่ยง ยังตรวจเจ้าของโปรไฟล์และสิทธิ์แอปเหมือนเดิม

- เจ้าของเครื่อง Android 14 ขึ้นไปเลือกอุปกรณ์และแอปที่อนุญาต รวมถึงสิทธิ์ดูอย่างเดียวหรือสั่งงาน การจับคู่ QR อย่างเดียวไม่ให้สิทธิ์แอป การแตะใช้ภาพของหน้าต่างที่เลือก การหยุดแชร์ต้องปิดการเข้าถึง
- การเปลี่ยน [Worker](../cloud/scan/README.md) ในสาขานี้อนุญาตให้เว็บหลักเรียกเส้นทาง WUT2 ที่กำหนด ยังไม่ได้ deploy สิทธิ์จับคู่ในเว็บหลักและหน้าสแกนแยกกัน

## วิธีตรวจในเครื่อง

ใช้ JDK 21, Android SDK ตามที่โครงการกำหนด และ Node.js จากนั้นรัน `npm ci` ใน web, cloud, cloud/public, cloud/scan และ desktop เตรียม Chromium และ WebKit ตามเวอร์ชัน Playwright ใน lockfile ใช้ ZIP เว็บ 0.4.6 ที่ตรงกับ [production-web.json](../web/production-web.json) เป็นฐาน

```sh
export WUT_WEB_CHANNEL=stable
export WUT_STABLE_ARCHIVE=/absolute/path/to/wut-web-0.4.6-static.zip
(cd web && npm run build:source)
bash gradlew :app:testDebugUnitTest :core:test :app:sharedAppsBrowserTest
node --test cloud/scan/local.test.mjs
node --test --test-concurrency=2 cloud/test/{peer-error,peer-session-recovery,player-resume,android-peer-local,receiver-lifecycle,receiver-connection-status,pairing-ui}.test.mjs
(cd web && node tests/installed-web-update.mjs chromium,webkit && node tests/update-center.mjs chromium,webkit && node tests/pages-scanner.mjs chromium,webkit)
python3 -m unittest discover -s scripts -p 'test_*.py'
```

ชุด sharedAppsBrowserTest ใช้รหัสเชิญที่สร้างใหม่ใน JVM, PeerWire, PeerGrants, AppShare และ Miniflare กับหน้าต่างจำลอง อ่านภาพจากกล้องจำลองใน Chromium และไฟล์ PNG ใน WebKit ไม่ต้องใช้รหัสของผู้ใช้ ภาพหรือคำสั่งในชุดนี้ไม่ผ่าน Relay จริง

ชุดทดสอบ Android ใช้เครื่องจำลองเปล่าเท่านั้น สร้างด้วย `bash gradlew -PwutNetworkFixtures=true :app:assembleDebug :app:assembleDebugAndroidTest` แล้วติดตั้ง APK ทดสอบทั้งคู่ รันคำสั่งต่อไปนี้เพื่อตรวจภาพ การแตะ การโหลดใหม่ และข้อมูลเว็บไซต์ของสองแท็บบนโดเมนทดสอบเดียวกัน ไฟล์หน้าเว็บจำลองและ CA ใช้เฉพาะ debug ที่เปิดตัวเลือกนี้

```sh
adb shell am instrument -w -e class 'dev.wut.browser.AndroidHostDeviceTest#guestTabsKeepSeparateStorageImagesAndTapsAfterReopening' dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner
```

## ผลตรวจในเครื่อง 17 ธ.ค. 2026

- Android คอมไพล์ Debug และ Release สร้าง APK ทดสอบได้ ชุด app ผ่าน 107 ข้อ ส่วน core ผ่าน 80 ข้อ ไม่มีข้อข้าม ใช้รูปทรงจำลอง 6 สถานะที่ 4 ขนาด ถ้ามี WUT_ROOM_FIXTURES จะตรวจภาพส่วนตัวเพิ่มด้วย Android Lint Debug และ Release ไม่มีข้อผิดพลาด
- ชุดจำลอง HostSessions เปิด 65 จอในทุกโหมด ปิด 32 และเปิดใหม่ 32 ในรอบเดียวกัน ตัวเลขนี้ทดสอบการจัดการเซสชันเท่านั้น ไม่ได้วัดจำนวน WebView ที่เปิดได้จริง การทดสอบ PeerWire เปิดแท็บที่สามระหว่างรอแท็บที่สองและทดสอบการส่งคำสั่งซ้ำ
- การเชื่อมต่อผ่าน 39 ข้อ Worker จำลองผ่าน 4 ข้อ Chromium และ WebKit ผ่านการสแกน QR การแชร์แอปจำลอง การอัปเดตและการเปิดหน้าสแกน เครื่องมือเผยแพร่ Python ผ่าน 103 ข้อ
- เครื่องจำลอง API 35 แบบจำลอง CPU ด้วยซอฟต์แวร์ในรอบก่อนหน้าเกิด WebView 124 SIGTRAP ก่อนยืนยันภาพแรก ต้องแยกผลจากการทดสอบบนเครื่องจริงและจาก GitHub Actions

## ปิดแท็บและใช้เลขว่าง

- เจ้าของให้ตรวจเฉพาะงานที่แก้ก่อนลงนาม เก็บบัญชีของแท็บที่ยังใช้งานรวมถึงการจับคู่เดิม ปิดแท็บหลักที่มีโปรไฟล์เฉพาะให้ลบเฉพาะรหัสนั้น การสร้างใหม่ใช้เลขว่างต่ำสุดกับรหัสใหม่ ชื่อโปรไฟล์และหมายเลขที่มีอยู่ต้องไม่เปลี่ยน
- ปิดหน้าต่างยืนยันตัวตนไม่ลบโปรไฟล์แม่ การปิดแอปหรือพักการเชื่อมต่อไม่ใช่คำสั่งปิดแท็บ ไฟล์ที่ WebView ยังใช้อยู่จะรอลบเมื่อเริ่มโปรเซสใหม่
- ตรวจส่วนที่เปลี่ยนในเครื่องผ่าน 47 ข้อใน SessionNumbers, ProfileRetirements, GeckoSessionManager, HostSessions และ PeerRecovery รวมทั้งการเก็บและเลิกใช้พาร์ทิชัน Desktop 2 ข้อ Chromium ผ่านการปิดแท็บ สร้างรหัสใหม่ และคงเลขแท็บที่เหลือหลังโหลดซ้ำ
- ทดสอบ Android แยกด้วย [Emulator API 37](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49984897315) ใช้หน้าเว็บทดสอบ ไม่มีผลรับรองการเล่น Wolvesville บนโทรศัพท์จริง

## งานต่อจาก PR #52

ผู้ใช้ยืนยันให้เผยแพร่ Stable แล้ว และกำหนดว่าไม่จำกัดจำนวนจอและไม่ต้องมีแจ้งเตือนความเสี่ยง ตรวจผลของหัวสาขาล่าสุดก่อนรวม โค้ดรอบ ac59e60 พบ Android lint เรื่องชื่อแบรนด์และ GitHub จัด runner คนละ ImageVersion ใน cloud-play-3 และ cloud-smoke-6 รอบถัดมาแก้ชื่อแบรนด์และเพิ่มข้อมูลทดสอบแบบออฟไลน์แล้ว ถ้า ImageVersion ไม่ตรง ให้ตรวจสาเหตุแล้วรันเฉพาะงานที่ล้มเหลวใน run เดิม

เมื่อผลตรวจผ่านและไม่มีงานปล่อยรุ่นซ้อน ใช้หัวข้อ squash บน main ว่า `[publish-stable-v0.4.7] Open Android Cloud screens without a tab quota` ตรวจลายเซ็น เลขรุ่น แพตช์และเว็บหลักหลังเผยแพร่ บันทึกการทดสอบเต็มชุดและติดตั้งทับด้วย APK ที่ลงนามเป็น not_run ตามขอบเขตที่เจ้าของกำหนด

## การเผยแพร่

[งานเดิม](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49967476295) ล้มเหลวก่อนลงนามเพราะ ImageVersion ของงานที่รันซ้ำต่างจากต้นทาง การอนุมัติประกอบแพ็กเกจแบบยกเว้นรอบเดิมใช้กับ parent `eb0fb69` เท่านั้น รอบใหม่ใช้ [ขั้นตอน Stable](RELEASE_PIPELINE.md) สำหรับ parent `f834618` และหัวข้อข้างต้นเท่านั้น ตรวจไฟล์ทุกแพลตฟอร์มและเว็บหลักจากรุ่นเดียวกันก่อนสรุปสถานะ
