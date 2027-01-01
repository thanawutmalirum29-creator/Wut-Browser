# Wut Browser v0.7.0 · candidate

- รองรับหน้าต่างลอย WutFlow/WP และการสลับแท็บโดยตรวจสิทธิ์และเฟรมจริง ไม่ลดการป้องกันข้อมูลส่วนตัว
- ปรับเวลารอเริ่ม Chromium ให้สอดคล้องกับ preflight โดยคงเส้นตายการจับภาพ/การตรวจสุขภาพเดิม พร้อมรักษาสาเหตุข้อผิดพลาดสำหรับ CI
- เจ้าของอนุมัติ 2 ม.ค. 02:29 ICT ให้ออก 0.7.0 (Android code 46) ทันที โดยข้ามชุดทดสอบที่เหลือในการเผยแพร่ครั้งนี้. คงการสร้างทุกแพลตฟอร์ม การตรวจ metadata, APK signer และ SHA-256; CI ทั้งชุดและ signed install-over ยังไม่ยืนยัน รวมถึง Redfinger/iPad จริง. ผลทดสอบเดิมไม่ใช่ผลผ่านบนคอมมิตแพ็กเกจ.

---

# Wut Browser 0.6.9 · แก้การแชร์ทั้งโทรศัพท์ (candidate)

แก้การพักแอปฝั่งรับและเชื่อมกลับซึ่งเดิมส่ง videoStop/leave ไปยกเลิกสิทธิ์ MediaProjection โดยไม่ตั้งใจ; เปิด stream ใหม่ใน consent เดิมที่ยังใช้ได้ (ไม่เกิน 90 วินาทีที่ไม่มีคำขอ และ 30 นาทีรวม) โดยตรวจสิทธิ์ใหม่และไม่เก็บ token ข้ามการปิดแอป. แก้การขอเฟรมใหม่เมื่อจอนิ่งด้วยการเปลี่ยน Surface ของ VirtualDisplay เดิม, ตรวจอายุ anchor และพื้นที่สัมผัสจริงของ WutFlow โดยไม่ลดการป้องกันหน้าจอระบบ/ส่วนตัว. เพิ่ม regression tests ฝั่งเว็บ JPEG/H.264 และ Android host. ยังต้องตรวจ Redfinger/iPad จริง.

เจ้าของอนุมัติ 29 ธ.ค. 18:16 น. ลงลายเซ็นทันทีหลัง PR #65 ผ่าน targeted JPEG/H.264, Web CI/runtime, projection, Android build/unit/lint/API 35, desktop/cloud; device suite ผ่าน 70 ข้าม 8 ตก 1 ที่ปุ่มเริ่มเกมสองจอเดิม. ข้ามการรันชุดใหญ่ซ้ำ, timed Cloud, signed install-over เฉพาะรุ่นนี้; ตรวจไฟล์และลายเซ็นครบก่อนเผยแพร่.

# Wut Browser 0.6.8 · แชร์ทั้งโทรศัพท์ (candidate)

[แผนและวิธีใช้](docs/FULL_DISPLAY_SHARE.th.md) — แยก consent ชั่วคราวจากแชร์รายแอป, JPEG/H.264, ป้าย transport, Home/Back และแตะ/ลากบนแอปทั่วไป. Browser fixture และ synthetic AVC ผ่าน; Android/Redfinger จริงยังไม่ยืนยัน.

# Wut Browser 0.6.7 · แก้การเริ่มวิดีโอ Redfinger

ภาพจริงของผู้ใช้ 0.6.6 แสดง snapshot 960×540; capture 2,016ms, round-trip 2,162ms แม้เจ้าของกดสตรีม. ตรวจพบ source-level defect: callback resize ปิด MediaProjection เมื่อจอเปลี่ยนแนว และ fallback ล็อก snapshotOnly จนเปิดแท็บใหม่. แก้ใช้ virtual display เดิมและ encoder ใหม่เมื่อหมุนจอ, แยก token ของ grant จาก encoder epoch, ยอมรับการอนุญาตใหม่ที่ชัดเจนในแท็บเดิม, แจ้งเหตุผลฝั่ง host และ receiver, เริ่มรับ video ก่อนยิง anchor capture. TypeScript และ browser synthetic video/quality/touch/fallback/reapproval ผ่าน; ยังไม่ได้พิสูจน์ต้นเหตุบน Redfinger จริงหรือ FPS จริง.

เจ้าของอนุมัติ 28 ธ.ค. ให้ข้ามเทสต์ปุ่มเริ่มเกมสองจอที่ตกซ้ำ 1 รายการ (ผ่าน 70 ข้าม 8 ตก 1) แล้วสร้าง/ลงลายเซ็น Stable 0.6.7 (43) ทันที ผล Web/Cloud/Desktop และ Android build/unit/lint/งานอื่นผ่านใน PR #63; ไม่ได้ยืนยันการทดสอบซ้ำบนคอมมิตแพ็กเกจ, timed Cloud หรือ signed upgrade. คงตรวจลายเซ็น, SHA-256, แพตช์จาก 0.6.6, แพ็กเกจและเว็บหลักครบถ้วน. ยังไม่ยืนยันบน Redfinger จริง.

# Wut Browser 0.6.6 · งานแก้สตรีม Android Performance

ผู้ใช้รายงาน 1.2 FPS ที่ 960×540 และภาพหายชั่วคราวหลังบูสต์ใน Hay Day + WutFlow. เพิ่ม capture batch สำหรับหน้าต่างที่อนุญาตแยกกัน ลดการคัดลอกภาพก่อนรวม JPEG คุมจังหวะที่ขอบ API 334 ms (Android Accessibility จำกัดการขอภาพต่อหน้าต่างอย่างน้อย 333 ms) และแยก transient wait จากหน้าต่างถูกป้องกันหรือหลุดสิทธิ์. โหมด Boost คงความละเอียดที่เลือก ไม่ลด JPEG หรือความละเอียดอัตโนมัติ; ขอเฟรมถัดไปทันทีที่พร้อมและแสดงเวลา capture/round-trip. Native JPEG ที่รองรับเจรจาได้ 15 FPS โดยคง 10 สำหรับรุ่นเก่า; WebRTC ใช้เพดานโฮสต์ที่รองรับ. ยังไม่เผยแพร่และยังไม่ได้วัด Redfinger จริง.

## วิดีโอต่อเนื่อง Redfinger + WutFlow
เจ้าของเลือกเพิ่ม MediaProjection ทั้งจอแบบยินยอมแยกชั่วคราว (Android 14+) สำหรับเครื่องรับที่จับคู่และเกมที่อนุญาตเท่านั้น. เข้ารหัส H.264 ผ่าน MediaCodec แล้วถอดด้วย WebCodecs ผ่านช่องทาง peer ที่เข้ารหัสเดิม; ไม่บันทึกไฟล์หรือเสียง. ปุ่มลอยเลือก 15/30/60 FPS และด้านยาว 640/960/1280/1920 ตาม encoder ที่รองรับ แสดง FPS ที่วาดจริงแยกจากเป้าหมาย; ไม่ลดคุณภาพเอง. เปลี่ยนขนาดบน virtual display เดิมพร้อม epoch/keyframe ใหม่; ถ้า encoder ไม่รองรับหรือสิทธิ์สิ้นสุดกลับสู่ snapshot ที่ได้รับอนุญาต. ทดสอบตัวรับด้วย H.264 สังเคราะห์ 30 FPS และ host จำลอง: เล่นจริง, แตะตรงตำแหน่ง, เปลี่ยนค่าและกลับ snapshot โดยไม่เปิดแท็บใหม่ ผ่าน. ยังไม่ยืนยัน FPS หรือการอนุญาต MediaProjection บน Redfinger จริง. เจ้าของขอข้าม 3 ชุดทดสอบจำลองที่เหลือแล้วเผยแพร่ 0.6.6; ผล Android build/unit/lint และ Web CI/runtime ผ่านจาก PR ก่อนข้าม.

# Wut Browser 0.6.5 · งานพัฒนาปุ่มภาพและ FPS

ปุ่มลอย ⚡ ปรับจอที่เลือกเท่านั้น เลือก FPS และความละเอียดจากความสามารถที่โฮสต์ประกาศ ตัดเวลารอซ้ำของการรับภาพแอป Android; จำกัดโฮสต์หน้าต่าง Accessibility ที่เป้าหมาย 3 FPS และจอ Native อิสระที่ 10 FPS. WebRTC ใช้ค่าที่โฮสต์รองรับ (สูงสุด 60 FPS ในระบบที่รองรับ); Snapshot เว็บสูงสุด 10 FPS. ตัวเลขเป็นเป้าหมาย ไม่ใช่การรับประกันผลบนเกมหรือ Redfinger. เจ้าของขอข้ามชุดทดสอบเพิ่มเติมและลงลายเซ็นทุกแพลตฟอร์มตามขั้นตอนเผยแพร่ 0.6.5; ยังรอผลแพ็กเกจและเว็บจริง.

# Wut Browser 0.6.4 · Hay Day + WutFlow

เพิ่มการเสนอเลือก WutFlow ทางการเมื่อเจ้าของอนุญาตแชร์ Hay Day และประกอบภาพจากหน้าต่างสองแอปที่ยืนยันแล้วบน Android 14+ โดยไม่แชร์ทั้งเครื่อง ผู้ใช้ขอข้ามการทดสอบเพิ่มเติมเพื่อสร้างและลงนาม 0.6.4 (40) ทุกแพลตฟอร์ม ยังไม่ได้ยืนยันผล Redfinger จริง ดู [วิธีตรวจรับ](docs/WUTFLOW_OVERLAY_TH.md) และ [ขั้นตอนเผยแพร่](docs/RELEASE_PIPELINE.md)

# Wut Browser 0.6.3 · จอเกมและการเชื่อมต่อ

ใช้รหัส Android 39 ต่อจาก 0.6.2 (38) เจ้าของขอให้ข้ามการทดสอบทั้งหมดในการแพ็กและลงนามรุ่นนี้ ผลตรวจระหว่างพัฒนาแยกจากรุ่นเผยแพร่ ดู [ขั้นตอนเผยแพร่](docs/RELEASE_PIPELINE.md) และ [วิธีอัปเดต](docs/RELEASE_NOTES.md)

- Android และ Web/PWA ตรวจปุ่มเกมในผังเดิมตลอดคำสั่ง รวมถึง **เริ่มเกม** และ **เล่นกับเพื่อนอีกครั้ง** การขยายจอยังใช้ได้เมื่อเลือกเอง
- Android จัดจอ Local แนวตั้งที่กำหนดขนาดไว้ตั้งแต่ 5 จอขึ้นไปตามพื้นที่ว่าง เช่น พื้นที่ 360 × 520 dp สำหรับเกม 360 × 800 จำนวน 7 จอ จะแบ่งเป็น 4 + 3 โดยคงขนาดหน้าเกม ปุ่มลอยหลบแถบควบคุมเมื่อมีพื้นที่
- เมื่อเปิดชุดจอที่ต้องกู้หน้า Wolvesville หลายหน้าใน Android ระบบเริ่มกู้หน้าทีละแท็บห่างกันอย่างน้อย 500 มิลลิวินาที แท็บที่กำลังเล่นใช้การเชื่อมต่อเดิม ไม่มีการรีโหลดทั้งชุดหรือลองซ้ำอัตโนมัติ

## เมื่อเกมขึ้นข้อความตรวจอินเทอร์เน็ตหลายจอ

เปิด **เมนู → เครือข่ายและตรวจการเชื่อมต่อ** ภายใน 60 วินาที ดูหมายเลขจอ Local ที่มีปัญหา แล้วดูเหตุการณ์ของแท็บนั้นเพื่อตรวจว่าข้อผิดพลาดมาจากเว็บหลักหรือไฟล์ย่อย

- ถ้าหลายจอขึ้น DNS, เชื่อมต่อไม่ได้ หรือหมดเวลา ให้ตรวจเส้นทาง Android รวมถึง VPN หรือ Proxy ที่ตั้งไว้ โปรไฟล์แยกข้อมูลการเข้าใช้ แต่ใช้การตั้งค่าเครือข่ายของแอปร่วมกัน
- HTTP 429 หมายถึงปลายทางจำกัดคำขอ ส่วน HTTP 5xx หมายถึงปลายทางตอบข้อผิดพลาด พักก่อนกดลองใหม่ทีละจอและตรวจชื่อปลายทางที่เกี่ยวข้อง
- ตัวนับอ่านจากเหตุการณ์ที่ WebView แจ้ง อาจรวมคำขอจากแคชและตรวจไม่ครอบคลุม WebSocket หรือ Service Worker จึงอาจเห็นศูนย์แม้เกมหลุด ค่าหน่วงของบริการเครื่องระยะไกลวัดคนละเส้นทางกับเกม

# Wut Browser 0.6.2 · หน้าตาเกมมิงและการควบคุมหลายจอ

รวม Strict Profile Isolation ใน 0.6.2 ก่อนเผยแพร่ ดู [สถาปัตยกรรม](ARCHITECTURE.md) และ [ผลทดสอบแยกตามเอนจิน](docs/TEST_RESULTS.md) รุ่นรวมข้ามการทดสอบตามคำขอ ตรวจลายเซ็นและไฟล์เผยแพร่ตามเดิม

ปรับ Android, Web/PWA, Desktop และตัวรับ Cloud ให้ใช้สีและการจัดกลุ่มเดียวกัน เพิ่มทางลัดแสดงทุกจอ แถบหมายเลขจอ ปุ่มเกมแบบตารางและการวินิจฉัยคำขอย้อนหลัง 60 วินาที ตัวนับแยกคำสั่งเครื่องรับออกจากการโหลด WebView และไม่ส่งคำขอทดสอบไปยังเว็บไซต์

เจ้าของขอเผยแพร่ Stable 0.6.2 (38) ทุกแพลตฟอร์มโดยข้ามชุดทดสอบ การสร้างและลงนามแพ็กเกจไม่ได้ยืนยันการอัปเดตทับหรือการเล่นเกมบนอุปกรณ์จริง ดู [ขั้นตอนเผยแพร่](docs/RELEASE_PIPELINE.md)

## Wut Browser 0.6.1 · คืนแท็บที่จับคู่และปรับเมนู

เพิ่มทางลัดการตั้งค่า แยกสวิตช์กรองโฆษณากับการบล็อกตัวตรวจสอบรายแท็บ Web/PWA เก็บข้อมูลเชื่อมต่อแท็บที่เข้ารหัสไว้กับสิทธิ์ของโฮสต์เดิม และขอให้แตะก่อนเปิดหลังเริ่มแอปใหม่ Android บันทึกการตั้งค่าและข้อมูลโฮสต์ที่รองรับก่อนเปิดตัวติดตั้ง ดู [วิธีอัปเดตและข้อจำกัด](docs/RELEASE_NOTES.md)

เจ้าของขอเผยแพร่ Stable 0.6.1 (37) ทุกแพลตฟอร์มโดยข้ามการทดสอบ ดู [ขั้นตอนประกอบแพ็กเกจ](docs/RELEASE_PIPELINE.md) การสร้างแพ็กเกจไม่ยืนยันการกู้ข้อมูลบนอุปกรณ์จริง

# Wut Browser 0.6.0 · เพิ่มจอเกมจากแท็บเดิม

[วิธีเพิ่มจอ](docs/ANDROID_GAME_MANAGER.md) · [การเผยแพร่](docs/RELEASE_PIPELINE.md)

เลือกชุดที่โฮสต์อนุญาตตามเกมและอุปกรณ์ที่จับคู่ ขอจอเพิ่มได้จากหน้าต่างที่มีสิทธิ์ควบคุม เจ้าของยืนยันการสร้างโปรไฟล์และสิทธิ์แชร์บน Android เท่านั้น การส่งคำขอไม่ให้สิทธิ์ shell หรือ SU

การทดสอบเฉพาะส่วนที่เปลี่ยนแปลงใช้ AppShareTest, GameManagerTest และ sharedAppsBrowserTest ผ่าน Chromium และ WebKit กับโฮสต์จำลอง ตรวจการเปลี่ยนจากหน้าต่างเดียวเป็นสองจอแล้วเพิ่มจอที่สามโดยคงแท็บเดิม ขอบเขตนี้ไม่รวมการใช้งานบน iPad จริง เกมจริง และการสร้างโปรไฟล์ผ่านหน้าจอของผู้ผลิตมือถือแต่ละราย

# Wut Browser 0.5.9 · Android Game Manager

[PR #59](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/59) · [คู่มือ](docs/ANDROID_GAME_MANAGER.md) · ไม่รวมใน Stable 0.5.8

เพิ่มโปรไฟล์แยกผ่านหน้าของ Android, Shizuku หรือ SU ตามสิทธิ์ที่เจ้าของอนุมัติ จอส่วนตัวใช้ ADB เท่านั้น แยกสิทธิ์พิมพ์ของเครื่องรับจากสิทธิ์แตะ และปรับการเชื่อมต่อหลายแท็บบน Android Host

[ผลอีมูเลเตอร์ชุดแรก](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/50335519485) ทดสอบสองจอด้วย Counter บน Android 11–16 หลักฐานนี้ไม่ครอบคลุมการเล่นเกมจริง การอนุมัติผู้ดูแลโปรไฟล์งานกับผู้ให้สิทธิ์ Root ของแต่ละค่าย หรือการอัปเดตทับด้วยคีย์จริงของรุ่นนี้ เจ้าของอนุมัติการสร้างแพ็กเกจทันทีตาม[ขั้นตอนเผยแพร่](docs/RELEASE_PIPELINE.md) แล้ว

[การเปิด Wolvesville สองแท็บ](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/50340109461) ใช้เว็บไซต์ทางการก่อนลงชื่อเข้าใช้ใน Android 17 จำลอง แท็บทั้งสองส่งภาพได้ โฮสต์เปิดการเชื่อมต่อพร้อมกันสูงสุดที่สังเกตได้ 12 จาก 192 และไม่พบ HTTP 5xx ในเหตุการณ์ที่ WebView รายงาน พบการเริ่มเชื่อมต่อไม่สำเร็จสะสม 3 ครั้ง ยังระบุไม่ได้ว่าเป็นคำขอใดหรือเกี่ยวข้องกับ code500 บนเครื่องผู้ใช้หรือไม่

# Wut Browser 0.5.8 · บล็อกโฆษณาภายนอก

เปิดหรือปิดได้ใน **ตั้งค่า → บล็อกโฆษณาภายนอก** ค่าเริ่มต้นเปิด ตัวกรอง WebView และ Desktop ใช้ข้อมูลโดเมน EasyList ที่รวมไว้ในรุ่นนี้ GeckoView ใช้การป้องกันตัวติดตามในตัว แท็บเว็บ Cloud ใหม่ส่งค่าตัวเลือกให้โฮสต์รุ่นที่รองรับ ดู [ขอบเขตและวิธีอัปเดต](docs/RELEASE_NOTES.md)

รุ่นนี้แยกจากงาน Android Game Manager และคีย์บอร์ดแชร์แอป ใช้ขั้นตอนประกอบแพ็กเกจที่ระบุใน [การเผยแพร่](docs/RELEASE_PIPELINE.md) ตามคำสั่งให้ข้ามการทดสอบของรุ่นนี้

# Native Multi-Instance · work/native-multi-instance

**18 ธันวาคม 2569 · ประมาณ 95% ของงานพัฒนาตามขอบเขตที่ส่งต่อ** ประเมินจากงานที่ทำและผลตรวจสั้นใน [ผลรายรุ่น](native/RESULTS.md) ตัวเลขเป็นค่าประมาณสำหรับวางแผน ยังไม่มี Master Task ราย Phase ฉบับเต็มหรือการตรวจรับ Stable ในสาขา ดู [ขั้นตอนใช้งาน](native/README.md) และ [ตัวเลขรายจอ](native/counter-scale.json)

| งาน | ประมาณ | ยืนยันได้แล้ว | ขอบเขตที่ยังเหลือ |
| --- | ---: | --- | --- |
| Emulator และ Virtual Display | 98% | KVM บน Android 11 เปิด 18 จอใน 9 AVD และ Android 15 กู้หลังตัด ADB และรีบูต AVD แรกโดยจอที่สองทำงานต่อ | ความต่างของ ROM และเพดานที่ขึ้นกับเครื่อง |
| แยกข้อมูล อินพุต และกู้จอ | 95% | เก็บ marker และยอดแตะข้าม restart, ระบุ UID ครบ 4/4 บน Android 15, หยุดภาพเมื่อปิดจอหรือเปิด task ต่าง UID และหยุดโปรไฟล์ที่ดูอยู่ เปิดใหม่แล้วข้อมูลเดิม | การเปลี่ยนหน้าต่างแบบอื่น และหน้าจอล็อกที่มี PIN |
| ขยาย 1/2/4/8/12/16+ จอ | 99% | [สลับ 18 → 16 → 12 → 8 → 4 → 2 → 1 → 18](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/50312070175) ผ่านทั้ง Chromium และ WebKit รหัสภาพตรงครบ ไม่มี Counter หยุด | ยังไม่มีผลเพดานฮาร์ดแวร์ ภาพ WebKit ในผัง 18 จอรอบล่าสุดได้ 12–15 ภาพต่อจอในประมาณ 10 วินาที |
| Android Non-root | 96% | ADB shell UID 2000 สร้างโปรไฟล์และรับภาพได้ กู้ ADB สองจอบน Android 11 และ 15 ได้ เปิดเมนู WebView ถึงช่องรหัสได้บน API 35 และ 37.0 | ต้องอนุมัติ ADB และโปรไฟล์ก่อนใช้งาน หากระบุ UID ไม่ได้ แอปทั่วไปดูอย่างเดียว |
| Root | 90% | ใช้ AOSP su สร้างโปรไฟล์และอ่าน zRAM บน Android 11 และ 15 คง SELinux Enforcing งบจำนวนจอและ RAM ปฏิเสธการเปิดเกินกำหนดโดยจอแรกทำงานต่อ | ยังไม่มีผล GPU, su ของ ROM อื่น และผลการทดสอบภายใต้ภาระสูงของอุปกรณ์เหล่านั้น |
| Desktop และ Multi-Host | 94% | Electron Linux เทียบภาพ Counter สองจอพร้อมกันและพักแยกกันได้ Windows สลับผัง 1–18 จอด้วยภาพจำลอง, สอง broker ในเครื่องเดียวแยกกุญแจและใช้ผังร่วมกันกับ Counter บนสอง AVD ถอนสิทธิ์ WSS แยกกันได้ | Windows ต่อกับ Android และ LAN ต่างเครื่อง |
| Web และ iPad PWA | 94% | WebKit กับ Chromium รับภาพ 18 จอที่ขนาด iPad ผ่านการจัดวางแป้นพิมพ์ 6 ขนาด สลับโปรไฟล์แล้วไม่ค้างรายการโฮสต์และตรวจ PWA บน Linux | ไม่มีผลติดตั้งบน iPadOS จริง และ Firefox มีข้อจำกัดในการจำลองออฟไลน์เมื่อดัก request |

**สถานะส่งตรวจ** ผ่านการตรวจสั้นในทั้ง 7 ด้านภายใต้ข้อจำกัดในตาราง ค่ารวมปัดจากค่าเฉลี่ยเท่ากันทั้ง 7 ด้าน ไม่ใช่คะแนนความพร้อมสำหรับเล่นเกมหรืออัตราผ่านการตรวจรับ

เจ้าของให้ข้ามเครื่องจริงและการทดสอบ 30/60/120 นาที ผล Counter และ mock แยกจากการเล่นเกม ไม่มีการแก้ APK เกมหรือข้ามการป้องกัน เจ้าของอนุมัติให้รวมและออก Stable 0.5.7 ทุกแพลตฟอร์มโดยข้ามชุดทดสอบรอบเผยแพร่ คงการตรวจลายเซ็นและไฟล์ตาม [ขั้นตอนเผยแพร่](docs/RELEASE_PIPELINE.md) ตรวจไฟล์ Android 0.5.6 (32) ทั้งห้าแบบแล้ว แฮช ชื่อแพ็กเกจและลายเซ็นตรงกับรุ่นฐาน รุ่น 0.5.7 (33) คงระบบอัปเดต โปรไฟล์และโหมด Local/Cloud เดิม ข้ามการทดลองติดตั้งทับด้วย APK ที่เซ็นจริง ตรวจผลการเผยแพร่ได้ที่ [GitHub Releases](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest)

**ผลก่อนสั่งข้ามชุดทดสอบ** [Native รุ่น 0.5.7](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/50316180872) ผ่านงาน Counter เมนู Android 35/37.0 และ Windows ภาพจำลอง [การตรวจ PR](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/50316252092) ไม่ผ่านครบ มีสี่งานที่พบปัญหาก่อนเปลี่ยนขอบเขต ได้แก่ การดึงไฟล์เว็บเก่าเพื่อเทียบโหมดเต็มจอ Windows ตัวแปรที่หายไปในการตรวจภาพรอง เกณฑ์ความละเอียดเดิมบนเครือข่ายช้า และ Cloud หนึ่งจอที่ได้เครื่องคนละรุ่น ปรับชุดตรวจสามจุดแรกแล้ว ยังไม่มีผล GitHub ซ้ำครบทั้งสี่งาน เปอร์เซ็นต์ทั้งเจ็ดด้านคงเดิม

# Wut Browser 0.5.6 · Live Cloud picture controls

Web and PWA use one capture target per Cloud tab. The shell applies height changes on the existing session to one screen, a selection or all visible streams. Android Snapshot targets 720p in automatic mode on the web. Optional touch priority requests 480p on secondary screens. Data budgets and manual targets retain precedence. Shared Android app windows advertise an optional long-edge limit on the existing grant.

Run the focused checks with a built web/dist and WUT_RECEIVER_ENGINE set to webkit or chromium using `node web/tests/multi-quality.mjs`. The test measures synthetic JPEG dimensions, frame requests, gestures and session continuity. It does not predict game FPS or physical device performance. See [release controls](docs/RELEASE_PIPELINE.md) for Android 0.5.5 (31) → 0.5.6 (32) and the other platforms.

# Wut Browser 0.5.5 · Shared game tabs

Android 14+ hosts keep a separate approval for each receiver and migrate the previous single approval. Android, Web/PWA and Desktop show games as tabs and recheck access against the same device. The scanner checks saved pairings on launch. Reusable QR invitations have no time limit.

The owner requested checks limited to these changes and a Stable release. The [release controls](docs/RELEASE_PIPELINE.md) cover Android 0.5.4 (30) → 0.5.5 (31) and the other four packages. Focused testing uses simulated windows. Physical gestures, Roblox gameplay, timed Cloud Play and signed installation remain untested.

# Wut Browser 0.5.4 · iPad, QR and app sharing

New tabs on tablets reserve separate space for Wut Keyboard. The launcher and new tab dialog link to Wolvesville. The full-screen QR scanner supports the camera and image files. Android hosts can open approved apps and change a receiver’s permissions. Protected windows remain private. Games without accessible controls can use a separate web tab on the selected host.

The owner approved publication after checks limited to the affected features. Use the [release controls](docs/RELEASE_PIPELINE.md) for 0.5.3 (29) → 0.5.4 (30). This release skips timed runs, signed installation and physical device checks. Verify the packages, Pages and QR service against the signed release.

# Wut Browser 0.5.3 · [PR #57](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/57)

Web/PWA opens in the tab view and preserves each game's viewport when the layout changes. WUT2 supports reusable invitations, individual revocation and resuming an interrupted pairing. Android 14+ hosts can grant view or control access to selected apps per receiver. Custom game surfaces can lack accessible actions.

Use the [release controls](docs/RELEASE_PIPELINE.md) for Android 0.5.2 (28) → 0.5.3 (29). The owner approved packaging only for this release. App tests, timed Cloud Play and the signed install-over were skipped in the release workflow. Verify signing, package digests, GitHub Latest and the live Web archive. The [physical device checklist](docs/PR57_DEVICE_CHECKS.md) is for after publication.

# Wut Browser 0.5.2 · QR pairing

The primary site forwards sealed WUT2 requests to its fixed relay through a same-origin Pages Function. Web pairing handles a starting host or a lost acknowledgement. Desktop sends the same binary media type as Android. The scanner Worker can also accept older Desktop requests. Its deployment is independent of Pages.

Use the [release controls](docs/RELEASE_PIPELINE.md) for the signed update from Android 0.5.1 (27) to 0.5.2 (28).

# Wut Browser 0.5.1 · Stable update

Android keeps each game’s viewport steady during a quick action, checks for a consistent target across two samples and reports the last result per tab. The replay matcher accepts a subdued icon only in its expected position beside a label. Quick actions do not request the Wut keyboard. Real input taps still open it.

Local checks cover moving and delayed buttons, single presses, split layout and status text. Offline Replay recognition improved from 24 to 42 detections on the same 42 cropped frames. These frames include adjacent samples of the same screens. No recordings are included in the repository. Live games and remote phone rendering still need on-device verification.

See [release controls](docs/RELEASE_PIPELINE.md) for Android 0.5.0 (26) → 0.5.1 (27). Confirm GitHub Latest and the live Web pin before reporting publication.

# Wut Browser 0.5.0 · Stable update

Android System WebView hosts can share the Local Wolvesville panes in their grid with one paired Android, web or desktop receiver. The host retains the session and can approve one additional screen per request. Access stops on host pause or revocation. The Android game menu checks each screen, offers manual verification and can reload a selected game. Zoom is locked in the app and each pane uses its own dimensions.

Focused local checks cover simulated screen requests, reconnects, view-only access, pane sizing, health signals, zoom and package metadata. A Chromium fixture starts with 12 screens and recovers a 13th after a lost reply. No physical device pair, Redfinger, live match or signed upgrade test was used.

Follow [release controls](docs/RELEASE_PIPELINE.md) for 0.4.9 (25) → 0.5.0 (26) and the live Web pin. Follow the decimal carry rule in scripts/android_versions.py for later releases.

# Wut Browser 0.4.9 · Stable update

[PR #54](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/54) checks each open game tab in sequence. Visible panes temporarily use the full grid. Background tabs keep the private display path. The image matcher uses only local, in-memory data.

Focused local checks on the Android changes passed. RoomControlsTest covered nine cases, RoomGestureTest five, RoomMenuLocalTest four and FlickerTest two. These include 17 simulated targets, a 12-pane Compose layout and anonymous button masks. A separate offline Chromium check sent rendered pixels to RoomVision at five viewport sizes. No live match, physical device, Redfinger session or production-signed installation was tested.

Android code 25 uses the five published 0.4.8 (24) packages. See [release controls](docs/RELEASE_PIPELINE.md) and confirm [Latest](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest) and the production Web pin before claiming publication.

# Wut Browser 0.4.8 · Stable update

[PR #53](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/53) extends all four Android game buttons to every open Wolvesville tab. The [focused API 37 run](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49993120054) on 6e7d5c4 used offline HTML and a canvas mask in WebView 145. Three hidden invitations were accepted in four game tabs. No live game or physical phone was used. The Cloud receiver checks used a simulated Host.

The [release controls](docs/RELEASE_PIPELINE.md) bind the focused packaging run to the 0.4.7 production pin commit. Android uses versionCode 24 with the same app ID and signing identity. Confirm [Latest](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest) and the production web pin for publication status.

## 0.4.7 · Published

[PR #52 handoff](docs/HANDOFF_047.md) covers Android guest tabs, shared apps, local tests and release recovery.

The Web launcher checks build identity independently of the version and activates updates after confirmation. See [release notes](docs/RELEASE_NOTES.md) for pairing and data retention and [local results](docs/WEB_047.md) for the test scope. Android dev.wut.browser code 23 keeps the existing production key and uses the five verified 0.4.6 (22) bases. Publish Web, Android, Windows, Linux and Cloud Host together. The [one-time packaging approval](docs/RELEASE_PIPELINE.md) applies only to the specified parent and exact squash title for #52. Close retires a dedicated session. Its number can be reused with a fresh identity. Legacy single-profile Android hosts still share site storage within their paired receiver. Check GitHub Latest and the production pin for publication status.

## 0.4.6 · Stable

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

# Wut Browser — project status

Updated: 2026-12-15 10:09 Asia/Bangkok.

**Progress52% (11/21 original rubric), Agents4/4.** Current Desktop/Cloud P0 candidate is not accepted and has not moved main.

| Area | Current evidence |
| --- | --- |
| Published Preview | v0.2.1-preview at eefcbb04; release49446128395 succeeded,19 public assets verified |
| Stable / production Web | v0.2.0 /0.3.5 unchanged |
| P0 fullscreen | Native Escape/F11 and always-above-game exit surface implemented; actual Windows20-cycle acceptance pending |
| P0 keyboard | Hardware default, optional deck, stale-ACK/IME target ownership and sticky secret-field protection implemented; native/physical acceptance pending |
| P0 connection | Durable consent-bound authority, replay fencing and worker lifetime lock implemented; user's actual a6eabf/session6 cause still unconfirmed |
| Verified bounded work | Independent Host11/11, bounded TCP/startup4/4, focused Desktop/input tests and Web build passed; setup limits explicitly separate |
| CI to inspect | Existing gates plus original-source/candidate Windows comparison, Unicode input, full owned route outage and native profile retention |
| Open physical requirements | Real authorized Windows↔Android network, physical Thai/English keyboard and installed IME; video if runner cannot record |
| Long tests | No intermediate30/60; unchanged final release gates retained |

Current ownership, evidence limits, previous release proof and next actions: [AI_HANDOFF.md](AI_HANDOFF.md). Test contract: [Desktop P0 acceptance](docs/DESKTOP_P0_ACCEPTANCE.md). Previous main status is preserved in [the handoff archive](docs/handoffs/20261215-desktop-p0/before-PROJECT_STATUS.md).
