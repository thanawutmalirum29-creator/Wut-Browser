# Wut Browser — Roadmap และเกณฑ์เผยแพร่

## Native Multi-Instance · งานในสาขาแยก

ดู [สถานะแยกตามเรื่อง](PROJECT_STATUS.md) และ [หลักฐานพร้อมข้อจำกัด](native/RESULTS.md) ใช้ Counter บน Emulator ตามขอบเขตล่าสุดของเจ้าของ

- ยืนยัน Counter 16 และ 18 ชุดถึงเครื่องรับแล้ว รวมการเปลี่ยนผัง 18 → 16 → 12 → 8 → 4 → 2 → 1 → 18 ตรวจ [การแยก marker รายจอและการเปลี่ยนผัง](native/counter-scale.json) แยกผล JPEG ของ broker ออกจากภาพที่ถอดรหัสบน Chromium และ WebKit
- ตรวจการกู้ ADB โดยใช้การอนุมัติเดิม การพักและเริ่มโปรไฟล์ใหม่ การหยุดภาพและอินพุตเมื่อเปลี่ยน task ตรวจบริการ root บน AOSP เท่านั้น จัดงบจำนวนจอ หน่วยความจำ และคุณภาพต่อโฮสต์ตาม [คู่มือฝั่งเจ้าของ](native/README.md)
- เมนู Android เปิดถึงช่องรหัส HTTPS ในโปรไฟล์ Local ใหม่บน API 35 และ 37.0 ตรวจรีบูตใน Android 15 แล้ว โดยไม่อนุมัติเครื่องใหม่หรือส่งการแตะเก่าซ้ำ
- ผังร่วมสอง broker และเครื่องรับ Linux ผ่าน Counter บน Emulator ส่วน Windows ผ่านภาพจำลองและ WebKit ใช้ขนาดหน้าจอ iPad ยังไม่มีผล Windows รับภาพจาก Android ข้ามเครื่องหรือผล iPadOS ห้ามขยายผลไปถึงฮาร์ดแวร์และเกม
- ก่อนออก Stable ต้องตรวจรับตามขอบเขตที่ได้รับอนุมัติ รักษาลายเซ็นและข้อมูลเดิม และทำตาม [ขั้นตอนเผยแพร่](docs/RELEASE_PIPELINE.md) เจ้าของอนุมัติให้รวมและเผยแพร่ 0.5.7 เมื่อผ่านการตรวจ

## 0.5.1 · ตรวจปุ่มเกมโดยคงขนาดหน้าเดิมบน Android

เมื่อใช้คำสั่งด่วน แอปจะขยายภาพชั่วคราวโดยคงขนาดหน้าเกม รอภาพนิ่งก่อนแตะ และให้เวลาปุ่ม **เข้าร่วม** ปรากฏหลังเปิดซอง หากต้องการดูว่าแต่ละจอพบปุ่มอะไร ให้แตะ **ดูผล** ด้านบน หรือเปิดปุ่มตารางสีม่วงแล้วเลือก **ผลคำสั่งล่าสุด**

[วิธีใช้และอัปเดต](docs/RELEASE_NOTES.md) · [ดาวน์โหลด Stable](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest)

## 0.5.0 · แชร์จอเกมเดิมและขอจอเพิ่มจากโฮสต์

เลือกแชร์จอ Wolvesville ที่เปิดอยู่บน Android ให้เครื่องที่จับคู่ เครื่องรับดูจอเดิมได้โดยใช้เซสชันที่โฮสต์ เมื่อเลือกให้แตะได้ เครื่องรับส่งคำขอเพิ่มเซสชันให้โฮสต์อนุมัติได้ด้วย แอปปรับเกมให้พอดีแต่ละช่อง และตรวจจอที่อาจมีเส้นหรือรอการยืนยันด้วยตัวเอง

[วิธีแชร์และตรวจจอ](docs/RELEASE_NOTES.md) · [ดาวน์โหลด Stable](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest)

## 0.4.9 · ตรวจปุ่มเกมทีละจอบน Android

เลือกคำสั่งจากปุ่มตารางสีม่วง แอปจะขยายจอในผังทีละจอ แสดงลำดับที่กำลังตรวจ แล้วคืนผังเดิมเมื่อเสร็จ ครอบคลุมทุกแท็บ Wolvesville ที่เปิดอยู่ รวมแท็บที่ซ่อนและพักไว้ แม้เปิดเกิน 8 แท็บ

ดู [วิธีใช้ปุ่มเกมและอัปเดต](docs/RELEASE_NOTES.md) หรือ [ดาวน์โหลด Stable](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest)

## 0.4.8 · Stable ทุกแพลตฟอร์ม

ปุ่มเกมบน Android ตรวจทุกแท็บ Wolvesville ที่เปิดอยู่ รวมจอ Local และ Cloud ที่ซ่อนอยู่หรือพักไว้ กด **รับคำเชิญ** เพื่อเปิดซองแล้วแตะ **เข้าร่วม** โดยจอหน้าสุดยังอยู่ที่เดิม

ดู [วิธีอัปเดตและการใช้ปุ่มเกม](docs/RELEASE_NOTES.md) หรือ [ดาวน์โหลด Stable](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest)

## 0.4.7 · Stable ทุกแพลตฟอร์ม

เปิด [เว็บหลัก](https://wut-browser-web.pages.dev/) จากไอคอนเดิม เลือก **ตั้งค่า → ตรวจการอัปเดต → อัปเดตหน้านี้** แล้วกดยืนยัน ใน 0.4.6 ให้เลื่อนลงไปที่ส่วนติดตั้ง เมื่อขึ้น 0.4.7 ปุ่มจะอยู่ด้านบน พร้อมเลขบิลด์สำหรับการแก้ไขภายในรุ่นเดิม

ดู [วิธีจับคู่ QR และอัปเดตแต่ละแพลตฟอร์ม](docs/RELEASE_NOTES.md) และตรวจ [รุ่นที่เผยแพร่ล่าสุด](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest)

## 0.4.6 · Stable ทุกแพลตฟอร์ม

ใช้ [เว็บหลักและ PWA](https://wut-browser-web.pages.dev/) หรือ [ดาวน์โหลดรุ่น 0.4.6](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.4.6) สำหรับ Android, Windows, Linux และ Cloud Host หากมีแท็บเดิมเปิดอยู่ให้บันทึกงานก่อนเปิดใช้รุ่นใหม่ ไม่ต้องล้างข้อมูล

เปิด Cloud Host บนเครื่องส่ง รอให้พร้อม จากนั้นเปิด [หน้าสแกน QR](https://wut-scan-qr.thanawutmalirum29.workers.dev/) บน iPad แล้วแตะ **สแกน QR** ไม่ต้องกรอก Relay เอง

## 0.4.5 · Cloud Host และการแชร์แท็บ

เปิด **Cloud Host** ที่เครื่องส่ง แล้วสแกน QR จาก **Native Cloud** หรือหน้าเพิ่มแท็บของเครื่องรับ กด **ตรวจสอบการเชื่อมต่อ** เพื่อดูเส้นทางและยืนยันสิทธิ์ หากต่างเครือข่ายและเชื่อมตรงไม่ได้ ต้องอนุญาต Relay เดียวกันบนทั้งสองเครื่อง ดู [วิธีเชื่อมต่อและผลทดสอบ](docs/CLOUD_HOST_045.md) และ [APK รวม](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.4.5/wut-browser-0.4.5.apk)

## 0.4.4 · เลือกเอนจินและเปิด Native Cloud ได้เมื่อไม่มี WebView

เลือกเอนจินในหน้าตั้งค่า หรือใช้ค่าอัตโนมัติ เครื่องที่รองรับ GeckoView จะใช้โปรไฟล์และแท็บแยกจาก System WebView เมื่อเลือกเอนจินนี้ แอปจะขอให้ยืนยันก่อนเปลี่ยน ระหว่างจัดหลายจอ แอปเก็บวิวเดิมไว้เพื่อลดการกะพริบ

เปิด **Wut Update Center** เพื่ออัปเดตตามชิป หรือดาวน์โหลด [APK รวม](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.4.4/wut-browser-0.4.4.apk) และติดตั้งทับรุ่นเดิม ดู [ตารางชิปและผลทดสอบในเครื่อง](docs/MULTI_ENGINE.md)

## 0.4.3 · ลูกบอลคำสั่งบน Android

แตะลูกบอลรูปสี่ช่อง หรือลากเพื่อย้ายตำแหน่ง เลือก **รับคำเชิญ**, **เริ่มเกม**, **ดำเนินการต่อ** หรือ **เล่นกับเพื่อนอีกครั้ง** เพื่อสั่งครั้งเดียวทุกจอ Wolvesville ที่กำลังแสดง จอที่ไม่มีปุ่มตรงกันจะถูกข้าม ต้องแตะเลือกเองสำหรับแต่ละขั้น

เลือก **Cloudflare · ขยายเพื่อแตะเอง** แล้วแตะช่องยืนยันบนเว็บ ใช้ลูกศรเลื่อนไปยังจออื่น กด × เพื่อคืนผังเดิม ดู[วิธีใช้และข้อจำกัด](docs/RELEASE_NOTES.md) กับ[ขั้นตอนเผยแพร่](docs/RELEASE_PIPELINE.md)

## 0.4.2 · Smart Multi-Screen และ Workspace

บน Android เลือกแท็บใน **แบ่งหน้าจอ** แล้วแตะจอที่ต้องการควบคุม เปิด **เมนู → Workspace · Smart Multi-Screen** เพื่อจำชุดโปรไฟล์ ลำดับ สัดส่วนตัวแบ่ง และจอที่เลือก ดู[วิธีใช้และข้อจำกัด](docs/PERFORMANCE_042.md) รวมถึงการเทียบผลเกมและการกลับเข้า Cloud Play เมื่อเน็ตหลุด

## 0.4.1 · อัปเดตเฉพาะส่วนที่เปลี่ยนและแชร์แอปตามสิทธิ์

เผยแพร่เฉพาะ Stable ในแอปหลักตั้งแต่รุ่นนี้ เปิด [Update Center](docs/UPDATE_CENTER.md) เพื่อใช้แพตช์จาก APK เดิม รวมเมนูวัดผลเกม ดูแอปเดียว บันทึกในเครื่อง และส่งออกรายงานในแพ็กเกจเดิม ติดตามงานข้ามเครื่องใน [#42](https://github.com/thanawutmalirum29-creator/Wut-Browser/issues/42)

[แผนรวมจากเจ้าของ รวม Smart Streaming, Update Center, Universal Host และ Android Always-On](docs/MASTER_PLAN.md)

## 0.3.9 · ส่งภาพจากแท็บที่อนุญาตและกู้การเชื่อมต่อ

[แผน Android Host และ WebRTC](docs/plan/05-android-streaming-039.md) · [ติดตามความคืบหน้าและผลทดสอบใน #36](https://github.com/thanawutmalirum29-creator/Wut-Browser/issues/36)

## 0.3.8 · 15 ธันวาคม 2026

แก้การขอกู้แท็บซ้ำระหว่างรอภาพจาก Android Host เปิดแอปที่หน้าเปล่า ตรวจการส่งภาพขณะ Activity อยู่เบื้องหลัง แล้วเผยแพร่ Stable 0.3.8 เลขเดียวสำหรับ Android, Windows, Linux, Web และ Cloud หลังชุดตรวจระยะสั้นบน PR ผ่าน ตรวจซอร์สที่รวมเข้า main และไฟล์ติดตั้งจริงก่อนเผยแพร่ ข้ามการทดสอบต่อเนื่อง 30, 60 และ 120 นาทีทุกขั้นตอนของรุ่นนี้ บันทึกผลตามจริงใน [ขั้นตอนเผยแพร่](docs/RELEASE_PIPELINE.md) ส่วนการตรวจบนเครื่องจริงที่ยังไม่มีผลให้ติดตามแยกต่างหาก

## 0.2.1 · การเชื่อมต่อข้ามแอป

- ขยายการกู้สิทธิ์ WUT1 จากเว็บไปยัง Android และรองรับการกู้ WUT2 ระหว่าง Android กับ Desktop ตรวจสิทธิ์เดิม การเปลี่ยนชื่อ และการลืมเครื่องเมื่อมีคำตอบกลับมาช้า
- ปรับช่องภาพและอินพุต Android Host พร้อมทดสอบผ่านอุปกรณ์จำลองและตรวจการติดตั้งทับจากรุ่น 0.2.0 ตาม [ขั้นตอนเผยแพร่](docs/RELEASE_PIPELINE.md)
- ตรวจบน iPad และโทรศัพท์จริงกับ Host ที่ได้รับอนุญาตก่อนรายงานผลเครือข่ายภายนอก ทดสอบทุกเส้นทางใน [ตารางการเชื่อมต่อ](docs/CONNECTIONS_021.md) แยกจากงาน Parallel Game Runtime ใน 0.3.0

## 0.2.0 · Game Library and Clone Manager

Android 0.2.0 (11) · Desktop/Cloud 0.2.0 · Web 0.3.5 ต่อจาก [Stable 0.1.9](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.9) ดู [คลังเกมและ Host ส่วนตัว](docs/GAME_LIBRARY_020.md) กับ [เกณฑ์เผยแพร่](docs/RELEASE_PIPELINE.md) เปิดแท็บได้ตามทรัพยากรของเครื่อง การเชื่อมข้ามเครือข่ายต้องมีเส้นทางเข้าถึงได้หรือ Relay ที่ได้รับอนุญาต ยังไม่มี Relay สาธารณะที่กำหนดไว้

Preview ใช้ 30 และ 60 นาที Stable รวมถึงเว็บจริงใช้ 30, 60 และ 120 นาทีต่อเนื่อง ใช้หลักฐานเดิมได้เมื่อตรวจสอบแหล่งที่มา สภาพแวดล้อม และไฟล์ที่เกี่ยวข้องครบถ้วน ตรวจรุ่นเผยแพร่จริงจาก [Latest](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest)

## บันทึกรุ่นก่อนหน้า

## 0.1.9 · Smart Performance & Stability

[แผนงานและหลักฐาน](docs/SMART_0.1.9.md) มุ่งที่การปรับ Snapshot การรักษาเซสชันและโปรไฟล์ การจัดสรรทรัพยากร และ [การเผยแพร่ต่อจากขั้นที่ล้มเหลว](docs/RELEASE_PIPELINE.md) ยังคงลำดับ 0.2.0 Game Library & Clone Manager → 0.3.0 Parallel Game Runtime → 0.4.0 Virtual Installation & Storage ตาม Issue #3

อัปเดต 13 ธันวาคม 2026 (Asia/Bangkok) ตามคำสั่งเจ้าของโครงการ เลข Web version เป็นเป้าหมายที่ปรับได้ตามผลตรวจจริง ไม่ใช่การประกาศว่าฟีเจอร์พร้อมแล้ว

## Multi-Screen Cloud Play · Android v0.1.5 และ Web 0.2.2

- [x] รักษา Android v0.1.4/code5 Preview และยืนยัน APK ตั้งต้น รวม WebKit และ Web launcher ใน #10 และ #11
- [x] เพิ่มตัวเล่นร่วม การแยกโฮสต์และอินพุต การจับคู่ตามเครือข่าย การเปลี่ยนผังโดยรักษา peer และการกู้การเชื่อมต่อ
- [ ] ตรวจหลักฐานบนซอร์สของ PR ให้ครบ รวม WebRTC 1/2/4/6/8 จอ และระยะเวลา 30/60/120 นาที ตรวจชุด Android เดิมและการย้ายข้อมูล ดู [CI และขั้นตอนเผยแพร่](docs/CI_CLOUD_PLAY.md)
- [ ] หลัง merge ให้ตรวจ exact-main, APK ลายเซ็นจริงและการติดตั้งทับก่อนเผยแพร่ Preview ตรวจ Web CI และไฟล์ที่ Cloudflare ส่งจริงแยกตาม shell
- [ ] ทดสอบบนโทรศัพท์ แท็บเล็ต Safari และ iPad จริง รวมเครือข่ายภายนอกก่อนพิจารณา Stable

ทุกรุ่นให้ทบทวน dependency ของงานและความพร้อมของ runner เทียบ test inventory/เวลารันกับชุดเดิม ตรวจ source ของ artifact และผลลบจากตัวตรวจหลักฐาน แล้วทบทวน automation และแผนย้อนกลับ ห้ามใช้ผลจาก shadow แทนชุดเดิมก่อนตรวจรับ

**Checkpoint การเผยแพร่ก่อน Web0.2.1:** [Android v0.1.3 Preview เผยแพร่แล้ว](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.3) หลัง exact-source CI49013782478, API35/37, signed release49016293729 และ production v0.1.2→v0.1.3 ผ่าน รวมทั้งตรวจ public APK/signature/11assets จริงแล้ว Webผ่าน [exact-main CI49019346726](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49019346726) ครบ5/5ที่main`77bdf15`,31rawreportsและ38buildfilesตรวจครบ Cloudflaredeployment9f8จากsourceนี้ให้บริการproductb8ที่ผ่านProduction259เดิม และตรวจHTTPS37assets+7headersรอบใหม่ตรงartifactครบ [Web GitHub Release web-v0.2.0](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/web-v0.2.0) เผยแพร่Previewแล้วเวลา03:09:03น. พร้อม10assetsที่API digest/ขนาดตรงกับชุดตรวจอนุมัติ ประวัติmain49017891008failedยังเก็บไว้ ไม่ใช้คำStableแทนPreview ดู [PROJECT_STATUS.md](PROJECT_STATUS.md) และ [Web deployment](web/docs/DEPLOYMENT.md) สำหรับสถานะล่าสุด

## Checkpoint เพิ่มเติม — Web0.2.1 / Issue #3

### ผลตรวจเพิ่ม 06:24 น. — 13 ธันวาคม 2026

- **Crash recovery:** source1b1a2abผ่าน actualUbuntuCI78assertionsแล้ว รวม positive native namespace sandbox witnessทั้งสองprocessและ acknowledged IDB/OPFS dataหลังownedSIGKILLหนึ่งครั้ง [หลักฐานและrootreview](docs/evidence/runtime-crash-ci-49039291484/README.md). ประวัติสองCIpreflightfailและlocalsocketfailคงเดิม;ไม่อ้างOSrebootหรือphysicaliOS
- **Download integration:** source3c13e85/tree746682ผ่านCI4/4 ตรวจ original4ZIP/424membersและcandidate61/baseline54filesครบ [หลักฐาน](docs/evidence/download-ci-49039388391/README.md). ข้อผิดพลาดrequest85เดิมยังไม่ทราบinitiator; newstrictnative-fetch/SWclassifierไม่ลด unknownrequest gate
- **Web0.2.2 Preview ถัดไป:** รวม Library/Download/Backup พร้อม native export relayและแก้landscape navigationบน `feature/web-local-runtime-tools`. Local1,444assertions/3enginesผ่านจริง แต่ standalone regression, update, final-versionBuild/CI/Previewและdurationยังต้องผ่านก่อนเผยแพร่ ไม่เปลี่ยนf1ที่กำลังทดสอบ120นาที
- **Androidเพิ่มเติม:** สายQA `test/android-v0.1.3-endurance` เตรียมfreshAPI37/1minuteprotocol→independent30/60/120. ยังเป็น source development ไม่มีcompileหรือdevicePASS;แยกจากsignedv0.1.3ที่เผยแพร่แล้ว ไม่แตะAPKเดิมหรือฟื้นข้อกำหนดanti-zoom
- **Known current f1 limitation:** Settingsไม่อยู่ในพื้นที่แตะได้ที่812×375 Chromium [diagnostic](docs/evidence/f1-navigation-limitation/README_TH_EN.md); fixผ่านในcombinedcandidateแต่ยังไม่Production. PhysicalSafari/PWAและexternal-gamequalificationยังต้องรายงาน Not Tested

### ผลตรวจเพิ่ม 05:50 น. — 13 ธันวาคม 2026

- f1 Web0.2.1: รอบ30และ60นาทีผ่านและrootตรวจต้นฉบับครบแล้ว (2/3 duration gates); รอบ120ยังไม่มีผลfinalที่ตรวจรับ จึงยังไม่สร้าง formal tag/Release
- b8 Web0.2.0: รอบ30/60/120นาทีครบแล้ว แต่ไม่ใช้ผลข้าม product bytes ดู [หลักฐาน60/120ใหม่](docs/evidence/runtime-duration-60-120-20261213/README.md)
- Crash recovery: [local78 assertions หลัง native write acknowledgements](docs/evidence/runtime-crash-recovery-local-78/README.md) ผ่าน มีoriginalFAILED62คงไว้; isolated published-source CIกำลังจัดเตรียม ไม่ใช่physical/OS-reboot guarantee
- Download และ Library Backup: รวม sourceใน worktreeแยกเพื่อทดสอบinteractionจริง Build66filesผ่านครั้งเดียว; browser/upgrade/CI/Previewยังต้องผ่านก่อนรวม การเผยแพร่ isolatedDownloadดำเนินขนาน ไม่รื้อหรือลัดงานเดิม

PR #8 รวมจริงที่ main`2d9dabc` เมื่อ04:40:20น. ต่อมาแก้เฉพาะ timer test harness ที่ main **`f99739f58ff2beb8272486852b834b27b738c433`** / tree`ad86d1f734474c0168540b5939c17418b5f12b12` และผ่าน [WebCI49030758487](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49030758487) 5/5 + [prototypeCI49030758401](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49030758401) 4/4 ครบแล้ว ทั้ง54productfilesยังเป็นf1เดียวกับ immutablePreview`aa3ae431`ที่ผ่าน303assertions CloudflareProduction`b22ffb9d`สำเร็จจากf997เวลา04:51น. ผลfailedFirefox49029707300คงอยู่พร้อมrawclockและZIPเดิม ดู [main evidence](docs/evidence/local-runtime-lab-main-ci-49030758487/README.md)

**Formal Release web-v0.2.1 ยังรอ** independent f1 30/60/120-minute gates ตามIssue #3 รอบ120เริ่มจริง04:44:55.126น. จึงครบเร็วที่สุด06:44:55น. ไม่ลัดระยะเวลา ไม่ใช้b8หรือcheckpointระหว่างรอบแทนfinal result เว็บหลักให้ใช้งาน Preview ที่ผ่าน functional CI ได้แล้ว
- Library/Clone Manager: opt-inLabสำหรับownedHello, saveddefinitions/profiles/notes, scopedclone/delete, workerlocksและversionguardรวมmainแล้ว ข้อมูลLabnotesยังไม่รวมbackupเดิม จึงเพิ่มงานสำรอง/นำเข้าLabmetadataแบบไม่แตะเกมภายนอกในmilestone0.4/0.9
- Parallel Runtime: เริ่มf1independent30/60/120min CI49030085551ที่source`e86f026`/tree`d5e8cdb` โดยไม่เปลี่ยนproductbytes ไม่ใช้ผลระหว่างรอบหรือb8เก่าแทนผลf1; source/launchreceiptอยู่ใน[checkpoint](docs/evidence/local-runtime-lab-ci-49028174482/README.md)
- Download Manager: isolatedbranch`feature/web-download-manager-prototype`, source`74ff831`/tree`27c280b`, local33host/299browserผ่าน การโหลด/หยุด/ต่อจากnativeRange/ETag/ตรวจhash/install/runแยกสถานะชัดเจน CI49029561223จบ4/4ผ่านแล้วและrootตรวจ4ZIP/59originalentries/18browserreports+hostครบ2,448assertionsซึ่งรวม234repeatedsourcechecks ดู[durable evidence](docs/evidence/download-manager-ci-49029561223/README.md) ไม่รวมmain/Production
- Virtual CPU Runtime: isolated`feature/web-x86-guest-prototype`พัฒนาสองowned16bitcounterguestsบนofficialpinnedv86, RAM/UART/input/pause/snapshot/restoreจริงในNode มีfirstfailureและlegitimateownedhdaแก้restoreเก็บไว้ Source/APIreview,44hostchecksและ207browserchecksผ่านสามengineแล้ว หลังแยกพบPlaywrightWebKitinterceptionกระทบnestedBlobWorkerและแก้เฉพาะharness เก็บfailed147สองรอบ+diagnosticsเดิมไว้; remote`f621894`/tree`8d1ac6c`ตรงlocal65filesและCI49031531873สี่งานผ่านแล้วและrootตรวจ4originalZIP/32entries/4rawreportsครบ; ไม่ใช่Androidguest/Roblox/APK/เกมต่อเนื่องหรือphysical-deviceproof

## Checkpoint งานขนาน 05:35 น. — 13 ธันวาคม 2026

- Issue #3 duration gates: f1 **30-minute PASS** และ b8 **60-minute PASS** มี archive/source/native-save review แล้ว; f1 60/120 และ b8 120 ยัง pending ดู [completed durations](docs/evidence/runtime-duration-20261213/README.md)
- Owned Library backup/import: isolated source `0a2f41f` ผ่าน [CI49033743972](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49033743972) 4/4 และ root review; integration กับ Lab/Download ต้องตรวจ compiled closure และ migration ใหม่ก่อนรวม ไม่รับข้อมูลบัญชีเกม
- Download integration: frozen local `6225eb6` / tree `8fade2938300f030e8228e68eb55a66b0097bf79`, full local FAILED384 คงเดิม, targeted Retry107 ผ่านเฉพาะจุด กำลังเผยแพร่ isolated branch เพื่อ fullCI/Preview; main f1 และ release gate ไม่เปลี่ยน
- Actual process crash QA: owned sandboxed Chromium SIGKILL ทำจริง; firstFAILED62 เก็บไว้ กำลังแยก native-data readback ออกจาก UI selection readiness; no crash-persistence claim until complete

## ลำดับที่ต้องรักษา

1. Android v0.1.2 เผยแพร่ preview พร้อม signed APK และหลักฐาน in-place update แล้ว เก็บ release เดิม
2. Android v0.1.3: เผยแพร่แล้ว รักษา Independent Sessions, Popup/Login return, Fullscreen สองแบบ, ไม่มี hard tab cap และ Adaptive Performance ฟีเจอร์ปิดซูมถูกยกเลิกตามคำสั่งเจ้าของ ไม่กลับมาเป็น release gate; physical-device/gameplay qualification เป็นงานถัดไปก่อน Stable
3. Web0.2.0: รวม PWA/library/session-lab/runtime ที่ผ่านเกณฑ์จากสาขาเดิมใน PR7 แล้ว รักษา main deployment/HTTPS/manual PWA update และตรวจไฟล์ Production เทียบ artifactจริง; PR4/6 เป็นประวัติงานที่รวมอยู่แล้ว ไม่ mergeซ้ำ
4. พัฒนา Virtual Package/Runtime ช่วงถัดไปบน branch แยก งานไม่ปะปน source/release evidence และไม่ยกเลิก CI ที่กำลังรัน ทดลองที่ยังไม่ผ่านเกณฑ์ไม่รวมเข้ารุ่นใช้งาน

## Web PWA และ Local Virtual Game Platform

| รุ่นเป้าหมาย | ความสามารถ | เกณฑ์ก่อนประกาศรองรับ | สถานะ ณ checkpoint |
| --- | --- | --- | --- |
| Web0.1.1 | Safari/iPadOS PWA compatibility: A2HS ไทย/อังกฤษ, standalone, safe area, orientation, icons, offline shell, manual update และ owner diagnostics | Chromium/Firefox/LinuxWebKit แยกผลจากอุปกรณ์จริง; ไม่มีปุ่มติดตั้งหรือสถานะสำเร็จปลอม | พัฒนาและรวมในWeb0.2.0แล้ว ผ่านdesktop-engine/CI; physical iPhone/iPad/macSafari/installedPWA Not Tested |
| Web0.1.2 | Local Virtual File System/Game Library: OPFS เมื่อรองรับ, IndexedDB fallback, owned runtime/files/saves, quota estimate, per-game deletion, backup/import | bytes/hash, namespace, reopen, interrupted writes, migration และbackup validation; ไม่รับประกันOS eviction | พัฒนาและรวมแล้ว; CI storage/UIและactual-version migrationผ่าน แยกAPIที่ไม่รองรับตามจริง |
| Web0.1.3 | Virtual Profile/Multi-instance Research | cookies/localStorage/IndexedDB/CacheStorage/ServiceWorkerจริง; Wut namespaces ไม่ใช่external-game cookies | ownedSessionLab1601assertionsและFirefoxContainer1159ผ่าน; physical multiplePWA installs Not Tested; เว็บไซต์ปกติไม่รองรับcookie storeอิสระรายแท็บภายนอก |
| Web0.2.0 | โมดูล WebAssembly Game Runtime ใช้ทรัพยากรอุปกรณ์ | ownedโปรแกรม, asset integrity, actualexecution/render/input, worker lifecycle, local save/restore | OrbitCatchพร้อมWorkers/retainedpanes/adaptive/manualupdateผ่านและรวมmainแล้ว; realhardware audio/gamepad/iOSยังไม่รับรอง |
| Web0.3.0 | WebGL/WebGL2/WebGPU และ Adaptive Resource Scheduler | actualrender/readback/frame timing, foreground/background, CPU/RAM hintsตามAPI; ไม่สร้างGPU/thermal/gameFPSปลอม | ownedWebGL/Canvasและadaptivepresentationมีหลักฐานแล้ว; WebGPU/SIMD/SAB/thermalที่ไม่มีAPI/physicalGPUcoverageยังไม่ประกาศรองรับ |
| Web0.4.0 | Virtual Application Runtime Prototype/Android-emulation feasibility | โปรแกรมมีสิทธิ์จริง; เก็บAPKไม่เท่ากับรัน; ไม่ข้ามDRM/anti-cheat/deviceintegrity | restrictedWASIสองhostcallsผ่าน56host+128browserassertions; atomicpackageprototypeเผยแพร่sourceแยกผ่าน55host/251browser; concurrentIDBwritersเพิ่ม222ผ่าน; Android/Windowsguestยังไม่ได้พัฒนา |
| Web0.5.0 | Game compatibility/platform integration | ทดสอบ Wolvesville login/popup/audio/render/background และเกมที่ได้รับอนุญาต; Robloxตรวจช่องทางทางการก่อน; ไม่ประกาศรองรับจากหน้าโหลดอย่างเดียว | Wolvesville external launcher ใช้ได้ในขอบเขตเปิดลิงก์; gameplay/authยังไม่ยืนยัน; Wutยังไม่รองรับ Roblox runtime; ทางการมี Web Play Beta สำหรับ Chrome บน Windows/macOS/Android แต่ยังไม่รองรับ iPhone/iPad |

## แผน Platform จาก Issue #3 — แยกจากเลขรุ่น Web

อ่าน [คำสั่งเจ้าของใน Issue #3](https://github.com/thanawutmalirum29-creator/Wut-Browser/issues/3) เมื่อ13ธันวาคม2026 แผนระยะยาวนี้ยังเปิดอยู่ ไม่ใช้เลขรุ่นในตารางเป็นหลักฐานว่าฟีเจอร์เสร็จแล้ว

| Platform milestone | ของที่มีและสถานะ | งานถัดไปและเกณฑ์จริง |
| --- | --- | --- |
| 0.1.x Stabilization | v0.1.2/v0.1.3signedPreviewและupgradeผ่าน; failuresเก็บครบ | physical-device/Wolvesvillelogin/gameplay, networkrecoveryและlongdurationก่อนเรียกStable |
| 0.2 Library/Clone Manager | savedsites/localfolders/stablefileIDs, Androidprofiles, Firefoxcontainers; saved owned Runtime Library0e61252 ผ่าน CI49023244618ครบ4/4 | Web0.2.1 candidatef1ผ่าน local built310/upgrade163/viewport309 หลังแก้retryและnative touch target; branch/PR/main functional CI9/9และPreview303ผ่านแล้ว; formalReleaseรอf1duration30/60/120 ผลa9/2fเก่าคงไว้ ไม่แยก external cookie store |
| 0.3 Parallel Runtime | coordinator/libraryต้นแบบผ่านCI4/4; releasedb8soak30minผ่าน2,014assertions/8Workers/240saves | f1 independent30/60/120min49030085551และb8 independent60/120min49027015675/49023945763กำลังรัน; ยังต้องตรวจfull duration/artifacts ไม่ใช้checkpointระหว่างรอบแทนผลสำเร็จ |
| 0.4 Virtual Installation/Storage | atomicVFS/hash/backup/scopeddelete; sourcepackageprototype7e5cc2ผ่าน55host/251browser; เพิ่ม222assertionsconcurrentwritersผ่านและreviewแล้ว | Downloadต้นแบบ74ff831ผ่านactual4CIและrootreviewแล้ว; productionintegrationยังต้องตรวจแยก; metadata backuplocal67host/282browserและexistingLibrary644ผ่านแล้ว แยกCIยังไม่ผ่าน; download≠installed≠runnable |
| 0.5 Web/PWA | PWA/ownedWASM/library/sessionlabรวมmainและstaticdeploymentแล้ว | physicalSafari/PWA/OSrestart/eviction, optionalmoduleproofและcompatibilitymatrixต่อรุ่น |
| 0.6 Roblox | officialWebPlayrouteตรวจแล้ว;ไม่มีWutRobloxruntime | authorizedaccount/actualgameplay/input/audio/returnตามeligibility; iOSไม่อ้างรองรับเมื่อทางการไม่รองรับ |
| 0.7 Android Virtual Runtime | feasibilityboundaryและrestrictedWASIprototypeเท่านั้น | optionalowned/licensedguest+APK, realinstall/start/display/input/isolation/resourcecost; ไม่มีDRM/PlayIntegritybypass |
| 0.8 Desktop Runtime Research | ยังไม่ได้พัฒนา | ownedprogram/architecture/graphics/input/filesystemsecurity;ไม่รันEXEไม่ตรวจสอบบนhost |
| 0.9 Integration | modulesแยกกันและมีsource-boundevidence | unifiedlibrary/runtime/scheduler/download/storage/diagnostics,UIไทยอังกฤษ,RCและfailure/recoveryqualification |
| 1.0 Stable | ยังไม่ประกาศStable | scopedcompatibility/security/performance/upgradeครบ,physicaldeviceproofตามclaim;experimentที่ไม่ผ่านยังแยกไว้ |

### ขอบเขตโมดูลและเจ้าของงาน

| กลุ่ม | implementation ที่มี | สิ่งที่ยังขาด |
| --- | --- | --- |
| Core/Library/Instances | Androidcore/model/ProfileController; Webmodel,library,runtime/session | unifiedcross-runtimeinstancecatalogไม่ใช่sharedcredentials |
| Runtime/Parallel Manager | ownedOrbitWorkers/renderer,restrictedWASIhostและboundedcoordinatorผ่านCIบนbranchแยก | library integration, adapterเพิ่มและcontinuous-runtime/deviceproof; prototypeHelloไม่ใช่เกมต่อเนื่อง |
| Resource/Graphics | Android adaptive/trim/thermal; Web owned frame policy/Canvas/WebGL; optional SIMD และ isolated SAB/Atomics ต้นแบบ0f274d2ผ่าน CI49025795749ครบ4/4 | positive WebGPU compute ยังไม่ผ่านเพราะ null-adapter/API unavailable; native visibility/pagehide, physical thermal/battery และ game-only metrics ยังไม่มีผล |
| VFS/Packages/Download | OPFS/IDB/hash/revision/backup,prototypecatalogpackages | productionpackageUI,authorizedresumabledownloads,permissioncapabilityreview |
| Profile/Network/Security | WebViewMultiProfile,proxy/TLS,ownednamespaces,origincheckedmessages | physicalPWAisolationและgeneralguestsandbox;เว็บปกติสร้างexternalcookiestoreไม่ได้ |
| Session/Recovery/Diagnostics | durablemetadata,savedpausedinstances,ownerlocalreport | OS-crash/lifecyclecoverageบนอุปกรณ์จริง ไม่อ้างrestoreเป็นcontinuationสด |

[Capability CI checkpoint](docs/evidence/runtime-capabilities-ci-49025795749/README.md) เก็บ actual4ZIP/63entries/18browserreports/3hostsuites รวม2,670assertionsซึ่งมี222 repeated source-hash checks พร้อม root review และ archive ถาวร 7,984,211bytes ผลนี้เป็นต้นแบบแยก ไม่ใช่การรับรอง Web0.2.1 integration, GPU hardware, physical iOS หรือระยะ120นาที

แยกสายงานและworktreeตามAndroid,Web/PWA,Storage/Packages,Runtime/Performance,QA/Release ผู้รวมงานเป็นผู้ตรวจdiffและsourceidentityก่อนmerge ไม่แก้ไฟล์เดียวกันพร้อมกัน ไม่forcepushmain ไม่ยกเลิกbuild/testที่กำลังรัน และไม่ให้ทดลองruntimeเปลี่ยนreleaseที่ผ่านแล้ว

## งานร่วมในแต่ละช่วง

- หลายเกมใน iPad: 2/4 panes ของ runtime/หน้าเว็บที่อนุญาต, ปรับขนาด, รักษา document เมื่อสลับ, fullscreen ปกติ/มี tab strip, keyboard/mouse/trackpad/touch; ไม่รับประกัน third-party iframe หรือ OS background survival
- Storage: ข้อมูลอยู่ใน origin ของ Wut ไม่มี backend กลาง; ขอ persistent storage เฉพาะ API ที่มีและแสดงผลจริง; แจ้ง quota estimate/unsupported/eviction ตามจริง; สำรองข้อมูลผู้ใช้เลือกเอง ไม่ uploadข้อมูลเกม
- Isolation: ต้องแยก cookies/session/storage ของ external game ออกจาก namespace/file tree ของ Wut การเพิ่ม PWAหลายไอคอนยังไม่ใช่หลักฐาน cookie-store isolation
- Runtime: ตรวจ WASM, SIMD, Workers, WebGL1/2, WebGPU, SharedArrayBuffer/cross-origin isolation, WebAudio, Gamepad และ touch ก่อนใช้งาน โมดูลที่ยังไม่ implement ต้องแสดง unavailable ไม่สร้างปุ่มที่อ้างว่ารันได้
- QA: independent Android/Web CI; test shardingตามทรัพยากรจริง, ไม่ยกเลิกงาน build/test/release เดิม; offline launch, update migration, persistence, crash recovery, fullscreen/multitasking และ memory pressure เท่าที่สภาพแวดล้อมพิสูจน์ได้
- Deployment: Cloudflare Free static assets เท่านั้น; preview/productionแยก, ย้อนกลับไป deployment เดิมได้, ตรวจไฟล์ runtime/hashก่อนใช้; ไม่แก้โปรเจกต์อื่น ไม่สร้าง KV/database/Durable Objects/paidบริการ

## สถานะและแหล่งหลักฐาน

[PROJECT_STATUS.md](PROJECT_STATUS.md) บันทึก source/branch/commit/run/artifact/ข้อผิดพลาดและขั้นถัดไป [docs/UPDATES.md](docs/UPDATES.md) ระบุ Android release gate ปัจจุบัน ทุก release ต้องเชื่อมผลกับ sourceที่เผยแพร่จริงและรักษาผลล้มเหลวเดิมไว้ Real Google login/แมตช์เกม/Safariอุปกรณ์จริงที่ไม่ได้รันต้องแสดง Not Tested อย่างชัดเจน

## ผลตรวจช่องทางทางการล่าสุด — Roblox

วันที่13ธันวาคม2026 ตรวจ [Roblox Web Play Beta](https://en.help.roblox.com/hc/en-us/articles/56268653893524-Play-Roblox-in-Your-Web-Browser-Web-Play-Beta) และ [ประกาศ Public Beta วันที่1ธันวาคม2026](https://devforum.roblox.com/t/web-play-public-beta-now-rolling-out/5011667): ช่องทางทางการรองรับ Chrome บน Windows/macOS/Android ตามสิทธิ์บัญชีและอุปกรณ์ ผู้ใช้กด Play in browser จากเว็บ Roblox เอง ขณะนี้ Roblox ระบุว่ายังไม่เปิดบน iPhone/iPad/Safari ดังนั้นการเพิ่ม Wut ไป Home Screen ไม่ทำให้ช่องทางนี้รองรับ iOS โดยอัตโนมัติ Wut ยังไม่ได้ทดสอบบัญชี/เกม Roblox จริงและไม่แก้ eligibility, browser identity หรือ security controls

สำหรับพื้นที่จัดเก็บใช้ [นโยบาย WebKit](https://webkit.org/blog/14403/updates-to-storage-policy/) และ [OPFS ของ WebKit](https://webkit.org/blog/12257/the-file-system-access-api-with-origin-private-file-system/) เป็นข้อจำกัดตั้งต้น แต่เลือก backend จาก API ที่ตรวจพบจริงและทดสอบ readback ไม่ใช้หมายเลข Safari เป็นหลักฐานว่าการเก็บข้อมูลสำเร็จ ค่า quota เป็นค่าประมาณและอาจถูก OS/browser ล้างได้

## Wut Keyboard และการเชื่อมกับ WutOS

Wut Keyboard เป็นแป้นมาตรฐานสำหรับทุกผลิตภัณฑ์ Wut ใช้ [ข้อกำหนดกลางแบบมีเวอร์ชัน](https://github.com/thanawutmalirum29-creator/WutOS/tree/main/keyboard) และ [วิธีทดสอบแต่ละแพลตฟอร์ม](docs/KEYBOARD_OVERLAY.md) คงแป้นภายในเป็นค่าเริ่มต้นในช่องที่รองรับ ให้ผู้ใช้เลือกแป้นระบบได้ และตรวจการปกปิดช่องรหัสผ่าน การย้ายโฟกัส และการยกเลิกคำสั่งขณะสลับแท็บ

ก่อนประกาศรองรับบทบาทเบราว์เซอร์หลัก ให้ทดสอบการเปิดลิงก์จากแอปอื่นและการเปลี่ยนค่า default ด้วย APK ที่ลงนามจริง ตรวจการย้ายข้อมูลจากรุ่นเสถียรล่าสุด แล้วตรวจการรับรุ่นผ่าน Wut Update Center และ AOSP import โดยคง Application ID และกุญแจเดิม
