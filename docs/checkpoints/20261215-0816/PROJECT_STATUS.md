# Wut Browser — สถานะล่าสุด

อัปเดต: 2026-12-15 08:01 Asia/Bangkok

**ความคืบหน้า48% (10/21 ตามเกณฑ์เดิม) · Root +3 Agents จริง · ชุดสั้นผ่านครบแล้ว · ยังไม่ Merge/Release รุ่นใหม่**

## คำสั่งล่าสุดและรุ่น

พัก30/60นาทีระหว่างพัฒนาตามคำสั่งเจ้าของแล้ว โดยไม่ลดข้อทดสอบหรือเกณฑ์เดิม ขณะนี้แก้บั๊กและตรวจชุดสั้นครบ ขั้นต่อไปคือตรวจheadเอกสารผ่านชุดสั้น แล้วตรึงmainที่mergeตามปกติเพื่อทดสอบยาวครั้งเดียวก่อนออก Preview

| รายการ | สถานะ |
| --- | --- |
| Stable | [v0.2.0](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.0), Android code11; production Web0.3.5 คงเดิม |
| Candidate | Android/Desktop/Cloud0.2.1 code12; Web0.3.6 ยังไม่เผยแพร่ |
| PR | [#31](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/31), ซอร์สชุดสั้น8e4a54b; mergeทดสอบa1db52f/tree d6bcaded |
| Main | f38df59 คงเดิม |
| หลักฐานเผยแพร่แล้ว | work/continuous-20261215 ที่633d480b/treeee27688c เก็บ canonical/API35/shadows/Web/Runtime ต้นฉบับครบ |

## ผลตรวจรับจริงของซอร์ส8e4

| ส่วน | ผล |
| --- | --- |
| Main CI49426996803 | attempt2 และ aggregate ผ่าน; เก็บความล้มเหลวรอบแรกและที่มาของผลเดิมครบ |
| Android JVM |119ผ่าน ไม่มีข้าม |
| Android API35 |42กรณี: ผ่าน40 ข้ามตาม providerเดิม2 ไม่มีล้มเหลว; Profiles EN/TH ผ่าน |
| Android canonical |68กรณี: ผ่าน60 ข้ามตาม phaseเดิม8; เทียบ shadowsทั้ง8และ upgradeทั้ง9phaseผ่าน |
| Desktop |72/72ทั้งLinuxและWindows พร้อมตรวจ installer/package ต้นฉบับ |
| Host |28/28 พร้อม Direct/Caddy/TURN/restart/image proofs |
| Cloud |150/150 หลัง retry เฉพาะjobเดิมหนึ่งครั้ง; smoke1/2/4/6/8streamsผ่าน |
| Web / Runtime |Webครบ8jobs; Runtimeครบ4jobs พร้อมต้นฉบับ14ZIPและตัวตรวจเดิม |
| Endurance |ยังไม่ใช้ผลรอบกลางทาง; 30/60นาทีรอซอร์สสุดท้ายก่อนเผยแพร่ |

Cloudรอบแรก149/150เพราะChromiumเริ่มไม่ทัน12วินาทีก่อนเริ่มscenario เก็บlogเดิมแล้ว รอAndroidทุกjobจบก่อนลองCloud jobเดิมซ้ำหนึ่งครั้งโดยไม่เปลี่ยนsource/เวลา/concurrency/sandbox ผลใหม่150/150และaggregateผ่าน ผู้ตรวจอิสระยืนยัน20งานที่ระบบแสดงซ้ำและ18artifactยังอ้างproducerattempt1ถูกต้อง

## งานถัดไป

1. เผยแพร่headเอกสารภายใต้ `[qualify-shards]` และรอshort gatesจริง โดยคงinput fingerprintsทั้ง7ส่วน ตรวจreuseตามเกณฑ์เดิม
2. ตรวจPR/main/งานReleaseที่ยังทำงานและtagชนกันก่อนmerge ด้วย `[publish-preview-v0.2.1]` แล้วตรึงmainทันที ห้ามเลื่อนmainระหว่างตรวจรับและเผยแพร่ exact-SHA
3. รันชุดเต็มบนmainสุดท้าย รวมnative/shards/Cloud/Web/Desktop/Hostและ30/60นาทีขนานกันเพียงขั้นสุดท้าย ตัวตรวจเดิมไม่รับincremental PRเพื่อreuseตอนเผยแพร่ จึงเลือกเส้นทางนี้เพื่อไม่เกิดรอบยาวซ้ำ Rootและผู้ตรวจอิสระยืนยันแล้ว ไม่ลดเวลา/assertions/validators
4. ผ่านครบจึงทำsigning/certificate/ติดตั้งทับAPKจริง11→12/ดาวน์โหลดassetสาธารณะ แล้วออกv0.2.1-previewแบบprerelease ไม่ตั้งLatestและไม่เปลี่ยนproductionWeb
5. อุปกรณ์จริง, iPad/PWA, เครือข่ายภายนอกและ120นาทีตามเกณฑ์Stableยังรอตรวจรับ

RootดูรวมงานและRelease; Agent1ดูAndroid/Host/Desktop; Agent2ดูWeb/Runtime; Agent3ดูCloud/endurance/aggregateอิสระ ใช้4ตัวรวมRootและมอบหมายต่อทันทีเมื่อเสร็จ

อ่าน[AI_HANDOFF.md](AI_HANDOFF.md)สำหรับSHA/แหล่งหลักฐาน/ขั้นตอนถัดไป ประวัติเดิมเก็บใน[checkpointก่อนหน้า](docs/checkpoints/20261215-0754/PROJECT_STATUS.md)และarchivesเดิมทั้งหมด
