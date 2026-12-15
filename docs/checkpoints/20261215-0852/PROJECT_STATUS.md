# Wut Browser — สถานะล่าสุด

อัปเดต: 2026-12-15 08:16 Asia/Bangkok

**ความคืบหน้า48% (10/21 ตามเกณฑ์เดิม) · Agents4/4 · รวมPR31แล้ว · กำลังตรวจรับmainสุดท้ายก่อนPreview**

## ซอร์สที่ตรึงและรุ่น

| รายการ | สถานะ |
| --- | --- |
| PR | [#31](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/31) merged จากd6f4434 หลังชุดสั้นผ่านครบและตรวจต้นฉบับอิสระ |
| mainที่ตรึง | **eefcbb041b2a285bc1145794867d6aa33c948ba8** / tree26aef406; ห้ามเลื่อนmainระหว่างqualificationและpublication |
| Stable | v0.2.0 code11; production Web0.3.5 คงเดิม |
| เป้าหมาย | v0.2.1-preview code12; Web0.3.6 ยังไม่เผยแพร่ จะเป็นprereleaseและไม่ตั้งLatest |
| Checkpoint | บันทึกหลักฐาน/สถานะต่อในwork/continuous-20261215 โดยไม่เปลี่ยนmain |

## รอบสุดท้ายที่กำลังทำจริง

| งาน | สถานะ |
| --- | --- |
| [MainCI49436365369](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49436365369) | source/Linux/Windows originalsยืนยันmode=testบนeefcbb04; Cloud150/150และsmokeครบผ่าน; กำลังbuildและตรวจส่วนที่เหลือ |
| 30/60นาที | เริ่มjobsจริงขนานกัน08:14เวลาไทย เฉพาะmainสุดท้ายตามคำสั่งเจ้าของ ยังไม่รายงานผ่าน |
| [MainWeb49436365378](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49436365378) | กำลังทดสอบชุดใหม่ |
| [MainRuntime49436365366](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49436365366) | workflowผ่านโดยreuseผลPRที่รันจริงครบ4jobs; กำลังตรวจต้นฉบับและproducerให้ครบ |
| Signing/ติดตั้งทับ/Release | ยังต้องรอmainทุกเกณฑ์ผ่านก่อน แล้วตรวจใบรับรอง ติดตั้งทับAPKจริง11→12 และดาวน์โหลดassetกลับมาตรวจ |

ก่อนmerge: CI49435734990, Web49435735002 และRuntime49435735048ผ่านบนheadเดียวกันและตรวจอิสระครบ Runtimeเป็นงานสด4jobsหลังแก้เฉพาะtrigger10บรรทัด เพราะPRไฟล์มากทำให้GitHubไม่เรียกworkflowเดิม ไม่ลดข้อทดสอบ/เวลา/validators ส่วนผลต้นฉบับที่ผ่านก่อนหน้าได้แก่JVM119, API35ผ่าน40/ข้ามตามเงื่อนไข2, canonicalผ่าน60/ข้ามตามphase8, shadows8/upgrade9phase, Desktop72ต่อระบบ, Host28, Cloud150และsmokeทั้ง5ขนาด

ตัวตรวจเดิมไม่รับincremental PRเพื่อreuseการเผยแพร่ จึงให้ชุดสั้นผ่านก่อนmerge แล้วรัน30/60ครั้งเดียวบนmainสุดท้าย ตรวจreviewอิสระแล้วและคงทุกเกณฑ์เดิม Stableยังไม่ถูกแทนที่

## ทีมและงานถัดไป

Rootดูmainที่ตรึงและRelease; Agent1เก็บAndroid/JVM/อุปกรณ์; Agent2เก็บWeb/RuntimeและWebarchive; Agent3เก็บDesktop/Host/Cloud/30/60/aggregate ใช้ต้นฉบับร่วมกันเพื่อลดการดาวน์โหลดซ้ำและพื้นที่

รอผลmainครบ → ตรวจoriginals → protected signing → ติดตั้งทับจริง → verify/public download → ออกPreview เงื่อนไขอุปกรณ์จริง/iPad/เครือข่ายภายนอกและStable120นาทียังรอตรวจรับ

รายละเอียดSHA/producer/หลักฐาน/คำสั่งถัดไปอยู่ใน[AI_HANDOFF.md](AI_HANDOFF.md) ประวัติก่อนหน้าที่[checkpoint08:16](docs/checkpoints/20261215-0816/PROJECT_STATUS.md)และarchivesเดิมทั้งหมด
