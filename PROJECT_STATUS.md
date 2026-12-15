# Wut Browser — สถานะล่าสุด

อัปเดต: 2026-12-15 07:13 Asia/Bangkok

**ความคืบหน้า48% (10/21 ขั้นตามเกณฑ์เดิม) · Root +3 Agents จริง · ยังไม่ Merge/Release รุ่นใหม่**

## คำสั่งล่าสุดและรุ่น

ยกเลิก30/60นาทีระหว่างพัฒนาแล้ว หลัง Android ทุก job จบและเก็บหลักฐานครบ รอบยาวจะทดสอบอีกครั้งเมื่อซอร์สสุดท้ายพร้อมก่อนเผยแพร่ ใช้หัว PR `[qualify-shards]` เพื่อคง Android ชุดเดิมและ Cloud smoke ไม่เปลี่ยน assertions, validators หรือเวลาเกณฑ์เดิม

| รายการ | สถานะ |
| --- | --- |
| รุ่นเผยแพร่ | [Stable v0.2.0](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.0), Android code11; Production Web0.3.5 |
| รุ่นพัฒนา | Android/Desktop/Cloud0.2.1, code12; Web0.3.6 |
| PR หลัก | [#31](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/31), ซอร์สนี้รวมแพตช์ test สองจุดจาก3bbd577และa54b0f8 บนruntime434f871; ตรวจhead/runใหม่จากGitHubหลังส่ง |
| Main | f38df59 คงเดิม |
| Checkpoint เผยแพร่แล้ว | work/continuous-20261215 ที่8beb1ed8; ตรวจ tree ตรงกับซอร์สและเก็บต้นฉบับแล้ว แยกจาก PR เพื่อไม่เริ่ม CI ซ้ำ |

## ผลจริงและจุดติด

| ส่วน | ผลตรวจ |
| --- | --- |
| Android API35 | 42กรณี: ผ่าน39 ล้ม1 ข้ามตาม provider2; แผง Profiles ภาษาไทยหายระหว่าง scroll |
| Diagnostic API35 | ชุดสี่วิธีเดิมผ่านและมีstateเดิมที่เกี่ยวข้อง พบว่าเป้าหมายแสดงแล้วแต่testยังปัดต่อ แก้ให้ตรวจเป้าหมายเดิมซ้ำก่อนปัด2บรรทัด ผู้ตรวจอิสระสองคนอนุมัติ แต่ยังต้องผ่านชุดเต็ม |
| Android API37 | canonical68 =ผ่าน60/ข้ามตามเงื่อนไข8; ตรวจ original และเทียบ shards/upgrade ทั้งแปดผ่าน |
| Cloud | แพตช์ตรวจคำสั่ง cleanup ผ่าน Chromium ทั้งไฟล์9/9 และชุดเต็ม150/150 พร้อมตรวจ hashอิสระ รวมกับแพตช์ Androidในซอร์สนี้แล้ว รอCIชุดรวม |
| Desktop/Host | Desktop72/72ต่อระบบ LinuxและWindows; Host28/28พร้อมหลักฐานแพ็กเกจและเครือข่าย |
| Smoke | ต้นฉบับ1/2/4/6/8streams ผ่าน validators เดิมทั้งQAและRoot |
| Web/Runtime | Runtimeผ่าน; Webเจ็ดjobsผ่าน แต่static-web timeoutหลังAPTดาวน์โหลดช้า ต้องผ่านรอบใหม่ ไม่เพิ่มเวลาเพื่อให้ผ่าน |
| Enduranceระหว่างพัฒนา | cancelledตามคำสั่ง ไม่ใช่pass และไม่บังคับนำผลกลับมาใช้ |

## งานถัดไป

1. ส่งแพตช์รวมและตรวจผลชุดเต็มใหม่ โดยเฉพาะAPI35ทั้ง42กรณี คงข้อทดสอบและเกณฑ์เดิมทั้งหมด
2. ตรวจชุดสั้นและAndroid/Web/Runtime/Desktop/Hostให้ครบ ใช้ผลเดิมเฉพาะเมื่อplannerตรวจsourceและหลักฐานแล้วอนุญาต
3. เมื่อซอร์สสุดท้ายพร้อมจึงรัน30/60นาที แล้วทำmerge/exact-main/signing/install-over ก่อนเผยแพร่Preview
4. อุปกรณ์จริง, iPad/PWA, เครือข่ายภายนอกและ120นาทีตามเกณฑ์Stableยังรอตรวจรับ

Rootดูแลรวมงานและเผยแพร่; Agent1ดูAPI35; Agent2ตรวจstate/scrollอิสระและหลักฐานWeb/Cloud; Agent3ตรวจQAและบันทึกหลักฐานที่ตรวจhashแล้ว ใช้สี่ตัวรวมRootและมอบหมายต่อทันทีเมื่อเสร็จ

อ่าน[AI_HANDOFF.md](AI_HANDOFF.md)สำหรับsource/branch/ผลจริงและต้นฉบับ ประวัติเก็บครบใน[checkpoint06:49](docs/checkpoints/20261215-0649/PROJECT_STATUS.md), [status archive](PROJECT_STATUS_ARCHIVE_20261215.md) และ[handoff archive](AI_HANDOFF_ARCHIVE_20261215.md) คง[Roadmap](ROADMAP.md)และ[แผนหลัก](docs/MASTER_PLAN.md)เดิม
