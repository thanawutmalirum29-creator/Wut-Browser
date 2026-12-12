# Original x86 guest: qualified local prototype

วันที่ตรวจ: **13 ธันวาคม 2026, Asia/Bangkok**. ผลชุดนี้ผูกกับต้นแบบใน
`web/experiments/x86-guest/` เท่านั้น ไม่ใช่ผลรับรอง Android, Local Runtime Lab
ที่เผยแพร่แล้ว, iPhone/iPad จริง, PWA หรือเกมภายนอก

## ผลที่ทำจริง

| Gate | ผลจริง | ขอบเขต |
| --- | --- | --- |
| Node host | PASS 44 assertions | แฮชและขนาดไฟล์, WASM validation/compile, ROM ที่สร้างซ้ำได้, input/output contracts |
| Chromium 151.0.7922.34 | PASS 62 assertions | CPU x86 จริงสอง guest, UART/RAM แยก, pause/resume, native snapshot/restore, lifecycle และ 15 วินาที |
| Firefox 153.0 | PASS 62 assertions | ขอบเขตเดียวกับ Chromium |
| Playwright Linux WebKit 26.5 | PASS 62 assertions | ขอบเขตเดียวกัน โดยไม่เปิด protocol request interception ของเครื่องมือทดสอบ |
| ไฟล์ที่ suite ตรวจร่วมกัน | PASS 21 hashes | ไฟล์ที่ให้บริการ, server, ROM generator และ browser harness ไม่เปลี่ยนระหว่างรัน |
| รวม browser gate | **PASS 207 assertions** | `62 × 3 + 21`; ไม่รวม host 44 เข้าเป็นยอดเดียว |

รอบที่ผ่านเริ่ม **04:49:43.737** และจบ **04:50:41.666** เวลาไทย
(raw เก็บ `2026-12-12T21:49:43.737Z` ถึง `21:50:41.666Z`).
Raw receipt: `evidence/qualified/report.json`, SHA-256
`51dbb1095597c1428761071c183b78a5502600665318f2abba986c4c5caaaeed`.
Host receipt: `evidence/host/report.json`, SHA-256
`c797d0ba8ab37d248fcc6fa68666dc53e70462308f708b50d9526a367eb38c56`.

โปรแกรมเป็น firmware 16 บิตที่ Wut เขียนเอง 228 ไบต์ภายใน ROM 65,536 ไบต์
ใช้ CPU ของ v86 ที่ตรึง commit เดิม ไม่ใช่การเปลี่ยนตัวเลขจำลองด้วย JavaScript
ทั้งสามเบราว์เซอร์อ่านค่าไบต์ guest `0x500` จริง: ตัวแรกเพิ่มเป็น `2`,
พักและเก็บ native snapshot, ทำงานต่อจนเป็น `3`, พักแล้วคืน snapshot เป็น `2`.
จากนั้น guest รับคำสั่ง `Q` และพิมพ์ `COUNT=2` ผ่าน UART จริง ขณะ guest ที่สอง
ยังเป็น `5`. Snapshot ที่สังเกตได้มี **4,382,676 bytes** ในแต่ละเบราว์เซอร์
แฮชแตกต่างตาม native state และบันทึกอยู่ใน raw; ขนาดนี้ไม่ใช่ RAM ของโปรเซส

การเปลี่ยนภาษาไทย/อังกฤษรักษา Document, native Worker และ metadata ของ snapshot
จริงไว้ ปุ่ม native ที่ตรวจมีความสูงอย่างน้อย 44 CSS px และ layout สอง guest
ที่ viewport 1100 × 920 ไม่มี horizontal overflow ข้อนี้ไม่ใช่การตรวจอุปกรณ์
iPhone/iPad หรือ responsive ทุกขนาด

## Lifecycle และการยุติงาน

แต่ละ engine สร้าง **10 page-created guest Workers** ตลอด suite แบบต่อเนื่อง
และแต่ละตัวถูกเรียก native `terminate()` หนึ่งครั้ง รวมถึงกรณีปิด, โหลดล้มเหลว
และหมดเวลา จำนวนนี้ไม่รวม nested timer Workers ของ upstream และไม่ใช่จำนวน
OS processes หรือ threads

| Engine | เวลาที่สังเกตจาก host monotonic clock เมื่อครบ deadline | Parent page clock |
| --- | ---: | ---: |
| Chromium | 15,040.70172 ms | 15,040.800000000745 ms |
| Firefox | 15,091.756961 ms | 15,092 ms |
| WebKit | 15,058.103344999996 ms | 15,061 ms |

Timer ที่ร้องขอยังคง **15,000 ms**. Test server กัก response ของ Worker script
จริงไว้จน parent timer ทำให้สถานะเป็น FAILED และยุติ Worker หนึ่งครั้ง ไม่มี
boot/output ที่สร้างขึ้นแทนผลจริง จากนั้นผู้ใช้สั่งสร้าง guest ใหม่ได้และ CPU
ตัวใหม่รับ `Z` จริง Timer นี้ไม่ใช่ hard CPU quota; OS suspension อาจทำให้ช้าลง

ชุดทดสอบยังตรวจการปิดจาก subscriber ระหว่าง LOADING ก่อนสร้าง Worker,
การปิดขณะคำสั่งกำลังจะถูกส่งโดยไม่มี postMessage หลุดตามมา และการปิดระหว่าง
native snapshot ค้างอยู่ Test fixture เก็บ **MessageEvent จริงที่ isTrusted**
และ ArrayBuffer snapshot จริง แล้วส่งต่อให้ listener เดิมหลังปิดเพื่อพิสูจน์ว่า
ไม่เกิด state ย้อนกลับ/Worker ใหม่ Fixture นี้เป็นการหน่วง delivery อย่างชัดเจน
ไม่ใช่ข้ออ้างว่าเกิด OS scheduling หรือ crash จริง

ROM ที่ HTTP ส่งมาถูกเปลี่ยนหนึ่งไบต์แต่ขนาดเท่าเดิมถูกปฏิเสธด้วย SHA ก่อนบูต
ผู้ใช้ปิดระหว่างโหลดจริงได้ ผลตอบกลับที่มาถึงทีหลังไม่กู้คืน guest ที่ปิดแล้ว
ผลรอบสุดท้ายของทุก engine มี page errors, console warnings/errors,
off-origin requests และ non-GET requests เป็น **0**

## ประวัติที่ไม่ลบหรือเปลี่ยนให้ผ่าน

1. **Node restore failure เดิม**: บูตและรับ `IIQ` ได้, RAM เป็น `2`, save_state
   3,202,592 bytes แต่ restore ล้มเหลวที่ upstream PCI `original_bar`.
   เก็บ source/report เดิมใน `research/first-node-probe/`. การอ่าน private PCI
   object ใน diagnostic เป็น read-only; ไม่ได้ใช้แก้ผลของ emulator
2. **แก้ด้วย documented configuration**: เพิ่ม `hda` เป็น ArrayBuffer ศูนย์
   ขนาด 1 MiB ที่สร้างเอง ทำให้ primary IDE BARs ถูกสร้างตาม upstream API.
   `research/hda-node-probe/` พิสูจน์ restore ใน instance เดิมและ instance ใหม่
   จริง โดยไม่แก้ vendor/private state. Fresh-second restore นี้เป็นหลักฐาน Node
   แยกจาก UI เบราว์เซอร์ซึ่งคืนได้เฉพาะ snapshot ของ guest เดิม
3. **Browser attempt 1 — FAILED 147 assertions observed**: Chromium/Firefox
   ผ่าน 62 ข้อต่อ engine; WebKit หยุดหลัง 2 ข้อเพราะ nested Blob Worker โหลด
   ไม่ได้. Parent deadline ยุติ Worker จริง เก็บใน `evidence/first-browser-failed/`
4. **Native diagnostic แรก**: Firefox echo สำเร็จทั้งสี่เงื่อนไข; WebKit ล้มเหลว
   เฉพาะเปิด Playwright route interception และ revoke Blob URL ทันที ส่วน
   ไม่เปิด interception หรือ control ที่ revoke หลังรับข้อความจริงทำงานได้
   Control นี้เป็น original tiny Worker fixture ไม่ใช่ vendor workaround
5. **Browser attempt 2 — FAILED 147 assertions observed**: จำกัด route pattern
   เป็น HTTP(S) ยังไม่พอ; WebKit ล้มเหลวแบบเดิม เก็บใน
   `evidence/second-browser-failed/`
6. **อ่าน installed Playwright source + diagnostic ครั้งที่สอง**: implementation
   ของ WebKit เปิด native interception `.*` เมื่อมี route ใด ๆ ก่อนกรองด้วย
   JavaScript pattern. Native HTTP-only fixture ล้มเหลว แต่ no-routing fixture
   เดียวกัน echo nonce จริงสำเร็จ. Source hash/excerpts, raw และ Apache license/
   NOTICE อยู่ใน `evidence/nested-worker-diagnostic/`
7. **รอบสุดท้าย — PASS 207**: ปิดเฉพาะการ interception ของเครื่องมือทดสอบใน
   WebKit แล้วทดสอบทั้งสาม engine ใหม่ครั้งเดียว ใช้โค้ดแอป/vendor/CSP เดิมทุก
   byte, ไม่ patch browser/dependency/API, ไม่เพิ่ม timeout, ไม่ลบ behavior
   assertions และยังตรวจ console/off-origin/non-GET ทุก engine เช่นเดิม

ไฟล์ source freeze ก่อนเติมผลใน README ถูกเก็บตามจริง; README ฉบับนั้นอยู่ใน
`evidence/pre-results-README.md`. Proof index แยก current executable hashes ออกจาก
เอกสารย้อนหลังและผูก raw ทุกชุด ไม่อ้างว่า source ของรอบที่ล้มเหลวเท่ากับ harness
รอบสุดท้าย

## English qualification boundary

This is an isolated source prototype running one original licensed Wut x86 counter
guest with unchanged pinned upstream v86 binaries. The final local gate is **44
host assertions plus 207 browser assertions**, reported separately. Three actual
desktop engines executed two independent guest CPUs and restored the real
same-guest native snapshot. Browser JS integrity is source/server/qualification
pinning; ROM and WASM bytes additionally undergo actual runtime SHA verification
before CPU instantiation. No arbitrary program, disk, URL or snapshot upload is
accepted.

The first two browser attempts remain failed evidence. Their WebKit Blob failure
was traced to Playwright protocol interception using actual native Worker
fixtures and read-only installed primary source. The final harness leaves native
WebKit networking alone; the unchanged strict same-origin product CSP and all
observational request/error assertions remain active. No dependency, browser API,
upstream binary, security flag or product CSP was changed to obtain a pass.

Not tested or not provided: physical Safari/iPhone/iPad, browser `pagehide` cleanup
under native navigation, OS kill/crash recovery, background/long-duration guest
operation, browser-process snapshot persistence, durable snapshot export/import,
PWA/offline, general OS/Android/APK/Roblox compatibility, real games, graphics,
audio, true process/renderer RAM, total nested Worker counts or CPU/FPS benchmarks.
The primary WASM backend executed in the browser runs; fallback WASM was checked
and compiled by the host gate, but fallback CPU execution was not forced or
qualified. No production deployment or release is part of these local results.
