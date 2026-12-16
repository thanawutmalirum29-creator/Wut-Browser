# ผลตรวจ Wut Browser 0.4.0 หลังเผยแพร่

วันที่ 16 ธันวาคม 2026 เวลาไทย ตรวจจากไฟล์สาธารณะใน [Stable v0.4.0](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.4.0) และ [เว็บจริง](https://wut-browser-web.pages.dev/) งานทดลองส่งมอบ Core ใช้ชื่อแพ็กเกจและกุญแจคนละชุดกับรุ่นนี้

## การเผยแพร่

- [Android หลังรวม PR #40](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49713327895) ผ่านบน `4f19528` แต่ [งานเผยแพร่ครั้งแรก](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49717020977) ติดเพดานขนาดไฟล์รวม 1 GiB ก่อนสร้างรุ่นสาธารณะ
- [PR #41](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/41) ปรับเพดานเป็น 1,280 MiB เฉพาะไฟล์ประกอบรุ่นจากงานที่ระบุ พร้อมทดสอบเงื่อนไข งานอื่นยังจำกัด 1 GiB
- [Android](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49723265378), [Web](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49723265393), [Web runtime](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49723265325) และ [เผยแพร่พร้อมลงนาม](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49723971800) ผ่านบน `8c7013a457936236b097dbabed2c841331510e77` ตรงกับ tree `9239bc6f6b765bc36fc5a5e530b3c955ad2314fd`
- ดาวน์โหลดไฟล์จริงครบ 24 รายการ รวม 1,121,265,865 ไบต์ ตรวจขนาด SHA-256 ของ GitHub รายการอนุมัติ และ [SHA256SUMS](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.4.0/SHA256SUMS) แล้ว กฎยกเว้นที่ใช้มีเพียงการทดสอบ Cloud ต่อเนื่อง 30/60/120 นาที

## การติดตั้งทับและขอบเขตการตรวจ

| ระบบ | สิ่งที่ตรวจ |
| --- | --- |
| Android | `dev.wut.browser` รหัส 15 → 16 บน API 35 ลงทับด้วย `adb install -r` จาก APK สาธารณะ 0.3.9 เปิดแท็บเดิมและอ่าน cookie, localStorage, IndexedDB และ Cache Storage ครบหลังปิดเปิด ตรวจลายเซ็น APK รวมและ ZIP ทั้ง 4 ABI พร้อมเทียบไฟล์ภายใน บน [API 37](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49728662348) ติดตั้งจาก 0.3.9 ไปเป็น 0.4.0 เฉพาะ x86_64 สลับไป APK รวมแล้วกลับมา x86_64 ข้อมูลครบทุกครั้ง |
| Windows และ Linux x64 | [ทดสอบทั้งสี่แพ็กเกจ](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49728261206) ตรวจใบรับรองและลายเซ็นใน `desktop-update.json` ทั้งสองรุ่น ทดสอบ Setup, Portable, DEB ผ่าน apt และ AppImage ผ่านโหมด extract-and-run ตรวจแท็บสองโปรไฟล์ ข้อมูลสี่ชนิดข้างต้น Service Worker ภาษาไทยและธีมมืด หลังเปิดซ้ำ อัปเกรด และเปิดซ้ำอีกครั้ง ไฟล์ EXE ไม่มี Authenticode |
| Web/PWA | [ระบบเปลี่ยนตัวชี้เว็บจริง](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/736151a1f9a99275842c7692f1e1d390d7de9432) ตรวจไฟล์เว็บ 75 รายการ ค่าความถูกต้องใน manifest 63 รายการและ HTTP headers รวมถึง `sw.js`, `shell-manifest.json`, `direct-host.json`, `wut-update.json` เปิดเว็บเดิมบน Chromium ค้างไว้ เลื่อนอัปเดตแล้วกดยืนยัน ตรวจข้อมูลเดิมและเปิดออฟไลน์บน build `6509fb3534e3945e1ef63a46` มีการทดสอบ WebKit ใน CI ยังไม่มีผล Safari บน iPhone หรือ Mac จริง |
| Cloud Host | ZIP ตรงกับซอร์ส ตรวจลายเซ็น `wut-update.json` และ Docker image ครบ 12 layers รันด้วย volume เดิมจาก 0.3.9 ไป 0.4.0 คงสถานะปิดและตัวตน Host หลังเปิดกลับและรีสตาร์ต ทดสอบพร้อมกัน 1, 2, 4, 6 และ 8 สตรีมระยะสั้น |

SHA-256 ของใบรับรอง Android เดิมคือ `ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71` และ SHA-256 ของ APK รวมคือ `65b9e49335d9515a58ec6b50f9be231b286ea517159fa1696834c3bc79754479` ตัวระบุ OCI index คือ `sha256:7dcf13faa4c1988c0460f8d26509a80045ae96351599555e46bbe975a5417f62`

ชุด Android หลักรายงาน 63 ผ่านจาก 71 รายการ อีก 7 รายการเป็นการย้ายข้อมูลที่แยกทดสอบตามลำดับรุ่น ส่วน [หน้าเกมจริง](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49723426125) เปิดทดสอบแยกโดยไม่ล็อกอินหรือเล่นเกม บน API 35 มีสองกรณีที่ WebView ไม่รองรับการจัดการโปรไฟล์และมีการทดสอบบน API 37 แล้ว ข้อมูลทดสอบเป็นข้อมูลที่สร้างขึ้นในสภาพแวดล้อมแยก จึงไม่ยืนยันสถานะบัญชีหรือข้อมูลเกมทุกเว็บไซต์ได้
