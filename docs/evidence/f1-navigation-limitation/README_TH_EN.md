# f1 short-landscape navigation — actual diagnostic

13 December 2026, 06:05:18–06:05:21 Asia/Bangkok.

ตรวจจริงบน Chrome 151.0.7922.34 และไฟล์ Production f1 ทั้ง 54 ไฟล์จาก CI artifact 16641241867 ที่ผูกกับ commit f99739f58ff2beb8272486852b834b27b738c433 แล้ว ไม่ได้สรุปผลจาก CSS เท่ากันเพียงอย่างเดียว

ที่หน้าต่าง 812×375 แถบด้านข้างสูง375px แต่เนื้อหาสูง595px และ overflow-y เป็น visible ปุ่ม Settings อยู่ y420.72–478.06 จึงเกินหน้าจอ การกด native ตามปกติในช่วงวินิจฉัย1500msไม่สำเร็จเพราะนอก viewport และ native mouse wheel บนแถบก็ยังไม่ทำให้ปุ่มเข้าถึงได้ ข้อจำกัดนี้ต้องคงไว้ใน Release Notes ของ f1 จน patch แยกผ่าน gate และเผยแพร่จริง

ไม่มีการเปิด Orbit/เกม/Local Runtime Lab ไม่มีการเปลี่ยน source, rebuild, Production หรือข้อกำหนดด้านความปลอดภัย ข้อความ console error/warning, page error และคำขอข้าม origin เป็น0ในการตรวจนี้ การตรวจไม่ใช่ผลรับรอง iPhone/iPad/Safari หรือการผ่านทั้งผลิตภัณฑ์

## Exact scope

One real read-only Chromium geometry/input diagnostic of the immutable f1 artifact, with an initial1320×1000 observation and812×375 native click/wheel observations. The1500ms click limit is diagnostic only; no acceptance gate deadline was changed. The report deliberately says diagnostic-complete, not product-passed.

`inventory-binding.json` includes the exact54-file inventory and verifies the original downloaded CI files and the probe's private static copy after the run. Original probe source, its two pinned helper inputs, raw report and screenshot are retained byte-exact. The probe's absolute source imports record its actual invocation environment; the included source copies preserve those inputs. Node/Playwright/Chromium dependencies are not redistributed here.

The separate candidate repair gives the desktop sidebar its own native scroll area. That code is not part of this f1 artifact and is not qualified by this diagnostic. Current release/deployment decisions remain with the project owner workflow.
