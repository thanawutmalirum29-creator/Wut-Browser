# ผลทดสอบ Runtime เดิม 2981 ต่อเนื่อง 30 นาที

**นี่คือหลักฐานย้อนหลังของ build `2981ffb659953e247ba73067` ไม่ใช่ผล soak ของ build `b8d8d5df3e8be268ac7de208` ที่แก้ sparse frame pressure แล้ว** แยกเอกสารนี้จาก gate ของรุ่นใหม่อย่างชัดเจน

วันที่ 13 ธันวาคม 2026 เวลา 02:01:44–02:31:45 น. เขตเวลา Asia/Bangkok การทดสอบ 8 instances ต่อเนื่องใช้เวลาจริง **1,800,715.554 ms** หรือ 30 นาที 0.716 วินาที จบด้วย exit code 0 และ **ผ่าน 2,014 assertions** จำนวนนี้รวมการเตรียมและตรวจความคงอยู่ ไม่ใช่ 2,014 test cases

## สิ่งที่ทำจริง

- เปิดเกมตัวอย่าง Orbit Catch ของ Wut จำนวน 1, 2, 4 และ 8 instances ผ่าน UI แต่ละ instance มี Worker และ WebAssembly ของตนเอง
- คำแนะนำจาก browser hint ในรอบนี้คือ 4 instances การเปิดลำดับ 5–8 ยืนยัน dialog จริงแยกทุกครั้ง รวม 4 ครั้ง
- คลิกสลับแท็บจริง 100 ครั้ง โดยตรวจ UUID ของ Worker และข้อมูลเซฟของเกมที่พักไว้ตรงเดิม รวมทั้งมุมมอง 2 และ 4 ช่อง
- จากนั้นกด Resume ให้ทั้ง 8 instances และเก็บ checkpoint ทุกนาทีครบ 30 จุด ตรวจว่า Worker objects และ UUID เดิมยังอยู่ครบ และค่า simulation elapsed ของแต่ละเกมเดินหน้าจริงจากไฟล์เซฟที่ดาวน์โหลดผ่าน UI
- ไม่พบ page errors, console errors, unexpected Worker closures หรือ off-origin requests ในรอบนี้ ตรวจ hash ของ distribution ทั้ง 38 ไฟล์และตัว harness หลังจบแล้ว

ใช้ Chromium 151.0.7922.34 แบบ headless บน desktop environment หน้าอยู่ foreground การทดสอบใช้เกมของ Wut และ loopback origin เท่านั้น ไม่ส่ง stress traffic ไปยัง Wolvesville หรือ Roblox

## ขอบเขตที่ผลนี้ยังไม่พิสูจน์

ทดสอบ **30 นาที** ไม่ใช่ 60 หรือ 120 นาที ไม่ใช่อุปกรณ์ iPhone/iPad จริง ไม่ใช่ Installed PWA และไม่ใช่การทดสอบเกมบัญชีจริง ไม่ได้ทดสอบ OS background eviction, crash recovery หรือ cold restart ในรอบนี้ งาน migration แยกต่างหากมีหลักฐานของตัวเอง

ค่า process RAM, renderer RAM, RAM รวมอุปกรณ์, CPU และ GPU usage เป็น `null` เพราะไม่มีการวัดพร้อมพิสูจน์การผูกกับ process จริง ค่า 65,536 bytes ที่ UI ระบุเป็น **WASM linear memory ต่อ instance ไม่ใช่ RAM รวม** ค่า deviceMemory/hardwareConcurrency ในรายงานเป็นเพียง browser hints ส่วน native callback gap และเวลาที่ใช้เรียก drawing เป็นค่าของหน้า Wut เอง ไม่ใช่ FPS ของเกมภายนอก

การแยก Worker/ข้อมูลเกมตัวอย่างไม่ใช่การแยก cookies หรือบัญชีเว็บไซต์ภายนอก และไม่ใช่การรับรองว่ารัน APK หรือ Roblox ได้

## หลักฐาน

รายงานดิบอยู่ที่ [report.json](evidence/report.json), event log อยู่ที่ [events.ndjson](evidence/events.ndjson) และ [ภาพนาทีที่ 30](evidence/soak-30-minutes.png) แสดง 4 ช่องพร้อมแท็บ 8 instances ภาพประกอบไม่ได้ใช้แทนการยืนยัน UUID และข้อมูลเซฟ

[MANIFEST.json](MANIFEST.json) ระบุ SHA-256 ของไฟล์ทั้งหมดและ source hashes ที่ใช้จริง ส่วน [REPRODUCE.md](REPRODUCE.md) อธิบายการรัน original harness โดยคง source เดิมและตรวจ distribution ก่อนเริ่ม ห้ามนำ build b8 มาใส่แล้วอ้างว่าเป็นการทำซ้ำผล 2981
