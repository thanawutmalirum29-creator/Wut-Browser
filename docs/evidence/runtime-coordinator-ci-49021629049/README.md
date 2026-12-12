# RuntimeCoordinator prototype — verified CI checkpoint

วันที่ 13 ธันวาคม 2026 (Asia/Bangkok)

[GitHub Actions 49021629049](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49021629049) ผ่าน 4/4 งาน เวลา 03:21:44 น. จาก source `c8ecca8ebd9110127ebe3c270709f325f0832eeb` บน `feature/web-runtime-coordinator-prototype`; full tree `010c143df0cd93f9c057fabfdc2a879243c7c066` ตรง reviewed local `95a29f6ae87cae7e3eda1135fe07489d9128a755`

| Suite | Chromium | Firefox | Playwright WebKit |
| --- | ---: | ---: | ---: |
| Owned WASI | 48 | 48 | 48 |
| Owned packages | 93 | 93 | 93 |
| Native IDB concurrency | 80 | 80 | 80 |
| RuntimeCoordinator | 210 | 210 | 210 |

Host ผ่าน 56+55 assertions; browser รวม 1,293 และทั้งหมด 1,404 assertions ตัวเลข browser รวม source hash checks ที่รันซ้ำแต่ละ shard 132 ครั้ง ไม่ใช่จำนวน test cases หรือฟีเจอร์ที่ไม่ซ้ำกัน Coordinator CI 630 = 3×(197+13); local เดิม 604 = 3×197+13 จึงไม่ใช่ฟังก์ชันที่เพิ่มขึ้น 26 ข้อ

Root อ่าน ZIP จริงครบ 4 ชุด ตรวจ SHA-256/ขนาดกับ API ใหม่, CRC, safe paths และ original entries 46 ไฟล์แบบ byte-exact ตรวจรายงาน browser 12 ฉบับและ host 2 suites พร้อมจับคู่ source hashes กับ tree ที่ทบทวนแล้ว ดู [ROOT_REVIEW.json](ROOT_REVIEW.json) และ [independent-ci-verification.json](independent-ci-verification.json)

[wut-coordinator-ci-49021629049-evidence.zip](wut-coordinator-ci-49021629049-evidence.zip) เก็บชุดหลักฐาน 61 entries รวม ZIP จาก GitHub ทั้งสี่ รายงานดิบ ภาพหน้าจอ source binding และประวัติการสังเกตเริ่มต้น SHA-256 `25d498c98c071f734bda9f54bd7e21d1e29901eb58860f31545dbdfcfdaa83aa` ขนาด 3,588,260 bytes การเก็บชุดนี้ใน Git ช่วยรักษาหลักฐานหลัง Actions artifacts หมดอายุ

ผล CAS simultaneous install รอบ CI คือ Chromium=A, Firefox=B, WebKit=A ตาม trace จริง ไม่ใช้ผล local เดิมแทน Native probes ตรวจ 20 Workers ใน scenarios และอีก 2 Workers ของ UI ต่อ engine ส่วน Playwright worker events ที่สังเกตจริงเป็น 18/21/18 เงื่อนไขเดิมตรวจว่ามี event จริง ไม่ได้บังคับให้จำนวนเท่ากัน

ขอบเขตนี้เป็นต้นแบบสองโปรแกรม Hello ของ Wut และ restricted host fd_write/proc_exit มี actual native Workers/IndexedDB พร้อม queue, cancellation, failure/manual recovery, cleanup และ generation guards บางกรณีใช้ held real response/result, explicit input injection และ synthetic adapter contract fixtures ตามป้ายกำกับในรายงาน ไม่ใช่การรันเกมต่อเนื่อง, CPU quota, RAM/FPS, guest OS หรือ full WASI

ยังไม่รวมต้นแบบนี้ใน Production หรือ Web v0.2.0 และไม่รับรอง physical Safari/iOS/iPadOS, installed PWA, APK, Roblox, Wolvesville หรือ cookie store ของเกมภายนอก ไม่มีการรันทดสอบผลิตภัณฑ์ซ้ำระหว่างการตรวจหลักฐานครั้งนี้
