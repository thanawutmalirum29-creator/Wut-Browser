# จุดรับช่วง Wut Browser 0.1.9

## ซอร์สและสถานะ

14 ธันวาคม 2026 UTC ทำต่อบน `feature/smart-stability-019` จาก `c2eb4390b9403aa202a19ed1629531221456644f` ฐานเปรียบเทียบ main คือ `c6ac4e9` เป้าหมาย Android 0.1.9 (10), Desktop และ Cloud 0.1.9, Web 0.3.4 ดู [Issue #3](https://github.com/thanawutmalirum29-creator/Wut-Browser/issues/3) และ [ผลทดสอบของสาขา](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions?query=branch%3Afeature%2Fsmart-stability-019) ตรวจ SHA และ attempt ทุกครั้งที่รับช่วง

- ดาวน์โหลด APK จาก [รุ่น 0.1.8](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.8) แล้วตรวจด้วย SHA-256, apksigner และ aapt ซอร์ส `9777ca3d17667d080ecb4e14a2d851fc8c332614` แพ็กเกจ `dev.wut.browser` รหัส 9
- SHA-256 ของ APK เดิม `f6f43b64e6b72125a3cb1258d91ad94797913534bb5a7e34a2e24249b400284d`
- SHA-256 ใบรับรองเดิม `ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71`
- `8692c78` ตรวจ parent และ tree ของ merge ที่ PR ทดสอบ แยก SHA ปลายสาขาจาก merge ชั่วคราว ตรวจรายการ artifact ทุกหน้าและต้นทางทางอ้อม ตรวจ attempt ล่าสุดแยกตามงาน
- `fb81fa1` คงสัญญาณช้าเมื่อได้รับ hash เร็ว รวมการแจ้งซ่อนแท็บซ้ำ ป้องกันการนับ decode เก่า ตรวจภาพจริงทุกตา แก้การทดสอบ Shift สองครั้งและคู่ทดสอบ version ของ Desktop updater ที่เดิมคาดหวังทั้งรับและปฏิเสธรุ่นเดียวกัน

## สิ่งที่พบในเครื่องพัฒนา

- Gateway ภายใต้ลิงก์จำลอง 64/24 Kbps และ RTT อย่างน้อย 400 ms เปิดสองแท็บได้ ขณะรอพร้อมกันที่ 360p พบว่าแท็บแรกลงไป 240p แล้วเมื่อแท็บที่สองยังอยู่ 360p ทดสอบใหม่โดยตรวจ Auto ลง 240p และ viewport เกมยัง 640 × 360 บังคับ Balanced เฉพาะแท็บเดิม ตรวจทั้งคู่พร้อมกันที่ 360p และตรวจแท็บใหม่เริ่มที่ Auto เดิม คง timeout เดิม ตรวจการพักและกลับมารับภาพ รวมทั้ง ACK หายหลังแก้ข้อความและคำตอบภาพขาดอีกสองครั้ง
- Direct HTTPS/WSS ใช้ CA ทดสอบในโปรไฟล์ชั่วคราว ผ่าน pairing, QR, alias, reload, สองโปรไฟล์, input, recovery และ revoke บน loopback อาการ timeout เดิมของ Direct ไม่เกิดสม่ำเสมอ จึงยังสรุปสาเหตุทุกครั้งไม่ได้
- Web ผ่าน build, unified tabs และ keyboard ทั้ง Chromium กับ WebKit บน Linux ใช้ไลบรารีที่ติดตั้งในพื้นที่ทำงาน การทดสอบ WebKit ในเครื่องข้ามเฉพาะการค้นหาไลบรารีระบบของ Playwright ตรวจการกดจริงและผลบน UI ครบ การทดสอบ Cloud keyboard ผ่าน 5 ข้อ
- Desktop Linux ผ่าน 34 ข้อและ Cloud Host ผ่าน 23 ข้อ ตรวจรายชื่อใน JUnit ด้วย `validate_node` แล้ว Electron 45.7.0 บน Xvfb ผ่านการเปิดแอป, lazy restore รวม Keep running และกู้ข้อมูลด้วย OS vault หลังเปิดใหม่ ตรวจ release/CI ด้วย Python 51 ข้อและ actionlint
- Gradle 8.13 และ JDK 21.0.13 ผ่าน Core 50 ข้อและแอป 8 ข้อ สร้าง debug APK และ APK ทดสอบได้ ตรวจแยก fixture แล้ว lint debug พบ 0 errors, 71 warnings และ 1 hint เครื่องพัฒนาไม่มี KVM จึงต้องอ่านผล instrumentation จริงจาก Actions

ผลข้างต้นเป็นการตรวจระหว่างพัฒนา ดู [เงื่อนไขและข้อมูลดิบ Smart Auto](SMART_0.1.9.md) แยกจาก [การวัด codec และ Desktop Host](SNAPSHOT_CODECS_0.1.9.md) ทุกครั้งที่เปลี่ยนซอร์สต้องตรวจผลของ SHA นั้นอีกครั้ง

## ลำดับตรวจรับที่เหลือ

1. ตรวจ Android API 35, API 37 ครบทุกเฟสเทียบ canonical, Cloud Host, Desktop ทั้งสองระบบ, Web CI และ Cloud Play 1/2/4/6/8 จอ รวม 8 จอต่อเนื่อง 30/60/120 นาทีตามเวลาจริง เก็บ run ID, SHA, job และ attempt ใน PR เมื่อทราบผล ตรวจ log ก่อนรันเฉพาะงานล้มเหลวกับ dependency ที่ต้องทำต่อ
2. รอเจ้าของอนุญาตเผยแพร่ก่อนรวมเข้า main จากนั้นตรวจ CI บน main ที่ตรงกับซอร์ส และ [Release ทั้งสิบขั้น](RELEASE_PIPELINE.md) การทดสอบในสาขายังยืนยันการใช้คีย์จริง การติดตั้งทับและการรักษาข้อมูลผู้ใช้ไม่ได้ ห้ามล้างข้อมูลหรือติดตั้งใหม่เพื่อให้ผ่าน
3. ตรวจร่างและแฮชทุกไฟล์ ตรวจ Latest และดาวน์โหลดจริงหลังเผยแพร่ ตรวจ Web Production 0.3.4 แยกกัน เก็บข้อจำกัดเรื่องเครื่องจริง สัญญาณมือถือ เครือข่ายข้ามผู้ให้บริการ ความชัดของตัวอักษร และเกมภายนอกไว้ใน [บันทึกรุ่น](RELEASE_NOTES.md)

## ขอบเขตสำหรับ Game Library และ Clone Manager 0.2.0

ใช้ ID เกมอ้างรายการในไลบรารี แยก ID ของแต่ละ instance เพื่อผูกกับโปรไฟล์และสถานะเปิดแท็บ เมื่อต้องกู้คืนให้อ้าง instance เดิมและตรวจสิทธิ์กับ host เดิมก่อนสร้างใหม่ การโคลนต้องสร้างโปรไฟล์และสิทธิ์เซสชันใหม่ ไม่คัดลอก token, cookie, ข้อมูลยืนยันตัวตนหรือลำดับคำสั่ง เจ้าของโปรไฟล์ยังเป็นตัวจัดการเซสชัน การจัดลำดับงานและการจับภาพใช้ HostPage หรือ launchTab/execute เดิม นี่เป็นขอบเขตออกแบบสำหรับรุ่นถัดไป
