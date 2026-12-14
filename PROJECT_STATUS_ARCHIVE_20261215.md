# Wut Browser — สถานะและเอกสารรับช่วงงาน

## 0.2.1 · เชื่อมต่อและกู้คืนเครื่องที่จับคู่

Android 0.2.1 (12) · Desktop และ Cloud 0.2.1 · Web Edition 0.3.6

[ไฟล์รุ่นที่เผยแพร่จริง](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest) · [วิธีเชื่อมต่อและตรวจปัญหา](docs/CONNECTIONS_021.md) · [เกณฑ์เผยแพร่](docs/RELEASE_PIPELINE.md)

ใช้ WUT1 กับ Host แบบ HTTPS/WSS ใน Android, Desktop และเว็บ ใช้ WUT2 ระหว่างแอป Android และ Desktop บนเครือข่ายที่เชื่อมถึงกันได้ หากสแกนแล้วเครือข่ายหลุด ให้ตรวจเครื่องที่บันทึกไว้ก่อนขอ QR ใหม่ การอัปเดต Android ให้ติดตั้งทับโดยไม่ถอนแอปหรือเคลียร์ข้อมูล

เริ่มจาก main `f38df59` และ PR #29 ที่ `39685fd` ตรวจไฟล์ v0.2.0 ด้วย SHA-256, aapt และ apksigner แล้ว เก็บรหัสแอปและใบรับรองเดิม ดู [บันทึกส่งต่อและผลทดสอบ](HANDOFF.md) และ [Actions](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions) เพื่อดูผลบนซอร์สปัจจุบัน การเปลี่ยนหมายเลขในสาขาไม่ได้ยืนยันว่าเผยแพร่สำเร็จ

ดู [สถานะ Wut Keyboard และการรับลิงก์ Android](PROJECT_STATE.md) สำหรับหลักฐานการรวมกับ WutOS และ [งานส่งต่อ](HANDOFF.md) ก่อนทดสอบรุ่นถัดไป

## 0.2.0 · Game Library and Clone Manager

Android 0.2.0 (11) · Desktop/Cloud 0.2.0 · Web 0.3.5 ต่อจาก [Stable 0.1.9](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.9) ดู [คลังเกมและ Host ส่วนตัว](docs/GAME_LIBRARY_020.md) กับ [เกณฑ์เผยแพร่](docs/RELEASE_PIPELINE.md) เปิดแท็บได้ตามทรัพยากรของเครื่อง การเชื่อมข้ามเครือข่ายต้องมีเส้นทางเข้าถึงได้หรือ Relay ที่ได้รับอนุญาต ยังไม่มี Relay สาธารณะที่กำหนดไว้

Preview ใช้ 30 และ 60 นาที Stable รวมถึงเว็บจริงใช้ 30, 60 และ 120 นาทีต่อเนื่อง ใช้หลักฐานเดิมได้เมื่อตรวจสอบแหล่งที่มา สภาพแวดล้อม และไฟล์ที่เกี่ยวข้องครบถ้วน ตรวจรุ่นเผยแพร่จริงจาก [Latest](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest)

## บันทึกรุ่นก่อนหน้า

## 0.1.9 · 14 ธันวาคม 2026 UTC

รับช่วงจาก `feature/smart-stability-019` ที่ `c2eb439` ตรวจ diff 110 ไฟล์เทียบ `c6ac4e9` พร้อม Issue #3 และ PR #18–21 ดาวน์โหลด APK v0.1.8 จาก GitHub แล้วตรวจด้วย SHA-256, apksigner และ aapt ตรงกับ baseline ของโครงการ รวมถึงแพ็กเกจและ code 9 ปรับตัวตรวจ Release ให้แยก SHA ของ PR กับ merge ที่ทดสอบจริง และตรวจการใช้หลักฐานข้าม attempt ยังไม่มีการรัน Release 0.1.9 บน main

แก้ Smart Auto เก็บหลักฐานภาพช้าข้ามคำตอบ hash และพักภาพตามสถานะการมองเห็นจริง [รอบแรกหลังแก้](docs/SMART_NETWORK_0.1.9_FIRST.json) กับกระดานจำลองประหยัด 26.55–40.59% เทียบ v0.1.8 ที่ 256 Kbps ส่งสถานะแรกซ้ำหลังเปลี่ยนขนาดจนต่ำกว่าเป้าหมาย 30% ทั้งสองรุ่นแสดงครบห้าสถานะและแก้ข้อความครั้งเดียวแม้ ACK แรกหาย

หลังปรับ JPEG เฉพาะช่วงภาพนิ่ง [ผลวัดใหม่](docs/SMART_NETWORK_0.1.9.json) ประหยัดข้อมูลเซสชัน 35.39–44.02% ในกระดานของโครงการครบทั้งห้าความเร็ว ค่าตอบรับไม่ได้ดีขึ้นทุกกรณี ดู [วิธีวัด](docs/SMART_0.1.9.md) และ [เอกสารรับช่วง](docs/HANDOVER_0.1.9.md) สำหรับผลทดสอบ Direct, Gateway, Keyboard, Desktop และ Android ที่ทำในเครื่อง

Stable ปัจจุบันคือ [v0.1.8](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.8) ที่ `9777ca3` ดู [ข้อกำหนด Release](docs/RELEASE_PIPELINE.md) ต้องรอหลักฐานที่ผูกกับซอร์สล่าสุด การอัปเกรดด้วยคีย์จริงและการตรวจ production ก่อนยืนยัน Stable

อัปเดต: 13 ธันวาคม 2026 (Asia/Bangkok)

## 0.1.7 ระหว่างตรวจรับ · Web Edition 0.3.2

ทำงานบน `feature/unified-browser-0.1.7` ต่อจาก `0307f60` รวมประวัติ PR #16 ที่ `d48543a` แล้ว ดู [ผลตรวจและงานที่ยังเหลือ](docs/HANDOFF_0.1.7.md) และ [รายละเอียดการตรวจหลักฐาน](docs/CI_REUSE.md)

Android 0.1.7 (8) ต่อจาก 0.1.6 (7) คงการตรวจลายเซ็นและการติดตั้งทับในขั้นตอนเผยแพร่ การ build แบบ debug ไม่ยืนยันการอัปเกรดแบบ production รุ่นนี้ยังไม่มี Gateway สาธารณะ ไม่มีผลยืนยันการเล่น Wolvesville และยังไม่เผยแพร่ 0.1.7

## Android และ Cloud 0.1.6 / Web 0.3.1

เริ่มหลัง [v0.1.5](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.5) ผ่าน [การตรวจอัปเกรด](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49079910167) สถานะการติดตั้งและข้อจำกัดของรุ่นใหม่อยู่ใน [คู่มือ 0.1.6](cloud/UNIVERSAL.md) และ [ตารางความเข้ากันได้](cloud/COMPATIBILITY.md) ดู [ไฟล์รุ่นจริง](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.6) และ [เกณฑ์ตรวจรับ](docs/CI_CLOUD_PLAY.md) รุ่นนี้ตรวจ Cloud Play ระยะสั้น 1, 2, 4, 6 และ 8 จอ ไม่มีผลการทดสอบต่อเนื่อง 30, 60 หรือ 120 นาที

## บันทึกก่อนเผยแพร่ Android v0.1.5 / Web 0.2.2

รวม PR #10 และ #11 ที่ `ac7b264` แล้ว Web CI [49066426668](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49066426668) ผ่านและ [ตรวจไฟล์บนเว็บไซต์](web/docs/pages-0.2.1-7f46fe.json) ครบ 53 รายการของ Web 0.2.1 ส่วน [รอบ 120 นาที f1](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49030085551/job/150811753999) จบแล้ว 6,495 assertions เฉพาะ Workers ในเครื่อง

[ผลทดสอบ Cloud Play ระยะสั้น](docs/cloud-smoke-0.1.5/README.md) ผ่าน 1/2/4/6/8 จอใน Chromium ก่อนเพิ่ม 144p ตัวเล่นใหม่มี 144p ในโหมดประหยัดแบตเตอรี่และเมนูรายเกม ให้ตรวจผลจาก Actions ของ commit ล่าสุดตาม [เกณฑ์ CI](docs/CI_CLOUD_PLAY.md) รวมรอบ 30/60/120 นาที เทียบ API 37 และตรวจ Web แยก ก่อนรวมและทำ exact-main + signed upgrade จาก [v0.1.4](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.4) ยังไม่มีผลจากเครื่องจริงหรือเซิร์ฟเวอร์ภายนอก การตั้ง PIN ต้องทำใน environment ของโฮสต์ส่วนตัวเท่านั้น

## สถานะล่าสุด — 13 ธันวาคม 2026 (Asia/Bangkok)

### Checkpoint 06:24 น. — Download CI และ crash recovery ตรวจรับแล้ว

อ่านแผนใน [Issue #3](https://github.com/thanawutmalirum29-creator/Wut-Browser/issues/3) อีกครั้งเมื่อ06:10น. และทำงานต่อโดยไม่ยกเลิก build/test/release เดิม Android v0.1.3 Preview และเว็บหลักยังให้บริการตามลิงก์เดิม; งานปิดซูมยกเลิกแล้วตามคำสั่งเจ้าของ

| สายงาน | หลักฐานล่าสุด | ขั้นต่อไป |
| --- | --- | --- |
| Web0.2.1 f1 | Functional CI9/9 และ duration30/60นาทีผ่าน; รอบ120 [CI49030085551](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49030085551) ยัง in progress ณ06:22น. | รอผลจริงเร็วที่สุด06:44:55น. ตรวจ artifact ก่อน formal tag/Release |
| Crash recovery | [CI49039291484](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49039291484), source1b1a2ab:78assertionsผ่าน; native sandbox witnessทั้ง2process, acknowledged IDB/OPFS recoveryและ54f1bytesตรวจอิสระแล้ว | รวมหลักฐานใน Release; ไม่ใช้แทน physical OS-reboot test |
| Download integration | [CI49039388391](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49039388391), source3c13e85/tree746682:4/4jobsผ่าน; original4ZIP/424membersตรวจครบ | รวมกับ Backup บน branch แยกแล้วทดสอบ interaction/update/CI อีกชุด |
| Combined Library/Download/Backup | branch `feature/web-local-runtime-tools`: Build66files shell02e96c7ecb63417b56b60d81 และ local cross-pane1,444assertions/3enginesผ่าน; native export/import, cold offline, retainedDocuments/Workerและ30TH/ENviewportcasesตรวจแล้ว | standalone regressions และ actual-f1 update; เตรียม Web0.2.2 Preview หลัง exact final-source CI ไม่ยืมผลคนละ build |
| Android duration ตาม Issue #3 | พัฒนา5ไฟล์ใน branch `test/android-v0.1.3-endurance`; pin emulator/fresh-session guard, แยก selection requestsจากactualtransitions,แก้ checksum pathแล้ว; ผ่านเฉพาะ syntax/source review ณเวลานี้ | Compile→1-minute protocol→independent30/60/120-minute CI; ยังไม่มีผล Android duration ให้ประกาศ |

[Crash evidence](docs/evidence/runtime-crash-ci-49039291484/README.md) และ [Download evidence](docs/evidence/download-ci-49039388391/README.md) รวม original ZIP, source bindings, raw results และ root review ไว้ครบ การแก้ Download เป็น test attribution contract เท่านั้น candidate61productfilesไม่เปลี่ยน ผล Firefox107เดิมยัง FAILEDและยังพิสูจน์initiatorของrequest85ไม่ได้ ไม่ใช้ผลใหม่ลบประวัตินั้น

**ข้อจำกัดที่ตรวจพบในเว็บ f1 ปัจจุบัน:** Chromiumที่viewport812×375 ปุ่มSettingsบนแถบซ้ายอยู่เลยขอบจอและแถบไม่เลื่อน [raw geometry/probe](docs/evidence/f1-navigation-limitation/README_TH_EN.md) เก็บ exact54file binding ไว้แล้ว การแก้แถบเลื่อนอยู่ใน combined branchและผ่านการทดสอบ375/580pxพร้อมไทย/อังกฤษ แต่ยังไม่อยู่ใน Production ณcheckpointนี้ ให้ระบุใน release notesจนกว่าจะเผยแพร่รุ่นแก้ Physical iPhone/iPad/installedPWA/GoogleLogin/Wolvesvilleครบวงจรยัง Not Tested

### Checkpoint 05:50 น. — f1 60 นาที / b8 120 นาที และ crash recovery ในเครื่อง

Web0.2.1 f1 รอบ60นาทีจบแล้วที่05:45:06น. [job150811753688](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49030085551/job/150811753688): **3,555 assertions / 60 checkpoints / 480 timed saves** และเวลา3,600,722.612528ms ส่วน Web0.2.0 b8 รอบ120นาทีจบที่05:44:11น. [job150791905165](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49023945763/job/150791905165): **6,463 assertions / 120 checkpoints / 960 timed saves** เวลา7,200,710.510524999ms Root ตรวจ ZIP ต้นฉบับ, source trees,54/38product files และ save files รวม1,502ไฟล์ตรงกันแล้ว ดู [หลักฐานใหม่](docs/evidence/runtime-duration-60-120-20261213/README.md)

เกณฑ์เวลาของ f1 ผ่าน30และ60นาที **2/3รอบ**; ยังไม่มีผลfinalที่ตรวจรับของรอบ120นาที จึงยังไม่มี formal tag/Release web-v0.2.1 ขณะนี้ b8 มี30/60/120นาทีครบ แต่ใช้แทน f1 ไม่ได้ ไม่มีการยกเลิก job ที่กำลังรัน

Crash recovery รอบแก้เฉพาะ native UI readiness ผ่าน **78 assertions ในเครื่อง**: หลัง IDB/OPFS ยืนยันเขียนแล้ว ฆ่าเฉพาะ sandboxed Chromium process ของ fixtureหนึ่งครั้ง แล้วอ่าน Libraryสองรายการ/notes/packageและVFS256bytesจากโปรเซสใหม่ตรงกัน มีroot/peer reviewและ [original FAILED62 + PASS78 evidence](docs/evidence/runtime-crash-recovery-local-78/README.md) แยกกันครบ Published-source CI ยังไม่ได้ตรวจรับ; ไม่อ้าง OS reboot, hardware durability หรือ physical iOS

งานขนานตาม Issue #3: Library backup ผ่าน isolated CI4/4แล้ว; Download integrationกำลังบันทึก source บน branchแยกพร้อมตรวจทุกGit blobก่อน fullCI; combined Backup+Download branch `feature/web-local-runtime-tools` Buildครั้งแรกผ่าน (66files, shell02da298aa3b31155c9dabd55) กำลัง review harness ก่อน browser qualification จึงยังไม่รวม main/Production ทั้งหมดนี้ไม่เปลี่ยน Android APK หรือยกเลิก release gateเดิม

### Checkpoint 05:35 น. — ผล duration และงานแยกหลังเผยแพร่ Android

Web0.2.1 f1 ผ่าน **รอบ 30 นาทีจริง** แล้ว: 2,085 assertions, 30 checkpoints, 240 timed saves และ 8 Workers ต่อเนื่อง ส่วน Web0.2.0 b8 ผ่านรอบ 60 นาทีจริง 3,523 assertions / 480 timed saves ตรวจ original ZIP, source และ save bytes อิสระแล้ว ดู [หลักฐานพร้อม root review](docs/evidence/runtime-duration-20261213/README.md) รอบ f1 60/120 นาทีและ b8 120 นาทียังไม่จบ ณ checkpoint นี้ จึงยังไม่เผยแพร่ formal web-v0.2.1/tag และไม่ยืมผลข้ามเวอร์ชัน

Library backup prototype บน `feature/web-library-backup-prototype` source `0a2f41feec2b2c0e19888fad28f146ae516df385` ผ่าน [CI49033743972](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49033743972) **4/4** รวม 2,020 assertions (1,818 behavior + 202 source hashes), 24 language/viewport cases และ native import conflict/atomicity checks ข้อมูลสำรองเป็น plaintext ของ Wut-owned definitions/notes แบบจำกัดขนาด ไม่ใช่ game cookies หรือ live state และยังไม่รวม Production ดู [หลักฐาน](docs/evidence/library-backup-ci-49033743972/README.md)

Download integration แยก branch `feature/web-local-download-lab`: shell `15b86338429cde467b7b5721`, closure `97a4bf8b50e7504007a1c431`; 61 product files ตรึงไว้ Local full runs FAILED271/178/384 เก็บผลตามจริง รอบ targeted HTTP503→explicit Retry ผ่าน107เฉพาะขอบเขต (29ต่อ engine ×3 +20source checks) มี source/root/QA reviews แล้ว กำลังเผยแพร่ source เพื่อ full CI4งานและ Preview; ยังไม่เปลี่ยน main/Production/version

Crash recovery เป็นงาน QA แยก: รอบแรก actual sandboxed Chromium SIGKILL ของ owned process หลัง native IDB/OPFS commit ทำจริง Library IDs/notes/package bytes กลับมาแล้ว แต่ run FAILED62 ที่การตรวจรายการ VFS UI หลังเลือกโฟลเดอร์ ยังไม่ถึง native OPFS post-crash readback จึงไม่อ้าง PASS หรือสรุป data loss กำลังตรวจ test readiness จาก native fieldset.disabled โดยไม่เพิ่ม flush sleep หรือเปลี่ยน product/security

Android v0.1.3 และเว็บไซต์หลักยังให้บริการ Preview เดิม; งาน anti-zoom ยกเลิกแล้วตามคำสั่ง เจ้าของอุปกรณ์ยังต้องทดสอบ iPhone/iPad/installed PWA/Google/Wolvesville ด้วยอุปกรณ์และบัญชีจริง ไม่มีผลนั้นจากชุด Linux engines นี้

### Android v0.1.3 เผยแพร่แล้ว — ปิด release gate ครบ

[Release v0.1.3 Preview](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.3) เผยแพร่เวลา **02:35:22 น.** จาก tag/source `f878fd6e770963c336ff9739f97ca1493b086d7b` ตรงกับ [full CI 49013782478](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49013782478) และ [signed release 49016293729](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49016293729) ที่สำเร็จแล้ว ไม่มีการเผยแพร่ v0.1.1/v0.1.2 ซ้ำ

| ด่าน | ผลที่ตรวจจริง |
| --- | --- |
| Build/Unit/Lint | Debug และ Signed Release ผ่าน; JVM 45/45 รันใหม่; lint 0 errors, 46 warnings, 1 hint |
| API35 / WebView124 | 35 ข้อ: ผ่าน33/ไม่ผ่าน0/ข้าม2 ตาม capability ที่บันทึกจริง |
| API37 / WebView145 | 60 ข้อ: ผ่าน52/ไม่ผ่าน0/ข้าม8; 7 เป็น upgrade methods ที่รันแยก และ1เป็น optional official-game smoke ที่ไม่ได้รัน |
| Network | 12/12 ผ่าน รวม TLS refusal, proxy และขอบเขต main/subresource error |
| Independent Sessions | 2/4/8 resident profiles, five-store isolation, logout เฉพาะโปรไฟล์, scoped clear, retained profiles, split/switch และ8-profile fresh-process upgrade ผ่าน |
| Popup/Fullscreen | native trusted gesture, opener/postMessage/window.close/Back/กลับเว็บเดิม; เต็มจอสองแบบและจำตัวเลือกผ่าน โดยรักษา view/document เดิม |
| Production upgrade | APK v0.1.2/code3 → v0.1.3/code4 ด้วย production signer และ install-r ผ่านบน API35; baseline fresh-process preflight และ Cookies/localStorage/IndexedDB/CacheStorage หลังอัปเดตตรงกัน ไม่มี uninstall/clear data |
| Public delivery | ดาวน์โหลด APK/checksum/notes จริง; ตรวจ apksigner และตรวจขนาด/API digest ของ11assets ตรงกับ distribution; เก็บ original CI evidence1,852ไฟล์ใน Release |

[APK](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.1.3/wut-browser-0.1.3.apk): `dev.wut.browser`, version0.1.3/code4, non-debuggable, minAPI26/target36, 12,350,508bytes. SHA256 **`d8a4a294e116e2c5b54865db0e2dbe98ce8d9149ed746d51ad7cb4cf3372caae`**; production certificate **`ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71`** ตรงกับรุ่นก่อนหน้า

ดู [หลักฐานย่อและ manifest](docs/evidence/v0.1.3-release/manifest.json), [ผลทดสอบ](docs/TEST_RESULTS.md), [การอัปเดต](docs/UPDATES.md), [RAM/CPU จริง](docs/RAM_CPU_REPORT.md) การอัปเดตทดสอบภายใต้ fixture live35วินาที/background5วินาทีก่อน preflight ไม่รับประกันข้อมูลเขียนวินาทีสุดท้าย, SessionStorage หรือเกมสดหลัง process death การวัด PSS เป็น owned fixtures รวม instrumentation ไม่ใช่หลักฐานว่า RAM ของ Wolvesville ลดลง

ฟีเจอร์ปิดซูมยกเลิกตามคำสั่งเจ้าของแล้ว คืน WebView zoom ตามธรรมชาติและนำเฉพาะ test ของข้อกำหนดนั้นออก ข้อทดสอบอื่นและประวัติ failure คงอยู่ทั้งหมด รุ่นนี้ **Preview** เพราะยังไม่ได้ยืนยัน physical-device gameplay, real Google login และ Wolvesville ครบวงจร

### Web/PWA 0.2.1 — เว็บหลักพร้อม Preview, functional CI 9/9 ผ่าน, รอ duration gate

[PR #8](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/8) รวมจริงเมื่อ 13 ธันวาคม 2026 เวลา 04:40:20 น. ที่ main `2d9dabc634dfcd874fd41adb04b5b62dfb77144f` โดยรักษา parent ทั้ง `7869bdd` และ `2b28ce0` ต้นทาง branch และ PR ผ่าน CI ครบชุดละ 9/9 งาน ก่อนพบข้อผิดพลาดของตัวตรวจ timer ใน exact-main Firefox รอบแรก ผลล้มเหลวเดิมยังเก็บไว้ครบ ไม่เปลี่ยนย้อนหลังเป็นผ่าน

Source ที่ผ่าน functional gate ล่าสุดคือ **`f99739f58ff2beb8272486852b834b27b738c433`**, full tree **`ad86d1f734474c0168540b5939c17418b5f12b12`**, Web tree `8be12183389cedae4ea95db96fe130b182cd20d6` ตรงกับ local `c00fc82d81f0ceae2e9c7480c382842140658c12`:

| Gate | ผลจริงและขอบเขต |
| --- | --- |
| [Web CI 49030758487](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49030758487) | 5/5 งานผ่าน; ตรวจ 5 actual ZIP, 37 raw suite reports และ 54 distribution files ตรง f1 |
| [Prototype CI 49030758401](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49030758401) | 4/4 งานผ่าน; ตรวจ 4 actual ZIP, 15 browser reports, 2 host suites; reported total 2,106 มี repeated source-hash checks 183 รายการ ไม่ใช่จำนวนฟังก์ชัน |
| Exact-main evidence | ทั้ง 9 ZIP รวม 1,713 original members; compact bundle 215 entries, SHA256 `73758296ce2e54eec6e7a5a0e0f837c002ba2679f55cf1465cdf51ba16f18651` |
| Immutable Preview | [aa3ae431](https://aa3ae431.wut-browser-web.pages.dev/) ผ่าน actual Chromium/Firefox 303 assertions พร้อม 53 HTTPS files/7 headers; บันทึกวันที่และ source เดิม ไม่อ้างว่ารันซ้ำใน Production |
| Cloudflare Production | [b22ffb9d](https://b22ffb9d.wut-browser-web.pages.dev/) จาก f99739f สำเร็จ 04:51 น. duration 22s; [URL หลัก](https://wut-browser-web.pages.dev/) ยังเป็น Preview |
| Continuous qualification | [49030085551](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49030085551) รัน 30/60/120 นาทีแยกงาน กำลังทำงาน; ยังไม่ใช้ผลระหว่างรอบเป็น PASS |

Build ปัจจุบันเป็น version 0.2.1, shell **`f1a18ac265fb3e88b4ef7626`**, Lab closure **`62e7a3003097312cd1a949e0`**, 16 allowlisted Lab files และ 47 owned offline assets ทั้ง 54 build files ไม่เปลี่ยนจาก Preview ที่ตรวจแล้ว Cloudflare log ยืนยันไม่มี Functions; ไม่มีการเพิ่มบริการเสียเงินหรือแก้โปรเจกต์อื่น ดู [branch evidence](docs/evidence/local-runtime-lab-ci-49028174482/README.md), [final main evidence](docs/evidence/local-runtime-lab-main-ci-49030758487/README.md) และ [deployment](web/docs/DEPLOYMENT.md)

**ยังไม่สร้าง tag/Release `web-v0.2.1` ณ checkpoint นี้**: Issue #3 กำหนดการทดสอบต่อเนื่อง 30/60/120 นาทีต่อรุ่น จึงรอผลและ raw artifacts ครบทั้งสามงานของ f1 ก่อน formal publication รอบ 30/60/120 เริ่ม timed phase จริงเวลา **04:45:04.269 / 04:45:02.112 / 04:44:55.126 น.** ตามลำดับ รอบ 120 นาทีจะครบเร็วที่สุด **06:44:55 น.** งานใช้ source `e86f026c6094a0856395f72c7a000ffe932196c4` / tree `d5e8cdb4d2d1dc52f1c41363bcb0fa9768c9bc79` และ pin f1 bytes ทั้งหมด ระหว่างรอบมี 1/2/4/8 Workers, 100 switches และ actual save checkpoints; workload ต่อเนื่องคือ Orbit ไม่ใช่ Hello guest ที่รันสั้น งาน b8 เดิม 60/120 นาทีคงทำต่อ แต่ใช้แทน f1 ไม่ได้

**ประวัติ timer failure และการแก้:** [main prototype 49029707300](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49029707300) จบ 3/4 งาน; raw Firefox `performance` timestamps 1360→3359 ให้ 1,999ms เทียบ native requested 2,000ms ขณะ held Worker ถูก terminate และงานต่อไปทำงานจริง เก็บ original ZIP/log/raw `357d4163…` ไว้ [main failure evidence](docs/evidence/local-runtime-lab-main-ci-49029707300/README.md) การแก้เปลี่ยนเพียง `runtime-coordinator/test-browser.mjs` เพิ่ม passive native timer request/callback/clear/termination witnesses และผูก instance/generation จริง ไม่เปลี่ยน timeout, clock หรือ product ไม่ใช้ epsilon เก็บ exposed clock เป็น diagnostic; Node monotonic interval รวม queue/transport จึงไม่เรียกว่า internal timeout duration โดยตรง ผ่าน local 628 assertions และ final main CI ข้างต้น [Timer evidence](docs/evidence/coordinator-timer-witness/README.md) แยก synthetic validator negatives 6/engine ออกจาก actual runtime cases ชัดเจน

[Production binding เดิม 297 assertions](docs/evidence/local-runtime-lab-production-2c51a5e2/production-http-report.json) เวลา 04:46:00–04:46:32 น. ยังคงผูก main2d9/2c51a5e2 โดยตรง ไม่แก้ metadata เป็น deployment ใหม่ [Current f997/b22ffb9d binding](docs/evidence/local-runtime-lab-production-b22ffb9d/ROOT_REVIEW.json) ผ่านครบ 53 primary responses/7headers และ3immutable responses แบบ HTTP-only สอง attempt: รอบแรกตรวจprimaryครบแต่immutable timeout20s จึงยังคงFAILED286ไว้; รอบต่อเนื่องตรวจเฉพาะ3URLที่ยังไม่ได้คำตอบด้วยdeadline/TLSเดิมและผ่าน ไม่ยิงprimary53ซ้ำ ไม่มีการนับ Preview303 ว่าเป็นการรันทดสอบใหม่

Local Runtime Lab เป็น opt-in ที่หน้าเริ่มต้นสำหรับ owned Hello สองรุ่น แยก definition/profile/label/note ของ Wut, clone เริ่ม note ว่าง, scoped delete/native Web Locks, ปฏิเสธ package version ที่เปลี่ยน, ให้ผู้ใช้ retry หลัง HTTP failure และคืน saved definitions แบบ inactive โดยไม่สร้าง Worker เอง การสลับเมนูเก็บ Lab/Orbit document เดิม ข้อมูล Lab ยังไม่รวมใน backup เดิมของ Launcher/VFS/Orbit ต้นแบบ backup/import แยกกำลังตรวจ ไม่ประกาศว่าผู้ใช้สำรอง Lab ได้แล้ว และไม่อ้างว่า Wut profile แยก Cookies เว็บไซต์ภายนอก

### Web/PWA 0.2.0 — Release ที่ผ่านเกณฑ์และประวัติ Production ก่อน 0.2.1


[PR #7](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/7) รวมแล้วที่ **`15812c74963aa6b8aca86dd3089c73c90b6b759a`**; tree `6986b562e6175b0bc6d05862bb1066448de9d370` ตรงกับ PR merge ที่ผ่าน [CI49017062468](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49017062468) ครบ5/5jobs ทุกไฟล์ Web tree `5ba9b10b9fefd402f0df27ae3123e5234ffecc69` ไม่เปลี่ยน Android source/workflow

หลังแก้การตรวจสถานะเบราว์เซอร์เฉพาะ6 test harnesses ได้ main **`77bdf15b382770bb06b3157335887b9f81a60c4c`**, full tree `1b7ba73295539d4560b7439d8ff0a0547afc852d`, Web tree `9428f831109bb1dc35c3259d5d0117a1e050efa2` ผ่าน [CI49019346726](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49019346726) **5/5งาน** จบเวลา03:02:15น. ตรวจทั้ง5ZIPตรง authenticated GitHub digest/size และอ่านรายงานดิบครบ **31รายงานผ่าน** rootตรวจรายงานในZIPซ้ำโดยตรงแล้ว ไฟล์build38ไฟล์ตรง immutable shell **`b8d8d5df3e8be268ac7de208`** ทั้งหมด

Cloudflare deployment **`9f8ccbe4-b61a-46cb-af65-b73350a5bc68`** จาก main77bdf15 สำเร็จที่ [Production](https://wut-browser-web.pages.dev/) และ [immutable deployment](https://9f8ccbe4.wut-browser-web.pages.dev/) ตรวจ HTTPS จริงใหม่ **37HTTPassets+7security headers** ตรง artifactครบ การตรวจฟังก์ชันจากURLหลัก **259 assertions** เวลา02:44:25–02:45:02น. ใช้product bytesb8เดียวกันกับdeployment252d12aeเดิม ใน Chromium151/Firefox153 ครอบคลุม localfiles/backup/readback,2Workers/WASM,save/fullscreen/manualcheck/offline ไม่มีpageerrors/off-origin requests ไม่อ้างว่ารันทดสอบ259ซ้ำในdeploymentใหม่

[Web GitHub Release `web-v0.2.0`](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/web-v0.2.0) เผยแพร่เป็น **Preview** เวลา **03:09:03 น. วันที่13ธันวาคม2026** โดย tag ชี้ source77bdf15 ตรงกับ CI ที่ผ่าน API ยืนยัน draft=false/prerelease=true และไฟล์แนบ10รายการมี digest/ขนาดตรงกับชุดที่ root ตรวจอนุมัติ Static ZIP SHA256 `79457148b6c543ffdc182a4519be392e774f48d6d8a39aba41cad060f323bb75`; evidence ZIP SHA256 `3971f73880abd3c2ee60225b6f17c8834ea41ee74d84b11790cc0d7243863b37` พร้อม ROOT_REVIEW และ SHA256SUMS แยกจาก Android tagv0.1.3 และ APK เดิม ตรวจดาวน์โหลด static ZIP, evidence ZIP และ checksum จาก public URL จริงครบแล้ว: 38static files,116evidence entries,31rawreports และ checksum9รายการตรงกัน ดู [หลักฐานหลังเผยแพร่](docs/evidence/web-release-0.2.0/publication/independent-postpublication-verification.json) SHA256 `bb9dbac6e3fc0c94109570328f6ad7ab2effef218be015d7ce856a3d41774a71`

รอบก่อน [CI49017891008](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49017891008) ยังคงเป็นผลล้มเหลว3ผ่าน/2ไม่ผ่านตามจริง Firefoxเดิมปุ่มโหมดไม่พร้อมและยังพิสูจน์ลำดับสาเหตุทั้งหมดไม่ได้ การแก้รอ native fullscreen, class/layout, viewport และ dialogจริงภายในdeadlineเดิมก่อนคลิกครั้งเดียว WebKitเดิมtimeOriginต่าง1msทั้งที่nonce/node/iframeIDsคงเดิม จึงใช้nativeDocument handleร่วมกับหลักฐานเดิมและnegativecontrolจากreloadจริง เก็บนาฬิกาดิบทั้งหมด ไม่mockAPIหรือใช้epsilon ผลprobe40000อ่านไม่ทำให้clockdriftเกิดซ้ำ จึงไม่อ้างพิสูจน์บั๊กภายในWebKit

สิ่งที่พัฒนาและผ่าน desktop-engine gates แล้ว:

- PWA ไทย/อังกฤษ, Safari Add to Home Screen guidance, current display context, safe areas, diagnostics, offline app shell และ manual updates
- Local file library: OPFS เมื่อ API ใช้ได้/IndexedDB fallback, hash/revision checks, atomic commit, backup/import, scoped deletion และ storage estimate ตามจริง
- Owned Orbit Catch: WebAssembly จริงใน Workers, input/render/save/restore, retained1/2/4 panes, fullscreenสองแบบ และ adaptive presentation จาก actual frame timing
- Session Lab แยก origin sharing/namespace/independent cookie store ชัดเจน; Firefox Containers prototype มีหลักฐานจริงแยกจาก PWA
- Final exact-main CI5งานและ31rawreportsผ่าน; static38ไฟล์และProduction37HTTPassets+7headersตรงb8 รุ่นtestที่แก้แล้วผ่านในเครื่อง: runtime210/launcher73/coexist227/migration962/local-filesUI281/direct production0.1.0→0.2.0อีก382assertionsในสามengine รวม2135assertionsใน6suitesที่มีขอบเขตซ้ำ ไม่ใช่จำนวนฟังก์ชัน
- Strict HTTPS Preview259assertionsผ่าน; adaptive policy146 และfullscreen UI109ผ่าน โดยรอ native event/class/layout จริง ไม่ลด assertion หรือแก้ production CSS ให้ผ่าน test

หลักฐาน final CI/Production อยู่ใน `docs/evidence/web-release-0.2.0/main-ci-49019346726/` และชุดRelease evidence ที่เก็บ rawreports/failures แยกจากสรุปเดิมในparentfolder Receipt all-artifacts-verified SHA256 **`430b7cefbd16e520fbd6582467ae4667952b3b6ccddbb7702e6a3663f6396350`** ผลล้มเหลว CI49013794231/49014867834/49015807264/49017891008 เก็บแยกตามจริง การแก้ sparse native frame sampling รักษา pressure2s/recovery8s; การแก้fullscreen testรักษา timeoutเดิมและWorker identity ดู [ผล Web](web/docs/TEST_RESULTS.md)

### งานถัดไปตาม Issue #3 และขอบเขตที่ยังไม่ผ่าน

อ่าน [Issue #3](https://github.com/thanawutmalirum29-creator/Wut-Browser/issues/3) ล่าสุดแล้วและ map ทุกช่วงไว้ใน [ROADMAP.md](ROADMAP.md) **ไม่ปิด Issue ทั้งหมดเพียงเพราะเผยแพร่รุ่นนี้** Native v0.1.3 gates จบแล้ว งานเสริมแยก branch ต่อได้

- Restricted WASI Preview1 prototype: branch `feature/web-wasi-preview-prototype`, remote `c1c89b3ef6811113cac22d6980b8a925c86742d8`; owned191-byte module, exact hash/import restrictions, fd_write/proc_exit, bounded Worker execution; host56/browser128assertionsผ่าน ตัวอย่างแยกนอก Vite Production ไม่ใช่ full WASI/APK/Android/Windows runtime
- Virtual Package prototype: [branch `feature/web-wasi-package-prototype`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-wasi-package-prototype/web/experiments/wasi-packages), remote **`7e5cc2f9e7442045934c6190c05cebd1b596cdef`** ตรงlocal865b177/fulltree`d3f69aac9344e236cf0cb938753c8e607f6acc98` ทั้ง18ไฟล์ พัฒนาและผ่าน55host/251browserassertionsใน3engines: catalog-pinned ownedHello2รุ่น, atomic install/update/rollback, realIDBabortหลังputสำเร็จโดยไม่เหลือorphan, แยกnote appdata, browser-processreopenและรันinstalledbytesโดยไม่fetchpackageใหม่ ไม่ใช่offlinePWA/APK/Roblox/physicaliOSproof
- Actual concurrent package writers: local **`34e15d1db0a73a424b87f91434b88d6f66cf6511`** เพิ่ม4ไฟล์โดยไม่เปลี่ยน18ไฟล์ต้นแบบเดิม ผ่าน **222 assertions** ในสามengine ตรวจ9กรณี stale install/overlapping install/stale rollbackจากสองหน้าและคนละIDBconnection ตัวเขียนเก่าอ่านrevisionใหม่จริงในwrite transactionแล้วabortโดยไม่มีPUT/commit ข้อมูลผู้ชนะคงเดิม และconnectionที่abortยังcommitใหม่และรันinstalledWASMได้ rootตรวจโค้ดและrawtracesแล้ว เผยแพร่บนbranchต้นแบบแยกที่ **`4156f307f9e6f55f9da4ebe5fb0169b1345582ee`**, tree `eecf3b735be007c338726f4376e47a8cc403bd91` ตรงlocal34e15d1ทั้งrepository ตรวจparentchainและ4blobตรงกัน ทุกไฟล์เดิมไม่เปลี่ยน ไม่มีการรวมmainหรือdeploy
- Parallel Runtime Manager: พัฒนาและเผยแพร่ต้นแบบบน `feature/web-runtime-coordinator-prototype` ที่ **`c8ecca8ebd9110127ebe3c270709f325f0832eeb`**, full tree `010c143df0cd93f9c057fabfdc2a879243c7c066` ผ่าน [CI49021629049](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49021629049) **4/4งาน** เวลา03:21:44น. ใช้ bounded preparation queue, lifecycle/generation guards, actual Worker cancellation/crash/manual recovery, cleanup และ pinned-version guard ของ owned WASI adapter rootตรวจ actual ZIP ทั้ง4, original entries46, browser reports12 และ host2suites ตรง fresh API/source hashes แล้ว รวม1,404assertionsมี repeated source hash checks132ครั้ง ไม่ใช่จำนวนฟีเจอร์ ดู [checkpoint และหลักฐานถาวร](docs/evidence/runtime-coordinator-ci-49021629049/README.md) ต้นแบบไม่รวมใน Web0.2.0/Production และไม่รับรองเกมต่อเนื่องหรือ full WASI
- Saved Runtime Library: เผยแพร่ `feature/web-runtime-library-prototype` ที่ **`0e61252d9c593e8c7bc27f4697082d4fe1ba6c50`**, tree `6c12c5e8b9551dd60f4dfd4f561efc2df513de9d` ตรง local305079c ผ่าน [CI49023244618](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49023244618) **4/4งาน** เวลา03:37:39น. ใช้ stable Game/Instance/Profile/Runtime IDs, durable owned notes, clone พร้อมโปรไฟล์ใหม่และโน้ตว่าง, native IDB CAS และ actual Web Locks ป้องกัน run/delete จากหลายหน้า ผ่าน2/4/8definitions, scopeddelete8→7, controlledbrowserprocessreopenและlate-read/subscriber-close races Library226assertionsต่อengineคือ209behavior+17hashes; ทั้งCI2,082รวมrepeatedhashchecks183ครั้ง rootตรวจ actual4ZIP/52entries/15browserreports/host2และsourcehashesแล้ว [หลักฐานถาวร](docs/evidence/runtime-library-ci-49023244618/README.md) โปรไฟล์นี้แยกเฉพาะข้อมูลของWut ไม่ใช่externalcookiestore และยังไม่อยู่ในProduction
- Preview integration: `feature/web-local-runtime-lab` รวม opt-in entry, explicit owned-asset allowlist, offline shell และการอัปเดตจาก released Web0.2.0 เป็น **Web0.2.1 candidate** แล้ว Current product commit **`df134efc9f2d269e36c900ff8a9abb070bc4eb35`**, shell **`f1a18ac265fb3e88b4ef7626`**, closure `62e7a3003097312cd1a949e0`, 54distribution files ผ่าน local built/offline/actual503-retry **310**, actual released-b8 upgrade **163** และ viewport **309** assertions ในสามdesktopengines/24ขนาดจอและภาษา รอบก่อนพบพื้นที่กด native disclosure19–25px จึงแก้ CSSเพียงหนึ่งruleให้44pxแล้วรันใหม่ทั้งสามชุด Rootตรวจ54files/46SRI/16closure/actualReleaseZIP38filesและrawreportsครบ ดู [Lab](web/docs/LOCAL_RUNTIME_LAB.md) และ [root review](web/docs/evidence/local-runtime-lab/touch/ROOT_REVIEW.json) ผลa9/2fเดิมและviewportfailureคงเป็นประวัติแยก exact-source branch/PR/main functional CI และ Preview ผ่านแล้วตามหัวข้อปัจจุบัน; formal Release ยังรอ f1 duration gate ไม่ใช่ผล physical Safari/iOS
- Optional runtime capabilities: เผยแพร่ `feature/web-runtime-capabilities-prototype` ที่ **`0f274d2c5eb3258be5dd7194c2092717e9a2e2d5`**, full tree `488e29f5e217ade40b7959e09ef382b9e53e617d` ตรง reviewed local12704d0 ผ่าน [CI49025795749](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49025795749) **4/4 งาน** เวลา04:03:07น. ตรวจ actual4ZIP/63entries/18browserreports/3hostsuites รวม **2,670 assertions ซึ่งมี repeated source hash checks 222 ครั้ง** รัน owned SIMD และ isolated SAB/Atomics จริงทั้งสาม engine; WebGPU ของ Chromium เป็น null-adapter ส่วน Firefox/Linux WebKit ไม่มี API จึง **ยังไม่มี positive GPU compute proof** มี actual15s deadline และ15nativeWorkers/engineที่terminateครั้งเดียว เก็บผล local497/CSPdiagnosticเดิมแยกจาก local536 และ CI capability562 [หลักฐานถาวรและ root review](docs/evidence/runtime-capabilities-ci-49025795749/README.md) ต้นแบบยังแยกจาก Production; nativevisibility/pagehide และ physicalSafari/iOS ยัง Not Tested
- Current-product soak: shell **`b8d8d5df3e8be268ac7de208`** ผ่าน **2,014 assertions / exit0 / actual1,800,711.381ms** ในช่วง03:16:20–03:46:21น. มี8ownedWorkersเดิม,100dedicatedswitches,2/4panes,30checkpointsและ240actualWASMsavefiles Rootอ่าน240savesตรงhash/สถานะจริง ตรวจZIP296entriesและ38distributionfilesตรงpublicReleaseZIPจริง+frozendistหลังรันแล้ว [หลักฐานb8รอบใหม่](docs/evidence/web-runtime-b8-soak-30m/README.md) Foregroundถูกอ่านตอนเริ่มและทุกcheckpoint มีshortQAสองช่วงตามบันทึก ไม่ใช่continuousvisibility/performance/physicaldeviceproof และไม่ใช่60/120นาที
- Long-duration CI: [CI49023945763](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49023945763) source **`a34cd3ca6f1c3502fc43be5ec3071bf4b0ef7dbf`** เริ่มจับเวลา120นาทีจริง03:44:06.262น. Rootอ่านcheckpoint31เวลา04:15:06.973น. elapsed1,860,705.917ms/8Workers/errors0แล้ว แต่ยังไม่ผ่านระยะเต็ม แยกเริ่ม [CI60นาที49027015675](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49027015675) source **`a74f95f8f1d51cbc5fb95b1d652ce818e391ffe7`** เวลา04:14:33.344น. และพบcheckpointแรกจริง ดู [launch evidence](docs/evidence/web-long-run-60m-ci-49027015675/README.md) ทั้งสองรอบใช้released b8และยังรันอยู่ ไม่มีการยกเลิก/ลดเวลา ต้องตรวจactualduration/checkpoints/480หรือ960saves/artifactsก่อนตัดสินผล ระยะครบเร็วสุด60min05:14:33น./120min05:44:06น. ไม่ใช้ผล30minหรือผลระหว่างรอบแทนผลเต็ม
- 30-minute owned-runtime soak ของ **shellเก่า2981ffb659953e247ba73067** ผ่าน2014assertions,8Workers,100switches,30checkpoints,1,800,715.554msจริง ดู `docs/evidence/web-runtime-2981-soak/` ไม่ใช่ผล soak ของb8หรือ60/120นาที
- Physical iPhone/iPad, installed PWA, macOS Safari, Edge, physical Android browser และ Google/Wolvesville/Roblox gameplay ยัง **Not Tested** มีหน้า owner diagnostics ให้ผู้ใช้เก็บรายงาน local-only ไม่มีข้อมูลบัญชีเกม
- Official Wolvesville page: เปิด `https://www.wolvesville.com/?play` จาก Cloud Chrome จริงหนึ่งครั้ง โหลดจาก Loading Sounds ถึงหน้าเลือก Google/Facebook/Apple/email และ Sign in แล้ว [receipt](docs/evidence/wolvesville-web-20261213/official-page-observation.json) เวลา03:20:56น. ยังไม่ได้กรอกบัญชี ยอมรับเงื่อนไข หรือเข้าแมตช์ ไม่ใช่หลักฐาน Google Login, popup return, เสียง, WebSocket, gameplay, iframe หรือ Android/iOS compatibility
- ไม่รองรับ arbitrary APK/EXE execution หรือ independent third-party cookie stores ผ่านเว็บไซต์ปกติ; ไม่ข้าม anti-cheat/DRM/TLS และไม่ใช้ cloud game processing

### วิธีรับช่วงต่อ

อ่านสถานะล่าสุดส่วนนี้ก่อนประวัติด้านล่าง ตรวจ main/PR/Actions/Release/Cloudflare จริงก่อนแก้ source Androidv0.1.3/f878 และ Web0.2.0/77bdf15 Release คงเดิม Web0.2.1 f1 รวม PR8 และแก้เฉพาะ timer harness ที่ mainf99739f แล้ว functional CI49030758487/49030758401 ผ่านครบ9/9 งาน Cloudflareb22 สำเร็จจาก exactsourceนี้ formal Release/tag ยังต้องรอ f1 independent30/60/120min49030085551 จบและตรวจทุก raw save/hash งาน b8 independent60min49027015675/120min49023945763 คงทำต่อ ห้ามนับ checkpoint หรือ b8 แทน f1

Download ต้นแบบ74ff831 ผ่าน4CI jobsและ root raw review แล้ว แต่ยังแยกจาก main x86 ownedcounterผ่าน44host+207browser checks และเผยแพร่ source จริง `f62189434904305d92d0e55a0709af8d84ada97d`/tree`8d1ac6cb60caccf1664007e590b09ed91e0aaea5` ผ่าน CI49031531873 สี่งานแล้ว; [rootตรวจ4ZIP/32entries/4rawreports](docs/evidence/x86-guest-ci-49031531873/ROOT_REVIEW.json) และแยก293assertions=44host+186browserbehavior+63repeatedsourcechecks ไม่ใช่ APK/Androidguest/Roblox Library metadata backup ต้นแบบ branch`feature/web-library-backup-prototype` ผ่าน source review และlocalhost67/backupbrowser282/existingLibraryregression644แล้ว เก็บfirstWebKitfresh-history-file254failureและแก้เฉพาะpageshowก่อนrerun; isolatedCIกำลังเตรียมแยก; ห้ามเปลี่ยน f1 ในช่วงรอ timed gate Physical devices/gameplay ยัง Not Tested จนมีผลจริง

## ประวัติ checkpoint ก่อนเผยแพร่ v0.1.3

ข้อความ pending/failed ในส่วนต่อไปเป็นสถานะในอดีต ผลล่าสุดด้านบนเป็นสถานะปัจจุบัน ไม่มีการเปลี่ยนผลล้มเหลวเดิมให้เป็นผ่าน

### รับช่วงต่อ: แก้ตัวตรวจปุ่มเว็บใน API35 หลังรวม PR #5

[PR #5](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/5) รวมแล้วที่ main `1ca8f4f3b9d9d46c5ef9512f14877ec329b54e63`; PR CI `49006764623` ผ่านทั้งสามงาน แต่ [exact-main CI 49010665795](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49010665795) พบ API35 ล้มเหลว 1 ข้อจาก35ข้อ (32ผ่าน/2ข้ามตาม capability) ขณะรอหา HTML button ก่อนส่ง gesture ไม่ใช่ผลล้มเหลวหลังเปิด popup Build ผ่าน และ canonical API37 ยังทำงาน ณ checkpoint นี้ ไม่ยกเลิกงานเดิมและยังไม่เปิด release gate

ดาวน์โหลด artifact `16633525008` ผ่าน GitHub connector และตรวจ SHA256 `8cbd99a065d7f2f05df9b813ca7cc74c60cc5f7bd512eff49685a50dca4ce6f9` แล้ว ภาพต้นฉบับแสดงปุ่ม **Open owned popup** ชัดเจนบนเว็บทดสอบของเรา แต่ XML มีเพียง WebView root/title ไม่มี HTML descendants; native controls ของ Wut ยังอยู่ ผลเป็นความไม่ตรงกันระหว่างภาพกับ accessibility subtree บน WebView124 ไม่เพียงพอระบุว่าเป็นบั๊กภายใน provider หรือ Android cache และไม่มีการส่ง input ในเคสนี้

แก้เฉพาะ test และตัวตรวจหลักฐาน: ใช้ visual-state checkpoint, DOM layout/hit-test ของปุ่มใน fixture ที่โครงการควบคุมเอง, แปลงพิกัด viewport และ root view เป็น screen coordinates จริง แล้วกดผ่าน UiDevice เพียงครั้งเดียว บันทึก `isTrusted`, user activation, document ID และตำแหน่ง input; เพิ่มภาพก่อนกด ส่วน popup/opener/session/native Back to site และคำอธิบาย external Google login ยังตรวจครบตามเดิม ไม่แก้ production/zoom, ไม่เรียก click/window.open ผ่าน JavaScript, ไม่เพิ่ม timeout และไม่ข้าม test

Source review อิสระผ่านหลังแก้ root-to-screen mapping; local fixture-enabled Debug app และ AndroidTest APK build ผ่านรอบสุดท้าย24วินาที (5 tasksรันใหม่/68 up-to-date; Kotlin AndroidTest compile รันจริง) และ validator ปฏิเสธข้อมูลสังเคราะห์ผิด16กรณี การตรวจ validator นี้ **ไม่ใช่ผล Android device test** ต้องส่ง source สุดท้ายหลัง run เดิมจบ แล้วผ่าน full API35/37 บน main และ production-signed v0.1.2→v0.1.3 ก่อนเผยแพร่ ดู [หลักฐานและข้อจำกัด](docs/evidence/v0.1.3-main-api35-popup-observer.json) การส่งตรง main รอบนี้เป็นการแก้ test ที่ผ่าน peer review เพื่อให้รัน exact-main gate รอบเดียว ไม่มีการลดเงื่อนไข release

### Checkpoint ก่อน full CI รอบใหม่

Native candidate ที่ตรวจ Build แล้วคือ local `eba01453e87bee0847137fef1e07efabf969a7c6` ส่งขึ้น PR #5 หลัง run เดิมจบครบทุกงานโดยไม่มีการยกเลิก ส่วน README และ Release Notes แก้ข้อความเก่าที่เคยอ้างปิดซูมให้ตรงกับ source จริงแล้ว การเปลี่ยนเอกสารนี้ไม่เปลี่ยน 66 native build inputs ของ v5 และไม่ใช้แทนผล device CI

Web/PWA แยก branch ต่อเนื่อง: ชุด compatibility ล่าสุดผ่าน237 assertions (Chromium72, Firefox76, WPE64 และ shared25), product124, hosting145, storage7เคสต่อ Chromium/Firefox และ manual lifecycle ทั้งสองengineผ่าน รายงานก่อนหน้า224เป็น checkpoint ประวัติ ไม่ใช่ผลสุดท้าย Local VFS ผ่าน413 assertions ก่อนพบ startup/versionchange race ใน peer review จึงกำลังแก้และทดสอบซ้ำ ยังไม่เชื่อม UI/เผยแพร่ Runtime เกมตัวอย่างที่โครงการสร้างเองผ่าน108 assertions หลังแก้การวาดจริงของ WebGL และพิสูจน์เปิด Worker/Wasm จาก cache ขณะหยุด server จริง ยังไม่ใช่ APK runtime หรือผลเกมบุคคลที่สาม ผลทั้งหมดนี้ไม่แทน Safari/iPhone/iPad จริงซึ่งยัง Not Tested

### เปลี่ยนขอบเขตตามคำสั่งเจ้าของ: ยกเลิกฟีเจอร์ปิดซูม

เจ้าของยกเลิกการปิด Pinch/Double-tap Zoom และสั่งนำเฉพาะข้อทดสอบปิดซูมออก ให้ WebView ทำงานตามธรรมชาติ จึงคืนการตั้งค่าเดิมจาก main `f3cee8715914a42a774ac03c24bd3c1167dd433f`: `builtInZoomControls=true`, `displayZoomControls=false`, ไม่ override `setSupportZoom` และไม่มีการส่ง disabled policy ซ้ำเมื่อหน้า commit การรักษา multitouch ใช้การส่ง input ปกติของ WebView ไม่มีการดัก gesture/ฉีด JavaScript/แก้ viewport ของเกม

- นำเฉพาะ test `disabledWebViewZoomPreservesTwoPointerGameInput`, fixture/helpers ที่ใช้เฉพาะ test นี้, zoom evidence contract และ assertion ว่า settings/scale ต้องปิดซูม ออกตามคำสั่ง ไม่แก้ผล CI เก่าให้เป็นผ่าน
- คง Popup/opener/postMessage/window.close/Android Back/กลับเว็บเดิม, Fullscreen ทั้งสองแบบ/จำตัวเลือก/ไม่ reload, per-request resource warning, Independent Sessions, network/TLS, storage และทุก upgrade/release gate
- เก็บประวัติ CI ที่เคยล้มเหลวและหลักฐานด้านล่างครบ ผลของ candidate ปิดซูมเดิมยังเป็นประวัติเท่านั้น ไม่ใช่ฟีเจอร์ที่จะเผยแพร่
- [CI 49003827047](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49003827047) ของ remote `af27af4e8923a2049027ce299aa1a3f3865d72cd` ยังทำงาน: Build ผ่าน, API35/37 กำลังทดสอบ ณ checkpoint นี้ **ไม่ยกเลิก run** การส่ง source ใหม่จะรอ run เดิมจบก่อนเพื่อไม่ให้ concurrency ยกเลิกงานที่กำลังรัน
- Remote af27 และ local `945edaeb6d7d914620f8649f8c8e1cabf10953e0` มี107 tracked blobs/66 native inputs ตรงกันทั้งหมด ยกเว้น shell executable mode เดิม2ไฟล์; source verification SHA256 `66c43c379f74c8bace895488a64ecbecedb593319a3cc3d526470c8b5169228e` เป็นหลักฐาน candidate ก่อนเปลี่ยนขอบเขต
- ชุดตัดปิดซูมกำลังแก้ใน `feature/independent-sessions-v0.1.3` / [PR #5](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/5) ต้อง Build/Unit/Lint และ full API35/37 ใหม่บน source สุดท้าย แล้ว exact-main CI และ production-signed v0.1.2→v0.1.3 ก่อนเผยแพร่
- ยังไม่มี v0.1.3 Release; v0.1.2 ที่เผยแพร่แล้วต้องคงเดิม ไม่ rebuild/re-publish

### Build หลังยกเลิกปิดซูม — 13 ธันวาคม 2026 เวลา 00:33 น.

Local v4 ผ่านใน108.260วินาที: JVM45ผ่าน (core42 inputsไม่เปลี่ยนใช้ผล up-to-date; app3รันใหม่), Debug app/instrumentation APK, lint0errors/35warnings/1hint และตรวจordinary APK ไม่มี test fixture trust/private key ผ่าน ทั้ง66nativeinputsตรงกันก่อน/หลังbuild; manifest SHA256 `9cc9faab79381792cca250635476357a25a1e36449e4f50d409c665c4a046c41`, summary SHA256 `90fe89f8aacecdef29e437b129d27f378aee5c6787fb1611e99cd51b113effbc`

Debugapp SHA256 `972f6cb0cf0ecad276675fb9c0f696355910e04dc406e7ecddc9c4b484acbdef`, testAPK SHA256 `50a6fe353aa62871908e45fe30a8606e7693968a3524f75ccfb7ac6cde918f07`; application ID `dev.wut.browser`, version0.1.3/code4 ไม่ใช่ production signer ความคืบหน้าการรับรองบน sourceที่เปลี่ยนขอบเขต **2/8หมวด =25%** (Build/Unit ผ่าน; API35/API37/Popup protocol/Fullscreen/Multi-session/actual production-signed updateยังรอรันใหม่) จำนวนmethodsหลังเอาเฉพาะanti-zoomtestออกคือ canonical60/API35focused35 ไม่ใช่การเปลี่ยนผลย้อนหลัง

### แก้ข้อสังเกตจาก CI รอบ af27 — 13 ธันวาคม 2026 เวลา 00:49 น.

ผล API35 ของ [run49003827047](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49003827047) **ไม่ผ่าน**: runner รายงาน33เคส =30ผ่าน/1ไม่ผ่าน/2ข้าม และอีก1เคสเริ่มแต่ไม่จบ ไม่มีผล Gaming Controls ครบทั้ง3ข้อ Artifact SHA256 `2674606057a372c6bdf208a9ad9165538023dfb23b7b0f9407311096a1a98d81` (6,991,772bytes/749entries), triage SHA256 `390f887d8ba0f06d5154e83ebd751280361108672e6c1b3ef3ea451c588ef0e9` การทดสอบปิดซูมใน run เก่านี้ผ่าน แต่ฟีเจอร์ยังยกเลิกตามคำสั่งเจ้าของ ไม่กลับมาเป็น requirement

1. Helper fullscreen ปฏิเสธค่าตั้งต้นว่าง ทั้งที่ AOSP Android15 ใช้การเทียบเฉพาะข้อความ `confirmed`; ค่าอื่นยังไม่ยืนยัน ภาพและXML actualfailure ยังเห็นคำแนะนำ Android และปุ่ม Got it จริง แก้ให้ยอมรับค่าว่างเป็น unconfirmed เท่านั้น เก็บ raw stdout/normalized value/เวลาทุก read; ยังบังคับกดปุ่มจริงหนึ่งครั้งและต้องอ่าน exact confirmed พร้อมตรวจ prompt หายก่อนตรวจ UI ของแอป ไม่มีการเขียน settings หรือข้ามคำแนะนำ
2. API35 หมดงบเวลารวม720วินาทีขณะ Gaming fullscreen เพิ่งทำงาน14.4วินาที จึงเกิด DeadObjectException หลังเจ้าของ instrumentation ถูกหยุด ไม่ใช่หลักฐานว่าเกมหรือปุ่มค้าง เทสภาษา2รายการผ่านแต่ใช้203.901+305.335=509.236วินาที แก้เฉพาะ whole-suite budget เป็น1200วินาที และ job35นาทีเพื่อให้เหลือเวลา boot/build/artifacts โดยไม่เพิ่มเวลารอแต่ละปุ่ม ไม่ replay input และไม่ลดข้อทดสอบ ดู [หลักฐานเวลา](docs/evidence/v0.1.3-api35-time-budget.json)

Canonical API37 รอบเดียวกันจบครบ61เคส =51ผ่าน/2ไม่ผ่าน/8ข้าม โดยทั้ง2failureคือhelperอ่านค่าเริ่มต้นว่างของ Adaptive/Gaming fullscreen ไม่มี failure ใหม่ของproduction Popupที่แก้retainedURLและresourcewarningผ่าน แต่upgradeทุกช่วงยังไม่เริ่มเพราะfullsuiteไม่ผ่าน Artifact SHA256 `9c0c4e6368a1513949ad49e0ee57c31cbc8e55bb97d88b64bcf6d7512732d642` (15,694,701bytes/1,028entries) ทุกjobจบแล้วเวลา00:49น. โดยไม่ยกเลิกงานใด จึงส่งcandidateถัดไปได้

Local v5 ผ่านใน46.349วินาที: compile/assemble AndroidTest ใหม่, ordinary app/45JVM reportsใช้ผล up-to-date ที่inputsไม่เปลี่ยน (ไม่อ้างว่ารัน JVM ใหม่), lint0errors/35warnings/1hint และordinaryfixturepackagingผ่าน ทั้ง66nativeinputsตรงก่อนหลัง โดยเปลี่ยนnativeเฉพาะhelper Manifest SHA256 `dde3f7137e64a6bea6d829d81eb82d1c8a44c232c4a1f9ead6ba3a61301318d8`, summary SHA256 `52b4a5e3dd62c004c50d05f1b4f1c1fbb73b4df7ec1fe5babd31b48636399e19`, testAPK SHA256 `baf8cd1bc428b47044e2ab9cc802fff8af3aa44ab526d899b6323dac3ccd8fce` Appdebug hashยังตรงv4 ยังต้องfullCIบน finalhead/exactmain และproduction-signedupgradeก่อนRelease

Web PWA0.1.1 ชุดใหม่ผ่าน224assertionsใน Chromium151/Firefox153/LinuxWPEWebKit26.5 โดยไม่นับว่าเป็น Safariอุปกรณ์จริง Chromium/Firefoxพิสูจน์ OPFS+IDB ข้าม browserprocess; WPEbuildนี้ไม่มี OPFS จึงพิสูจน์เฉพาะIDBและรายงานAPIที่ไม่มีตามจริง การขอpersistentstorageที่browserยังรอการตัดสินใจแสดงpending ไม่รายงานสำเร็จหรือปฏิเสธแทนผู้ใช้ BranchWebยังอยู่ระหว่าง full regression/review ไม่ได้deployชุดใหม่นี้

### สายงาน Web/PWA ใหม่ที่แยกจาก Android

รับคำสั่ง iPhone/iPad PWA และ Local Virtual Game Platform แล้ว ดู [ROADMAP.md](ROADMAP.md) สำหรับช่วงรุ่นและเกณฑ์จริง สร้างสายงาน `feature/web-ios-pwa-v0.1.1` จาก Web source `0a8966cdf0056bbb87a609fc0d6285367a4e6320` โดยไม่เขียนทับ [PR #4](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/4) หรือชะลอ Android Release

เริ่ม implement Safari/standalone detection, คำแนะนำ Add to Home Screen ไทย/อังกฤษ, safe-area/orientation และหน้า diagnostics สำหรับเจ้าของทดสอบบนอุปกรณ์จริง ตามด้วย local file system/game library และ runtime ที่พิสูจน์ได้จริง ห้ามอ้างว่า PWA แยก cookies ของเกมภายนอก รัน APK/Roblox ได้ หรือป้องกัน OS eviction โดยไม่มีผลทดสอบ

[Web production](https://wut-browser-web.pages.dev/) ยังเป็น v0.1.0 จาก source0a8966 บน Cloudflare static Free Plan; Web PR4 CI/production smoke ผ่านตามหลักฐานเดิม แต่ first-main deployment และ Web release checkpoint ยังรอ Android release เสร็จ การทดสอบ Safari/iPhone/iPad/installed PWA จริงยัง **Not Tested**; Playwright WebKit จะรายงานแยกจากอุปกรณ์จริง

## ประวัติการรับช่วงและการทดสอบ

หัวข้อด้านล่างเป็นข้อมูล ณ เวลาที่ระบุ ฟีเจอร์ปิดซูม/ข้อกำหนดทดสอบนั้นถูกยกเลิกโดยคำสั่งเจ้าของด้านบนแล้ว ผลล้มเหลวเดิมยังเก็บตามจริง

## งานด่วนก่อนเผยแพร่ v0.1.3 — เพิ่มเมื่อ 23:41 น.

**ยังห้ามเผยแพร่ v0.1.3 จาก main `f3cee8715914a42a774ac03c24bd3c1167dd433f`**: ผู้ใช้เพิ่มงาน Popup/Google system-browser handoff, กลับแท็บต้นทางโดยไม่ reload, เต็มจอสองแบบพร้อมจำตัวเลือก, ปิด zoom โดยรักษา multitouch, ยอมรับความเสี่ยงเพื่อเปิดเกินจำนวนที่แนะนำ และการลดภาระบนเครื่องสเปกต่ำ ก่อนปล่อยรุ่นนี้ งาน Web และ Independent Sessions เดิมต้องคงอยู่ทั้งหมด

- PR #2 รวมสำเร็จก่อนคำสั่งเพิ่มเข้ามา; [PR CI 48996052310](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48996052310) ผ่านทั้งสามงานและตรวจ artifact แล้ว: JVM41, API37 47ผ่าน/8ข้าม, API35 28ผ่าน/2ข้าม ไม่มี failure การข้ามชุดหลักคือ upgrade phase7ที่รันแยกและ optional game smoke1 ไม่ใช่การรับรองเกมจริง
- [main CI 48999019680](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48999019680) เป็น baseline ของโค้ดชุดเดิมเท่านั้น **ห้ามใช้เป็น acceptance หรือ release evidence ของงานด่วนชุดใหม่**
- รับ ZIP ที่ผู้ใช้แนบ SHA256 `420b96b78a4ee9b827224ad6c5369e4c974fcf9ea996d0eb45febcd72a2c1ee7`; รายงาน source `af413d0df95eda631855b87dc415216cd21b6b21` อ้างฐาน `e7c0632c91ae6c427476d279cce7be461971a5b4` มี patch21ไฟล์ ตรวจ apply และเทียบ104ไฟล์ตรงกับ source ใน ZIP แล้ว โดยคงฐาน main ที่รวมงานเดิมไว้ ไม่มี commit object ของ af413d0 ใน ZIP จึงยืนยันตัวตนด้วย archive/patch/file hashes แทนการอ้างว่า fetch commit นั้นได้
- Patch SHA256 `e0596346a36186cfa47b144bf1ba65fe24c398df31ea3c7380089d3a07d49371`; source ไม่มีไฟล์หาย/เพิ่มนอก21ผลต่าง และไม่มี signing material
- ผล45JVM/debug build ที่ผู้ส่ง ZIP แจ้งเป็นผลก่อนรับช่วง ไม่ใช่ผลรันใหม่ของเรา ผู้ส่งระบุ API33/WebView101 software emulator ล้มเหลวที่ JavaScript readiness ก่อนตรวจฟีเจอร์ทั้ง3เคส ต้องเก็บข้อจำกัดนี้ไว้และทดสอบ API35/37 ของโค้ดที่รวมจริง
- การรับรองงานด่วน ณ checkpointนี้ **0/8หมวด = 0%**: Build, Unit, API35, API37, Popup/Login protocol, Fullscreen, Multi-session, actual signed v0.1.2→v0.1.3 update ยังต้องผ่านบน sourceใหม่ Google login จริงและการเล่นครบแมตช์ยังไม่ทดสอบ; owned OAuth/popup fixture ไม่ใช่หลักฐานบัญชี Google จริง
- ทำต่อบน `feature/independent-sessions-v0.1.3` และเปิด follow-up PR เชื่อม #2 เพราะ PRที่ mergeแล้วไม่สามารถรับ commitใหม่ได้ ผู้ตรวจแยกไฟล์ engine/popup, UI/fullscreen, core/resource policy, persistence/release gates เพื่อไม่เขียนทับกัน
- ขั้นตอนถัดไป: ปิดช่องว่าง tests/evidenceของทั้ง5ฟีเจอร์ → local build/unit/lint/instrumentation assembly → push checkpointและfollow-up PR → full API35/37 → exact-main fullCIใหม่ → signed production upgrade/release → Web main deployment/เอกสารส่งมอบตามงานเดิม

ข้อจำกัดที่ต้องคงใน UI: OAuth ที่ผู้ให้บริการไม่อนุญาตใน WebView ให้เปิดหน้าเกมต้นทางใน browserระบบ ผู้ใช้กด loginที่นั่นและเล่นในหน้าต่างนั้น ไม่มีการโอน cookiesหรือบัญชีกลับสู่ Wut โดยอัตโนมัติ และไม่มี UA/TLS/security bypass

## Checkpoint รวมงานด่วน — 12 ธันวาคม 2026 เวลา 23:57 น.

- โค้ดหลักและเครื่องมือทดสอบส่งกลับสาขาเดิมแล้วถึง [`b1a1caea603108712e781d8a9f777710d00a3ee3`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/b1a1caea603108712e781d8a9f777710d00a3ee3); PR ต่อจาก #2 และ CI ของโค้ดชุดนี้ยังรอเปิดหลังส่ง validators/docs ครบ
- Local gates รอบใหม่ผ่านจริง: JVM **45/45** (core42/app3), Debug app/instrumentation APK, lint **0 errors/35 warnings/1 hint** และ ordinary APK ไม่มี fixture CA/config/private keys; รอบสุดท้ายรักษา65 native input bytes ตรงกันก่อน/หลัง build
- Native-input manifest SHA256 `86e40d2bad6f2f97d88f2f770ad1823b3141a5cef954617c32c9793b8f385cf0`; local summary SHA256 `994b14816531f6ad653e6295c6de671bfbbf6c77a5e37d07f15fd65ec856ad54`
- Final local Debug APK `dev.wut.browser`, 0.1.3/code4, min26/target36, SHA256 `53ab4f67d7f80f1c2d7d37225ba6545a71d4b22d6cb3d4108aa8aa4990ba3caf`; ไม่ใช่ production signed release และไม่แทนผลติดตั้งทับ APK เดิม
- ความคืบหน้าการรับรอง **2/8หมวด = 25%** (Build/Unit ผ่าน; API35/API37/Popup protocol/Fullscreen/Multi-session/actual production-signed update ยังรอ sourceใหม่)
- Controlled tests เพิ่ม native postMessage/window.close/Android Back/ปุ่มกลับต้นทาง, HTTPS302ไปยัง Google-destination โดยไม่ส่งคำขอ Google จริง, trusted two-pointer/double-tap, ปุ่มยกเลิก/ยอมรับคำเตือนแต่ละครั้ง, fullscreen picker/remember/recreation,65 encrypted mappings และ preference ใน eight-profile upgrade ไม่มีการลด assertion ของเดิม
- แก้ข้อความ Google fallback ไทย/อังกฤษให้ระบุว่า browserระบบมี sessionและnetworkของตัวเอง การตั้งค่า Proxy ของ Wut ไม่ได้ใช้ภายนอก ไม่มีการ transfer Cookies/OAuth callback หรือการข้ามนโยบายผู้ให้บริการ
- Host validators บังคับ screenshots/XML19คู่จาก gaming/adaptive/popup/zoom และ actual JUnit inventory ทั้งสองlane; parser tests เป็นการตรวจเครื่องมือ ไม่ใช่ device test pass
- ขั้นต่อไป: ส่ง validator/docs/workflowให้ครบ → ยืนยัน remote65ไฟล์ตรงlocal → เปิด follow-up PRและfullCI → ตรวจartifact → exact-main fullCI → production signed update/release → Webmain/Cloudflare/docs ตามลำดับเดิม

## Checkpoint หลัง PR #5 รอบแรก — 13 ธันวาคม 2026 เวลา 00:23 น.

[PR #5](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/5) เปิดจาก `95767bfa3f4b6c12a5220579b2d29b94d6fdad0d`; actual tested merge `c166ca17730fcd4ac2563ae05ee5c16ec73caa85` มี tree เดียวกัน ทั้ง106ไฟล์ตรงกับ local checkpoint `485341d87b2d56c3f1730674fd27c67d3d0441c6` ยกเว้น mode ของ shell2ไฟล์ที่ CI chmod ตามเดิม

**CI [49000935973](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49000935973) ไม่ผ่าน จึงยังห้ามเผยแพร่ v0.1.3**:

| Lane | ผลจริงจาก artifact |
| --- | --- |
| Build | JVM45/45, lint0errors/46warnings/1hint, Debug app/test APK, ordinary fixture packaging ผ่าน; warning11รายการที่มากกว่าlocalเป็นdependency/target notices ไม่ใช่error |
| API35 / WebView124.0.6367.219 | 36tests = 30ผ่าน/4ไม่ผ่าน/2ข้าม; runnerจบครบ ไม่มีincomplete; ข้ามเฉพาะnative scoped-clear/deleteที่providerไม่รองรับ |
| API37 / WebView145.0.7632.218 | 61tests = 49ผ่าน/4ไม่ผ่าน/8ข้าม; ชุดหลักไม่ผ่านจึงยังไม่ได้รันupgradeprotocols |

- Build artifact16627608212 SHA256 `cdc5108703894648bf71e5a562a579b2dee8ad023399ff7d77ccf0224babf3ee`
- API35 artifact16627859161:9,231,127bytes/611entries SHA256 `390206a103e07c9c53e17be62bf323d738012d9093bf3b04a44e6d9b3a1aab53`
- API37 artifact16628816751:13,408,700bytes/831entries SHA256 `78220d6a66c68438171e076fab4a244261ca2e3818ee5ad800106e4ff466e376`
- ทั้งสองproviderล้มเหลวเหมือนกัน4methods: Adaptive fullscreen, Gaming fullscreen picker, Gaming popup retainedURL และ nativepinchzoom. การผ่านcomponentอื่นไม่ทำให้laneที่ล้มเหลวผ่าน

สาเหตุและชุดแก้ที่ต้องรันใหม่:

1. ภาพ/XMLพบ Android first-use fullscreen tutorial บังแถบแท็บจริง: API35ใช้package`android`, API37ใช้`com.android.systemui`; ชื่อ`Viewing full screen`และปุ่ม`Got it`. Helperใหม่อ่านเฉพาะค่าconfirmation, รอpromptที่ระบุแน่ชัด, กดปุ่มจริงครั้งเดียว แล้วตรวจconfirmed+promptหาย เก็บภาพ/XMLก่อนหลัง ไม่มีการเขียนsettingsหรือปิดคำแนะนำล่วงหน้า และยังบังคับปุ่มExit/fullscreenทุกข้อเดิม
2. Gaming popup fixture สร้างHTTPSopenerแล้วปิดseedอีกแท็บในDefaultprofileเดียวกัน การปิดseedจึงเปลี่ยนretainedURLกลับappassetsตามพฤติกรรมปกติ. แก้preconditionโดยnavigateแท็บทดสอบเดิมและตรวจexactURLก่อน/หลังpopup ไม่ตัดassertionหรือเปลี่ยนexpectedให้ตรงค่าผิด. ชุดIndependent popupหลักผ่านทั้งสองlaneอยู่แล้ว รวมpostMessage/window.close/AndroidBack/32→33mappings/owned302/HttpOnlyaccount แต่ยังไม่ใช่realGooglelogin
3. Pinchจริงเปลี่ยนvisualViewport.scaleจาก1.0เป็น2.857511281967163เหมือนกันทั้งสองprovider แม้JavaWebSettingsทั้ง3getterเป็นfalse. Sourceinspectionพบการส่งgestureflagsแบบasyncและcurrent-native-view binding จึงเพิ่มcandidateแก้ใน`onPageCommitVisible`เพื่อส่งdisabledpolicyอีกครั้ง: supportZoomคงfalseตลอด, builtInZoomControlsเปลี่ยนtrue→falseและจบfalse ทำให้ส่งderivedfalseทั้งสองครั้ง. **Native timing raceยังเป็นสมมติฐาน ต้องให้strictgesturetestพิสูจน์** ไม่อ้างว่าaccessibilityเป็นสาเหตุ และไม่เปลี่ยนUiAutomation/accessibilitysettings, Touch events, JavaScriptหรือviewportของเกม
4. Zoom testเพิ่มactualvisual-frame callbackก่อนgesture และบันทึกevents/geometry/settingsก่อนassertionพร้อมfailurecapture. Nativepinch/doubletap/trustedtwo-pointer/profile/document/storage assertionsเดิมอยู่ครบ; ไม่ยอมรับscaleที่เปลี่ยนและไม่ให้fixturepreventDefault

Local v3ผ่านแล้วใน116.305วินาที: JVM45ไม่มีfail/error/skip (core42ใช้ผลเดิมที่inputsไม่เปลี่ยน/app3รันใหม่), Debug app/test APK, lint0errors/35warnings/1hint และordinaryfixturepackagingผ่าน. ทั้ง66nativeinputs (เพิ่มhelper1ไฟล์) ตรงกันก่อน/หลังbuild; manifest SHA256 `645580e2a9f95cd323e0938b508ba239c8eda5f2c53314114baa17c572dc0761`, summary SHA256 `b721ee3feddd27e7c3789eee9d4edc6f0b6e63bc2f4ecf8ab31d7749ea62cc2c`. Appdebug SHA256 `e0ac518eb950985211a499a9afc53a65b796b3ab35066cd8fc02f9e32b8d1ac1`, testAPK SHA256 `6650912c8f371c355fc8d607b88273e6711ac9bd47f1ed343f0e8e53a86cb4d2`. ไม่มีlocalemulatortestและไม่ใช่productionsigner; ยังไม่ใช่ผลdeviceผ่าน รอบถัดไปต้องผ่านfullAPI35/37 → exact-mainCI → actualproduction-signedv0.1.2→v0.1.3upgradeก่อนRelease

WebยังแยกPR#4/Cloudflareเดิม. ทดลองWolvesvilleในiframeจากWebproductionหนึ่งครั้งเวลา17:10UTC12ธันวาคม: frameเป็น`chrome-error://chromewebdata/`, AXรายงาน`refused to connect`, ภาพแสดงbroken-frameicon. ไม่ได้เห็นtargetheaders/CSP/XFOหรือHTTPstatusของเกม จึงไม่สรุปสาเหตุถาวร. ปิดเฉพาะเฟรมทดสอบแล้ว; ทางหลักยังเป็นLauncherเปิดเว็บไซต์จริง ไม่มีการแก้header/proxy/bypass/login/เล่นเกมอัตโนมัติ

## เป้าหมายและลำดับที่ได้รับอนุญาต

แก้และเผยแพร่ Android v0.1.2 ก่อน → Independent Tab Session บน Branch แยก → ทดสอบและเผยแพร่ Android รุ่นถัดไป → Web Edition ใน `web/` บน `feature/web-edition` → ทดลอง session isolation ที่แพลตฟอร์มรองรับ → Cloudflare static Free Plan → ตรวจและส่งมอบ

เกมประมวลผลบนอุปกรณ์และเชื่อมต่อเว็บไซต์เกมโดยตรง ไม่มี Wut backend, remote browser, cloud gaming, reverse proxy หรือการข้าม TLS/security policy ไม่มีการซื้อบริการหรือแก้ไขโปรเจกต์อื่นในบัญชี

## สถานะที่ตรวจสอบแล้ว

| รายการ | สถานะและหลักฐาน |
| --- | --- |
| Repository | `thanawutmalirum29-creator/Wut-Browser`; ตรวจและ clone โค้ดจริงแล้ว |
| main เมื่อรับช่วง | `33e56de09b5e8bc87579efe39e6ad55034e1d5b6` |
| Branch งานค้าง | `feature/network-mode-v0.1.2`; รับช่วงจาก `7744c145aafc3a19c9b10705dba7b31fb188da5c` |
| v0.1.0 / v0.1.1 | เผยแพร่เป็น **prerelease/experimental preview** ทั้งคู่ ไม่ใช่ stable |
| v0.1.1 APK | มี APK, SHA256SUMS, apk-signature.txt อยู่จริง ไม่ต้องสร้างใหม่ |
| v0.1.2 | **เผยแพร่ preview แล้ว** จาก `a3e712cb0b453e82c5f61dc9fef2f998c54c7012`; full CI 48985050071 และ signed production update/release 48986475735 ผ่าน; checksum/signer ของ public APK ตรวจตรงกัน ห้ามเผยแพร่ซ้ำ |
| Pull requests เมื่อรับช่วง | ไม่มี |
| Independent Tab Session ค่าเริ่มต้น | `feature/independent-sessions-v0.1.3`, PR #2, source `059170aa`; CI 48993579257 Build/JVM41 ผ่าน; API37 canonical ผ่านทั้งชุดหลักและprofile/source/legacy upgrades; API35 ผ่าน27/ข้าม2/ล้มเหลว1ที่ UiAutomator stale-node ใน profile UI จึงยังไม่ผ่านทั้ง workflow; ตัวแก้ test compile/review ผ่าน รอ CI ใหม่ ยังไม่รวม main/เผยแพร่ |
| Web Edition / Cloudflare | `feature/web-edition`, PR #4, source `0a8966cd`; Web CI 48993902029 ผ่านและ static bytes ไม่เปลี่ยน; Preview จริง https://wut-browser-web.pages.dev/ บนโปรเจกต์ `wut-browser-web` Free Plan; strict-HTTPS live smoke102 assertions ผ่าน Chromium151/Firefox153; ตั้ง production branch `main` และ preview `feature/web-*` แล้ว แต่ยังรอ Web merge/first-main deployment หลัง Android gate |

[v0.1.1 Release](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.1)

## Checkpoint 12 ธันวาคม 2026 — ตรวจรอบแก้และแยก deployment

- [CI 48993579257](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48993579257) ที่ source `059170aa0ab83800b3355bc217a97e4f658e4bde` ใช้ PR merge `b9fc324b874eba92064fdf0a3f772cec0c16e974`; ตรวจ64 build inputs ตรงกับ Branch แล้ว Build ผ่าน/JVM41ผ่าน/lint0 errors,46 warnings,1 hint;11 warnings ที่มากกว่า local เป็น dependency/version advisories
- API35 artifact `16625666137` SHA256 `f9165e9c3fae4d0e6651a09070107f4d7376127dbfaa7b78a2188a3407f6a8d6`:30tests=ผ่าน27/ล้มเหลว1/ข้าม2ตาม capability; popup/auth/logout/retained lifecycle/game policy และ profile route-change ผ่าน แต่ UI test หยุดระหว่างภาษาอังกฤษก่อนตรวจภาษาไทย จึงไม่ใช้ผลนี้อ้างว่า locale acceptance ผ่าน
- Failure เป็น `StaleObjectException` เมื่อ `ProfileLocalizationDeviceTest.findProfileAction` อ่าน `UiObject2.isScrollable` หลัง scroll/Compose hierarchy เปลี่ยน ไม่ใช่หลักฐานว่า profile data หาย; cleanup ยืนยัน original session และ durable journal คืนครบ
- แก้เฉพาะ test ให้ materialize ข้อความ/สถานะ/ขอบเขตของปุ่มจริงในการอ่าน hierarchy ปัจจุบัน ไม่เก็บ handle ข้ามการเปลี่ยน UI; เริ่มอ่านใหม่ได้ไม่เกิน5ครั้งภายในช่วงเริ่ม retry5วินาทีหลัง stale ครั้งแรก ไม่ใช่ hard timeout ของ platform call การแตะจริงเกิดครั้งเดียวอยู่นอก retry และ assertions/ambiguity failures ยังทำให้ test ไม่ผ่าน
- ผู้ตรวจอิสระสองคนตรวจ source SHA256 `17918e008a8181e9f8279724b949174cc5ced36f7de006439cab9ce18abd10d5` แล้ว; instrumentation assembly/lint ผ่าน 23:07:10 น. Asia/Bangkok (39.119วินาที,63tasks,7executed), lint0errors/35warnings/1hint;64 inputs คงเดิมระหว่าง build และมีเพียง test file นี้ต่างจาก build ก่อนหน้า ยังต้องทดสอบ runtime ของตัวแก้ใน CI รอบใหม่
- Canonical API37 ของ run นี้ทำงานจนจบ `complete/exit0` และเก็บ artifact `16625861156` แล้ว: full suite55=ผ่าน47/ข้าม8/ล้มเหลว0; profile code4→5, published-source v0.1.2/code3→4 และ ordinary code4→5 เดินจบตามลำดับ ไม่มีการยกเลิกเพื่อเร่งส่งตัวแก้ API35
- Eight-profile result ยืนยัน exact8IDs,5persistent stores,retained closed profile1รายการ,การลบเฉพาะ pending ID และการคง unknown native profile; phase PIDs11207/12276/12837 ต่างกัน baseline APK SHA256 `076fec7486cd279c2d17dcbcffaa75b48af3d871fb5bb04131f0d8e0e504f84a`,candidate `36063fe54f88f2b8eeb7ee9618d414d64874982c901d690afad457fdf35114c7` ไม่มี uninstall/data-clear/downgrade ระหว่าง phases; ข้อจำกัด settled-state และ temporary page state คงเดิม
- [Web CI 48993902029](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48993902029) ผ่าน; source `0a8966cdf0056bbb87a609fc0d6285367a4e6320` และ tested merge `0efc435952a898653bc9be10bb0671bb17c1cd2a` มี root tree เดียวกัน; artifact `16625515471` SHA256 `08b22252e1e311821e2b83e39b6433d4a45a4f00347248ab10a98c440b7f750f`; static14ไฟล์ตรงกับ runtime ที่ผ่าน live test ทุก byte
- Web CI ยืนยัน UI124,hosting109,storage7ต่อengine,PWA lifecycleทั้งสองengine; build ID `639d1c2675a1028ef41f0419`; UI/device limitations คงเดิม
- Cloudflare deployment `fc80228f-ce89-4989-9e9e-a506342764c4` ของ source `0a8966cd` สำเร็จ; ตรวจ Dashboard ของโปรเจกต์นี้แล้วตั้ง production branch `main`, automatic deployment enabled, preview custom include `feature/web-*`, exclude ว่าง และ watch `web/*` คงเดิม เว็บไซต์ที่เผยแพร่แล้วให้บริการต่อ; **ยังไม่ใช่หลักฐานว่า main deployment สำเร็จ** เพราะ Web PR ยังไม่ merge
- ขั้นตอนถัดไป: ตรวจ artifact canonical กับ exact source → push UI observer repair ที่ compile/review แล้วพร้อม checkpoint → full CI ของ head ใหม่ → merge และ exact-main/signed upgrade gates → รวม Web/ตรวจ main production → อัปเดตเอกสารและ assets สุดท้าย

## Checkpoint 12 ธันวาคม 2026 — ผลรอบ API37 และเว็บไซต์จริง

- Android source `207e1ef3b7a839a1111c8ac506f89369db63998b`, [CI 48991152329](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48991152329): Build ผ่าน; API35/WebView124.0.6367.219 ทดสอบ 30 รายการ ผ่าน 28 ข้าม 2 เพราะไม่รองรับ DELETE_BROWSING_DATA; ไม่มี failure/incomplete การกดปุ่มล้างที่ปิดใช้งานจริงทั้งไทย/อังกฤษไม่เปลี่ยนเอกสาร ข้อมูล หรือ mapping
- API37/WebView145.0.7632.218 ชุดหลัก 55 รายการ ผ่าน 47 ข้าม 8 ตาม phase/optional smoke ไม่มี failure/incomplete; native scoped clear/delete, shared/independent 2/4/8 profiles, synthetic auth, popup และ bilingual profile UI ผ่านในชุดนี้ แต่ **ไม่ใช่ผลผ่านทั้ง workflow**
- Workflow หยุดถัดมาที่ `profile-upgrade/seed`: `ProfileUpgradeDeviceTest.ready` เทียบ JSON ที่ `JSONObject.quote` escape `/` กับผล WebView ที่ไม่ escape `/` ทำให้ URL เดียวกันไม่เท่ากันในระดับ serialization ก่อน seed marker ของโปรไฟล์ใด ๆ จึงยังไม่มี preflight หรือ install-r ของแปดโปรไฟล์ในรอบนี้
- แก้เฉพาะตัวอ่านข้อความ JavaScript ใน test: parse เป็น string เดียว ตรวจชนิดและไม่มีข้อมูลต่อท้าย แล้ว assert URL แบบตรงตัว; title/session readback ใช้หลักเดียวกัน คง capability, exact origin/profile ID, storage, fresh process และ install-r assertions ทั้งหมด ไม่แก้ production code เพื่อให้ test ผ่าน
- ข้อมูลความร้อนรอบนี้วัดได้จริง: thermal status0, headroom0.9033333659; native LIGHT0.9333333373/MODERATE0.9666666389/SEVERE1.0; policy NORMAL ต่างจากการใช้ boundary0.8 แบบเดิม เก็บข้อสรุปรอบแรกไว้เป็น inference และแยกจากข้อมูลรอบนี้ใน `docs/THERMAL_CALIBRATION.md`
- [Web CI 48991873507](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48991873507) ผ่านและทุกไฟล์ static ตรงกับ build ที่ตรวจ; Cloudflare deployment `6bee9362-4a4c-4181-92a7-1ec655490784` จาก `19e256f829336e5f09534bf6f657b5b2c1e305df` สำเร็จ 22:35:22 Asia/Bangkok ใช้ Node24.24.0/root `web`/build `npm run build`/output `dist`/watch `web/*` ไม่มี Functions หรือ resource bindings
- เว็บไซต์จริง https://wut-browser-web.pages.dev/ และ immutable https://6bee9362.wut-browser-web.pages.dev/ เปิดได้และ bytes/headers ตรง CI; strict-HTTPS live smoke 102 assertions ผ่านสอง engine รวมภาษาไทย การรักษาเอกสารในสอง pane และ offline root/lab โดย request ที่ไม่ได้ cache ล้มเหลวตามจริง Browser ไม่มี TLS bypass และ negative certificate control ถูกปฏิเสธทั้งคู่
- Cloudflare เป็น Free/$0 ตาม account plan ที่ตรวจจริง โปรเจกต์อื่นไม่ถูกแก้; production branch ใช้ `feature/web-edition` ชั่วคราวเพื่อเปิด Preview ก่อนรวมงาน เปลี่ยนเป็น `main` หลัง Android release และ Web review ผ่าน ห้ามกล่าวว่าขั้นนี้เสร็จแล้ว
- ขั้นตอนถัดไป: compile/check test fix → push checkpoint บน branch Android → full CI รอบใหม่และตรวจ artifacts → merge → exact-main full CI → signed production v0.1.2→v0.1.3 upgrade/release → merge Web และย้าย Pages production branch → อัปเดตเอกสารส่งมอบ
- ข้อจำกัดคงเดิม: ไม่ประกาศ Stable, ไม่ยืนยัน Wolvesville login/เล่นครบแมตช์/เสียง/WSS/WebGL; Safari/iPadOS/Edge และอุปกรณ์มือถือจริงยัง Not Tested

## ประวัติการแก้ CI และ CacheStorage ของ v0.1.2

รอบที่ล้มเหลว: [48975389358](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48975389358), source `7744c145aafc3a19c9b10705dba7b31fb188da5c`

- Build สำเร็จ; ชุด instrumentation หลัก 37 รายการ: ผ่าน 31, ข้าม 6, ไม่ผ่าน 0; Network 12 กรณีมีหลักฐานผ่านในรอบนั้น
- Seed ผ่าน 1 รายการ แต่ยังไม่ได้ตรวจ returned readback ก่อนปิด Activity
- **Preflight ของ APK เดิม versionCode 3** ล้มเหลว: Cookies, localStorage, IndexedDB มี marker ตรงกัน แต่ CacheStorage เป็น `null`
- ยังไม่ถึงการ Build/ติดตั้ง APK ใหม่หรือ source migration จึงไม่ใช่หลักฐานว่าการอัปเดต v0.1.2 ทำข้อมูลหาย
- Logcat: Activity STOPPED `12:46:42.517 UTC`, DESTROYED `12:46:42.565`, AndroidJUnitRunner จบและสั่งหยุดโปรเซส `12:46:42.622` — เพียง 57 ms หลัง destroy
- Chromium/WebView 124 ใช้ asynchronous CacheStorage/index writes; ไม่มี public WebView API ยืนยันว่าทุก native cache write flush ลงดิสก์แล้ว การรอ metadata หรือ CookieManager ไม่ยืนยัน CacheStorage
- งานแก้: assert seed readback ทั้ง 4 stores, เก็บข้อผิดพลาด Promise/เหตุการณ์ teardown, แยกข้อความ preflight/update, ให้ seed runner มีช่วงหลัง teardown ตามขอบเขต scheduler ของ provider แล้วบังคับตรวจซ้ำในโปรเซสใหม่ **ไม่ลบหรือข้าม assertion**
- `scripts/source-migration-device-test.sh` มี seed runner delay 30,000 ms อยู่ก่อนแล้ว แต่ ordinary upgrade path ไม่มี กำลังทำให้เงื่อนไขทั้งสองสอดคล้องและบันทึกข้อจำกัดให้ชัดเจน

## ประวัติ checkpoint ก่อนเผยแพร่ v0.1.2 — 12 ธันวาคม 2026

- Commit `8a02e55282aec6979e5be1395f7f2160ea750a58`: ส่ง seed readback, Promise/teardown evidence, non-mutating CacheStorage read และ seed runner grace เข้า Branch จริงแล้ว
- [CI 48978236350](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48978236350): ตรวจ artifact แล้ว Build ผ่าน, Unit tests 37 ผ่าน, lint 0 errors/48 warnings/1 hint; instrumentation 37 รายการ ผ่าน 31/ข้าม 6/ล้มเหลว 0; Network ทั้ง 12 ผ่าน ไม่มี Network skip
- รอบเดียวกันผ่าน seed → fresh-process preflight → same-source code 3→4 และ actual-source v0.1.1/code 2→3; Cookies/localStorage/IndexedDB/CacheStorage markers ตรงกัน รวมถึงข้อมูล 8 แท็บ/Profiles/settings; Android API35/WebView124.0.6367.219
- Local Gradle ผ่านครบ Debug APK, instrumentation APK, unit tests 37 และ lint (0 errors/37 warnings/1 hint); ไม่มี local device/KVM จึงใช้ผล GitHub emulator เป็น acceptance
- Commit `85593acc1bc5319f6a5fd423fba82d672e33247c`: Release workflow และ scripts บังคับ full CI ของ exact source SHA, package/version/signer/checksum และการอัปเดต signed production APK จาก v0.1.1 ผ่าน UI ก่อนเผยแพร่
- เพิ่มการตรวจ UI ไทย/อังกฤษจริงพร้อม screenshots, ทดสอบการ persist/restore ภาษา และตรวจว่าเปิด Network panel ไม่เปลี่ยน route/เริ่ม probe; คอมไพล์และ lint ผ่าน แต่ final-head CI พบ harness เลื่อนไม่ถึง diagnostics heading ต้องแก้และรันใหม่
- Cloudflare Dashboard มี authorized session อยู่แล้ว ยังไม่ได้สร้าง project/deployment; เก็บโปรเจกต์อื่นทั้งหมดไว้ตามเดิม
- v0.1.2 ยังไม่เผยแพร่ ไม่มีการประกาศ stable; debug migration ที่ผ่านไม่แทนการทดสอบ production signed APK

[PR #1](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/1) รวมเข้าสู่ main แล้วที่ `6f877da115af4cffaabaad34c58c331fb1c08f8a` หลังตรวจ artifact ของ [PR CI 48981228313](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48981228313) สำเร็จ:

- Unit 37/37; lint 0 errors/48 warnings/1 hint
- Instrumentation 38 รายการ: ผ่าน 32, ข้าม 6 ด้วยเหตุผลที่บันทึกไว้, ล้มเหลว/ไม่จบ 0; Network 12/12 ผ่าน
- ภาษาอังกฤษและไทยผ่าน persisted/restored locale, menu 5 labels และ Network 14 labels ต่อภาษา; ตรวจ screenshot จริงแล้ว; SYSTEM/IDLE, WebView/document เดิม และ original session คงอยู่
- Same-source code 3→4 และ published-source v0.1.1/code 2→3 ผ่านทั้ง 6 phases; all-four-store markers ตรงกันและ metadata 8 แท็บคงอยู่
- Checkout ของ PR คือ `571acded4d06995f379a67f904faa93aa644b3cb`, tree `3adfe434beb810785f6cfbd843e6486d8e5af046` ตรงกับ branch head `7189626a8288dd8ed76841da76b60641ccc1ef00` และ main ที่รวมแล้ว
- Device artifact `16619653610`, SHA256 `46f79cdb70d547bf0fe66576fa2aa85bfdc00bf52c4530941e058effcc3b71dd`; checksum ของไฟล์ดาวน์โหลดตรงกับ GitHub

เก็บรอบล้มเหลวเดิม [48979891971](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48979891971) / [48979956492](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48979956492) ไว้ในประวัติ ปัญหาเป็นการเลื่อนของ harness ที่อ้าง view เก่า/กลับทิศทางจาก boolean ที่ไม่ยืนยันขอบเขตหน้าจอ แก้ด้วย hierarchy และ bounds สด ตรวจการเคลื่อนจริงและการนิ่งของข้อความ คง assertions ทุกข้อ ไม่ได้นับรอบล้มเหลวเป็นผลผ่าน

ตรวจผ่านแล้ว [exact-main CI 48982640917](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48982640917), event `workflow_dispatch`, full suite (ไม่ใช่ migration-only) และเปิด official-page smoke หนึ่งครั้งแยกจากผลทดสอบควบคุม Auto-push run ถูกแทนผ่าน concurrency ของ main ตามเดิม ห้ามใช้ PR evidence แทน exact-source release gate

### Production release gate รอบแรกและงานแก้

[Signed release 48984193061](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48984193061), source `6f877da`, รับ exact-main evidence `48982640917` ผ่าน สร้าง signed APK, package/version/checksum/production signer และ absence of test trust ผ่าน แต่หยุดก่อน seed ที่การอ่าน accessibility ครั้งแรก (`app_process` exit 137, `Killed`) จึงไม่มี seed/preflight/install-r result และ **ไม่ได้เผยแพร่ v0.1.2**

- Failure capture ถัดมาอ่าน hierarchy และ screenshot ได้จริง จึงไม่ใช่หลักฐานว่า shell helper ใช้งานไม่ได้ทั้งหมด แต่รอบแรกไม่เก็บ Java stack/logcat จึงยังระบุ exception ต้นเหตุแน่ชัดไม่ได้
- AOSP `RuntimeInit.KillApplicationHandler` สามารถ kill process เมื่อมี uncaught Java exception ได้; exit 137 เพียงอย่างเดียวจึงไม่ยืนยัน OOM
- แก้ harness ให้จับ Throwable และรายงาน stderr/nonzero, รอเงื่อนไข active accessibility root ที่มองเห็นและมี bounds จริงในขอบเขต 5 วินาที, เก็บ first-failure logcat โดยคง nonce/selected fixture/complete four-store assertions ทั้งหมด
- ภาพ failure พบหน้า Security Check ของเว็บไซต์ทางการ แม้สั่งปิด Wi-Fi/data แล้ว จึงเพิ่ม normal airplane-mode settings และตรวจ `Active default network: none` ให้สำเร็จก่อนเปิด APK รุ่นเดิม ไม่มีการโต้ตอบกับ challenge
- Candidate ของรอบล้มเหลว SHA256 `0c1e9e9d5351965ec5c102a6af08605cdd4ce1cf2459f2a56efc8d4b015c43b2` เป็น artifact สำหรับตรวจสอบ ไม่ใช่ APK ที่ปล่อยแล้ว
- Java/D8 ของ helper ที่แก้คอมไพล์ผ่านในเครื่อง แต่ runtime และการอัปเดต signed APK ยังต้องผ่าน gate จริง

ขั้นตอนถัดไป: บันทึกเฉพาะ harness/เอกสารแก้ v0.1.2 → รัน full CI ของ main SHA ใหม่ → ตรวจ artifact → สั่ง Signed Android release อีกครั้ง → ผ่าน production signed install-r/checksum/signer จึงเผยแพร่ preview → กลับไปทดสอบ Independent Session รุ่นถัดไป

## งานย่อยคู่ขนานที่แยกจาก v0.1.2

`feature/independent-sessions-v0.1.3` เริ่มจาก main `6f877da`; ยังไม่รวม main/เผยแพร่ งานเตรียมใน checkout แยกไม่แก้ source ของ release ที่รอ CI:

- พัฒนา default new-tab profile, durable tab/profile mapping, retained closed profiles และ operation journal ของ scoped clear/delete แล้วใน Branch แยก; ยังรอ device acceptance
- UI เพิ่มชื่อแท็บ, เปิดโปรไฟล์คืน, สถานะการบันทึก/ล้าง/รอลบ, หน้าหยุดเมื่ออ่าน metadata ไม่ได้ และทางเลือกใช้ Default ร่วมกันอย่างชัดเจนเมื่อ provider ไม่รองรับแล้ว
- ปรับ tests เดิมให้แยก shared-Default control จาก independent profile จริง และเพิ่ม encrypted-wire journal/migration tests 6 รายการ; local compilation, JVM 37/37 และ lint 0 errors/35 warnings/1 hint ผ่าน ชุด Android tests คอมไพล์แล้วแต่ยังไม่ได้รันบนอุปกรณ์สำหรับ source ใหม่นี้
- Web Edition ยังไม่เริ่ม source/build/deploy; เตรียม toolchain และตรวจข้อจำกัดด้วย owned loopback fixture เท่านั้น: Chromium headless shell151.0.7922.34 กับ Playwright Firefox153.0 ผ่าน 34 assertions ต่อ engine ว่าสองแท็บใน context เดียวแชร์ Cookies/localStorage/IndexedDB/CacheStorage แต่แยก SessionStorage ผลนี้ไม่ใช่ isolation support ของผลิตภัณฑ์
- Chrome Cloud Browser เปิด Wolvesville ทางการหนึ่งครั้งและแสดงหน้าข้อตกลง/การยินยอมแล้ว ยังไม่ได้ยอมรับข้อตกลง, Login หรือเล่นเกม; ไม่ใช้ผลนี้ประกาศว่าเล่นได้ครบ

## เกณฑ์ก่อนเผยแพร่ v0.1.2

1. Debug build, unit tests, lint, instrumentation และ Network tests ผ่านพร้อมรายงานจริง
2. Seed → fresh-process preflight → higher-version install-r → all-four-store verification ผ่าน
3. Source v0.1.1/code 2 → v0.1.2/code 3 ผ่านโดยไม่ uninstall ระหว่าง seed กับ verify
4. Release APK ใช้ `dev.wut.browser`, versionCode 3, versionName 0.1.2; certificate ตรงกับรุ่นเดิม และมี SHA256
5. เพิ่ม gate ตรวจ CI evidence ของ source ที่เผยแพร่ ไม่ใช้ targeted migration-only run แทน full suite
6. ตรวจ signed production install-r จริงบน emulator ก่อน publish และบันทึกสิ่งที่ยังทดสอบไม่ได้
7. Release notes ต้องเป็นของ v0.1.2 และแยก game compatibility ที่ยังไม่ยืนยันออกจาก controlled fixture tests

Public release certificate SHA-256 (ไม่ใช่ secret): `ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71`

## Roadmap หลัง v0.1.2

- Android: แต่ละแท็บใหม่มี Profile อิสระเมื่อ MULTI_PROFILE รองรับ; บันทึก Tab/Profile ID; ปิดแท็บไม่เท่ากับลบข้อมูล; ตั้งชื่อ, เปิดคืน, ล้างและลบเฉพาะ Profile พร้อมป้องกัน Profile ที่กำลังใช้งาน
- ทดสอบ 2/4/8 Profiles, Cookies/localStorage/IndexedDB/CacheStorage/Service Worker, logout เฉพาะ Profile, split view, restart, migration และ RAM ที่ระบุขอบเขต
- รักษาการป้องกันแท็บเกม; ใช้เครื่องมือวัดจริง ไม่อ้าง main-process RAM เป็น RAM เกมทั้งหมด
- Web: TypeScript/Vite/PWA; launcher, favorites, known history, local settings, TH/EN, dark/light, responsive, offline shell และการอัปเดตที่ผู้ใช้กดเอง
- ตรวจ Wolvesville iframe/CSP/X-Frame-Options/authentication ตามจริง; ใช้ launcher เปิดเว็บทางการถ้า embedding ไม่รองรับ
- เว็บไซต์ทั่วไปไม่มี API แยก cookie store รายแท็บของเกมภายนอก; แสดงข้อจำกัดและทำ extension prototype แยกเฉพาะเมื่อมี API จริง
- Cloudflare: โปรเจกต์ Wut Browser แยกใหม่, static-only Free Plan, แยก Web CI/CD จาก Android; ห้ามทับโปรเจกต์อื่น

### Backlog ระยะยาวที่พบใน Repository

[Issue #3](https://github.com/thanawutmalirum29-creator/Wut-Browser/issues/3) บันทึกข้อเสนอ Wut Virtual Game Platform: v0.2 Game Library/Clone Manager → v0.3 Parallel Runtime → v0.4 Virtual Installation/Storage → v0.5 Web Platform → v0.6 Roblox compatibility research → v0.7 Android virtual runtime → v0.8 desktop-runtime research → v0.9 integration → v1.0 เมื่อผ่านเกณฑ์จริง ข้อเสนอนี้ยังเป็น backlog ไม่ใช่ฟังก์ชันที่พัฒนาแล้วหรือคำรับรองความเป็นไปได้

งานรับช่วงนี้ยังให้เกณฑ์ v0.1.x, signed upgrade, Independent Sessions และ Web Edition มาก่อน ไม่มีการเพิ่ม Android guest OS, APK/EXE runtime, DRM/anti-cheat bypass หรือระบบประมวลผลเกมบน Cloudflare เข้า release ปัจจุบัน การวิจัย runtime/แพลตฟอร์มระยะต่อไปต้องมีผลทดสอบและขอบเขตสิทธิ์ของซอฟต์แวร์จริงแยกต่างหาก

## ข้อจำกัดที่ต้องรักษาในรายงาน

ผลทดสอบเดิมไม่ใช่ผลทดสอบใหม่ การจำลอง viewport ไม่ใช่อุปกรณ์จริงหรือ Safari จริง Wolvesville บน Android เคยตรวจได้ถึง Loading sounds แต่ยังไม่ยืนยัน login/เล่นแมตช์/เสียง/ความต่อเนื่องครบถ้วน ไม่ใช้เกมสาธารณะทำ stress test

CacheStorage/ข้อมูลเว็บอยู่ภายใต้นโยบาย quota, eviction และ lifecycle ของ WebView/OS การผ่าน settled-state process/upgrade test ไม่รับประกันว่าการเขียนล่าสุดจะรอดจากการฆ่าโปรเซสทันที SessionStorage, JavaScript heap และ WebSocket เดิมไม่รับประกันการกู้คืน

## วิธีรับช่วงต่อ

อ่านไฟล์นี้กับ `docs/NETWORK_TEST_RESULTS.md`, `docs/TEST_RESULTS.md`, `docs/TEST_PLAN.md`, `docs/UPDATES.md` แล้วตรวจ remote branch/head และ Actions ใหม่ก่อนแก้ไข เก็บหลักฐาน failure ไว้ ใช้ fixture ในเครื่องสำหรับการทดสอบซ้ำ ห้ามบันทึก token, cookies, password หรือ signing material ในเอกสาร/artifact สาธารณะ


## Checkpoint งานโปรไฟล์แยก (Branch รุ่นถัดไป)

12 ธันวาคม 2026 เวลา 21:31 น. Asia/Bangkok — Branch `feature/independent-sessions-v0.1.3`, checkpoint โค้ดหลัก `a117d18946c00c63c2115fc40e9b73b44ee0132c`:

- เผยแพร่ source ของ default independent profile, durable operation journal, scoped clear/delete, retained profiles, UI และ legacy-test adaptations บน Branch จริงแล้ว ยังไม่รวม main หรือเผยแพร่รุ่นใหม่
- Build ของโค้ดและชุด instrumentation ใหม่ผ่านจริง (14:28:40–14:30:36 UTC): Debug APK, instrumentation APK, lint 0 errors/35 warnings/1 hint; ตรวจ packaging ปกติแล้วไม่มี fixture CA/config/private keys
- APK ที่ทดสอบ compile รอบนี้ยังใช้ 0.1.2/code 3 จึงเป็น development build เท่านั้น ไม่ใช่ APK ของ Release v0.1.2 และไม่ใช่ Release v0.1.3
- เพิ่มเว็บทดสอบ origin เดียวและ Service Worker จริงสำหรับ 2/4/8 profiles, synthetic login/logout, lifecycle, game protection, scoped clear และ loaded-profile deletion; instrumentation ใหม่คอมไพล์แล้ว แต่ยังไม่ได้รันบน Emulator
- เพิ่ม protocol แยก 8 profiles (7 เปิด + 1 ปิดเก็บไว้), code 4 seed → fresh-process preflight → code 5 install-r; ตรวจ 5 persistent stores, pending deletion แบบระบุ ID และคง native profile ที่ไม่อยู่ใน registry ไม่ใช้ broad cleanup
- ไม่มีการรับประกัน SessionStorage/document/WebSocket หลัง process restart และไม่มีผลผ่านด้านเกมจริงหรือ performance benefit ของรุ่นใหม่
- งานถัดไปหลัง v0.1.2 เผยแพร่: ตั้ง version 0.1.3/code 4, canonical provider ที่รองรับ scoped clear, API35 regression, full runtime/upgrade evidence, production signed update และ Release preview เมื่อ gate ผ่าน


## v0.1.2 เผยแพร่สำเร็จแล้ว — 12 ธันวาคม 2026

- [Release v0.1.2](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.2) เผยแพร่เวลา 21:43:37 น. Asia/Bangkok, public/non-draft/prerelease
- [Signed release run 48986475735](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48986475735) สำเร็จ; source/tag `a3e712cb0b453e82c5f61dc9fef2f998c54c7012`
- [Full exact-source CI 48985050071](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48985050071): Unit 37 ผ่าน; lint 0 errors/48 warnings/1 hint; instrumentation 38 = ผ่าน 32/ข้าม 6/ล้มเหลว 0/ไม่จบ 0; Network 12/12; locale en/th และ migration ทั้ง 6 phases ผ่าน
- Device artifact `16622290137` ขนาด 6,354,887 bytes; SHA256 `84fb62df17d6c144048227516cab13e488529d895352d13ec2f8ea865a2375a9` ตรงกับ API และตรวจด้วย verifier จาก source เดียวกันแล้ว
- [APK v0.1.2](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.1.2/wut-browser-0.1.2.apk) ขนาด 12,295,833 bytes; SHA256 `622d40651975e0f5c47f76d9e0f65f0fbf8d234166b10541db29984aaa7e1d91`
- Release มี APK, SHA256SUMS, apk-signature.txt, ci-evidence.json, controlled-device-evidence.zip, signed-upgrade.json/zip, production-network-security.json, version-and-signer-continuity.json, release-build-reports.zip และ Release Notes
- Gate ใช้ APK production ของ v0.1.1/code 2 seed → restart/preflight → `install -r` v0.1.2/code 3; ตรวจ Default fixture ที่เลือกและ Cookies/localStorage/IndexedDB/CacheStorage ผ่าน UI จริง ไม่ติดตั้ง instrumentation APK ใน production gate
- ตัวช่วย UI ที่แก้ root-readiness พร้อม fresh capture และการยืนยันไม่มี default network ก่อนเปิดแอปผ่าน gate จริงแล้ว รอบล้มเหลวเดิมยังเก็บไว้ ไม่ใช้ผลเก่าที่ล้มเหลวเป็นผลผ่าน
- **ห้ามเผยแพร่ v0.1.2 ซ้ำ** งานถัดไปเป็น Independent Sessions รุ่น 0.1.3/code 4 บน Branch แยก

## Checkpoint เตรียม CI ของ v0.1.3

- โค้ดโปรไฟล์/fixtures/compiled tests ชุดแรกอยู่บน remote ถึง `93dac4111fe30943285293db768a38c4442bee06` และตรวจ SHA ของไฟล์ที่ upload ตรงกับ local แล้ว
- เพิ่ม actual user-gesture popup test, UI โปรไฟล์ภาษาไทย/อังกฤษพร้อมยกเลิกคำสั่งล้าง/ลบ, canonical API37.0 และ focused API35 ที่แยก artifact
- Gate ใหม่ต้องเก็บหลักฐาน 2/4/8 profiles, five-store/worker isolation, synthetic logout, scoped clear, 8-profile fresh-process/install-r และ UI captures ก่อน reset disposable fixture package สำหรับ source migration
- ลำดับ canonical: full suite → profile code4→5 → published-source code3→4 → คืน input APK/testAPK/metadata code4 ที่ตรวจ hash → ordinary code4→5; ไม่ใช้ downgrade และไม่ล้างข้อมูลระหว่าง seed/preflight/update ของแต่ละ proof
- Version, source baseline และ checksum ของ release gate ปรับเป็น v0.1.3/code4 โดย pin v0.1.2 ที่เผยแพร่จริงด้านบนแล้ว ยังไม่รวม main/ยังไม่เผยแพร่ v0.1.3 และยังไม่อ้าง device-pass ของฟังก์ชันใหม่


### ผล Build ของ v0.1.3 ก่อนส่ง device CI

ตรวจ local combined gates หลังเพิ่ม popup/Profile UI และตั้งรุ่นจริง 0.1.3/code4: Debug APK และ instrumentation APK ผ่าน; Unit core34 + app3 ผ่าน (core outputs ใช้ cache ที่ input ไม่เปลี่ยน, app3 executed); lint 0 errors/35 warnings/1 hint; 64 Gradle input files ไม่เปลี่ยนระหว่าง Build; packaging ปกติไม่มี fixture CA/config/private keys

App SHA256 `abf5ce8ec85d41dcfbb196068caff463e1ec720a4c24ec94f0deea2bbf0d314d`, instrumentation SHA256 `60d6a1f0139e61ffbd984699680c1e1259215f8bc63e422a2c3c59c50978f51e`; aapt และ output metadata ยืนยัน 0.1.3/code4 จริง ชุดเต็มจาก source มี 55 methods และ API35 focused 30 methods ตัวเลขนี้เป็น inventory/compile ไม่ใช่ runtime-pass


## Checkpoint PR #2 และข้อผิดพลาดตัวเลือก UI — 12 ธันวาคม 2026

- Remote source `de3841713ef8425d9e13a917eb43d10656cfb8a5`, [PR #2](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/2), [CI 48988051452](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48988051452); checkout เป็น synthetic merge `241cd7b5be9e91c4ae9443e17442c659b3e1f053` ไม่ใช่ SHA ของ Branch โดยตรง
- ตรวจแล้ว Gradle inputs 64 ไฟล์บน remote ตรงกับ Build ที่ผ่านในเครื่อง; CI Build job ผ่าน
- API35 focused regression: 30 รายการ = ผ่าน 27 / ล้มเหลว 1 / ข้าม 2 เพราะ DELETE_BROWSING_DATA ไม่รองรับ; ห้ามนับ suite นี้ว่าผ่าน
- Failure: `ProfileLocalizationDeviceTest` อ่าน `enabled=true` จาก child TextView ของปุ่มล้าง แต่อักษรนั้น `clickable=false`; XML ของ actual action ancestor เป็น `enabled=false/clickable=true`, screenshot ปุ่มสีเทา ตรงกับ capability และ production code
- แก้เฉพาะ selector ให้หา action ancestor จริง, เก็บ class/bounds/enabled/clickable ที่อ่านจริง และเพิ่มการแตะปุ่ม disabled เพื่อ assert ว่าไม่มี confirmation/operation และ WebView/document/profile mapping/marker ไม่เปลี่ยน; ไม่ลด assertion ไม่เปลี่ยน production capability
- Test patch คอมไพล์/assemble instrumentation ผ่าน 28 วินาที; new runtime rerun ยังไม่ผ่านจนกว่า Actions รอบใหม่ให้หลักฐานจริง
- Release evidence verifier ผูกค่าปุ่ม disabled กับ node ใน XML ของ capture และกำหนดหลักฐาน disabled-tap no-op; ไม่ใช้ค่าจาก capability อย่างเดียว
- API35 เคส independent ที่เลือกทั้ง 4 ผ่าน: real user-gesture popup/shared opener identity, synthetic login/logout boundaries, retained profile close/reopen/recreation และ game-protection policy; 2/4/8 matrix อยู่ใน canonical lane ไม่ได้นำเลข API35 ไปแทน
- API35 artifact `16622409135`, SHA256 `712b56405b066cc50e737564bf6c992606bfb4ac2b060d7544dc5d885a264411`; ตรวจ checksum และ actual source/evidence แล้ว เก็บ failure ไว้
- Canonical API37 จบแล้วตาม checkpoint ถัดไป; เก็บ artifact จริงครบก่อน push รอบแก้
- Web source อยู่ checkout แยกจาก Android ไม่มีการแก้ dependencies หรือ build ของ Android; ยังไม่อ้าง production URL หรือผลเกมจริงเพิ่ม

## Checkpoint thermal calibration และงานเว็บ — 12 ธันวาคม 2026

- [CI 48988051452](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48988051452) canonical API37/WebView145.0.7632.218: 55 รายการ = ผ่าน35/ล้มเหลว12/ข้าม8; ไม่ผ่าน suite และยังไม่รัน profile/source/legacy upgrade phases
- Artifact `16623117738` ดาวน์โหลดและตรวจ SHA256 แล้ว; shared-Default2-view sample ผ่าน100 switches และ five-store/worker readback แต่ `effectiveResidentCap=2`, `requestedResidentCap=8`, `CONSTRAINED` ทำให้การเพิ่ม view ต่อไปไม่ผ่าน ไม่ใช่หลักฐานว่า 2/4/8 independent matrix ผ่าน
- Process list พบ AIDL example thermal HAL; แผนที่ threshold ของอุปกรณ์ทำให้ค่า headroom เดียวกันมีความหมายต่างกัน การอธิบาย failure รอบแรกด้วย thermal headroom ยังเป็น **inference** เพราะ artifact เดิมไม่มี native readings ครบ
- แก้ทั่วไปโดยอ่าน `PowerManager.getThermalHeadroomThresholds()` บน API35+ พร้อม sample แล้วใช้ complete/finite/ordered LIGHT/MODERATE/SEVERE map; missing/invalid map ใช้ fallback เดิม, headroom>=1/OS severe/low-memory/game protection/cooldown คงเดิม ไม่มี emulator exemption หรือ forced test pressure
- เพิ่ม4 unit cases สำหรับ calibration/boundaries/invalid-map/safety precedence และเก็บ actual debug `WutPressure` metrics/reasons พร้อม thermal/memory provenance ใน CI รอบใหม่ อ่าน [THERMAL_CALIBRATION.md](docs/THERMAL_CALIBRATION.md)
- ตรวจ disabled-control verifier กับ XML ที่ล้มเหลวจริงและ scroll-clipping geometry ผ่าน6เงื่อนไข; ยืนยันจากผู้ตรวจอีกคนว่าแยก action ancestor ออกจาก child label ถูกต้อง
- Web local product UI ผ่าน124 assertions: Chromium151.0.7922.34 + PlaywrightFirefox153.0, owned fixtures, launch history/pins/favorites/TH-EN/responsive/split documents/offline/manual updates/incompatible-data preservation; ไม่มี public-game traffic
- Web storage 7 cases ต่อ engine ผ่าน รวม concurrent writes/close-on-commit/late versionchange/late initial-read; PWA lifecycle ผ่าน held/failed installs, timeoutจริง30วินาที, old client/asset preservation และ explicit activation โดยไม่ auto reload
- Firefox request interception + emulated offline ทำให้ navigation ล้มเหลวเฉพาะ harness; เอา interception ออกใน offline navigation และทดสอบหยุด HTTP listener/socket จริงแล้ว Chromium/Firefox อ่าน shell จาก cache ได้ ไม่เปลี่ยน product worker เพื่อหลบปัญหา
- Prototype Firefox162 ผ่าน1,159 assertions และ source18ไฟล์/evidence ถูกเก็บบน `feature/web-edition` ถึง `7eb8ca98c46db17a4c16a1281fffab6a93eaac66`; byte/Git object hashes/ZIP ตรวจตรงกันอิสระแล้ว ไม่ใช่ signed store extension หรือผลเล่น Wolvesville
- ถัดไป: รวมผล Build ของ thermal/selector → push Branch Android → full device gates → exact-main/signed release เมื่อผ่าน; บันทึก Web source+CI → Web PR → dedicated Cloudflare Free static deployment → ตรวจ URLจริง; ยังไม่มี stable claim หรือ game-login/gameplay claim ใหม่

### Build ของ thermal/selector fix ก่อนรัน CI รอบใหม่

Local combined gates เสร็จ15:19:03UTC/22:19:03Asia/Bangkok: core38และapp3 unit tests, Debug APK, instrumentation APK และ lint ผ่าน; 64 Gradle inputs ไม่เปลี่ยนระหว่าง build, source-manifest SHA256 `35b7daacdc3a7aee274c7aae1cd199b34f2be77817dbca709e5cb5a9a3f059f3`; ตรวจ source/API/threshold safety อิสระแล้วไม่พบ blocking finding ผลนี้ยังไม่แทน real-device gates ของ source รอบแก้
