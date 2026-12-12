# Wut · Owned runtime coordinator experiment

สถานะวันที่ **13 ธันวาคม 2026 (Asia/Bangkok)**: พัฒนาและทดสอบต้นแบบใน branch `feature/web-runtime-coordinator-prototype` แยกจาก Wut Production ไม่ได้เพิ่ม route, dependency, build entry, CI หรือ deployment ของแอปหลัก

## สิ่งที่ใช้งานได้จริง

หน้านี้ใช้ IndexedDB และแพ็กเกจ Hello ต้นฉบับสองรุ่นจาก `../wasi-packages/` แล้วจัดคิวเตรียมคำสั่ง WASM ใน dedicated Worker จริง ผู้ใช้ติดตั้ง/เลือก v1 หรือ v2 เพิ่มคำสั่งเข้าคิว ซ่อนหรือแสดงมุมมอง ปิดคำสั่งเฉพาะรายการ และสั่งกู้คืนรายการที่ล้มเหลวได้ หน้าจอภาษาไทยและอังกฤษแสดง stdout, exit และ identity ที่ได้จาก Worker จริง

แต่ละรายการมี ID คงที่ ส่วนแต่ละการลองเตรียมใหม่มี generation และ attempt ใหม่ ระบบรับผลเฉพาะ generation ที่ยังใช้งานอยู่ การปิดรายการระหว่างเตรียมหรือก่อน Worker ส่ง handle กลับไม่ทำให้ผลที่มาช้าปลุกงานเดิมขึ้นใหม่

ค่าเริ่มต้นคือเตรียมพร้อมกันไม่เกิน **2** คำสั่ง รอคิวไม่เกิน **8** คำสั่ง และเก็บแถวในหน่วยความจำไม่เกิน **32** แถว คิวเต็มจะแจ้งข้อผิดพลาดโดยรักษารายการที่มีอยู่ ผู้ใช้ลบแถวที่หยุด/ล้มเหลวออกได้โดยไม่ลบแพ็กเกจหรือ app data ตัวเลขนี้เป็นขอบเขตของต้นแบบคำสั่ง Hello ไม่ใช่นโยบายจำกัดแท็บเกมของ Wut

## แยกจากความสามารถของแพลตฟอร์มเกม

- รองรับ **สองโปรแกรม Hello ที่ hash ตรง catalog เท่านั้น** ไม่มีตัวอัปโหลดโค้ดทั่วไป ไม่มี APK, Roblox, Android emulation หรือ runtime เกมใหม่
- `RUNNING_VISIBLE` / `RUNNING_BACKGROUND` หมายถึงมุมมองของ Wut ขณะได้รับ start acknowledgement แล้วแต่ยังรอผล ไม่ใช่สถานะ CPU, OS priority, การแยก process หรือการรับประกันว่ากำลังประมวลผลต่อเนื่อง
- `SUSPENDED` อยู่ในชื่อสถานะที่สงวนไว้ แต่ adapter นี้ไม่รองรับ การเรียก suspend แจ้งข้อผิดพลาดและไม่เปลี่ยนงาน ไม่มีปุ่มพักงานหลอก
- การซ่อนมุมมองหรือส่งข้อมูล document visibility ให้ coordinator ไม่หยุดหรือสร้าง Worker ใหม่ คำสั่ง Hello สั้นมากและอาจเสร็จก่อนผู้ใช้เห็น RUNNING
- Timer ที่ขอไว้ 15 วินาทีใช้กับการเตรียมและคำสั่งสั้นของ adapter นี้ OS อาจเลื่อน Timer ระหว่างพักเบราว์เซอร์ จึงไม่ใช่ hard CPU quota และไม่ได้ใช้ฆ่าแท็บเกม
- ค่า linear memory **65,536 bytes** เป็นขนาด memory ที่โปรแกรม WASM ต้นฉบับเปิดไว้ ไม่ใช่ RAM รวมของ Worker, process หรือเครื่อง ไม่รายงาน CPU/FPS/GPU/RAM ที่ไม่ได้วัด
- รายการ coordinator อยู่ในหน่วยความจำและไม่กู้คืนหลังโหลดหน้าใหม่ แพ็กเกจและ sample app data อยู่ใน IndexedDB เดิม ไม่ได้เพิ่ม SaveGame, PWA หรือ offline launch
- ไม่แยก Cookies/บัญชีเว็บไซต์ภายนอก ไม่มี request ไปยังเกมสาธารณะ และไม่ส่งข้อมูลเกมไป backend

## โครงสร้างและวงจรชีวิต

| ส่วน | หน้าที่ |
|---|---|
| `coordinator.mjs` | ID, generation, คิว, preparation slots, explicit close/recovery และ lifecycle history ไม่เกิน 256 รายการ |
| `wasi-adapter.mjs` | อ่านแพ็กเกจที่ติดตั้งจริง ตรวจ spec กับ catalog สร้าง Worker และตรวจผลตอบกลับ โดย terminate native Worker ครั้งเดียวต่อ Worker |
| `wasi-worker.mjs` | ตรวจ hash/imports/capabilities ของ bytes ที่ติดตั้งจริง เตรียม WASM ก่อนส่ง prepared acknowledgement และรันเมื่อได้รับ start เท่านั้น |
| `main.mjs`, `index.html`, `style.css` | หน้าทดลองสองภาษา ใช้ API coordinator จริง ไม่มี test hook |
| `test-browser.mjs` | Local server และ fault fixtures ที่ใช้เฉพาะการทดสอบ ไม่มีการ import เข้าหน้าผลิตภัณฑ์ |

| สถานะ | ความหมายของต้นแบบนี้ |
|---|---|
| `CREATED` | สร้าง record แล้ว ยังไม่มี Worker |
| `QUEUED` | ได้รับ admission เข้าคิวแล้ว ยังไม่มี Worker |
| `PREPARING` | ถือ preparation slot ระหว่างอ่าน/ตรวจ bytes และเตรียม Worker |
| `RUNNING_VISIBLE` / `RUNNING_BACKGROUND` | รับ acknowledgement ว่า Worker เริ่มคำสั่งแล้ว รอผล โดยใช้ visibility ของมุมมอง/เอกสารประกอบชื่อสถานะ |
| `STOPPED` | คำสั่งเสร็จหรือถูกปิดอย่างชัดเจน ต้องอ่าน `reason`/`result` เพื่อแยกกัน |
| `FAILED` | การเตรียมหรือคำสั่งล้มเหลว ไม่มีการลองใหม่อัตโนมัติ |
| `RECOVERING` | ผู้ใช้สั่งลองรายการ FAILED ใหม่ จากนั้นเข้าคิวด้วย attempt/generation ใหม่ |
| `SUSPENDED` | ไม่รองรับโดย adapter นี้ ไม่สร้างสถานะพักงานเทียม |

ส่วน generic core แยกจาก adapter แต่ใน checkpoint นี้มี adapter ที่ผ่านการทดสอบเพียงตัวเดียว คือ `OwnedWasiAdapter` และรองรับเฉพาะ trusted built-in adapter ไม่รับ third-party adapter code โดยพลการ การตรวจ handle ผิดรูปแบบเป็นการป้องกันขอบเขตของสัญญาภายใน ไม่ใช่การรับรองว่าเสียบ runtime อื่นได้โดยไม่ตรวจ capability/lifecycle ของ runtime นั้น

ถ้า cleanup ของ adapter ผิดสัญญาและ throw ระบบจะเก็บ diagnostic ที่ผูกกับ generation ไว้ไม่เกิน 64 รายการ ไม่ปล่อย exception หลุดออกจากการเตรียมหรือ late-handle cleanup ไม่รายงานว่าปิดสำเร็จในกรณีที่ยังยืนยัน cleanup ไม่ได้ และไม่อนุญาตให้สร้าง runtime ใหม่ผ่าน recovery ของรายการนั้น หากเป็นผล cleanup เก่าที่มาถึงขณะ generation ใหม่กำลังทำงาน จะไม่เขียนทับสถานะ generation ใหม่ การป้องกันนี้ไม่ได้รับประกันการหยุด resource ของ arbitrary adapter ที่ละเมิดสัญญา

Coordinator อ่าน active version ก่อนเตรียมคำสั่งและเปรียบเทียบกับ version ที่ขอ ถ้าการอ่านครั้งนั้นพบรุ่นอื่น จะล้มเหลวด้วย `active-package-changed` และไม่สร้าง Worker เมื่ออ่านและรับ bytes ของรุ่นที่ขอแล้ว การเปลี่ยน active pointer ภายหลังไม่เปลี่ยน bytes ของคำสั่งที่เตรียมไปแล้ว นี่เป็นการตรึง identity ของคำสั่ง ไม่ใช่ transaction ที่ล็อก active pointer ตลอดเวลารัน

## ผลทดสอบจริง

รอบสุดท้ายเมื่อ **03:15:20–03:15:35 น. วันที่ 13 ธันวาคม 2026** ผ่าน **604 assertions**: Chromium 197, Firefox 197, Linux WPE WebKit 197 และ source immutability 13 ข้อ

ผลก่อนหน้าคงไว้ครบ: รอบแรก 03:09 น. ผ่าน 436 ข้อ จากนั้นการตรวจ source พบทางเดิน initial `postMessage` exception ที่อาจทิ้ง rejection ก่อนถึง `await ready` จึงเพิ่ม handled observer และทดสอบ native DataCloneError จริง รอบที่สอง 03:12 น. ผ่าน 475 ข้อ ต่อมาผู้ตรวจอิสระพบ malformed cleanup ที่อาจ throw ซ้ำ จึงเพิ่ม safe cleanup และ contract fixtures ในรอบสุดท้าย ผล 436/475 ไม่ได้ครอบคลุมข้อผิดพลาดใหม่เหล่านี้ ไม่มีการอ้างว่าเคยทดสอบมาก่อน และไม่มี retry จนผ่าน

| Engine ที่รันจริง | Version | ผล |
|---|---|---|
| Chromium | 151.0.7922.34 | PASS 197 |
| Firefox | 153.0 | PASS 197 |
| Linux WPE WebKit | 26.5 | PASS 197 |
| Safari บน macOS | — | Not Tested |
| Safari/PWA บน iPhone หรือ iPad จริง | — | Not Tested |

หลักฐาน raw ล่าสุดคือ [`evidence/browser-report.json`](evidence/browser-report.json) SHA256 `ffd3f43e25a7bdb0d84981c60a188827e64f056951f944b0c125859684e7c5d4` โดย report บันทึก hashes ของทุก source ที่รัน พร้อมเหตุการณ์ Worker, lifecycle, requests และผล program จริง ภาพ [`evidence/chromium-ui.png`](evidence/chromium-ui.png) เป็นหน้า UI หลังรัน v1/v2 จริง ไม่ใช่ภาพจำลอง เก็บรายงาน 436/475 และ diff ที่ตรวจคืน hash ของ source เดิมได้ไว้ใน `evidence/` ด้วย

สิ่งที่ทดสอบและขอบเขตของ fixture:

1. **UI และ bytes จริง:** ติดตั้ง v1/v2 ผ่านปุ่มจริง แสดง stdout ที่ต่างกันและตรง catalog ตรวจ module/package hashes, exit, capabilities และ identity จาก Worker การซ่อน/คืนมุมมองไม่รันคำสั่งซ้ำ
2. **คิวมีขอบเขต:** ใช้ config preparation=2, queue=2, rows=5 แล้ว hold HTTP response ของ worker script จริง ตรวจว่าเกินขอบเขตแล้วปฏิเสธโดยไม่ทำลายงานเดิม งานที่รอคิวไม่สร้าง Worker
3. **ปิดงานเฉพาะรายการ:** ปิด queued record แล้วไม่เคยเข้า PREPARING ปิด Worker ที่กำลังเตรียมแล้วคืนช่องให้รายการถัดไป ปล่อย response เก่าภายหลังไม่ทำให้งานที่ปิดกลับมาทำงาน
4. **ผล prepared ที่กลับมาช้า:** เรียก adapter จริงจน native Worker ส่ง prepared แล้วจึงหน่วงการส่ง handle กลับ coordinator ปิด generation เดิมก่อนปล่อย handle เก่า ตรวจว่าไม่ส่ง start ให้ Worker นั้น และ sibling รันสำเร็จได้ก่อนปล่อย handle เก่า
5. **Worker crash จริง:** local server ส่ง owned worker script ที่ `throw` หนึ่งครั้ง ตรวจ native error event ที่ `isTrusted`, FAILED, ไม่มี hidden retry, คืน preparation slot และ sibling ทำงานต่อได้ จากนั้น explicit recover ใช้ instance ID เดิม แต่สร้าง Worker/attempt/generation ใหม่
6. **Timer จริง:** hold script response จริงและตั้ง preparation timeout สำหรับ fixture ที่ 2,000 ms ตรวจ FAILED กับ slot cleanup โดยเวลาที่สังเกตจริงในรอบสุดท้ายคือ 2,000.5 / 2,002 / 2,002 ms ตามลำดับ engine ไม่ mock clock และไม่อ้าง hard deadline เมื่อ OS พักแอป
7. **เปลี่ยนรุ่นระหว่างคิว:** ติดตั้ง v2 ขณะคำสั่ง v1 แรกถือ bytes แล้ว รายการแรกยังรัน v1 ส่วนรายการ v1 ที่ยังรอคิวพบ active v2 แล้วรายงานข้อผิดพลาดก่อนสร้าง Worker คำสั่ง v2 ที่ผู้ใช้ขอใหม่รัน v2 จริง และ package note ยังคงอยู่
8. **Visibility ที่ไม่ฆ่างาน:** fixture หน่วงเฉพาะการส่งต่อ native completed result ที่รับมาจริงแล้ว ไม่สร้าง output หรือ Worker ปลอม ตรวจชื่อสถานะและ identity ระหว่าง explicit visibility inputs, การปฏิเสธ suspend, ไม่มี terminate/pause/restart และ history มีขอบเขต จากนั้นส่ง event เดิมให้ handler จริง คำสั่งเสร็จได้ การทดสอบนี้ **ไม่ได้พิสูจน์การประมวลผลเกมต่อเนื่องขณะ background**
9. **Dispose ชัดเจน:** ปิด coordinator ที่มีงานเตรียมและงานรอ ตรวจ STOPPED, admission ปิด, ไม่มี queued Worker เพิ่ม และคืน counters ทั้งหมด
10. **initial postMessage exception จริง:** fixture เพิ่ม function field ที่ clone ไม่ได้ก่อนเรียก native `postMessage` เดิม ทำให้ browser โยน `DOMException` ชื่อ `DataCloneError` จริง ตรวจ FAILED, slot cleanup, sibling ที่สำเร็จ, terminate ครั้งเดียว และไม่มี unhandled rejection ไม่ได้อ้างว่า bytes ปกติของแพ็กเกจทำให้เกิดปัญหานี้
11. **adapter contract ผิดรูปแบบ:** ใช้ synthetic adapter fixtures สามกรณี ได้แก่ `close: true`, cleanup throw หลัง start ถูกปฏิเสธ และ cleanup throw จาก handle ที่มาหลังปิด generation ตรวจว่า FAILED และ diagnostic แสดงตามจริง ไม่ทำให้คิวค้างหรือ exception หลุด ส่วน sibling ของแต่ละกรณียังใช้ Worker จริง ไม่รวม synthetic handle เหล่านี้เป็น native Worker failures หรือเป็นโปรแกรมที่รันสำเร็จ

เครื่องมือทดสอบเรียก **native Worker constructor และ methods จริง** สำหรับทุก Worker object โดยเพิ่มการสังเกต constructor, `postMessage`, `terminate` และ native events พร้อม fixtures ที่อธิบายข้างต้น มี Worker objects 22 ตัวต่อ engine ในชุดทดสอบ ทุกตัวมีการเรียก native terminate ครั้งเดียว ผลที่เสร็จจริงมาจาก 16 program executions ต่อ engine อีก 6 ตัวถูกยกเลิก/หมดเวลา/ล้มเหลวตาม fixture ส่วน Playwright รายงาน worker events 18 / 21 / 18 ครั้ง ซึ่งต่างกันระหว่าง engine จึงไม่ใช้จำนวน Playwright events แทนจำนวนโปรแกรมที่รัน

ผลทุก engine มี unhandled page errors = 0, off-origin requests = 0 และ non-GET requests = 0 ไม่ใช้ security-disabling flags ข้อมูลใน report เป็นโปรแกรมและ note ทดสอบของ Wut เท่านั้น

## รันซ้ำ

ใช้ Node ตาม `web/package.json` และ Playwright dependency เดิม ไม่เพิ่ม dependency ให้ Production:

```sh
npm ci --prefix web
npx --prefix web playwright install chromium firefox webkit
WUT_COORDINATOR_EVIDENCE=/absolute/path/to/evidence \
  node web/experiments/runtime-coordinator/test-browser.mjs
```

เลือก engine ย่อยด้วย `WUT_COORDINATOR_ENGINES=chromium,firefox,webkit` และเลือก executable ที่ติดตั้งไว้ด้วย `WUT_TEST_CHROMIUM_EXECUTABLE`, `WUT_TEST_FIREFOX_EXECUTABLE`, `WUT_TEST_WEBKIT_EXECUTABLE` ได้ตาม harness ไม่ต้องเปลี่ยน source หรือปิดระบบรักษาความปลอดภัย

เปิด UI ด้วย local static server ที่ root `web/` แล้วเข้า `/experiments/runtime-coordinator/` ตัวอย่าง:

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory web
```

หน้า HTML มี CSP จำกัด script/connect/worker ให้อยู่ origin เดียวกันและอนุญาตการ compile WASM สำหรับโปรแกรมนี้ ไม่มีขั้นตอนนำทดลองนี้เข้า Vite/PWA/Cloudflare โดยอัตโนมัติ

## การเก็บงานเดิมและขั้นตอนถัดไป

ฐาน tree คือ `eecf3b735be007c338726f4376e47a8cc403bd91` ตรง branch package ที่เผยแพร่แล้ว (`4156f307f9e6f55f9da4ebe5fb0169b1345582ee`) ไม่เปลี่ยน 18 ไฟล์ package prototype เดิมหรือ 4 ไฟล์ CAS qualification ผลเดิม host 55 / browser 251 / CAS 222 อยู่ครบและเป็น **ผลเดิมของ source เดิม ไม่ใช่ผลที่รันซ้ำใน checkpoint นี้**

[`evidence/manifest.json`](evidence/manifest.json) ผูกไฟล์ใหม่กับ SHA256 และบันทึก baseline ที่ตรวจ byte equality แล้ว ไม่มี secrets, browser profiles หรือ credential material ในหลักฐาน

งานนี้ทำให้บางส่วนของ Issue #3 เป็น executable prototype เท่านั้น ยังต้องออกแบบ adapter สำหรับ runtime ที่มีงานต่อเนื่องและ checkpoint/save จริง ตรวจ admission แบบผู้ใช้ยอมรับความเสี่ยงที่เหมาะสมกับเกม เพิ่ม device UI และทดสอบบนอุปกรณ์จริงก่อนรวมเข้าแพลตฟอร์ม ห้ามนำผลของคำสั่ง Hello ไปกล่าวอ้างว่า Android/Roblox/เกมภายนอกรันได้ หรือว่า virtual platform milestones ทั้งหมดเสร็จแล้ว

---

## English handoff

This experiment adds a bounded preparation coordinator and one owned WASI console adapter. It lives outside the production build. The two existing hash-pinned package versions, IndexedDB store and console-only host are reused unchanged. Every successful command executes the actual installed bytes in a dedicated native Worker.

The core assigns a stable instance ID and separate attempt/generation IDs, admits work into a bounded queue, holds a preparation slot until an actual Worker start acknowledgement, and releases that slot on success, cancellation or failure. An explicit close invalidates the generation before aborting preparation/closing a returned handle. A late handle is closed, and a late result cannot revive STOPPED or FAILED records. Recovery is an explicit FAILED → RECOVERING → QUEUED transition; there is no automatic restart. The adapter guards its finish operation so every actual native Worker is terminated once, including a close that races with abort/result handling.

Default limits are two preparations, eight queued commands, 32 in-memory records and 256 lifecycle observations. These limits apply to this short-command experiment. They do not impose a hard limit on production game tabs. Row removal is separate from installed package/app-data deletion; this experiment never deletes either.

RUNNING names mean “start acknowledged, result pending” plus presentation visibility. They do not measure ongoing CPU use. Visibility inputs do not alter OS priority, pause work, kill Workers or offer process isolation. SUSPENDED is explicitly unsupported. The requested 15-second browser timers may be delayed by OS suspension. A 65,536-byte WASM linear memory is not a measurement of total RAM.

The final actual three-engine run passed **604 assertions**, with 197 per engine and 13 final source-hash checks. Chromium 151, Firefox 153 and Linux WPE WebKit 26.5 exercised real UI/install/output, bounded admissions, queued/preparing cancellation, late delivery of an already prepared real handle, one actual native Worker script exception and manual recovery, a real requested two-second preparation deadline, an active-version change while queued, bounded visibility-state observations and explicit disposal. The result-delivery gate is qualified in the raw report: it holds an already received trusted completed result solely to inspect presentation-state behavior. It is not evidence of continuous background computation.

Read-only source review found two exception-path gaps after the earlier 436/475 runs. The first was rejecting `ready` during an initial `postMessage` exception before execution reached `await ready`. The second was calling malformed/throwing cleanup while handling an adapter-contract failure. Both are repaired and explicitly tested in the final run. A test-only non-cloneable function field causes a **real native DataCloneError**, without claiming that ordinary owned package bytes cause one. Three explicitly synthetic adapter-contract fixtures cover a non-callable close, throwing cleanup after rejected start, and late throwing cleanup. Their sibling commands use real Workers. The final record does not count these synthetic handles as native failures or successful program executions. The earlier passing receipts and source-bound repair diffs remain available; they did not cover these newly identified cases.

Cleanup errors are bounded diagnostics, not evidence that an arbitrary adapter's resources stopped. An unconfirmed cleanup blocks recovery of that record; a stale cleanup cannot overwrite a newer active generation. Only the trusted built-in adapter is supported. This is not an arbitrary third-party adapter execution interface.

The harness observed 22 real native Worker objects per engine, 16 actual completed program executions and six intentional interrupted/failed Workers. Every object received exactly one native terminate call. The engines reported no unhandled page errors, off-origin requests or non-GET requests. There was no retry-until-pass. Browser security was not disabled.

The original host55/browser251/CAS222 evidence remains unchanged. This source checkpoint changes no package, dependency, Android, production source, build, existing workflow, tag or deployment. A separate experimental CI workflow may qualify these source experiments; it does not deploy them. Real Safari/macOS/iPhone/iPad testing, PWA/offline launch, persisted coordinator recovery, long-running game behavior, external cookie isolation and arbitrary runtimes are not qualified by this checkpoint. Publication of this source prototype must not be presented as delivery of APK, Roblox, Android emulation or a finished general virtual game platform.
