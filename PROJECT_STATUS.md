# Wut Browser — สถานะล่าสุด

อัปเดต: 2026-12-15 06:28 Asia/Bangkok

**ความคืบหน้า 48% (10/21 ขั้นตามเกณฑ์เดิม) · Root + 3 Agents จริง · ยังไม่ Merge/Release รุ่นใหม่**

## รุ่นและซอร์ส

| รายการ | สถานะ |
| --- | --- |
| รุ่นที่เผยแพร่ | [Stable v0.2.0](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.0), Android code 11; Production Web 0.3.5 |
| รุ่นกำลังพัฒนา | Android/Desktop/Cloud 0.2.1, Android code 12; Web 0.3.6 |
| PR หลัก | [#31](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/31), `feature/smart-streaming-host`, frozen head `434f871`; tree ตรงกับ merge ทดสอบ `36ee092` |
| ผลรอบก่อน | `48af8cd` ไม่ผ่าน; ผลและหลักฐานเดิมยังเก็บครบ |
| Main | `f38df59`; คงเดิมระหว่างซ่อมและตรวจรับ |
| PR #29 / #30 | งานอยู่ในสาย #31 แล้ว ไม่รวมซ้ำ |

## งานและผลจริง

- ตรวจ GitHub ล่าสุดและรับช่วงแพตช์ค้างเดิมครบ แยกงาน Android, receiver/network และ QA พร้อมผู้ตรวจอิสระ ใช้ทีมรวม 4 ตัว
- [CI 49409267785](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49409267785) ยังไม่ผ่าน: Cloud smoke 8 และ Android controls/API 35/canonical ล้ม การทดสอบ Android ทั้งสาม lane พบข้อผิดพลาดเลือก deferred tab ผ่าน tab strip เหมือนกัน
- API 35 จบ 41 methods = ผ่าน 38, ล้ม 1, ข้ามตามข้อจำกัด provider 2; canonical จบ 67 = ผ่าน 58, ล้ม 1, ข้ามตามเงื่อนไขเดิม 8 ไม่มี timeout ในรอบนี้ เก็บความล้มเหลวเดิมไว้
- GitHub รายงาน Web/Runtime, build, Desktop สองระบบ, Cloud Host/Play, smoke 1/2/4/6, Android shards อื่นและ isolated upgrades สำเร็จ ต้องตรวจหลักฐานของ combined source ใหม่ก่อนนำมาใช้
- รับแพตช์ timer จากงานเดิม: regression บนซอร์สเดิมล้ม และชุดเฉพาะจุดหลังแก้ผ่าน 11/11; native/browser และ CI ใหม่ยังรอ ไม่สรุปว่าเป็นสาเหตุของ smoke 8 เดิมที่ไม่มี actual trace
- แก้คิว SessionStore ไม่ให้ rejected save แทนที่การบันทึก retirement ที่รับไว้แล้ว พร้อม regression สองเส้นทางและผู้ตรวจอิสระสองคน JVM 119/119 และคอมไพล์ instrumentation ผ่าน; การรันอุปกรณ์ยังรอ
- ตัวตรวจ release/CI ที่มีอยู่ผ่าน 70/70 ในเครื่อง แยกจากผล Android, browser, endurance และ signed install-over
- 8-stream 30 นาทีของ candidate เดิมผ่านตรวจรายงานต้นฉบับแล้ว ส่วน 60 นาทียังทำงาน ณ 06:18 เวลาไทย; ไม่ใช้ผลเก่าแทนซอร์สอินพุตที่เปลี่ยน

## ซอร์สรวมที่ส่งตรวจรับแล้ว

ส่ง head `434f871` แล้ว: Android/Desktop/Cloud `49418134247`, Web `49418134377`, Runtime `49418134289` เริ่มทำงาน ต้องรอผลจริงครบ ส่วน checkpoint เอกสารอยู่แยกเพื่อไม่เริ่ม CI ซ้ำ

รวมแพตช์ SessionStore, receiver หลังเน็ตหลุด/ACK หาย, ตัวจับเวลา input lease, Desktop Host เมื่อพอร์ตชน และตัวอ่าน native UI Android ที่ใช้แคชเก่าแล้ว ผ่านผู้ตรวจอิสระทุกส่วน คงเกณฑ์เดิมและรุ่น Stable ไว้

ผลในเครื่องของส่วนที่เกี่ยวข้อง: JVM 119/119, อินพุตรวม 22/22, Desktop startup 3/3 และ inventory validator เดิมผ่าน, Web typecheck/build ผ่าน shell `2ec516dafac1c93b106680a6` เครื่องจำลองและเบราว์เซอร์จริงของซอร์สรวมต้องผ่าน CI ใหม่ก่อนเผยแพร่

Diagnostic ที่เปิด fixture ถูกต้อง `49415911793` ยืนยันแคชตัวอ่าน UI เก่าโดยรักษาข้อผิดพลาดเดิม ไม่ใช่ผลรับรองรุ่นใหม่ ส่วน 30 นาทีของ candidate เก่า 48af8cd ผ่านตรวจต้นฉบับแล้ว แต่ไม่ใช้แทนซอร์สอินพุตที่เปลี่ยน

## จุดติดล่าสุดของ 434f871

Cloud Play ผ่าน 149/150 แต่กรณี authenticated recovery พบ control RPC 2 ครั้ง แทนค่าที่ test เดิมคาด 1 ครั้ง เก็บความล้มเหลวต้นฉบับแล้ว กำลังรัน diagnostic แยก `d5782a7` เพื่อดูชนิดคำสั่งจริงและตรวจพฤติกรรม Host โดยไม่แก้ assertions หรือ source ของ candidate

Smoke 1/2/4/6/8 ผ่านตรวจต้นฉบับทั้ง QA และ Root; Runtime ผ่านตรวจหลักฐานแยก; Android build ผ่านและ native lanes กำลังทำงาน ยังไม่ Merge/Release

## งานที่เหลือ

1. ทดสอบแพตช์รวมบน CI ใหม่: Android canonical/API 35/shards/upgrades, Web, Runtime, Desktop และ Cloud
2. ตรวจผล browser/native, storage regression ใหม่และ 8-stream 30/60 นาทีจากต้นฉบับที่ตรงซอร์ส โดยคง assertions และเวลาเดิม
3. เมื่อผ่านครบจึง normal merge/exact-main/signing/install-over และเผยแพร่ Preview; เก็บ checkpoint สถานะแยกจาก candidate ระหว่างรัน
4. ทดสอบอุปกรณ์จริง, iPad/PWA, เครือข่ายภายนอกและ 120 นาทีตามเกณฑ์ Stable; ไม่สร้างบริการเสียเงิน

รายละเอียด source, branch, agent ownership และขั้นรับช่วงอ่าน [AI_HANDOFF.md](AI_HANDOFF.md) ซึ่งเป็นสรุปล่าสุด ประวัติเดิมทั้งหมดอยู่ [PROJECT_STATUS_ARCHIVE_20261215.md](PROJECT_STATUS_ARCHIVE_20261215.md) และ [AI_HANDOFF_ARCHIVE_20261215.md](AI_HANDOFF_ARCHIVE_20261215.md) คง [Roadmap](ROADMAP.md), [แผนหลัก](docs/MASTER_PLAN.md) และ [เกณฑ์เผยแพร่](docs/RELEASE_PIPELINE.md) เดิม
