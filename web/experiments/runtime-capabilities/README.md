# Wut · Local runtime capability probes

**13 ธันวาคม 2026 (Asia/Bangkok)** — ต้นแบบแยกใน `feature/web-runtime-capabilities-prototype` ฐาน `305079c5893dda4e780c69a620537ca72cd0648e` ส่วนโมดูลเพิ่มเฉพาะ directory นี้ ไม่แก้ Production, Android, dependency, headers ของ Launcher หรือโมดูลทดลองเดิม การเพิ่ม experimental CI เป็นงานแยกของ root และต้องดูผล Actions จริงก่อนกล่าวว่าผ่าน

## สิ่งที่ตรวจจริง

ผู้ใช้กดเริ่มทีละรายการผ่าน UI ไทย/อังกฤษ ไม่มีการตรวจวนเองหรือเริ่มใหม่อัตโนมัติ แต่ละรายการใช้ dedicated Worker ใหม่และ job/Worker UUID คนละค่า UUID เหล่านี้ไม่ใช่ OS process ID

| Probe | งานที่ทำจริง | ขอบเขต |
|---|---|---|
| WebAssembly SIMD | ตรวจ SHA256 ของ WASM ต้นฉบับ 69 bytes, validate/compile แล้วเรียกฟังก์ชันจริง 3 ครั้ง | `7 → 10`, `-5 → -2`, `2147483647 → -2147483646`; ไม่มี imports, memory, loop หรือโปรแกรมจากผู้ใช้ |
| WebGPU | ขอ adapter ตามค่าเริ่มต้น ขอ device, dispatch 4 workgroups × 4 invocations, อ่านผล 16 u32 กลับมาตรวจ | Storage buffer 64 bytes + readback buffer 64 bytes, คำนวณ `x * 3 + 7`; ไม่มี CPU fallback ที่แอบแสดงเป็น GPU สำเร็จ |
| SharedArrayBuffer / Atomics | ตรวจ isolation/API จริง ส่ง shared buffer 16 bytes ไป Worker เพื่อทำ challenge แล้วอ่าน buffer เดิมจากหน้าเว็บ | ต้องมี secure context และ `crossOriginIsolated` ที่ใช้งานจริง ไม่แก้หรือปลอม API |

`supported` หมายถึงสังเกตการรองรับ API/validation ในขั้นนั้นเท่านั้น ยังไม่ใช่ผล execution ส่วน `execution-verified` ต้องมีผลจริงตรงกับค่าที่คาดไว้ แยก `unavailable`, `null-adapter`, `failed` และ `cancelled` โดยไม่เปลี่ยนให้เป็น PASS

WebGPU อ่านเพียง boolean `adapter.info.isFallbackAdapter` เมื่อมี; กรณีไม่มีใช้ `null` ไม่อ่านหรือส่งออก vendor, architecture, device identifier หรือ description ค่าดังกล่าวไม่พิสูจน์ว่ากำลังใช้ GPU กายภาพ ไม่มีการรายงาน FPS, RAM, GPU usage, GPU memory หรือผลประหยัดทรัพยากร

## Lifecycle และความปลอดภัยของข้อมูล

- มีได้หนึ่ง probe ที่กำลังทำต่อ runner ผลที่เก็บในหน้าจอจำกัดรายการล่าสุดของทั้งสามประเภท ไม่มีคิวไม่จำกัด
- ใช้เฉพาะ Worker script และ WASM ที่ bundle มากับต้นแบบ การรับ message ตรวจชนิด string ของ UUID, job/Worker identity และขนาดข้อมูล ก่อนยืนยันผล ไม่รับ `postMessage` จาก window อื่น
- ถ้ายกเลิก/ปิด runner หรือซ่อนหน้า จะ terminate เฉพาะ Worker ของ probe นั้น ไม่มีการหยุดเกมหรือแท็บภายนอก ผลที่มาช้าไม่สามารถเขียนทับสถานะยกเลิก
- ขอหยุดรอหลัง 15 วินาทีด้วย browser timer ซึ่งอาจล่าช้าเมื่อ OS พักหน้า ไม่ใช่ CPU quota หรือ hard deadline
- เส้นทาง WebGPU ที่จบหรือเกิด error หลังได้ resource จะ `destroy()` buffer/device ใน `finally` การยกเลิกระหว่างรอ native API terminate Worker; browser เป็นผู้ดูแล native resource ที่ยังค้าง ไม่อ้างว่าวัดหรือยืนยันการคืนหน่วยความจำ GPU กายภาพได้
- Strict CSP อนุญาตเฉพาะไฟล์ของ origin และ `wasm-unsafe-eval` สำหรับ WASM ที่กำหนดไว้ ไม่มี `unsafe-inline`, general `unsafe-eval`, security flags หรือ permission bypass
- ไม่มี backend, upload, database, cookie/account access หรือการทดสอบเกมภายนอก ปุ่มดาวน์โหลดสร้าง JSON ในเครื่องเฉพาะผลที่สังเกตของ Wut

## เรียกใช้งานต้นแบบ

จาก root ของ Repository:

```sh
# ไม่ตั้ง isolation headers: SAB จะถูกปฏิเสธตามบริบทจริง
node web/experiments/runtime-capabilities/serve.mjs
# http://127.0.0.1:8081/experiments/runtime-capabilities/

# เปิดอีก terminal เพื่อขอ isolation เฉพาะ development server อีก origin
node web/experiments/runtime-capabilities/serve.mjs --isolated
# http://127.0.0.1:8082/experiments/runtime-capabilities/
```

Server ผูกกับ loopback และให้บริการเฉพาะไฟล์ allowlist ของต้นแบบ การตั้ง COOP/COEP นี้ไม่ได้เปลี่ยน deployment หรือ headers ของ Wut Production ซึ่งอาจมี OAuth/iframe ที่ต้องพิจารณาแยกกัน

## การตรวจสอบ source และการทดสอบ

โปรแกรม SIMD เป็นงานต้นฉบับตาม [MIT license ของ owned runtime](../../runtime-source/LICENSE) ไฟล์ `simd.wat` เป็น reference ที่อ่านได้ และ `build-fixture.mjs` สร้าง binary แบบทำซ้ำได้โดยไม่ดาวน์โหลด compiler:

```sh
node web/experiments/runtime-capabilities/build-fixture.mjs --check
node web/experiments/runtime-capabilities/test-host.mjs

# ใช้ dependency Playwright ที่ lock ไว้แล้วของ web/
npm ci --prefix web
WUT_CAPABILITY_EVIDENCE=/absolute/fresh/evidence/path \
  node web/experiments/runtime-capabilities/test-browser.mjs
```

เลือก engine ด้วย `WUT_CAPABILITY_ENGINES=chromium,firefox,webkit` และ executable ที่ติดตั้งจริงผ่าน `WUT_TEST_CHROMIUM_EXECUTABLE`, `WUT_TEST_FIREFOX_EXECUTABLE`, `WUT_TEST_WEBKIT_EXECUTABLE` ได้ ไม่มี flags เพื่อบังคับ GPU หรือหลบ isolation

### ผล qualification ที่ทำจริง

รอบสุดท้าย **03:53:15–03:54:11 น. วันที่ 13 ธันวาคม 2026** ผ่าน **536 assertions**: Chromium 175, Firefox 174, Linux WPE WebKit 174 และ unchanged-source checks 13 รายการ ส่วน host ผ่าน **26 assertions** และ reproducible WASM rebuild check ผ่าน ไม่มีการเปลี่ยน GPU/Worker/CSP source เพื่อให้เครื่องที่ไม่มี adapter แสดงผลสำเร็จ

| Engine ที่รันจริง | SIMD execution | SAB ใน context ที่ isolate จริง | SAB ใน context ปกติ | WebGPU ที่สังเกตใน Worker |
|---|---|---|---|---|
| Chromium 151.0.7922.34 | Verified | Verified | Unavailable ตามเงื่อนไข | API มี แต่ `requestAdapter()` คืน `null`; ไม่ได้รัน compute |
| Firefox 153.0 | Verified | Verified | Unavailable ตามเงื่อนไข | API unavailable ใน Worker ของสภาพแวดล้อมนี้ |
| Linux WPE WebKit 26.5 | Verified | Verified | Unavailable ตามเงื่อนไข | API unavailable ใน Worker ของสภาพแวดล้อมนี้ |
| Safari/macOS, Safari/PWA บน iPhone/iPad จริง | Not Tested | Not Tested | Not Tested | Not Tested |

**ผล PASS นี้ยืนยัน SIMD, shared-memory execution และความถูกต้องของการรายงานข้อจำกัด ไม่ใช่ WebGPU compute PASS** ยังไม่มี adapter/device ให้ทดสอบ positive compute/readback, optional fallback boolean หรือการ `destroy()` native GPU resources บนอุปกรณ์จริง เส้นทางเหล่านี้พัฒนาและตรวจ source แล้ว แต่ยังต้องมี execution evidence เพิ่ม ไม่ใช้ CPU คำนวณแทนแล้วอ้างว่าเป็น GPU

หลักฐานหลัก:

- [`evidence/browser-report.json`](evidence/browser-report.json), SHA256 `8f76d1a8459d380a794e5622c354e88fc47aafa2ab9f70c71ba8bcdb7a912863`
- [`evidence/host-report.json`](evidence/host-report.json) และ [`evidence/build-fixture-check.json`](evidence/build-fixture-check.json)
- ภาพจริง [`evidence/chromium-ui.png`](evidence/chromium-ui.png) และ [`evidence/chromium-isolated.png`](evidence/chromium-isolated.png) เป็น desktop automation ของต้นแบบ ไม่ใช่ภาพ iPhone/iPad ภาพหลักแสดงผล deadline fixture ล่าสุดตามจริง ไม่ใช่การอ้างว่าเครื่องผ่าน GPU compute

ทุก engine มี native Worker objects จริง 15 ตัว และเรียก native `terminate()` คนละหนึ่งครั้ง มีการตรวจต่อไปนี้:

1. UI ไทย/อังกฤษ ไม่มี Worker จนผู้ใช้กดเริ่ม; report download เป็นข้อมูลจริงในเครื่องและไม่มีข้อมูลระบุ GPU หรือบัญชี
2. SIMD ผลครบ 3 ค่า, hash/byte/import/memory bounds, Worker UUID แยกจาก job ID และ actual trusted Worker messages
3. แยกสอง localhost origins โดยส่ง/ไม่ส่ง COOP/COEP headers จริง อ่าน isolation ทั้งหน้าและ Worker; passive observer ตรวจ SharedArrayBuffer ตัวเดียวกันก่อนส่งและหลัง Worker เขียน Atomics ครบทั้งสี่ค่า
4. หน่วง **HTTP response ของ Worker script จริง** แล้วยกเลิก ตรวจ native terminate หนึ่งครั้งและเริ่มคำสั่งใหม่ด้วย job ใหม่ได้
5. หน่วงเฉพาะการส่งต่อ native result ที่ Worker รันเสร็จจริงแล้วไป listener เดิม จากนั้นยกเลิกและปล่อยผลเก่า ตรวจว่าไม่เขียนทับ cancellation นี่เป็น delivery fixture ที่ระบุไว้ ไม่ได้ปลอมผลโปรแกรม
6. Owned fixtures ทำให้ byte hash ผิด, response เกินขนาด, Worker script เกิด native error และ malformed messages แบบ array UUID/cycle/BigInt แล้วต้อง fail closed ไม่มี execution-pass claim การส่ง array request ID ตามด้วย string ที่ถูกต้องไป Worker เดิมพิสูจน์ว่าไม่รับ ID จากการ coerce
7. ขอค้าง response ของ Worker จริงไว้จนถึง **deadline เดิม 15,000 ms** วัดจาก trusted click และ monotonic clocks ทั้ง browser/host ไม่แก้ clock หรือลดเวลา Browser elapsed ที่สังเกตคือ Chromium **15,022 ms**, Firefox **15,126 ms**, WPE **15,016 ms** ทุกกรณี terminate ครั้งเดียว ไม่รับ late result และเริ่ม SIMD ใหม่ได้ ไม่ใช่การรับประกัน OS hard deadline
8. Subscriber จริงสั่ง close ระหว่าง admission ก่อนสร้าง Worker: ไม่มี late Worker/active slot และ runner ที่ปิดแล้วปฏิเสธงานใหม่

รอบสุดท้ายไม่มี unhandled page errors, console errors, non-GET requests หรือ request ไปนอกสอง test origins และ source ทั้ง 13 inputs ตรง hash เดิมหลังทดสอบ

### ประวัติ CSP diagnostic ที่เก็บไว้ครบ

รอบแรกผ่าน behavior assertions **497** แต่มี WPE console errors 4 ข้อความเกี่ยวกับ inline stylesheet จึงยังไม่ใช้เป็นผล clean qualification เก็บ [`evidence/history/first-browser-report.json`](evidence/history/first-browser-report.json), harness ตาม bytes ที่รัน และ WPE PNG สองภาพไว้ ไม่ลบข้อความหรือแก้ CSP ให้เงียบ

Targeted probe [`evidence/history/wpe-csp-report.json`](evidence/history/wpe-csp-report.json) พิสูจน์จาก native `securitypolicyviolation` และ DOM mutation จริง: ก่อน screenshot ไม่มี violation/style node; หลัง screenshot แบบ default มี inline `body {}` หนึ่งชุดและ native violations 2 ครั้งจาก meta/header policies; การใช้ `caret:'initial', animations:'allow'` ยังเกิดแบบเดียวกันอีก 2 ครั้ง CSS ภายนอกของแอปยังมี 21 rules สีพื้น/ขอบ panel ตรงเดิมตลอด

เชื่อมกับ Playwright ที่ติดตั้งจริง: `inPagePrepareForScreenshots` ใส่ inline `body {}` เมื่อ WebKit delegate ขอ animation sync โดยไม่ขึ้นกับสอง public options นั้น Source `coreBundle.js` SHA256 `9393fa79e1c67c74edc26b610d65a4f7ed73d345a762465cc88340a33a2454ac`

การแก้เฉพาะ test harness จึงไม่เรียก optional screenshot ของ WPE พร้อมบันทึกเหตุผล ใช้ actual external-CSS/geometry assertions แทน artifact operation นี้โดยคง functional assertions ทุกข้อ เพิ่ม strict `consoleErrors === []` สำหรับทุก engine ไม่มี console filter, dependency patch, private protocol หรือการลด CSP ภาพ Chromium/Firefox ยังถ่ายตามปกติ

ยังไม่ได้ทดสอบ **native visibilitychange/pagehide cancellation** โดยตรง แม้โค้ดมี handler อยู่ ไม่รวมสองเส้นทางนี้เป็น lifecycle ที่ผ่านแล้ว ไม่มี PWA/offline, process restart, game compatibility, physical GPU หรือ physical iOS qualification จากชุดนี้ ผล host เป็น Node SIMD/Atomics เท่านั้น ไม่ใช่ browser GPU result

ไฟล์ใน `evidence/history/` เป็นสำเนาตาม bytes ที่ใช้รันจริงก่อนแก้ harness รวม diagnostic script ที่อ้างตำแหน่ง worktree/Playwright ของสภาพแวดล้อมนั้น ใช้เพื่ออ่าน provenance และทำซ้ำในสภาพแวดล้อมที่จัด path เหมือนเดิม ไม่ใช่ production entry points หรือ scripts ที่แอบถูกรันเมื่อเปิด UI

## แหล่งข้อมูลหลักและข้อจำกัด

- [WebGPU Editor’s Draft](https://gpuweb.github.io/gpuweb/): `requestAdapter()` อาจคืน null และ fallback flag ไม่ใช่หลักฐานว่าเป็น hardware GPU
- [WebAssembly instruction index](https://webassembly.github.io/spec/core/appendix/index-instructions.html): SIMD opcodes และลักษณะคำสั่งที่ binary นี้ใช้
- [HTML Standard: agents and agent clusters](https://html.spec.whatwg.org/multipage/webappapis.html#cross-origin-isolated-capability): isolation และขอบเขต shared-memory บนเว็บ

นี่ไม่ใช่ Android emulator, APK runner, WASI implementation ใหม่, Roblox/Wolvesville compatibility หรือการรองรับ arbitrary guests ไม่ได้ทดสอบ Safari/macOS หรือ iPhone/iPad จริง ผล Linux WPE WebKit ไม่ใช่ผลบน Safari/iOS และไม่มีการรับประกันว่า WebGPU/SharedArrayBuffer จะเปิดให้ใช้ในทุกอุปกรณ์ แม้ API จะมีในแพลตฟอร์มรุ่นนั้นก็ตาม
