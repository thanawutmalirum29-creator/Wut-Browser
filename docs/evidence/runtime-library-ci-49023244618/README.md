# Saved owned Runtime Library — actual CI checkpoint

13 ธันวาคม 2026 (Asia/Bangkok)

[CI49023244618](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49023244618) ผ่าน4/4งาน เวลา03:37:39น. จาก source `0e61252d9c593e8c7bc27f4697082d4fe1ba6c50` บน `feature/web-runtime-library-prototype`; tree `6c12c5e8b9551dd60f4dfd4f561efc2df513de9d` ตรง reviewed local `305079c5893dda4e780c69a620537ca72cd0648e` ไม่มีfailed attemptหรือrerun

| Suite | Chromium | Firefox | Playwright WebKit |
| --- | ---: | ---: | ---: |
| Owned WASI | 48 | 48 | 48 |
| Packages | 93 | 93 | 93 |
| Native IDB concurrency | 80 | 80 | 80 |
| RuntimeCoordinator | 210 | 210 | 210 |
| Saved Runtime Library | 226 | 226 | 226 |

Host56+55; browser1,971 และทั้งหมด2,082 assertions รวม source hash checks ที่รันซ้ำ183ครั้ง ไม่ใช่จำนวนฟีเจอร์ Library226ต่อengineคือ209behavior+17hashes; CI678ต่างจากlocal644เพราะsourcechecksซ้ำแต่ละshard

Rootอ่าน actual ZIP4ชุด ตรวจ fresh API digest/size,CRC,safe paths และ original entries52ไฟล์แบบbyte-exact อ่านรายงานbrowser15ฉบับกับhost2suitesและเทียบsourcehashesกับtreeที่ผ่านreviewแล้ว ดู [ROOT_REVIEW.json](ROOT_REVIEW.json) และ [independent-ci-verification.json](independent-ci-verification.json)

[wut-library-ci-49023244618-evidence.zip](wut-library-ci-49023244618-evidence.zip) เก็บ67entries รวม4originalGitHubZIP,rawreports/screenshots/source/provenance และverifier ขนาด5,383,223bytes SHA256 `f39d2fae5aa6157320f62ef17341cfaf4e02d7f1841f606d29852c01bf5dd8a7` เก็บในGitเพื่อไม่พึ่งเพียงActionsartifactที่หมดอายุ

Libraryทดสอบ2/4/8definitions,19nativeWorkers/17completedcommands/18explicitterminateต่อengine อีกหนึ่งWorkerยังpendingก่อนcontrolledbrowserprocessclose ไม่อ้างว่ามีterminateที่ไม่ได้สังเกต มีrealIDB2connections/2aborts, actualexclusiveprofilelockสองหน้า,scopeddelete8→7รักษาsiblingnotes/packagebytes และเปิดprocessใหม่restore7savedrowsตรงเดิมเป็นINACTIVE ไม่มีlivejobหรือWorkerเดิมทำงานเอง ต้องกดRunจึงสร้างWorkerใหม่ จังหวะlate-readและsubscribercloseสามตำแหน่งผ่านโดยไม่มีlateWorker/lock leak

ต้นแบบมีUIไทย/อังกฤษและโน้ตของWutแยกตามprofile; cloneได้IDใหม่พร้อมโน้ตว่าง ไม่ใช่guestfilesystemหรือexternalcookiestore Metadata refresh/actionsอ่านข้อมูลที่บันทึกแล้วกลับมา จึงควรบันทึกsiblingdraftsก่อน ส่วนruntimeeventไม่เขียนทับinputdrafts

ยังอยู่นอกProduction/Web0.2.0 ไม่ใช่physicalSafari/iOS/iPadOS, installedPWA/offline,OScrash/power-loss,livegame/session/socketrestore, arbitraryAPK/Roblox/fullWASI หรือRAM/FPSbenchmark มีfixturequalificationsในrawครบและไม่มีexternalgame traffic
