# Wut Browser 0.4.3 · PR #45

[วิธีใช้](RELEASE_NOTES.md) · [PR #45](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/45) · [ร่างก่อนเปลี่ยนเป็นเมนูเดียว](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/bb9464d31be66b9ce1ba6f3e9faa786bf44376b4/docs/HANDOFF_043.md)

## โค้ดบน Android

- `RoomToolbar.kt` รวมคำสั่งเป็นรายการเดียวในลูกบอลที่จำตำแหน่งแยกจากตัวสลับแท็บ โหมดปกติและโหมดเกมใช้เมนูเดียวกัน แถบที่อยู่เก็บย้อนกลับ ถัดไป โฮสต์ย่อ และโหลดใหม่
- `BrowserScreen.kt` ปิดแผงเมื่อเลือกคำสั่ง แสดงชื่อคำสั่งและจำนวนจอที่ส่งการแตะได้ แยกการขยายเพื่อตรวจ Cloudflare ออกจากการส่งคำสั่งเกม ผู้ใช้แตะยืนยันเองเท่านั้น
- `RoomActions.kt` ผูกคำสั่งกับจอและหน้าเว็บเมื่อแตะ ตรวจปุ่มซ้ำก่อนส่ง ข้ามจออื่นที่ไม่มีปุ่มตรงกัน การรับคำเชิญหนึ่งครั้งสามารถเปิดซองเพื่อตอบรับได้ ไม่มีการกดต่อจากหน้าผลเกมไปยังหน้าเล่นอีกครั้งเอง
- การเปลี่ยนผังชั่วคราวใช้จอเดิมและคืนโฟกัสเมื่อกดปิด ไม่มีการเปลี่ยนรหัสแอป ที่เก็บโปรไฟล์ หรือรูปแบบข้อมูลเซสชัน

## วิธีตรวจเฉพาะงานนี้ในเครื่อง

ใช้ JDK 21, Android SDK 36, Chromium และ `npm --prefix cloud ci --ignore-scripts` ตั้ง `WUT_CHROMIUM` หาก Chromium อยู่คนละตำแหน่งกับ /usr/bin/chromium

```sh
node scripts/room-controls.test.mjs
bash gradlew :core:test --tests dev.wut.browser.core.RoomControlsTest
bash gradlew -I scripts/room-ui.init.gradle :app:testReleaseUnitTest --tests dev.wut.browser.ui.RoomMenuLocalTest
bash gradlew :app:assembleRelease -x :app:lintVitalRelease
```

ตรวจโค้ดแอปที่ `7467627` ด้วย Chromium จำลองหน้าเว็บและ Cloud ตรวจ RoomControlsTest ผ่าน 4 กรณี ข้ามกรณีภาพส่วนตัวเนื่องจากเครื่องนี้ไม่มีชุด WUT_ROOM_FIXTURES ทั้งหกภาพ ห้ามแนบภาพเกมต้นฉบับใน Git การทดสอบ Compose ผ่าน 3 กรณีบน Robolectric API 35 ครอบคลุมการลาก การใช้คำสั่งทั้งสี่ การเลื่อนเมนูหน้าต่างเล็ก และแถบเลื่อนจอยืนยัน บิลด์ APK ในเครื่องผ่านโดยยังไม่ลงนาม ไม่มีการทดสอบเกมจริง โทรศัพท์จริง หรือการติดตั้งทับด้วย APK ที่ลงนาม

## การเผยแพร่

ใช้ [ขั้นตอน Stable 0.4.3](RELEASE_PIPELINE.md) สำหรับ PR นี้ครั้งเดียว ข้ามชุดทดสอบ GitHub ทั้งหมด ตรวจแฮช APK และลายเซ็นของ 0.4.2 (18) กับ 0.4.3 (19) และแพตช์ก่อนเผยแพร่ ตรวจสถานะรุ่นจริงที่ [Latest](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest) และ [Signed Wut Browser release](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/workflows/release.yml) อย่าเปลี่ยน main ระหว่างจัดแพ็กเกจและเผยแพร่
