# การเผยแพร่ Wut Browser และการรันต่อเมื่อบางขั้นตอนไม่ผ่าน

Android 0.2.1 (12) และ Web 0.3.6 ใช้ APK ที่เผยแพร่จริง 0.2.0 (11) เป็นฐานทดสอบการติดตั้งทับ

| ช่องทาง | หัวข้อ PR สำหรับทดสอบ | ทดสอบต่อเนื่องที่ 8 สตรีม | ผลลัพธ์ |
| --- | --- | --- | --- |
| Preview | `[qualify-preview-v0.2.1] …` | 30, 60 นาที | APK ทดลองและ Web Preview ใช้แท็ก v0.2.1-preview ไม่ตั้ง Latest |
| Stable | `[qualify-cloud-v0.2.1] …` | 30, 60, 120 นาที | ตรวจ Release Gate และการติดตั้งทับก่อนเผยแพร่ v0.2.1 และเว็บไซต์จริง |

รันแต่ละช่วงเวลาต่อเนื่องแยกกันและขนานกันได้เมื่อทรัพยากรพร้อม ห้ามรวมหลายรอบสั้นแทนรอบยาว เมื่อ PR ผ่าน Preview และ merge ไป Stable ด้วยต้นไม้ไฟล์เดียวกัน ระบบตรวจหลักฐานเดิมและรันเพิ่มเฉพาะ 120 นาทีเมื่อเงื่อนไขครบ ความแตกต่างในซอร์สหรือสภาพแวดล้อมที่ตรวจสอบไม่ได้ต้องรันใหม่ ห้ามแก้รายงานเก่า หลังยืนยันไฟล์ Stable ที่เผยแพร่แล้วจึงอัปเดต `web/production-web.json` เพื่อให้ Pages ใช้ ZIP ที่ตรวจ SHA-256 แล้ว ตรวจเว็บไซต์จริงกับ manifest อีกครั้ง

## ลำดับทดสอบตามคำสั่งเจ้าของ · 15 ธันวาคม 2026

ระหว่างพัฒนาและแก้บั๊กให้ใช้หัว PR `[qualify-shards] …` ซึ่งกลไกเดิมเลือก Cloud smoke และคง Android canonical/API 35/shards/upgrades ไว้ พัก 30/60 นาทีจนถึงการตรวจรับซอร์สสุดท้ายตามคำสั่งเจ้าของ

สำหรับรอบ v0.2.1-preview นี้ ให้headเอกสารสุดท้ายผ่านshort PR gatesก่อน ตรวจว่าไม่มีRelease/recovery/publicationที่ยังทำงานบนmainและไม่มีงานPRทับซ้อน แล้วmergeตามปกติด้วย `[publish-preview-v0.2.1] …` ตรึงSHAจริงบนmainจนเผยแพร่เสร็จ ให้workflowเดิมตรวจชุดเต็มบนmain รวมnative/shards/Cloud/Web/Desktop/Hostและ8-stream30/60นาทีที่รันขนานกัน การลงนามและเผยแพร่ยังต้องรอทุกเกณฑ์บนSHAนี้ผ่าน

เหตุผลที่เลือกfinal mainครั้งเดียว: `verify_pr` เดิมรับเฉพาะreceipt `mode=test`; ผลincremental PRไม่สามารถreuseในเส้นทางเผยแพร่ได้ หากรัน30/60บนincremental PRก่อน จะต้องรันอีกครั้งบนmain การจัดลำดับนี้สอดคล้องคำสั่งล่าสุดให้ทดสอบยาวเฉพาะตอนสุดท้าย โดยไม่เปลี่ยน assertions, validators, ระยะเวลา, native suites, signing, signed install-over หรือpublic-download gates และไม่บังคับreuseที่ระบบปฏิเสธ เก็บการตรวจอิสระไว้ใน[final freeze evidence](evidence/final-preview-freeze-20261215/)

แนวทางPreview/Stable PRในตารางยังเป็นทางเลือกปกติเมื่อใช้receiptที่mainยอมรับ ส่วนคำสั่งรอบปัจจุบันนี้ใช้final mainก่อนrelease และบันทึกcheckpointต่อบนcontinuation branchเพื่อไม่เลื่อนmainระหว่างตรวจรับ

หากมี workflow ผสมที่เริ่มรอบยาวไปแล้ว ให้เก็บผลของงานอิสระที่ใกล้จบก่อนยกเลิกส่วนที่เหลือเมื่อเครื่องมือยกเลิกได้ทั้ง workflow เท่านั้น บันทึก cancelled ตามจริง ห้ามนับเป็น passed หรือบังคับ reuse ที่ตัวตรวจเดิมปฏิเสธ

## ก่อนเริ่ม

1. ตรวจ [PR #18](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/18), [#20](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/20) และ [#21](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/21) เมื่อต้องวิเคราะห์ปัญหาแป้นพิมพ์ทับปุ่มเขียนข้อมูล, Windows ปิด process ไม่ครบ หรือการอ่าน marker เร็วเกินไป
2. ใช้ [CI และการนำหลักฐานกลับมาใช้](CI_REUSE.md) บนสาขางานก่อน Merge ตรวจ suite เดิม การทดสอบ Windows/Linux และ Web รวมถึง Cloud Play ตามช่องทางด้านบน โดยรอบปัจจุบันใช้ลำดับfinal-mainตามคำสั่งล่าสุดในหัวข้อก่อนเริ่มนี้ ตรวจบน main ตามกฎ reuse ของโครงการ
3. เมื่อเจ้าของอนุญาตจึงใช้หัว commit บน main ที่เริ่มด้วย `[publish-stable-v0.2.1] ` หรือ `[publish-preview-v0.2.1] ` ตามช่องทาง ห้ามใส่ marker เพื่อทดลอง workflow เมื่อ Android CI บน main สำเร็จ workflow จะเริ่มเฉพาะ commit ที่ตรงกันและได้รับการระบุให้เผยแพร่
4. กรณีเริ่มเอง ใช้ [Signed Wut Browser release](../.github/workflows/release.yml) บน main เลือก tag ที่ตรวจแล้ว ส่ง ID ของ CI เต็มบน SHA นั้น ค่าเริ่มต้นคือ Preview การเลือก Stable ยังต้องมี CI จาก main push ที่ระบุ marker สำหรับ Stable และผ่านเกณฑ์ทั้งหมด ห้ามแนบ key ลง artifact หรือส่ง secrets ผ่าน inputs

## ขั้นตอนและหลักฐาน

ทุก job ใช้ artifact ชื่อ `release-<job>-<attempt>` แยกกัน เก็บ 30 วันตามข้อจำกัดบัญชี อ่าน `receipt.json` เพื่อตรวจ SHA, tree ซึ่งรวม lockfiles และเวอร์ชันเครื่องมือ, runner image, channel, run, attempt, SHA-256 ของผลและรหัส job/artifact พร้อม digest ของงานต้นทาง งานที่ล้มเหลวจะพยายามส่ง `failure.txt` และหลักฐานใน checkpoint ที่เหลืออยู่ การยกเลิกทันทีหรือ artifact service ล่มอาจทำให้เหลือเฉพาะ log ของ Actions

| Job | ต้องรอ | สิ่งที่ตรวจหรือเก็บ |
| --- | --- | --- |
| source | การอนุญาตตาม trigger | main ตรงตัว, รุ่น, tag และการชนกับ release ที่มีอยู่ |
| validate | source | หลักฐาน Android, Web, Cloud และ Desktop, สถานะ endurance, ไฟล์ติดตั้ง, Web archive, container, รายงานอุปกรณ์และ CI |
| build | source | lint, APK release ที่ยังไม่ลงนามและจัด alignment แล้ว, metadata, รายงาน Gradle |
| package | source | ZIP Cloud จากไฟล์ใน commit และ SHA-256 ของ APK รุ่นก่อนจาก GitHub |
| sign | validate, build, package | ใช้ environment `release` อ่าน key เฉพาะตอนลงนาม APK กับ hash ของไฟล์ Desktop สี่ไฟล์ ตรวจ package, versionCode, certificate เดิม, fixture, updater และสถานะ debug |
| upgrade | sign | API 35 เครื่องจำลองใหม่ ใช้ APK สองรุ่นจาก checkpoint เดียวกัน เก็บผลติดตั้ง ภาพหน้าจอ และ XML ทุกช่วงที่กำหนด |
| assemble | validate, build, package, sign, upgrade | เทียบ assets ใน APK, ประกอบไฟล์ทั้งชุด, รายงาน, release notes และ SHA256SUMS |
| verify | assemble | ตรวจรายการไฟล์ ขนาด แฮช และ Desktop updater อีกครั้ง |
| publish | assemble, verify | ใช้ environment `release` ตรวจร่าง ชื่อรุ่น SHA และ digest ครบทุกไฟล์ก่อนเผยแพร่ เก็บ ID และ URL |
| post | verify, publish | ตรวจ tag, channel และ Latest สำหรับ Stable ดาวน์โหลดลิงก์ HTTPS สาธารณะทุกไฟล์กลับมาตรวจขนาดและ hash ใน `downloads.json` |

## เมื่อเกิดความผิดพลาด

สำหรับ PR ค่า `head_sha` ของ Actions เป็น commit ปลายสาขา ส่วนซอร์สที่ checkout เพื่อทดสอบเป็น merge ชั่วคราว ก่อนลงนามและก่อนเผยแพร่ ระบบตรวจ tree ของ merge ให้ตรงกับ tree รุ่นที่จะออก ตรวจ parent แรกกับฐานของ main และ parent ที่สองกับปลายสาขาที่ Actions ใช้ หากข้อมูลไม่ตรงต้องหยุด ส่วน Web ตรวจ attempt ล่าสุดแยกตาม job รวมขั้นทดสอบแป้นพิมพ์ Chromium และ WebKit และตรวจแฮชไฟล์ทุกชิ้นใน ZIP เทียบกับ dist

ชื่อ artifact มีเลข attempt ของผู้สร้าง เมื่อข้อมูลมีหลายหน้า ตัวตรวจจะอ่านจนครบและปฏิเสธจำนวนที่เปลี่ยนระหว่างอ่านหรือ ID ซ้ำ ตัวตรวจยังตรวจที่มาของ dependency ทางอ้อมด้วย การรันซ้ำต้องอยู่ใน run เดิม และต้องรักษารุ่น runner ให้ตรงกัน

เลือก **Re-run failed jobs** ใน run เดิมหลังตรวจสาเหตุ GitHub จะรันงานที่ล้มเหลวกับงานปลายทางตาม dependency ตรวจ `receipt.json` ว่าใช้ artifact และ attempt ที่ต้องการจริง ตัวตรวจเลือกการรันครั้งล่าสุดของแต่ละงาน หากงานล่าสุดล้มเหลว ถูกข้าม ถูกยกเลิก หรือมีผลไม่ครบ จะไม่ย้อนกลับไปหยิบผลที่เก่ากว่า

- Windows packaging ล้มเหลวใน CI ให้ retry งานที่ล้มเหลวใน CI เดิม เมื่อตรวจไฟล์จากทั้งสองระบบจะเลือก attempt ล่าสุดแยกกันตามกฎเดียวกับ PR #20
- Signed upgrade ล้มเหลว ให้เปิดหลักฐาน `release-upgrade-<attempt>` ตรวจการซ่อน keyboard, ปุ่ม Write ที่กดได้จริง, marker สี่ค่าเมื่อเขียนเสร็จและเมื่อ Read สำเร็จ ถ้าเป็นความผิดพลาดชั่วคราวให้ retry บน emulator ใหม่ตั้งแต่ seed, preflight, install-r และ verify ตามลำดับ ใช้ APK ที่ลงนามแล้วเดิม ห้าม reseed ระหว่างขั้น ห้าม clear data หรือ uninstall เพื่อให้ผ่าน
- การอัปโหลดล้มเหลว ให้ retry ใน run เดิม จะเพิ่มเฉพาะไฟล์ที่ขาดจากร่างที่ตรงทั้ง run, source, channel และ notes หากมีไฟล์สถานะ starter, ไฟล์แปลกปลอม หรือแฮชไม่ตรง ให้เจ้าของตรวจร่างก่อน ระบบจะไม่ลบหรือเขียนทับ หาก GitHub เผยแพร่แล้วแต่ ACK หาย จะอ่านกลับและตรวจเท่านั้น
- ถ้า post ล้มเหลว ให้ตรวจหน้า Release และ Latest จริงก่อน retry เฉพาะงานนี้ Release อาจเผยแพร่ไปแล้ว ห้ามออก tag ใหม่หรืออัปโหลดซ้ำเพื่อแก้ผลตรวจ
- หากซอร์สเปลี่ยน, main เคลื่อน, runner หรือหลักฐาน CI เปลี่ยน, artifact หมดอายุหรือเสียหาย ให้เริ่มรอบตรวจที่ตรงกับเงื่อนไขใหม่ ระบบรับ checkpoint เฉพาะ run เดียวกันและไม่รับ URL ภายนอก การแก้โค้ด harness ข้าม commit ต้องผ่านการทบทวนและตรวจใหม่ ไม่อนุญาตให้ป้อนสคริปต์จาก PR เข้า job ที่มี key

ตรวจเครื่องมือด้วย `python3 -m unittest discover -s scripts -p 'test_*.py'` และ actionlint 1.7.12 หรือรุ่นที่รองรับ YAML anchors การทดสอบ offline ตรวจตรรกะและการปฏิเสธหลักฐานผิดเท่านั้น ก่อนเปลี่ยนรุ่นถัดไป ให้แก้รุ่นและ baseline ใน `scripts/android_versions.py`, release marker, ตัวตรวจ CI, ชื่อแพ็กเกจทุกแพลตฟอร์ม และ release notes พร้อมกัน

การตรวจ Web ZIP ใน workflow นี้ยืนยันไฟล์ที่แจกใน GitHub ต้องตรวจ deployment ของ Web และ HTTPS ที่ให้บริการจาก production แยกต่างหาก

## การอ่านผลหลังเขียน Draft และการลองใหม่

หลังสร้าง Draft หรืออัปโหลดไฟล์ GitHub อาจยังรายงานรายการเดิมชั่วคราว ให้รอการอ่านซ้ำแบบจำกัดเวลา ตรวจชื่อ รุ่น เนื้อหา รหัส Draft และ SHA-256 ก่อนเผยแพร่เสมอ หากข้อมูลขัดแย้งกันให้หยุด ระบบจะไม่อัปโหลดทับไฟล์ที่มีอยู่

เมื่อเลือก Re-run failed jobs ระบบอาจแสดงงานที่สำเร็จจากรอบเดิมด้วยเลขงานและรอบใหม่ กรณีไม่มี artifact ใหม่จะย้อนดูรอบก่อนเฉพาะเมื่อเวลาสิ้นสุดงานอยู่ก่อนเวลาเริ่มลองใหม่ และเวลาเริ่ม เวลาจบ runner และรายการขั้นตอนตรงกันทั้งหมด ไฟล์ต้องผ่านการตรวจรหัสและแฮชของรอบที่สร้างจริง หากมี artifact ของรอบปัจจุบันแต่เสียหายหรือหมดอายุ จะไม่ใช้ไฟล์เก่าแทน

รุ่น [0.2.0](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.0) ตรวจสอบย้อนกลับได้จาก [CI](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49207935039) [การลงนามและติดตั้งทับ](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49223204390) และ [การเผยแพร่จากไฟล์ต้นฉบับ](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49225098534) โดยไม่ลงนามซ้ำ
