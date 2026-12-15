# Wut Browser — สถานะล่าสุด

อัปเดต: 2026-12-15 09:18 Asia/Bangkok

**ความคืบหน้า48% (10/21ตามเกณฑ์เดิม) · Agents4/4 · mainตรึงที่eefcbb04 · ยังไม่เผยแพร่Preview**

| งาน | สถานะจริง |
| --- | --- |
| รอบสุดท้าย30/60นาที | ทั้งสองjobผ่านแล้ว30=08:45:15,60=09:15:08เวลาไทย เก็บlogต้นฉบับและartifactครบ รอตัวตรวจรวมอ่านrawJSON |
| CIหลัก49436365369 | attempt1จบ22success/1failure/2skip; เก็บความล้มเหลวเดิมไว้ ตอนนี้attempt2บนซอร์สเดิม |
| ทดสอบภาษา | retryเฉพาะjobครั้งเดียว09:16:22; jobใหม่152204962748ดาวน์โหลดinputสำเร็จและเริ่มทดสอบnativeจริง ยังไม่อ้างว่าผ่าน |
| การใช้ผลเดิม | ไม่รัน30/60ซ้ำ แถวAPIที่คัดลอกไปattempt2ยังใช้ต้นฉบับproducer1 ตรวจtimestamp/steps/ID/digestแยกจริง |
| ผลก่อนเครื่องoffline | JVM119, API35ผ่าน40/skip2, native7shardsและupgrade9phase, Cloud150/smoke5ขนาด, Host28/Desktop72ต่อระบบ, Webใหม่8jobsและRuntimereuseถูกต้อง |
| เกณฑ์ถัดไป | nativeภาษา → aggregateตรวจต้นฉบับ → releaseตรวจซ้ำ → protectedsign → ติดตั้งทับAPKจริง11→12 → ตรวจpublicassets19รายการ |
| รุ่น | Stablev0.2.0/code11, productionWeb0.3.5คงเดิม เป้าหมายv0.2.1-preview/code12/Web0.3.6 เป็นprereleaseไม่ตั้งLatest |

เครื่องทำงานยังoffline แต่GitHubActionsทำงานต่อ เกณฑ์เดิมตรวจZIP/hash/native/Cloudบนaggregateและreleaseครบ ไม่ลดเวลา/ข้อทดสอบ/การตรวจลายเซ็น การอ่านZIPซ้ำในเครื่องและอ่านreceiptสมาชิกบางไฟล์ยังทำไม่ได้ จึงไม่อ้างว่าได้ตรวจในเครื่องแล้ว

เก็บงานbenchmarkเดิม5ไฟล์และprovenanceแยกบนwork/transport-benchmark-current-20261215 ที่845124b โดยไม่แก้main ยังไม่เปิดPRหรือรันทดสอบ ชุด6Nodecases/45measurementsยังpendingเพราะCIเดิมไม่เรียกไฟล์เหล่านี้ ส่วนแพตช์ข้อความHostมีในmainแล้วจึงไม่ทำซ้ำ

Rootดูmain/retry/Release; Agent1ดูnative/signing; Agent2ดูWeb/Runtime/publicassets; Agent3ดู60/producer/aggregate รายละเอียดจุดส่งต่อและlocalcommitsที่ยังส่งไม่ได้อยู่ใน[AI_HANDOFF.md](AI_HANDOFF.md) อุปกรณ์จริง/iPad/เครือข่ายจริงและStableยังเป็นงานค้าง
