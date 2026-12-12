# Wut · Saved owned runtime library prototype

**13 ธันวาคม 2026 (Asia/Bangkok)** — ต้นแบบใน branch `feature/web-runtime-library-prototype` แยกจาก Production ใช้แพ็กเกจ Hello สองรุ่น, `OwnedWasiAdapter` และ `RuntimeCoordinator` เดิมโดยไม่แก้ source เหล่านั้น

## ความสามารถที่ทำงานจริง

บันทึก definition ของอินสแตนซ์ใน IndexedDB: `gameId`, `packageId`, รุ่นแพ็กเกจ, `runtimeId`, `instanceId`, `profileId`, ชื่อ และ revision ข้อมูลโน้ตอยู่ใน store แยกโดยอ้าง `profileId` ผู้ใช้สร้างรายการ เปลี่ยนชื่อ บันทึกโน้ต Clone รัน ปิด runtime และยืนยันลบเฉพาะรายการได้ผ่าน UI ไทย/อังกฤษ

Clone สร้าง instance/profile ID ใหม่และโน้ตว่าง โดยรักษา definition ของต้นฉบับ การปิด runtime เก็บ definition/โน้ตไว้ การลบต้องยืนยันรายการที่แสดงและลบเฉพาะ definition กับโน้ตของ profile นั้น ไม่ลบแพ็กเกจ Cookies หรือข้อมูลอื่น

หลังโหลดหน้าใหม่หรือเปิด browser process ใหม่ จะอ่าน definition และโน้ตกลับมาเป็น **รายการที่ยังไม่ทำงาน** ไม่มีการบันทึกหรือคืนสถานะ Worker ที่กำลังรัน ผู้ใช้ต้องกด Run ซึ่งสร้าง job ID และ Worker ID ใหม่ทุกครั้ง ID เหล่านี้ไม่ใช่ OS process ID

โปรไฟล์นี้เป็น **พื้นที่ข้อมูลของ Wut เอง** ไม่ใช่ browser Cookie Store และไม่ได้แยกบัญชีของเว็บไซต์ภายนอก โปรแกรม Hello ไม่ได้อ่านโน้ตนี้เป็น guest filesystem หรือ SaveGame

## การป้องกันข้อมูลและงานข้ามหน้า

- `instances` กับ `profileData` ใช้ native IndexedDB transaction ร่วมกัน การ rename/note/delete ตรวจ revision ภายใน write transaction ถ้า stale จะ abort โดยไม่เขียนทับผู้ชนะ
- ก่อนรันและลบ ขอ exclusive Web Lock ของ profile ด้วย `ifAvailable` ถ้าไม่ว่างให้ปฏิเสธ ไม่มี `steal` และไม่มีการเปลี่ยนไปใช้วิธีลบที่ไม่ถือ lock
- เมื่อได้ lock จะอ่าน target อีกครั้งและตรวจ revision/profile identity ก่อนทำงาน การรันถือ lock จน coordinator จบงาน **และ** actual adapter preparation/finished cleanup เสร็จแล้ว
- ถ้าปิด runner ระหว่างอ่านข้อมูล จะไม่ขอ lock หรือเปิด connection ใหม่ภายหลัง ถ้าปิดจาก synchronous subscriber ระหว่าง admission รวมถึงจังหวะ QUEUED จะยกเลิกก่อนสร้าง Worker และรอปล่อย lock จริง
- ถ้าไม่มี Web Locks ปิด Run และ scoped Delete พร้อมแสดงข้อจำกัด metadata/โน้ตยังแก้ไขผ่าน CAS ได้ ถ้า API มีแต่การเรียกจริงถูกปฏิเสธ จะแสดง error โดยไม่มี fallback ที่เสี่ยงต่อข้อมูล
- ถ้า metadata, runtime, version หรือ integrity ไม่ตรงกับรายการที่รองรับ จะ fail closed ไม่เปลี่ยนไปใช้โปรแกรมคนละรุ่นให้เอง

Web Locks เป็นการประสานงานระหว่างผู้ใช้ API ที่อยู่ใน storage bucket เดียวกันภายใน browser user agent การถือ lock ผูกกับ Promise ที่ callback ส่งคืน ไม่ใช่ขอบเขตความปลอดภัยต่อโค้ดอื่นที่มีสิทธิ์ origin เดียวกัน ดู [W3C Web Locks Working Draft, 12 November 2026](https://www.w3.org/TR/2026/WD-web-locks-20261112/)

## ผลทดสอบที่ทำจริง

รอบแรก **03:30:10–03:30:27 น. วันที่ 13 ธันวาคม 2026** ผ่าน **644 assertions** ไม่มี failed iteration หรือ retry จนผ่าน

| Engine จริง | Version | ผล |
|---|---|---:|
| Chromium | 151.0.7922.34 | PASS 209 |
| Firefox | 153.0 | PASS 209 |
| Linux WPE WebKit | 26.5 | PASS 209 |
| Source SHA256 หลังทดสอบ | 17 inputs | PASS 17 |
| Safari/macOS, Safari/PWA บน iPhone/iPad จริง | ไม่มีอุปกรณ์ในรอบนี้ | Not Tested |

หลักฐาน [`evidence/browser-report.json`](evidence/browser-report.json) SHA256:

`dae0fd83a25f97c5addec19baaded15c2fea0f86c854eb62f12e093aa0f30504`

ภาพ [`evidence/chromium-ui.png`](evidence/chromium-ui.png) เป็น UI จริงหลังสร้างสองรายการ Clone โน้ตว่าง และรันโปรแกรมต้นฉบับ ไม่ใช่ mockup หรือภาพ iPhone/iPad

แต่ละ engine ทดสอบดังนี้:

1. สร้าง/แก้ชื่อ/โน้ต/Clone ผ่าน UI จริง แล้วตรวจค่าใน native IDB และพิสูจน์ว่ายังไม่มี Worker จนกด Run
2. มี definition จริง **2, 4 และ 8 รายการ** ตามลำดับ ตั้งโน้ตที่ต่างกัน แล้วสั่งรันทุกแถวด้วย Worker จริง ตรวจ package/module hashes, stdout/exit, unique job/Worker IDs และข้อมูลเดิมหลังจบงาน
3. ใช้สอง native IDB connections ตรวจ stale writer และ concurrent writers ของ record เดียวกัน มี actual abort สองครั้ง ไม่เกิด PUT ใน transaction ที่แพ้ และผลสุดท้ายตรงกับ writer ที่ commit จริง โดยไม่สมมติว่า A หรือ B ต้องชนะ
4. เปลี่ยน active package เป็น v2 ขณะที่ definition ยังเป็น v1 แล้วพิสูจน์ว่าไม่สร้าง Worker และไม่สลับไปใช้ v2 แก้กลับเป็น v1 แล้วรันจริงได้ ข้อมูล definition/โน้ตไม่เปลี่ยน
5. เปลี่ยน metadata ของ **owned fixture** เป็น runtime ที่ไม่รองรับ ตรวจว่าปฏิเสธก่อนขอ lock/สร้าง Worker แล้วคืน metadata เดิม ไม่มีโค้ดที่ไม่ได้รับอนุญาตถูก execute
6. สองหน้าจริงใน browser context เดียวกัน: hold HTTP response ของ owned worker script ขณะเตรียม อีกหน้าตรวจ lock จริงผ่าน `navigator.locks.query()` และถูกปฏิเสธทั้ง Run และ Delete กด Close ในหน้าแรกแล้วจึงปล่อย lock การยกเลิก dialog ไม่ลบข้อมูล ส่วนการยืนยันครั้งถัดไปลบเพียงรายการ/โน้ตเป้าหมายและรักษา package bytes กับ siblings
7. fixture ซ่อนความสามารถ Web Locks เพื่อยืนยัน UI/API policy เมื่อไม่รองรับ โดยไม่อ้างว่านี่คือผลบนอุปกรณ์ที่ไม่มี API จริง
8. หน่วงเฉพาะการส่งต่อผล **native IDB read ที่เสร็จจริงแล้ว** จากนั้นปิด runner ก่อนปล่อยผล ตรวจว่าไม่มี connection reopen, lock หรือ Worker ใหม่
9. ให้ subscriber จริงเรียก close ระหว่าง lock-acquired, ระหว่างการเรียก `RuntimeCoordinator.create` เดิม และระหว่าง QUEUED ก่อน microtask ทำงาน ตรวจว่าไม่มี late admission หรือ Worker/lock leak และข้อมูลที่บันทึกคงเดิม
10. ปิด browser process ผ่าน Playwright ขณะที่มี pending preparation และ profile lock แล้วเปิด process ใหม่ด้วย profile เดิม ตรวจ definition/โน้ต **7 รายการที่เหลือหลังลบหนึ่งรายการ** ว่ายังตรงเดิม ไม่มี live Worker ที่แสร้งว่า restore และไม่มี stale lock จากนั้นผู้ใช้กด Run แล้วได้ job/Worker ใหม่จริง

ต่อ engine มี native Worker objects 19 ตัว และ program executions ที่เสร็จจริง 17 คำสั่ง อีกหนึ่ง Worker ถูกปิดอย่างชัดเจนระหว่างเตรียม ส่วนอีกหนึ่งตัวสิ้นสุดพร้อมการปิด browser process จึง **ไม่ได้** อ้างว่าตัวสุดท้ายมีการเรียก JavaScript `terminate()` โดยตรง ผลที่สังเกตคือ 18 objects ได้รับ native terminate ครั้งเดียว และ pending object ก่อนปิด process มี counter เป็น 0 ตามจริง

ไม่มี unhandled page errors, off-origin requests หรือ non-GET requests ไม่ปิดระบบรักษาความปลอดภัยของ browser ชุดทดสอบสั้นนี้ทำคู่ขนานกับ continuity soak ของเว็บหลักโดยไม่หยุดหรือเปลี่ยน soak จึงไม่มีการกล่าวอ้าง benchmark/frame timing จากรอบนี้

## การใช้งานและรันซ้ำ

UI แยกอยู่ที่ `/experiments/runtime-library/` เมื่อให้บริการ root `web/` ด้วย static server สำหรับพัฒนา:

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory web
```

ติดตั้ง/เลือกแพ็กเกจ v1 หรือ v2 สร้าง definition ของรุ่นนั้น บันทึกชื่อ/โน้ตด้วยปุ่มเฉพาะ แล้วกด Run การ refresh metadata จะอ่านค่าที่บันทึกแล้วกลับมา จึงควรบันทึกข้อความที่แก้ไขก่อนกด refresh หรือทำ metadata action อื่น การเปลี่ยนสถานะ runtime อย่างเดียวไม่เขียนทับช่องข้อความ

ใช้ Node/Playwright dependency เดิมของ `web/`:

```sh
npm ci --prefix web
npx --prefix web playwright install chromium firefox webkit
WUT_LIBRARY_EVIDENCE=/absolute/path/to/evidence \
  node web/experiments/runtime-library/test-browser.mjs
```

เลือก subset ด้วย `WUT_LIBRARY_ENGINES=chromium,firefox,webkit` และ executable ที่ติดตั้งไว้ด้วย `WUT_TEST_CHROMIUM_EXECUTABLE`, `WUT_TEST_FIREFOX_EXECUTABLE`, `WUT_TEST_WEBKIT_EXECUTABLE` ได้ ไม่มีการเปลี่ยน production dependencies หรือ build

ขอบเขตที่ตั้งไว้สำหรับ prototype: definition ไม่เกิน 128 รายการ ชื่อไม่เกิน 128 UTF-8 bytes และโน้ตไม่เกิน 1,024 UTF-8 bytes จำนวนนี้เป็นขอบเขตของ catalog ทดลอง ไม่ใช่ข้อจำกัดจำนวนแท็บ Android ระบบ preparation queue ใช้ coordinator เดิม ไม่มีการทำลายแท็บเกมอัตโนมัติ

## Handoff / ข้อจำกัด

ฐาน local commit `95a29f6ae87cae7e3eda1135fe07489d9128a755`, tree `010c143df0cd93f9c057fabfdc2a879243c7c066` ตรงกับ source coordinator ที่เผยแพร่แล้ว `c8ecca8ebd9110127ebe3c270709f325f0832eeb`

โมดูลนี้เพิ่มเฉพาะ `web/experiments/runtime-library/` ไม่แก้ coordinator, adapter, WASM, package store, Android, main, release tag, production route หรือ deployment ส่วนการขยาย experimental CI เป็นงานแยกของ root และต้องตรวจผล CI จริงก่อนกล่าวว่าผ่าน

ยังไม่รองรับ arbitrary guests/adapter, APK, Roblox, Android emulation, guest save filesystem, external cookie isolation, live runtime restore, PWA/offline หรือการรับประกันผ่าน OS crash/power loss บน iOS ข้อมูล IndexedDB ยังอาจถูก browser/ผู้ใช้ล้างได้ การเปิด process ใหม่ที่ทดสอบเป็นการปิด/เปิด browser ผ่าน automation ไม่ใช่การจำลอง OS memory killer

## English handoff

This isolated source prototype saves owned runtime definitions and Wut-only profile notes in a separate IndexedDB database. Immutable definition identities include package/game/runtime IDs, pinned version, instance ID and profile ID. Label/note mutations use record-revision CAS inside a real native write transaction. Clone creates fresh instance/profile IDs with empty data. Closing a runtime retains its definition; deletion requires an explicit UI confirmation and removes only that record and note.

Run and scoped deletion use the same actual exclusive Web Lock. The target is reread after lock acquisition. Run holds the callback promise through coordinator terminal state and actual adapter preparation/finished cleanup. Missing Web Locks disables run/deletion honestly. Late completed reads and synchronous subscriber close operations cannot create work after shutdown. The existing coordinator, pinned package validator, adapter and Worker are unchanged.

The first local qualification passed 644 assertions across actual Chromium, Firefox and Linux WPE WebKit, with 209 each plus 17 source checks. It exercised 2/4/8 saved definitions and actual Workers, independent notes/empty clone, real concurrent IDB aborts, version/integrity refusal, two-page lock contention, confirmation and scoped deletion, a capability-unavailable fixture, late-read shutdown, three real subscriber reentrancy points, and two browser-process launches per engine. The reopened page restores inactive definitions only; a subsequent explicit Run receives fresh actual job and Worker IDs.

Nineteen native Worker objects per engine yielded 17 completed original programs, one explicit preparation cancellation, and one pending Worker at controlled browser process closure. The latter has no observed JavaScript terminate call; the evidence preserves that distinction. This is not a power-loss/crash-survival test or proof of OS process isolation. The suite generated no off-origin/backend traffic or unhandled page errors. Raw evidence is source-bound in `evidence/manifest.json`.

There is no general runtime/guest support, external cookie separation, physical Safari/iOS qualification, live game restore, PWA/offline claim or performance/RAM comparison. This implements a narrow catalog/profile-data step of Issue #3, not completion of the entire virtual game platform roadmap.
