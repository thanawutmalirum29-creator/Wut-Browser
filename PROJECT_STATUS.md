# Wut Browser — สถานะล่าสุด

อัปเดต: 2026-12-15 05:53 Asia/Bangkok

**ความคืบหน้า 48% (10/21 ขั้นตามเกณฑ์เดิม) · Root + 3 Agents จริง · ยังไม่ Merge/Release รุ่นใหม่**

## รุ่นและซอร์ส

| รายการ | สถานะ |
| --- | --- |
| รุ่นที่เผยแพร่ | [Stable v0.2.0](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.0), Android code 11; Production Web 0.3.5 |
| รุ่นกำลังพัฒนา | Android/Desktop/Cloud 0.2.1, Android code 12; Web 0.3.6 |
| PR หลัก | [#31](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/31), `feature/smart-streaming-host`, `48af8cd` |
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
- 8-stream 30/60 นาทีของ candidate เดิมยังรอผลสุดท้าย ณ checkpoint; ไม่ใช้เวลาที่ผ่านไปแทนรายงานจริง

## งานที่เหลือ

1. ซ่อมและตรวจ stale queued input หลัง offline/online, delayed/negative ACK และการกดค้างที่ยังใช้งานจริง
2. หาสาเหตุ Android controls จาก native UI/emulator โดยคง assertions และเวลาเดิม ตรวจ compile, storage regression และการอัปเกรด
3. รวมแพตช์ที่ตรวจแล้ว ทดสอบ source ใหม่ตามเกณฑ์ทั้งหมด ก่อน normal merge/exact-main/signing/install-over และเผยแพร่ Preview
4. ทดสอบอุปกรณ์จริง, iPad/PWA, เครือข่ายภายนอกและ 120 นาทีตามเกณฑ์ Stable; ไม่สร้างบริการเสียเงิน

รายละเอียด source, branch, agent ownership และขั้นรับช่วงอ่าน [AI_HANDOFF.md](AI_HANDOFF.md) ซึ่งเป็นสรุปล่าสุด ประวัติเดิมทั้งหมดอยู่ [PROJECT_STATUS_ARCHIVE_20261215.md](PROJECT_STATUS_ARCHIVE_20261215.md) และ [AI_HANDOFF_ARCHIVE_20261215.md](AI_HANDOFF_ARCHIVE_20261215.md) คง [Roadmap](ROADMAP.md), [แผนหลัก](docs/MASTER_PLAN.md) และ [เกณฑ์เผยแพร่](docs/RELEASE_PIPELINE.md) เดิม
