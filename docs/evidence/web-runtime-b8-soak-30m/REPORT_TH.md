# ผลทดสอบ build b8 ที่เผยแพร่แล้ว: 8 Workers ต่อเนื่อง 30 นาที

ผ่านการรันใหม่บนไฟล์จริงของ Wut Web v0.2.0 build `b8d8d5df3e8be268ac7de208` ไม่ได้นำผลเก่า 2981 มาเปลี่ยนชื่อ ผล 2981 ยังคงเป็นหลักฐานย้อนหลังแยกต่างหาก

Build: `b8d8d5df3e8be268ac7de208`. Release source: `77bdf15b382770bb06b3157335887b9f81a60c4c`. Browser: Chromium 151.0.7922.34, headless desktop. Actual monotonic duration: **1,800,711.381 ms**. Original-protocol assertions: **2,014**. Exit code: **0**. Local time: **2026-12-13 03:16:20.643–2026-12-13 03:46:21.355 Asia/Bangkok**.

## สิ่งที่ทำและตรวจจริง

- เปิด Orbit Catch ของ Wut ผ่าน UI จำนวน 1, 2, 4 และ 8 อินสแตนซ์ พร้อมยืนยันคำเตือนจริง 4 ครั้งเมื่อเกินคำแนะนำ 4 อินสแตนซ์ของ browser hint
- สลับแท็บจริง 100 ครั้งในช่วง stress โดยใช้มุมมอง 2 และ 4 ช่อง ตรวจ UUID, Worker objects และเซฟที่พักไว้ให้ตรงเดิม การเลือกแท็บเพื่ออ่านเซฟใน checkpoint เป็นการเลือกเพิ่มเติมจาก 100 ครั้งนี้
- Resume ทั้ง 8 Workers และปล่อยทำงานจริงครบ 30 นาที เก็บ 30 checkpoint พร้อมไฟล์เซฟจริง 240 ไฟล์จาก Worker ทั้ง 8 ตัว ทุกตัวมีค่า simulation elapsed เดินหน้าจาก checkpoint ก่อนหน้า
- Worker เดิมและ UUID เดิมอยู่ครบทั้ง 30 checkpoint ไม่พบ page errors, console errors, unexpected Worker closures หรือ off-origin requests
- อ่าน native Page Visibility ตอนเริ่มและตาม checkpoint แล้วพบ foreground ทุกจุด รอบนี้ไม่ได้บันทึกทุก visibilitychange ตลอดช่วง จึงไม่อ้าง continuous visibility witness ของ harness ใหม่
- ตรวจ SHA-256 ของ product ทั้ง 38 ไฟล์ก่อนและหลังรัน รวมถึงตรวจว่า harness ไม่เปลี่ยนระหว่างทดสอบ การอ่านหลักฐานซ้ำหลังจบยืนยันเซฟ 240 ไฟล์ตรงกับ hash ในรายงานทุกไฟล์

การเปลี่ยนจาก original harness เดิมมีเพียง snapshot-directory literal หนึ่งแห่ง ดู [target-only.patch](provenance/target-only.patch) การผูกกับ release/CI และหลักฐาน HTTPS เดิมอยู่ใน [prior-publication-binding.json](provenance/prior-publication-binding.json): static 38 ไฟล์และ HTTP assets 37 ไฟล์ตรง build เดียวกัน รายการนี้เป็นการอ่านหลักฐานเดิม ไม่ใช่การทดสอบ Production ซ้ำ

## สภาพแวดล้อมและขอบเขต

ใช้ loopback origin และเกมตัวอย่างที่ Wut เป็นเจ้าของเท่านั้น ไม่มี stress traffic ไป Wolvesville หรือ Roblox หน้าและ browser ทดสอบเป็น headless desktop ไม่ใช่ iPhone/iPad จริงหรือ Installed PWA และไม่ได้พิสูจน์การอยู่รอดหลัง OS ปิด process, crash recovery หรือการทำงานเบื้องหลัง

มีงาน QA สั้นที่ได้รับอนุญาตทำคู่ขนาน: library 3 engines ช่วง 03:30:10.884–03:30:27.304 Bangkok (16.420 วินาที) และ Chromium native visibility probe สองหน้าเปล่าช่วง 03:39:24.290–03:39:24.827 (0.537 วินาที) ดู [concurrent-qa.ndjson](provenance/concurrent-qa.ndjson) และ checkpoint ก่อน/หลัง ทั้งสองงานไม่แก้หรือหยุด soak และไม่มี performance benchmark

ผลนี้เป็น **30 นาที ไม่ใช่ 60 หรือ 120 นาที** ค่า process/renderer/device RAM และ CPU/GPU usage ในรายงานเป็น null เพราะไม่มีการผูกการวัดกับ process เกมจริง ค่า memory availability ที่อ่านเพื่อประสานงานเป็นของ executor เท่านั้น ค่า WASM linear memory และ browser hints ไม่ใช่ RAM รวมของเกม การทดสอบนี้ไม่ใช่ game FPS หรือ RAM benchmark

การแยก Worker/เกมตัวอย่างไม่ใช่การแยก Cookies หรือบัญชีเกมภายนอก และไม่รับรองการรัน APK หรือ Roblox

## หลักฐาน

[รายงานดิบ](evidence/report.json), [event log](evidence/events.ndjson), [ผลตรวจหลักฐานหลังรัน](provenance/verified-evidence.json), [ภาพนาทีที่ 30](evidence/soak-30-minutes.png), [MANIFEST.json](MANIFEST.json) และ [วิธีทำซ้ำ](REPRODUCE.md) เก็บ raw save และภาพทุกจุดที่ harness สร้างไว้ครบ ไม่มี browser profile หรือข้อมูลบัญชีเกม
