# การเผยแพร่ Wut Browser และการรันต่อเมื่อบางขั้นตอนไม่ผ่าน

## Stable 0.7.0

รุ่น 0.7.0 (Android code 46) ใช้ baseline v0.6.9/code45 ที่เผยแพร่จริง. เจ้าของอนุมัติ 2 ม.ค. 02:29 ICT ให้ข้ามการทดสอบที่เหลือทั้งหมดและออกแอปทันที แทนคำสั่งก่อนหน้าที่ให้ตรวจครบ. ใช้ packaging-only เฉพาะ main parent afcc8207349ec879164054e5b60f4bda883c68d3 และ commit subject `[publish-stable-v0.7.0] Package owner-approved WutBrowser release`; รุ่นถัดไปไม่มีข้อยกเว้น. สร้าง Android/Windows/Linux/Web/Cloud จาก main จริง ตรวจ metadata, SHA, ลายเซ็นเดิม, delta และไฟล์เผยแพร่/Pages ครบ. ไม่อ้างว่า CI หรือ signed install-over ผ่าน; ระบุ not_run.

## ทุกแพลตฟอร์มต้องเผยแพร่ในรอบ Stable เดียวกัน

Android, Windows, Linux, Web/PWA และ Cloud Host ต้องใช้เลขรุ่นเดียวกันทุกครั้ง ขั้นตรวจแพ็กเกจจะปฏิเสธ Web ZIP ที่เลขรุ่น ช่องเผยแพร่ หรือไฟล์กำกับไม่ตรง หลังยืนยันไฟล์สาธารณะและ GitHub Latest แล้ว ขั้น `post` จะอัปเดต `web/production-web.json` จากแฮชของ Web ZIP รุ่นเดียวกันผ่าน GitHub และรอ Cloudflare Pages ที่ [เว็บหลัก](https://wut-browser-web.pages.dev/) โดยไม่มีข้อยกเว้นรายรุ่น

ตรวจแฮชของหน้าแรก รายการไฟล์ Service Worker การตั้งค่าเครือข่าย ตัวรับและไฟล์อัปเดตที่ลงลายเซ็น เก็บผลใน `web-live.json` หากเว็บยังเป็นรุ่นเก่า ให้ตรวจสถานะ Pages แล้วรันเฉพาะงานที่ล้มเหลวซ้ำ ใช้ไฟล์เดิมและไม่เลื่อน main ระหว่างรอ การเปิดใช้รุ่นใหม่บนแท็บที่ใช้อยู่ยังต้องให้เจ้าของเครื่องเลือกเอง

[หน้าสแกน QR](https://wut-scan-qr.thanawutmalirum29.workers.dev/) ดึงไฟล์จากเว็บหลักโดยอัตโนมัติและใช้โดเมนเดิมเพื่อรักษาสิทธิ์ที่เคยจับคู่ไว้ ออกรุ่น Stable จาก `main` ตามปกติได้เลย เมื่อเผยแพร่สำเร็จ [Verify Wut QR service](../.github/workflows/scan-service.yml) จะตรวจไฟล์ทั้งสองเว็บกับรุ่นที่ลงนามและตรวจการอนุญาตจากเว็บหลัก ต้องเผยแพร่ Worker เพิ่มเฉพาะเมื่อแก้โค้ดบริการตาม [คู่มือ Relay](../cloud/scan/README.md)

## กฎเลขรุ่น Stable

ใช้เลขที่เผยแพร่ล่าสุดเป็นฐานเดียวกันทุกแพลตฟอร์ม เพิ่มหลักขวาสุดครั้งละหนึ่ง หลักกลางและหลักขวาสุดใช้ได้เฉพาะ 0 ถึง 9 เมื่อเกิน 9 ให้กลับเป็น 0 และทดไปทางซ้ายหนึ่ง ทำซ้ำจนไม่มีตัวทด เช่น 0.0.9 → 0.1.0, 0.4.9 → 0.5.0 และ 0.9.9 → 1.0.0 ส่วน Android versionCode เพิ่มทีละหนึ่งเสมอ

ไฟล์ `scripts/android_versions.py` ตรวจรุ่นใหม่กับฐานก่อนประกอบแพ็กเกจ ทดสอบกฎด้วย `python3 scripts/test_android_versions.py` และปรับเลขรุ่นในแอป ไฟล์แพ็กเกจและขั้นเผยแพร่ให้ตรงกัน

## 0.6.9 · แก้การแชร์ทั้งโทรศัพท์

เจ้าของเลือก “ลงลายเซ็น 0.6.9 เลย” วันที่ 29 ธ.ค. 18:16 น. เฉพาะ Stable 0.6.9 (45) จาก main ต่อจาก `177dcbf7b2f60003cd0d8b11328c39c971c6f3d5` ด้วยหัวข้อ `[publish-stable-v0.6.9] Package receiver reconnect fixes for all Stable platforms`. ใช้ฐาน signed 0.6.8 (44) คงตรวจ APK/ลายเซ็นเดิมทุก ABI/SHA-256/แพตช์/ไฟล์ทั้งห้าแพลตฟอร์มและเว็บหลัก. PR #65 head e4c8c67f: Chromium JPEG/H.264 reconnect fixtures, Web CI/runtime, projection, Android build/unit/lint, API 35 regression และ desktop/cloud ผ่าน; canonical device ผ่าน 70 ข้าม 8 ตก 1 ที่ปุ่มเริ่มเกมสองจอเดิม. ไม่รันชุดใหญ่ซ้ำ, timed Cloud หรือ signed install-over บนคอมมิตแพ็กเกจ. ไม่ยืนยัน Redfinger/iPad จริง. การสร้างครั้งแรกจบขั้นลงลายเซ็นแต่ assemble ล้มเหลวเพราะตัวแปร PACKAGE_068 ใน release_pipeline.py และ release_notes.py ไม่ตรงเวอร์ชัน แก้เฉพาะตัวแปรและ parent สำหรับการสร้างทดแทนครั้งนี้ก่อนมี tag/เผยแพร่ ข้อยกเว้นนี้ใช้เฉพาะรุ่นเดียว ไม่ครอบคลุมรุ่นถัดไป.

## 0.6.8 · แชร์ทั้งโทรศัพท์และแยกขอบเขตชัดเจน

เจ้าของขอเข้าสู่ขั้นตอนลงลายเซ็นทันที 28 ธ.ค. 20:50 น. เฉพาะ Stable 0.6.8 (44) จาก main ต่อจาก `37d9d65d2722ecf1df9f8e04b7f9cd397863bdee` ด้วยหัวข้อ `[publish-stable-v0.6.8] Package full display sharing for all Stable platforms`. ใช้ฐาน signed 0.6.7 (43) คงตรวจ APK/ลายเซ็น/แฮช/แพตช์/เว็บหลักครบถ้วน. PR #64 head 0d48b60f: Web CI, projection, Android build/unit/lint, API 35 regression ผ่าน; canonical device ผ่าน 70 ข้าม 8 ตก 1 ที่ปุ่มเริ่มเกมสองจอเดิม. ไม่รันชุดใหญ่ซ้ำบนคอมมิตแพ็กเกจ, timed Cloud และ signed install-over; ยังไม่ยืนยัน Redfinger จริง.

## 0.6.7 · แก้การเริ่มวิดีโอ

เจ้าของอนุมัติ 28 ธ.ค. ให้ข้ามเทสต์ปุ่มเริ่มเกมสองจอที่ตกซ้ำ 1 รายการ (ผ่าน 70 ข้าม 8 ตก 1) แล้วสร้าง/ลงลายเซ็น Stable 0.6.7 (43) ทันที ผล Web/Cloud/Desktop และ Android build/unit/lint/งานอื่นผ่านใน PR #63; ไม่ได้ยืนยันการทดสอบซ้ำบนคอมมิตแพ็กเกจ, timed Cloud หรือ signed upgrade. คงตรวจลายเซ็น, SHA-256, แพตช์จาก 0.6.6, แพ็กเกจและเว็บหลักครบถ้วน. ยังไม่ยืนยันบน Redfinger จริง.

จำกัดข้อยกเว้นเดิมให้คอมมิต main ต่อจาก `607be4a11d7f9854f90c4d05a12b580ecb5bb8e7` ด้วยหัวข้อ `[publish-stable-v0.6.7] Package video startup recovery for all Stable platforms` เท่านั้น.

## 0.6.6 · วิดีโอต่อเนื่อง Redfinger และ WutFlow

เจ้าของขอข้ามการทดสอบจำลองที่เหลือและสร้างแพ็กเกจลงลายเซ็นทันทีเฉพาะ Stable 0.6.6 (42) จาก main ต่อจาก `73c8a6827fe57ef132b5d193543088da8eeceff2` ด้วยหัวข้อ `[publish-stable-v0.6.6] Package continuous video for all Stable platforms`. ใช้ฐาน signed Stable 0.6.5 (41). ผล Android build/unit/lint, Web CI/runtime และ Desktop จาก PR ก่อนข้ามแยกจากหลักฐานแพ็กเกจ; บันทึก tests, signedUpgrade และ cloudEndurance เป็น not_run สำหรับคอมมิตแพ็กเกจ. คงตรวจ APK/ลายเซ็นเดิม/SHA-256/แพตช์/เว็บหลักครบถ้วน. ยังไม่ได้ยืนยัน FPS บน Redfinger จริง.

## 0.6.5 · FPS และปุ่มลอยจอโฟกัส

เจ้าของอนุมัติข้ามชุดทดสอบเพิ่มเติมและให้สร้างและลงลายเซ็นทันทีเฉพาะรุ่น 0.6.5 (41) จาก main ต่อจาก `f832bf4cc864d6c70b2d243cf8cd13d08c5c22c4` ด้วยหัวข้อ `[publish-stable-v0.6.5] Package focused FPS controls for all Stable platforms` ใช้ฐาน signed Stable 0.6.4 (40) บันทึก tests, signedUpgrade และ cloudEndurance เป็น not_run. คงการตรวจ APK, SHA-256, ลายเซ็น, แพตช์, ไฟล์ทุกแพลตฟอร์มและเว็บหลักอย่างเดิม ผลทดสอบระหว่างพัฒนาแยกจากหลักฐานแพ็กเกจ เฟรมจริงบน Redfinger ยังไม่ยืนยัน

## 0.6.4 · หน้าต่างลอย WutFlow คู่กับ Hay Day

เจ้าของอนุมัติเฉพาะรุ่นนี้ให้ข้ามการทดสอบและสร้างแพ็กเกจทันทีจาก main ต่อจาก `3483eba62f3127d501effdbf1466b10172f4a81e` ด้วยหัวข้อ `[publish-stable-v0.6.4] Package WutFlow overlay support for all Stable platforms` ใช้ code 40 และฐาน 0.6.3 (39) ทุกแพลตฟอร์ม บันทึก tests, signedUpgrade และ cloudEndurance เป็น not_run; คงการตรวจ SHA-256, ลายเซ็นเดิม, ข้อมูลแพตช์, แพ็กเกจสาธารณะ และเว็บหลักตามเดิม ยังไม่ยืนยัน W บน Redfinger จริง

## 0.6.3 · คงผังหลายจอและแสดงเหตุการณ์เครือข่ายรายจอ

เจ้าของขอแพ็กและลงนามโดยข้ามการทดสอบทั้งหมด รวมการติดตั้งทับและ Cloud Play เฉพาะ Stable 0.6.3 (39) ที่มาจาก main ต่อจาก `c095e5485dce03a3480453316ef0e00b8ddf1475` และตรงชื่อคอมมิตใน `scripts/package_only.py` ใช้รูปแบบเดียวกับรุ่น 0.6.2 และบันทึก `tests`, `signedUpgrade`, `cloudEndurance` เป็น `not_run` ผลก่อนคำขอนี้เก็บไว้ในงานเดิม

ใช้ฐาน 0.6.2 (38) ตรวจ APK รวมและ ZIP ของทั้งสี่สถาปัตยกรรมกับ SHA-256 ที่เผยแพร่ไว้ สร้างแพ็กเกจทุกแพลตฟอร์มจากคอมมิตเดียว ตรวจลายเซ็นเดิม ยืนยัน GitHub Latest และตรวจเว็บจริงจาก ZIP ที่เผยแพร่

## 0.6.2 · หน้าตาเกมมิง การควบคุมหลายจอ และ Strict Profile Isolation

ก่อนออก 0.6.2 งานตรวจรายการไฟล์รอบที่สองหยุดที่รหัส 37 ของรุ่นเก่า แก้ให้ตรวจ 38 ตาม APK และตัวลงนามแล้ว รวมงานแยกโปรไฟล์ในรอบเดียวตามคำขอ สร้างทุกแพ็กเกจใหม่จากซอร์สเดียว ไม่ใช้ไฟล์จากรอบที่หยุด และไม่อ้างผลทดสอบก่อนรวมว่าเป็นผลของรุ่นเผยแพร่

รอบแรกหยุดก่อนเผยแพร่เพราะตัวตรวจข้อมูลแพตช์ยังระบุรหัส 37 จึงแก้เงื่อนไขให้ตรงกับ APK รุ่น 38 แล้วสร้างและลงนามแพ็กเกจใหม่จากต้นทางเดียวกันทั้งหมด

เจ้าของอนุมัติเผยแพร่ Stable 0.6.2 (38) ทุกแพลตฟอร์มโดยข้ามการทดสอบจาก main ต่อจาก `57182a995fba192e2b70d7d9d34785bf53559f42` ด้วยหัวข้อ `[publish-stable-v0.6.2] Redesign the gaming browser and multi-screen controls` ตาม scripts/package_only.py

บันทึก tests, signedUpgrade และ cloudEndurance เป็น `not_run` ตรวจไฟล์ลงนามและแฮช APK ทุกสถาปัตยกรรมของฐาน 0.6.1 (37) แพตช์ ไฟล์สาธารณะ GitHub Latest เว็บหลักและหน้าสแกน QR เช่นเดิม

## 0.6.1 · เมนูและการคืนแท็บ

เจ้าของอนุมัติให้ข้ามชุดทดสอบและเผยแพร่ทุกแพลตฟอร์มเฉพาะ Stable 0.6.1 (37) จาก main ต่อจาก `69d3b24e96f0b7cff783f8bdd9375c34d88a89b4` ด้วยหัวข้อ `[publish-stable-v0.6.1] Restore paired tabs and settings and simplify browser controls` ตาม scripts/package_only.py

บันทึก tests, signedUpgrade และ cloudEndurance เป็น `not_run` คงการตรวจลายเซ็น แฮช APK และ ZIP ย่อยจาก 0.6.0 (36) แพตช์ ไฟล์สาธารณะ GitHub Latest เว็บหลักและหน้าสแกน QR

## 0.6.0 · ปุ่มเพิ่มจอเกม

เจ้าของให้ทดสอบเฉพาะสิ่งที่แก้แล้วสร้างแพ็กเกจทันที ข้อยกเว้นครั้งเดียวใช้กับ 0.6.0 (36) บน main ต่อจาก `2b4dc5269f3d98aeacaa6c1001ef5a0fc89902f6` หัวข้อ `[publish-stable-v0.6.0] Add game screens directly from paired apps and open isolated copies` ตาม scripts/package_only.py

หลักฐานการสร้างแพ็กเกจระบุ packaging_only และบันทึก tests, signedUpgrade กับ cloudEndurance เป็น not_run ผลทดสอบเฉพาะส่วนก่อนส่งงานอยู่ใน [สถานะโครงการ](../PROJECT_STATUS.md) คงการตรวจลายเซ็นเดิม แพตช์จาก 0.5.9 (35) ไฟล์ทั้งห้าแพลตฟอร์ม และเว็บสาธารณะตามเดิม

## 0.5.9 · เจ้าของอนุมัติให้สร้างแพ็กเกจทันที

รวม PR #59 แล้ว เจ้าของขอให้ข้าม Cloud Play ระยะยาวและงานตรวจที่ยังไม่จบเพื่อเริ่มสร้างแอปทันที ข้อยกเว้นจำกัดเฉพาะ 0.5.9 (35) บน main ที่มี parent `36a3c421ae7389e61c0ca3d67c348bc114c31c41` และหัวข้อ `[publish-stable-v0.5.9] Package approved game manager, independent profiles and receiver keyboard` ตรงทุกตัวอักษร ตรวจใน `scripts/package_only.py` ไม่ใช้กับคอมมิตอื่น

บันทึก `packaging_only` และ `not_run` สำหรับ tests, signedUpgrade และ cloudEndurance ในรอบแพ็กเกจนี้ [งานตรวจซอร์สก่อนหน้า](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/50427888763) มีผล Cloud รอบสั้น 1, 2, 4, 6 และ 8 จอ ไม่ใช้แทนหลักฐานการติดตั้งทับด้วยกุญแจจริง ยังคงตรวจซอร์ส แพ็กเกจทั้งห้าแพลตฟอร์ม ลายเซ็นเดิม แพตช์จาก 0.5.8 (34) ไฟล์ที่เผยแพร่ GitHub Latest และเว็บหลัก

## 0.5.8 · บล็อกโฆษณาภายนอก

เจ้าของขอให้ออก Stable 0.5.8 (34) เฉพาะตัวกรองเว็บโดยไม่รอการทดสอบ ใช้ขั้นตอนประกอบแพ็กเกจเฉพาะ main ที่มี parent `3517ffcfcbab82e9ccb631f7d8f75e01eb83fe6c` และหัวข้อ `[publish-stable-v0.5.8] Add switchable external ad blocking to Wut Browser` ตาม `scripts/package_only.py` การยกเว้นสิ้นสุดที่คอมมิตนี้

บันทึก `packaging_only` และ `not_run` สำหรับการทดสอบแอป การติดตั้งทับด้วย APK ที่เซ็นจริงและ Cloud ต่อเนื่อง ตรวจซอร์ส แฮช ลายเซ็นเดิมและแพตช์เทียบไฟล์ 0.5.7 (33) ทั้งห้าแบบ ตรวจ GitHub Latest เว็บหลักและหน้า QR หลังเผยแพร่ตามเดิม

## 0.5.7 · Native Multi-Instance

เจ้าของอนุมัติให้รวมและเผยแพร่ Stable 0.5.7 (33) บน Android, Windows, Linux, Web/PWA และ Cloud Host โดยข้ามการทดสอบทั้งหมดในรอบเผยแพร่นี้ คงการตรวจไฟล์และลายเซ็น ตรวจ Android ทั้งห้าแบบเทียบกับ 0.5.6 (32) พร้อมประกอบแพตช์กลับเป็น APK เดิมแบบตรงทุกไบต์ ตรวจรายการไฟล์ แฮช การผูกกับซอร์ส และลายเซ็นระบบอัปเดต ตรวจ Latest และเว็บจริงจาก Web ZIP รุ่นเดียวกัน

ใช้เฉพาะ squash บน main ที่มี parent `fccfb0937da4ca6ca5a133100824e95a98e056f2` และหัวข้อ `[publish-stable-v0.5.7] Connect independent Android screens in Wut Browser` ตาม `scripts/package_only.py` งานนี้บันทึก `packaging_only` และ `not_run` สำหรับชุดทดสอบ การติดตั้งทับแบบลงนามและการใช้งาน Cloud ต่อเนื่อง ห้ามนำไปอ้างว่าผ่านการตรวจรับ ดู [ผล Native](../native/RESULTS.md) สำหรับงานระหว่างพัฒนา ข้อยกเว้นนี้ไม่ครอบคลุมรุ่นถัดไป

## 0.5.6 · Stable

ผู้ใช้ขอทดสอบเฉพาะส่วนที่แก้แล้วออก 0.5.6 ใช้เงื่อนไข parent และชื่อคอมมิตเฉพาะรุ่นใน `scripts/package_only.py` สำหรับ 0.5.6 code 32 เท่านั้น ตรวจแฮชฐาน 0.5.5 code 31 ทั้งห้าแบบและลายเซ็นเดิม ตรวจแพตช์และไฟล์เผยแพร่สาธารณะก่อนเลื่อนเว็บหลักและตรวจหน้าสแกน QR

ตรวจผัง 1, 2, 4, 6 และ 8 จอผ่าน Chromium และ WebKit กับโฮสต์จำลอง รวมถึงการรักษาเซสชันและสิทธิ์หน้าต่างแอประหว่างปรับภาพ ขั้นแพ็กเกจข้ามชุดทดสอบเต็ม การทดสอบ Cloud Play แบบจับเวลา และการติดตั้งทับด้วย APK ที่เซ็นแล้ว เก็บสถานะเหล่านี้เป็น `not_run` ในหลักฐานของรุ่นนี้

## 0.5.5 · Stable

ผู้ใช้ขอทดสอบเฉพาะส่วนที่เปลี่ยนแล้วออกเวอร์ชันใหม่ ใช้หัวข้อและ parent ของ main ที่ระบุใน `scripts/package_only.py` เฉพาะ 0.5.5 code 31 ตรวจแฮชฐานจากรุ่น 0.5.4 code 30 ทั้งห้าแบบ ตรวจลายเซ็น แพตช์ แพ็กเกจสาธารณะ GitHub Latest เว็บหลักและหน้าสแกนตามเดิม

ตรวจการแยกสิทธิ์ การจับคู่ซ้ำ การสัมผัสและสลับแท็บกับโฮสต์จำลองระหว่างพัฒนา ขั้นเผยแพร่บันทึก `packaging_only` และ `not_run` สำหรับชุดทดสอบเต็ม การเล่นต่อเนื่องและการติดตั้งทับ

## 0.5.4 · Stable

เจ้าของอนุมัติเผยแพร่หลังทดสอบเฉพาะส่วนที่แก้ ใช้หัวข้อและ commit ฐานที่กำหนดใน `scripts/package_only.py` สำหรับการสร้าง 0.5.4 code 30 ครั้งนี้ ตรวจ APK และ ZIP ทั้งสี่สถาปัตยกรรมจาก 0.5.3 code 29 ตรวจลายเซ็นและแฮชของแพ็กเกจก่อนเผยแพร่ ตรวจ GitHub Latest, Pages และเว็บสแกน QR กับรุ่นที่ลงนาม

ขั้นตอนเผยแพร่บันทึก `packaging_only` และ `not_run` สำหรับชุดทดสอบเต็ม การทดสอบ Cloud Play ต่อเนื่องและการติดตั้งทับ การตรวจเฉพาะจุดระหว่างพัฒนาครอบคลุมแท็บบนแท็บเล็ต คีย์บอร์ด ลิงก์เกม การจับคู่ และสิทธิ์แชร์แอปด้วยโฮสต์จำลอง

## 0.5.3 · Stable

เฉพาะ 0.5.3 code 29 เจ้าของอนุมัติการสร้างแพ็กเกจโดยตรงจาก main หลังรวม PR #57 ตามหัวข้อและ commit ฐานใน `scripts/package_only.py` สร้างรุ่นเดียวกันทั้งห้าแพลตฟอร์ม ตรวจแฮช APK และ ZIP ทั้งสี่สถาปัตยกรรมจาก 0.5.2 code 28 และตรวจลายเซ็นก่อนเผยแพร่ ตรวจ GitHub Latest และเว็บหลักจาก ZIP ที่เผยแพร่

บันทึก `packaging_only` และ `not_run` สำหรับชุดทดสอบแอป การทดสอบ Cloud Play ต่อเนื่อง และการทดลองติดตั้งทับบนเครื่องจำลอง ไม่ใช้ผลจาก PR เป็นหลักฐานของแพ็กเกจ ตรวจเครื่องจริงหลังเผยแพร่ รุ่นถัดไปกลับไปใช้กระบวนการ Stable ปกติ

## 0.5.2 · Stable

ใช้ Android code 28 และฐาน 0.5.1 code 27 ตรวจ CI การติดตั้งทับด้วย APK ที่ลงนาม การทดสอบ Cloud ต่อเนื่อง แฮชและลายเซ็นของแพ็กเกจตามขั้นตอน Stable ตรวจ GitHub Latest และเว็บหลักจาก ZIP เดียวกัน ทดสอบการจับคู่ผ่าน Pages ที่เส้นทาง `/route/` ด้วยรหัสโฮสต์ทดสอบ

## 0.5.1 · Stable

ใช้ Android code 27 กับฐาน 0.5.0 code 26 ที่เผยแพร่แล้วทั้งห้าแบบ ใช้ขั้นตอน Stable ปกติ ตรวจ CI การติดตั้งทับด้วย APK ที่ลงนาม การทดสอบ Cloud ต่อเนื่อง แฮชและลายเซ็นของแพ็กเกจ แล้วตรวจ GitHub Latest และเว็บหลักจาก ZIP เดียวกัน ข้อยกเว้นสำหรับ 0.5.0 ใช้เฉพาะรุ่นเดิม

## 0.5.0 · Stable

เจ้าของกำหนดให้ทดสอบเฉพาะส่วนที่แก้ งานประกอบแพ็กเกจใช้เฉพาะ commit บน main ที่มี parent `9d282bd1197eb72051271308d1717edb3375e438` และชื่อ `[publish-stable-v0.5.0] Reuse shared screens and fit Android game panes` ใช้ Android code 26 กับฐาน 0.4.9 code 25 ที่เผยแพร่แล้วทั้งห้าแบบ ตรวจลายเซ็น แฮชไฟล์ และการประกอบแพตช์ตามเดิม รายงานชุดทดสอบเต็มบน GitHub การติดตั้งทับ APK ที่ลงนาม และการทดสอบ Cloud ต่อเนื่องเป็น `not_run` ต้องยืนยัน GitHub Latest และเว็บหลักจาก ZIP ที่ตรวจแล้วหลังเผยแพร่

## 0.4.9 · Stable

[PR #54](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/54) ทดสอบเฉพาะส่วนที่เปลี่ยนตามคำสั่งเจ้าของ งานประกอบแพ็กเกจใช้เฉพาะ commit บน main ที่มี parent `c1a91146766faffa8040d4bb7baa63e96a0b0ca3` และชื่อ `[publish-stable-v0.4.9] Inspect Android game buttons one full-size tab at a time` ใช้ Android code 25 และฐานที่เผยแพร่แล้ว 0.4.8 code 24 ทั้งห้าแบบ ตรวจลายเซ็น แฮชไฟล์และการประกอบแพตช์ตามเดิม รายงานการทดสอบเต็มชุดบน GitHub การติดตั้งทับด้วย APK ที่ลงนาม และการทดสอบ Cloud ต่อเนื่องเป็น `not_run` ตรวจ GitHub Latest และเว็บหลักจาก ZIP ที่ตรวจแล้วหลังเผยแพร่

## 0.4.8 · Stable

สำหรับ [PR #53](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/53) ใช้การตรวจเฉพาะส่วนที่แก้ตามคำสั่งเจ้าของ ประกอบแพ็กเกจจาก main เฉพาะ parent `1e894f32019660a40689547c7649f6064447bd85` และหัวข้อ `[publish-stable-v0.4.8] Check every open Wolvesville tab for Android game buttons` ใช้ Android code 24 กับฐาน 0.4.7 code 23 ทั้งห้าแบบ ตรวจคีย์เดิม แฮชแพ็กเกจและเวอร์ชันทุกแพลตฟอร์ม คงสถานะการทดสอบเต็มชุดและการติดตั้งทับ APK ที่ลงนามเป็น `not_run` ตรวจ GitHub Latest และเว็บหลักหลังเปลี่ยน pin จาก ZIP ที่ตรวจแล้ว

## 0.4.7 · Stable

เจ้าของอนุมัติการทดสอบเฉพาะส่วนในเครื่องและการประกอบแพ็กเกจบน main สำหรับ parent `f83461839aac16991bf1e1c5cb73ac405e7ec2fb` กับหัวข้อ `[publish-stable-v0.4.7] Open Android Cloud screens without a tab quota` เท่านั้น ตรวจฐาน 0.4.6 (22) ทั้งห้าแบบ ตรวจใบรับรองเดิม แพตช์ และไฟล์เผยแพร่ ใช้รหัส 23 สำหรับ Android บันทึก tests, signedUpgrade และ cloudEndurance เป็น not_run ห้ามใช้ผลทดสอบในเครื่องแทนผลติดตั้งทับบนอุปกรณ์ เมื่อเผยแพร่สำเร็จให้ post เปลี่ยน pin ผ่าน GitHub และตรวจเว็บหลักกับไฟล์ Stable

## 0.4.6 · Stable

ใช้ parent `d5b4310a4ff7a14bb1e60367033bb1d4b4582c73` และหัวข้อ `[publish-stable-v0.4.6] Enable one-scan hosting and keyboard preferences` สำหรับการประกอบแพ็กเกจครั้งเดียวเท่านั้น ใช้ฐาน 0.4.5 (21) ทั้งห้าแบบ ตรวจใบรับรองเดิมกับไฟล์ใหม่ และตรวจการประกอบแพตช์ตามเดิม บันทึก tests, signedUpgrade และ cloudEndurance เป็น not_run เพราะตรวจเฉพาะส่วนที่เปลี่ยนในเครื่อง หลังเผยแพร่ได้อัปเดตเว็บหลักจาก Web ZIP รุ่น 0.4.6 ที่ตรวจแล้ว การคงเว็บ 0.4.3 ในรุ่นก่อนเป็นข้อมูลย้อนหลังเท่านั้น

## 0.4.5 · Stable

ใช้ [ผลตรวจในเครื่อง](CLOUD_HOST_045.md) และสร้างแพ็กเกจบน main จาก parent `a1f1a8250e7745f365c0385dca1502f58e884739` โดยใช้หัวข้อ `[publish-stable-v0.4.5] Repair Android Cloud Host and paired screen sharing` เท่านั้น บันทึก tests, signedUpgrade และ cloudEndurance เป็น not_run ตรวจแฮชฐาน 0.4.4 (20) ทั้งห้าแบบ ใบรับรองเดิม และการประกอบแพตช์ก่อนเผยแพร่ เก็บ Web ZIP เป็นไฟล์ดาวน์โหลด ไม่เปลี่ยน production-web.json และไม่ Deploy Cloudflare

## 0.4.4 · Stable

[PR #46](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/46) ใช้ผลทดสอบเฉพาะส่วนใหม่ในเครื่องตาม [บันทึกผล](MULTI_ENGINE.md) งานสร้างแพ็กเกจรุ่นนี้จำกัดไว้ที่ parent `aa7b02e0e931888010877276583b77e5eed5a4d3` และชื่อ commit `[publish-stable-v0.4.4] Ship multi-engine Android and synchronized packages (#46)`

ตรวจไฟล์ต้นทางจากรุ่น 0.4.3 รหัส 19 ทั้งห้าแบบ ตัด assets/omni.ja ออกจากแพ็กเกจ x86 ก่อนจัดแนวและลงลายเซ็น ตรวจใบรับรองเดิมและเปรียบเทียบผลประกอบแพตช์กลับเป็น APK รุ่นใหม่ บันทึกการข้ามชุดทดสอบ GitHub และการติดตั้งทับไว้ใน ci-evidence.json ไม่มีการเลื่อนเวอร์ชันเว็บที่ใช้งานจริง

## 0.4.3 · Stable

[PR #45](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/45) ใช้ผลตรวจคำสั่งห้องในเครื่องเท่านั้นตามที่เจ้าของกำหนด ทุก commit บนสาขาใส่ `[skip ci]` ตรวจว่า main ตรงกับ `21ba439cbc0a7c07db0c5b48964b4a0187bb06e3` ไม่มี tag หรือการออกรุ่นซ้อน แล้ว squash ด้วยหัวข้อ `[publish-stable-v0.4.3] Ship room controls with local checks only (#45)` ตาม [package_only.py](../scripts/package_only.py) ข้อยกเว้นนี้ใช้กับ commit เดียว

บน GitHub รันเฉพาะการสร้างแพ็กเกจ การลงนาม การตรวจไฟล์และการเผยแพร่ บันทึก `tests`, `signedUpgrade` และ `cloudEndurance` เป็น `not_run` ใน ci-evidence.json ใช้แฮช APK รวมและ ZIP สี่แบบจาก Stable 0.4.2 (18) ตรวจแพ็กเกจและใบรับรองเดิมของ 0.4.3 (19) และตรวจการประกอบแพตช์ทั้งห้าคู่ก่อนตั้ง Latest คง main ไว้จนงาน post ตรวจไฟล์ดาวน์โหลดและเปลี่ยน Web ไปยังชุดเดียวกัน

## 0.4.2 · Stable

เจ้าของอนุมัติให้ข้ามการทดสอบที่เหลือในการออก 0.4.2 รวมถึงการติดตั้งทับด้วย APK ที่ลงนามแล้ว [ผลก่อนรวมโค้ด](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49818117488) มีเพียงบางส่วน ไม่ใช้ยืนยันว่าทดสอบครบ ทุกแพ็กเกจสร้างใหม่จาก main

ใช้เฉพาะการรวม PR #44 โดยมี parent เป็น `8b028d9bc21222069fa9719c4669acd268cf3a04` และชื่อ commit `[publish-stable-v0.4.2] Package without further tests (#44)` เท่านั้น ขั้นตอนนี้สร้างแพ็กเกจ Windows, Linux พร้อม Web และ Cloud พร้อมกัน จากนั้นใช้ workflow ลงนามเดิม ตรวจรหัสรุ่น 18 ลายเซ็นเดียวกับ 0.4.1 แฮชไฟล์ แพตช์ห้าคู่ และการดาวน์โหลด หลังเผยแพร่จึงเปลี่ยนรุ่น Web รายงาน ci-evidence.json จะระบุ `packaging_only` และ `not_run` โดยไม่มีรายงานผลการทดสอบหรือติดตั้งที่ไม่ได้รัน หากเครื่องรันเปลี่ยนให้รันเฉพาะงานที่ล้มเหลวในรอบเดิม ข้อยกเว้นนี้ไม่ครอบคลุมรุ่นถัดไป

## 0.4.1 · Stable เท่านั้น

เจ้าของกำหนดให้ออกเฉพาะแอปหลักตั้งแต่รุ่นนี้ ห้ามเผยแพร่ Lab, Preview หรือเวอร์ชันทดลอง รุ่น 0.4.1 ใช้ PR [qualify-shards] ที่พร้อมตรวจ ผ่าน CI ระยะสั้นทั้งห้าขนาด 1/2/4/6/8 สตรีม บันทึก baseChannel=smoke, cloudEndurance=not_run และ releaseChannel=stable ข้ามการทดสอบบนเครื่องจริงและรอบ 30/60/120 นาที

ตรวจ APK รวม 0.4.0 (16) และ ZIP ทั้งสี่แบบจากแฮชที่ตรึงไว้ใน scripts/android_versions.py และ scripts/apk_delta.py ก่อนสร้างแพตช์ไปยัง APK 0.4.1 (17) ที่ลงนามแล้ว ตรวจลายเซ็นข้อมูลแพตช์และประกอบ APK กลับให้ตรงทุกไบต์ทั้งห้าคู่ ตรวจลายเซ็นเดิมและติดตั้งทับบนเครื่องจำลอง ห้ามล้างข้อมูลหรือถอนแอป

ใช้ [publish-stable-v0.4.1] ตามด้วยช่องว่างที่หัว commit บน main ตรวจว่าไม่มีงานเผยแพร่หรือกู้รุ่นซ้อนและคง main ระหว่างเผยแพร่ ตรวจไฟล์ทั้งหมดก่อนตั้งเป็น Latest และยืนยันลิงก์สาธารณะก่อนอัปเดต Web

## Stable 0.4.0

Android ใช้ versionCode 16 และชื่อรุ่นเดียวกับ Windows, Linux, Web และ Cloud ตรวจติดตั้งทับจาก Stable 0.3.9 (15) ด้วยแพ็กเกจ dev.wut.browser และลายเซ็นเดิม รุ่น Preview 0.2.1 (12) ยังดาวน์โหลดแยกได้

1. ตรวจ PR ด้วยหัวข้อ `[qualify-shards]` ให้ผ่านก่อนรวมซอร์ส เก็บผล Windows, Linux, Web, Cloud Host, Cloud Play รวม Android API 35, API 37 ชุดหลัก ชุดแยก และการติดตั้งทับ ตรวจว่าไม่มีการเผยแพร่หรือกู้รุ่นซ้อนกัน
2. สำหรับ Stable 0.4.0 (16) เจ้าของอนุมัติให้ตรวจ Cloud Play ระยะสั้นครบ 1, 2, 4, 6 และ 8 สตรีม และข้ามชุดต่อเนื่อง 30, 60 และ 120 นาที รายงานต้องระบุ `baseChannel=smoke`, `cloudEndurance=not_run` และ `releaseChannel=stable` การสั่งทดสอบระยะยาวแยกยังใช้ได้ตามเดิม
3. ใช้หัว commit `[publish-stable-v0.4.0] ` บน main เฉพาะเมื่อได้รับอนุมัติเผยแพร่แล้ว คง SHA ของ main ระหว่างตรวจและเผยแพร่ ใช้หลักฐานจาก PR เฉพาะเมื่อระบบตรวจซอร์สและผู้สร้างหลักฐานได้ตามกฎเดิม สร้างไฟล์เผยแพร่จาก main เสมอ
4. เมื่อ CI ผ่าน ระบบจึงตรวจไฟล์ ลงนาม ตรวจการติดตั้งทับจริง ตรวจหน้าเปล่าก่อนเลือกแท็บทดสอบเดิม อัปโหลด Draft แล้วตรวจรายการและแฮชก่อนตั้งเป็น Latest ตรวจไฟล์ดาวน์โหลดสาธารณะครบก่อนอัปเดต `web/production-web.json` ใช้ Web ZIP จาก release เดียวกัน ห้ามใส่ key ใน artifact หรือ workflow input
5. การรัน Stable ด้วยตนเองยังต้องอ้างอิง CI ที่สำเร็จจาก push บน main พร้อม marker ที่ถูกต้อง ดู [Signed Wut Browser release](../.github/workflows/release.yml) และ [การใช้หลักฐาน CI](CI_REUSE.md)

## ขั้นตอนและหลักฐาน

ทุก job ใช้ artifact ชื่อ `release-<job>-<attempt>` แยกกัน เก็บ 30 วันตามข้อจำกัดบัญชี อ่าน `receipt.json` เพื่อตรวจ SHA, tree ซึ่งรวม lockfiles และเวอร์ชันเครื่องมือ, runner image, channel, run, attempt, SHA-256 ของผลและรหัส job/artifact พร้อม digest ของงานต้นทาง งานที่ล้มเหลวจะพยายามส่ง `failure.txt` และหลักฐานใน checkpoint ที่เหลืออยู่ การยกเลิกทันทีหรือ artifact service ล่มอาจทำให้เหลือเฉพาะ log ของ Actions

| Job | ต้องรอ | สิ่งที่ตรวจหรือเก็บ |
| --- | --- | --- |
| source | การอนุญาตตาม trigger | main ตรงตัว, รุ่น, tag และการชนกับ release ที่มีอยู่ |
| validate | source | หลักฐาน Android, Web, Cloud และ Desktop, สถานะ endurance, ไฟล์ติดตั้ง, Web archive, container, รายงานอุปกรณ์และ CI |
| build | source | lint, APK release ที่ยังไม่ลงนามและจัด alignment แล้ว, metadata, รายงาน Gradle |
| package | source | ZIP Cloud จากไฟล์ใน commit และ SHA-256 ของ APK รุ่นก่อนจาก GitHub |
| sign | validate, build, package | ใช้ environment `release` อ่าน key เฉพาะตอนลงนาม APK ทั้งห้าไฟล์, hash ของไฟล์ Desktop สี่ไฟล์ และ wut-update.json ที่ผูกกับ Docker image ตรวจ package, versionCode, certificate เดิม, fixture, updater และสถานะ debug |
| upgrade | sign | API 35 เครื่องจำลองใหม่ ใช้ APK สองรุ่นจาก checkpoint เดียวกัน เก็บผลติดตั้ง ภาพหน้าจอ และ XML ทุกช่วงที่กำหนด |
| assemble | validate, build, package, sign, upgrade | เทียบ assets ใน APK, ประกอบไฟล์ทั้งชุด, รายงาน, release notes และ SHA256SUMS |
| verify | assemble | ตรวจรายการไฟล์ ขนาด แฮช และ Desktop updater อีกครั้ง |
| publish | assemble, verify | ใช้ environment `release` ตรวจร่าง ชื่อรุ่น SHA และ digest ครบทุกไฟล์ก่อนเผยแพร่ เก็บ ID และ URL |
| post | verify, publish | ตรวจ tag, channel และ Latest สำหรับ Stable ดาวน์โหลดลิงก์ HTTPS สาธารณะทุกไฟล์กลับมาตรวจขนาดและ hash ใน `downloads.json` |

## เมื่อเกิดความผิดพลาด

หากทุกงานที่ล้มเหลวใน Android CI ของ `main` หยุดที่ `Matching runner image` ตอน GitHub ทยอยเปลี่ยนรุ่นเครื่อง [ระบบจะลองซ้ำ](../.github/workflows/retry-runner.yml) เฉพาะงานที่ตกในรอบเดิมหลังจบรอบ สูงสุด 5 ครั้ง ระบบหยุดเมื่อมีข้อผิดพลาดจากการทดสอบจริง มีงานถูกยกเลิก หรือ `main` เปลี่ยนแล้ว งานลงนามและเผยแพร่ยังต้องตรวจสาเหตุก่อนลองซ้ำ

สำหรับ PR ค่า `head_sha` ของ Actions เป็น commit ปลายสาขา ส่วนซอร์สที่ checkout เพื่อทดสอบเป็น merge ชั่วคราว ก่อนลงนามและก่อนเผยแพร่ ระบบตรวจ tree ของ merge ให้ตรงกับ tree รุ่นที่จะออก ตรวจ parent แรกกับฐานของ main และ parent ที่สองกับปลายสาขาที่ Actions ใช้ หากข้อมูลไม่ตรงต้องหยุด ส่วน Web ตรวจ attempt ล่าสุดแยกตาม job รวมขั้นทดสอบแป้นพิมพ์ Chromium และ WebKit และตรวจแฮชไฟล์ทุกชิ้นใน ZIP เทียบกับ dist

ชื่อ artifact มีเลข attempt ของผู้สร้าง เมื่อข้อมูลมีหลายหน้า ตัวตรวจจะอ่านจนครบและปฏิเสธจำนวนที่เปลี่ยนระหว่างอ่านหรือ ID ซ้ำ ตัวตรวจยังตรวจที่มาของ dependency ทางอ้อมด้วย การรันซ้ำต้องอยู่ใน run เดิม และต้องรักษารุ่น runner ให้ตรงกัน

เลือก **Re-run failed jobs** ใน run เดิมหลังตรวจสาเหตุ GitHub จะรันงานที่ล้มเหลวกับงานปลายทางตาม dependency ตรวจ `receipt.json` ว่าใช้ artifact และ attempt ที่ต้องการจริง ตัวตรวจเลือกการรันครั้งล่าสุดของแต่ละงาน หากงานล่าสุดล้มเหลว ถูกข้าม ถูกยกเลิก หรือมีผลไม่ครบ จะไม่ย้อนกลับไปหยิบผลที่เก่ากว่า

- Windows packaging ล้มเหลวใน CI ให้ retry งานที่ล้มเหลวใน CI เดิม เมื่อตรวจไฟล์จากทั้งสองระบบจะเลือก attempt ล่าสุดแยกกันตามกฎเดียวกับ PR #20
- Signed upgrade ล้มเหลว ให้เปิดหลักฐาน `release-upgrade-<attempt>` ตรวจการซ่อน keyboard, ปุ่ม Write ที่กดได้จริง, marker สี่ค่าเมื่อเขียนเสร็จและเมื่อ Read สำเร็จ ถ้าเป็นความผิดพลาดชั่วคราวให้ retry บน emulator ใหม่ตั้งแต่ seed, preflight, install-r และ verify ตามลำดับ ใช้ APK ที่ลงนามแล้วเดิม ห้าม reseed ระหว่างขั้น ห้าม clear data หรือ uninstall เพื่อให้ผ่าน
- การอัปโหลดล้มเหลว ให้ retry ใน run เดิม จะเพิ่มเฉพาะไฟล์ที่ขาดจากร่างที่ตรงทั้ง run, source, channel และ notes หากมีไฟล์สถานะ starter, ไฟล์แปลกปลอม หรือแฮชไม่ตรง ให้เจ้าของตรวจร่างก่อน ระบบจะไม่ลบหรือเขียนทับ หาก GitHub เผยแพร่แล้วแต่ ACK หาย จะอ่านกลับและตรวจเท่านั้น
- ถ้า post ล้มเหลว ให้ตรวจหน้า Release และ Latest จริงก่อน retry เฉพาะงานนี้ Release อาจเผยแพร่ไปแล้ว ห้ามออก tag ใหม่หรืออัปโหลดซ้ำเพื่อแก้ผลตรวจ
- หากซอร์สเปลี่ยน, main เคลื่อน, runner หรือหลักฐาน CI เปลี่ยน, artifact หมดอายุหรือเสียหาย ให้เริ่มรอบตรวจที่ตรงกับเงื่อนไขใหม่ ระบบรับ checkpoint เฉพาะ run เดียวกันและไม่รับ URL ภายนอก การแก้โค้ด harness ข้าม commit ต้องผ่านการทบทวนและตรวจใหม่ ไม่อนุญาตให้ป้อนสคริปต์จาก PR เข้า job ที่มี key

ตรวจเครื่องมือด้วย `python3 -m unittest discover -s scripts -p 'test_*.py'` และ actionlint 1.7.12 หรือรุ่นที่รองรับ YAML anchors การทดสอบ offline ตรวจตรรกะและการปฏิเสธหลักฐานผิดเท่านั้น ก่อนเปลี่ยนรุ่นถัดไป ให้แก้รุ่นและ baseline ใน `scripts/android_versions.py`, release marker, ตัวตรวจ CI, ชื่อแพ็กเกจทุกแพลตฟอร์ม และ release notes พร้อมกัน

การตรวจ Web ZIP ใน workflow นี้ยืนยันไฟล์ที่แจกใน GitHub ต้องตรวจ deployment ของ Web และ HTTPS ที่ให้บริการจาก production แยกต่างหาก

## การอ่านผลหลังเขียน Draft และการลองใหม่

หลังสร้าง Draft หรืออัปโหลดไฟล์ GitHub อาจยังรายงานรายการเดิมชั่วคราว ให้รอการอ่านซ้ำแบบจำกัดเวลา ตรวจชื่อ รุ่น เนื้อหา รหัส Draft และ SHA-256 ก่อนเผยแพร่เสมอ หากข้อมูลขัดแย้งกันให้หยุด ระบบจะไม่อัปโหลดทับไฟล์ที่มีอยู่

เมื่อเลือก Re-run failed jobs ระบบอาจแสดงงานที่สำเร็จจากรอบเดิมด้วยเลขงานและรอบใหม่ กรณีไม่มี artifact ใหม่จะย้อนดูรอบก่อนเฉพาะเมื่อเวลาสิ้นสุดงานอยู่ก่อนเวลาเริ่มลองใหม่ และเวลาเริ่ม เวลาจบ runner และรายการขั้นตอนตรงกันทั้งหมด ไฟล์ต้องผ่านการตรวจรหัสและแฮชของรอบที่สร้างจริง หากมี artifact ของรอบปัจจุบันแต่เสียหายหรือหมดอายุ จะไม่ใช้ไฟล์เก่าแทน

รุ่น [0.2.0](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.0) ตรวจสอบย้อนกลับได้จาก [CI](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49207935039) [การลงนามและติดตั้งทับ](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49223204390) และ [การเผยแพร่จากไฟล์ต้นฉบับ](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49225098534) โดยไม่ลงนามซ้ำ
