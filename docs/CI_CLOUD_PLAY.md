# Cloud Play CI และการเผยแพร่ Android v0.1.6

## เวลาก่อนเปลี่ยนระบบ

[PR #11](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/11) ที่ `426a171` มี 12 jobs เริ่มพร้อมกัน 13 ธันวาคม 2026 เวลา 02:58:18 UTC หลังสร้างงาน 3 วินาที ตัวเลขจาก GitHub Jobs API ใช้เวลาตั้งแต่เริ่มจนจบแต่ละ job รวมขั้นตอนเตรียมเครื่อง

| Workflow | ผ่าน | เวลาต่อ job (วินาที) | เวลารวมบน runner | เวลาจบ UTC |
| --- | --- | --- | --- | --- |
| [Android](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49059070980) | 4/4 | Cloud 27, Build 120, API 35 798, API 37 1,804 | 2,749 วินาที | 03:28:22 |
| [Web](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49059070974) | 8/8 | Static 235, PWA 76, Runtime Chromium/Firefox/WebKit 115/165/125, Cloud 54/55/69 | 894 วินาที | 03:02:13 |

API 37 ใช้เวลา 1,772 วินาทีในขั้นตอนทดสอบ รวมการเปิด emulator และ build สำหรับ fixture ส่วน Web ใช้ 182 วินาทีในขั้นตอนทดสอบ storage, update และ UI เวลารวมทั้งสอง workflow บน runner เท่ากับ 3,643 วินาที เทียบกับ 1,804 วินาทีตั้งแต่ job แรกเริ่มถึง job สุดท้ายจบ รุ่นใหม่มีชุดทดสอบเพิ่ม จึงต้องวัดซ้ำบน source เดียวกันก่อนสรุปผลเรื่องความเร็ว

## ลำดับงาน

```text
PR / main
├─ Web CI → Web build, browser matrices, PWA migration → Web gate
└─ Android CI
   ├─ Build, unit, lint, APK packaging
   ├─ API 35 regression
   ├─ API 37 canonical → 61 cases → profile upgrade → migration → same-source upgrade
   ├─ API 37 isolated phases (optional qualification only)
   └─ Cloud API + WebRTC smoke 1/2/4/6/8 → 8 streams × 30/60/120 minutes (opt-in)
      ↓
   verify-complete-evidence → exact-main checks → release environment
      → signed APK → production install -r → SHA256 → GitHub Release
```

- PR ในรีโปเดียวกันที่ชื่อขึ้นต้นด้วย `[qualify-cloud-v0.1.6] ` เปิดการทดสอบต่อเนื่อง 3 รอบบน runner แยกกันหลัง smoke ผ่าน แต่ละรอบใช้เกม Orbit บน Chromium กับ HTTPS loopback เก็บตัวนับจริงทุก 30 วินาที ทั้งหมดใช้ runner มาตรฐาน สูงสุด 3 งานต่อ matrix ของ Cloud ไม่มีการนำเวลาหลายรอบมาต่อกัน
- PR ที่ใช้คำขึ้นต้นข้างต้น หรือการเลือก `qualify_shards` ใน Android CI จะเทียบ 4 ชุดย่อย API 37 กับ canonical บน source เดียวกัน จำกัดเมทริกซ์ Android ที่ 4 งานพร้อมกัน แยก emulator, ADB และ debug signer ต่อ job แต่ละชุดติดตั้งทับจะทำ seed, รอการเขียนข้อมูล, อ่านจากโปรเซสใหม่, install -r และตรวจผลบนเครื่องเดียวกัน หลักฐานชุดย่อยยังใช้แทน canonical ไม่ได้
- `scripts/android_versions.py` ตรึง baseline จาก v0.1.5 ที่ `db081b5` และ APK code 6 ตรวจ migration ถึง code 7 ส่วนการทดสอบ debug จาก source เดียวกันใช้ code 7 → 8 แยกจาก APK เผยแพร่ การส่งออก Cloud Server ใช้ไฟล์ตัวเล่นชุดเดียวกับ APK
- รุ่นจริง v0.1.6 code 7 ใช้ข้อความ merge ขึ้นต้นด้วย `[publish-stable-v0.1.6] ` บน main เท่านั้น โดยใช้ผลระยะสั้น 1, 2, 4, 6 และ 8 จอของ commit นั้น ตรวจงาน build, API 35/37, การย้ายจาก 0.1.5, ลายเซ็น และการติดตั้งทับตามเดิม รายงานระบุ `cloudEndurance: not_run` และไม่รับรองประสิทธิภาพระยะยาว
- การใช้ `[publish-preview-v0.1.6] ` ยังคงต้องผ่านงานต่อเนื่อง 30, 60 และ 120 นาที ห้ามใช้ผลจาก PR, migration_only หรือการรันซ้ำบางงานเป็นหลักฐานเผยแพร่
- หากผิดพลาด ให้เก็บ artifacts ของ attempt เดิม วิเคราะห์ raw reports แล้วรันเต็มชุดบน SHA ที่แก้ไข การย้อนระบบใช้ revert ผ่าน PR และ versionCode ใหม่สำหรับ Android เก็บ tag และไฟล์เผยแพร่เดิมไว้ การปิด `qualify_shards` คง canonical ไว้ครบ เว็บเผยแพร่แยกตาม [คู่มือ Web](../web/docs/DEPLOYMENT.md)
