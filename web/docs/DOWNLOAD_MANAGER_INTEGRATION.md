# Owned Download Manager — isolated integration candidate

วันที่ 13 ธันวาคม 2026 (Asia/Bangkok). Branch `feature/web-local-download-lab`
เริ่มจาก local `c00fc82d81f0ceae2e9c7480c382842140658c12` ซึ่งมี Git tree ตรงกับ
main `f99739f58ff2beb8272486852b834b27b738c433`.

**Candidate นี้ยังไม่เผยแพร่ และยังไม่ผ่าน browser/Preview qualification.**
Version ใน package ยังคงเดิมตาม base; ไม่มีการแก้ main, Android, Cloudflare,
workflow หรือ Release ของ Web v0.2.1/build f1 ที่รอเกณฑ์ทดสอบต่อเนื่องอยู่

## การใช้งานที่เพิ่ม

จาก Local Runtime Lab เลือก **จัดการไฟล์ Hello / Manage Hello files** เพื่อเปิด
iframe ที่สร้างเมื่อผู้ใช้เลือกเท่านั้น การสลับระหว่างรายการ/โปรไฟล์กับตัวจัดการไฟล์
เก็บ Document เดิมไว้ รวมทั้งหน้า Orbit ที่เปิดก่อนหน้า ไม่มี Worker ของ Hello
เริ่มทำงานจากการเปิดหน้า อ่านรายการ หรือคืนค่ารายการหลังเปิดเบราว์เซอร์ใหม่

ขั้นตอนแยกกันคือ สร้างรายการที่หยุดรอ → อ่านไฟล์ → ตรวจสอบ SHA/โครงสร้าง →
ติดตั้ง → ทดสอบรันคำสั่ง Hello ใน Worker จริง การแสดงว่าอ่านครบยังไม่ได้หมายถึง
ตรวจสอบ ติดตั้ง หรือรันผ่าน ข้อมูลอยู่ใน IndexedDB ของ origin เดิม

ใช้ได้เฉพาะแพ็กเกจ Hello 1.0.0 และ 2.0.0 ที่ตรึงขนาดและ SHA ไว้เดิม ไม่รับ URL
หรือโปรแกรมอื่น ไม่รัน APK/Roblox และไม่สร้าง Cookie Store ของเว็บภายนอก
การลบรายการดาวน์โหลดลบเฉพาะรายการและ bytes ของรายการนั้น ไม่ลบแพ็กเกจที่ติดตั้ง
หรือโน้ต/โปรไฟล์ของ Library

ปุ่มปิดตัวจัดการรอให้ manager เดิมปิดงานและทรัพยากรครบก่อนเปิดปุ่ม **เปิดตัวจัดการใหม่ /
Reopen manager** เมื่อผู้ใช้กด จะสร้าง manager ใหม่ใน Document เดิมและอ่านรายการ
ที่เก็บไว้ ไม่โหลดหน้า Download, Library หรือ Orbit ใหม่ และไม่เริ่มงานที่ค้างเอง
การคืนผ่าน BFCache แสดงปุ่มตามสถานะปิดจริง ไม่มีการเปิด manager ใหม่อัตโนมัติ การพักเว็บของ OS,
BFCache, การปิด process แบบฉับพลัน และการล้าง storage ของ iOS ยังไม่รับประกัน

## ข้อจำกัดที่พบจาก Cloudflare จริง

ตรวจ own static assets ห้าคำขอระหว่าง **05:02:43–05:02:52 น. วันที่ 13 ธันวาคม**
ด้วย HTTPS/TLS validation ปกติ ไม่มีเกมภายนอกหรือการโหลดซ้ำจำนวนมาก:

| คำขอ | ผลที่สังเกต |
|---|---|
| Full GET Hello v1/v2 | `200`, Brotli (`br`), weak ETag, ไม่มี Content-Length; bytes หลัง decode 647/651 ตรง catalog SHA |
| Node GET ที่ขอ `Accept-Encoding: identity` | `200`, strong ETag, Content-Length 647 |
| Range `bytes=128-` และ If-Range ตรง strong ETag ที่อ่านจริง | ยังเป็น `200` เต็ม 647 bytes ไม่มี Content-Range |
| Range และ If-Range ไม่ตรง | `200` เต็ม 647 bytes |

นี่เป็นผลจาก Node HTTP ไม่ใช่การทดสอบ Fetch/Service Worker ใน Safari จริง
เบราว์เซอร์เป็นผู้กำหนด Accept-Encoding; แอปจะไม่ปลอมว่าเลือก identity ได้
**ยังไม่มีหลักฐานว่า Pages URL ปัจจุบันรองรับ Resume.**

อ่านไฟล์เต็ม `200` ที่ Fetch decode จาก `br`, `gzip` หรือ `deflate` ได้ แต่จำกัด
decoded bytes ด้วย catalog เดิม ไม่เชื่อ Content-Length ของ representation ที่บีบอัด
เป็นขนาด decoded และไม่เก็บ ETag ของ response ที่บีบอัดเพื่อทำ partial resume
เมื่ออ่านครบยังต้องกดตรวจสอบ SHA ก่อนติดตั้งเช่นเดิม

partial resume ต้องเป็น identity `206` ที่มี strong ETag เดิมและ Content-Range
ตรง offset/end/total ทุกค่า หากเซิร์ฟเวอร์หรือแคชคืน `200` เต็ม จะไม่ต่อ bytes
และต้องยืนยันเริ่มใหม่เอง ไม่มี automatic restart/fallback และไม่สร้าง `206` ปลอม
จากไฟล์ที่แคชไว้

## ขอบเขตแคชและ Offline

รายการไฟล์สำหรับ build เพิ่มจาก 16 เป็น **23 ไฟล์** โดยเพิ่มเฉพาะ production
closure ของ Download Manager เจ็ดไฟล์ ไม่รวม Node server, test, รายงาน หรือ
prototype อื่น ทุกไฟล์เข้า integrity manifest ตาม build เดิม

Service Worker ยังคง cache-first และ manual update ไม่เปลี่ยนเส้นทางเกมหรือใช้
proxy รายการไฟล์/แพ็กเกจของ Wut อาจถูกเตรียมในแคชระหว่างติดตั้ง app shell
ก่อนผู้ใช้เปิดตัวจัดการ นี่ต่างจากการเริ่ม download job หรือ Worker อัตโนมัติ
ความคืบหน้าจึงแสดง **bytes ที่อ่านและบันทึก** รวมกรณีอ่านจากแคช ไม่ใช่ความเร็ว
หรือปริมาณ network traffic ของผู้ใช้

การทดสอบ offline ต้องใช้ app shell ที่เตรียมครบจริงและหยุด server/socket แล้ว
เปิด process เบราว์เซอร์ใหม่ ไม่อ้างว่าเกมออนไลน์เล่น offline ได้

## ที่มาของโค้ดและความแตกต่าง

นำ production files เจ็ดไฟล์จาก local `f7bb9f76a453031425180d58006cb733578d2dd5`
ซึ่งเทียบกับ remote `74ff831bc14f37a0ff9e7599554ce5a4593df05a` ของ branch
`feature/web-download-manager-prototype` มาใช้ ค่า hash ต้นทางเก็บในหลักฐาน

- `manager.mjs`, `store.mjs`, CSS และไอคอนคงเดิม
- `model.mjs` เพิ่มเฉพาะ full encoded `200` contract; partial `206` ยังเข้มงวดเดิม
- UI HTML/main เพิ่มคำอธิบายแคช/hosting, explicit Reopen หลัง close สำเร็จ และรับ rejection ของ pagehide cleanup
- shared Package Store, catalog, validation, WASI adapter/Worker และ Library เดิมไม่เปลี่ยน
- root UI เพิ่ม lazy retained iframe และ handoff ภาษาโดยตรวจ exact owned URL
- root SW เพิ่ม canonical Download route/ไอคอนใน exact-manifest fallback เท่านั้น

Host test ต้นฉบับยังอยู่ครบและผ่าน **33 assertions** บน model ใหม่ รวมการปฏิเสธ
encoded partial response เดิม อีก **16 assertions** ตรวจ full decoded contract
โดยระบุว่า response-shape fixtures ไม่ใช่หลักฐาน browser HTTP

## ผลที่ตรวจจริงและเกณฑ์ที่ยังค้าง

Build ผ่าน: shell `15b86338429cde467b7b5721`, local closure
`97a4bf8b50e7504007a1c431`, distribution 61 ไฟล์ ไม่มีการเปลี่ยน version หรือ
ไฟล์ทั้ง 61 ไฟล์ชุดนี้ระหว่างการแก้ตัวทดสอบสองรอบท้าย

| เกณฑ์ | ผลจริง |
|---|---|
| Host contracts เดิม | PASS 33; test ต้นฉบับคงเดิม |
| Full decoded response contracts | PASS 16; response-shape fixtures ไม่ใช่ native HTTP proof |
| Full browser รอบแรก | FAILED 271 รวม assertions ที่สำเร็จก่อนหยุด; Chromium/Firefox หยุดที่ native iframe advisory console gate, WebKit ผ่าน 82 รวม manual update |
| Full browser หลัง Reopen/Retry patch | FAILED 178; ทั้งสามหยุดที่ตัวทดสอบอ่าน `innerText` ของ receipt ใน `<details>` ที่พับอยู่ |
| Full browser หลังแก้ DOM observation | FAILED 384; transport, explicit Reopen, retained Documents, cold offline และ manual update ผ่านในแต่ละ lane แต่ fixture HTTP503 นับ precache `200` ก่อน arm รวมกับการนำทางผิดขอบเขต |
| Targeted actual HTTP503/Retry หลังแก้ขอบเขตตัวนับ | PASS 107 = 29 behavioral assertions × 3 engines + 20 source/immutable checks; **เป็น targeted suite เท่านั้น** |
| Full suite บน source ที่เผยแพร่ผ่าน CI / Preview | ยังต้องผ่านก่อนรวม/เผยแพร่ candidate นี้ |

ไฟล์ดิบ FAILED 271/178/384 และ source ทุกชุดยังเก็บเดิม ไม่มีการเปลี่ยนป้ายผล
เพื่อให้ดูผ่าน หลักฐาน `textContent`, `innerText` และ `detailsOpen` ในรอบ 384
พบ receipt JSON จริงประมาณ 9–10 KB, visible text ว่าง และ details ปิด ตามเหตุ
ที่แก้ตัวทดสอบให้อ่านข้อมูล DOM โดยไม่เปิด/เปลี่ยน UI ของผลิตภัณฑ์

รอบ 384 ยืนยัน scoped observations ต่อไปนี้บน Chromium, Firefox และ WPE WebKit:
อ่าน full `br`/`gzip`/`deflate` ผ่าน native HTTP/Fetch; ปฏิเสธ decoded overflow,
truncation และ hash ผิดโดยคงแพ็กเกจที่ติดตั้ง; actual prefix + valid `206` ของ
loopback fixture; แคชที่ตอบเต็ม `200` ไม่ถูกต่อกับ prefix; explicit close/reopen
คง native parent/Download/Library/Orbit Documents และเริ่ม Worker ใหม่เฉพาะเมื่อ
กด Run; language/viewport/scoped delete; เปิด process ใหม่ขณะ server/socket หยุด;
manual update จาก f1 จริงทั้ง 54 ไฟล์ โดยคง old Lab/Orbit Document และ Worker
ข้อสังเกตที่ผ่านเหล่านี้ไม่เปลี่ยนสถานะ FAILED ของทั้ง run

Targeted Retry รอบท้ายใช้ disposable profile แยก: ก่อน fault มี precache `200`
ที่บันทึกและตรวจจริง จากนั้นลบเฉพาะ cached Download HTML ที่มี SHA ตรง แล้ว arm
HTTP503 หนึ่งครั้ง การนำทางหลัง arm เป็น `[503, 200]` โดย `200` เกิดหลังผู้ใช้กด
Retry เท่านั้น บันทึก HTTP ทั้งชุดยังเป็น `[200 preparation, 503, 200]` ไม่ลบ
คำขอเก่าออกเพื่อให้ผ่าน หน้า parent/Library/Orbit, game Worker, note และ draft
ยังอยู่ครบ; ไม่มี Hello Worker เริ่มเอง และไม่มี uncaught page error/off-origin request

Diagnostic console probe แยกบน source รอบแรกบันทึก exact text/location/actual
iframe attributes โดยไม่มี Worker รอบตรวจรับเก็บ raw warning/error ทุกข้อความ
และจำแนกเฉพาะ native advisory ที่มี actual same-origin frame, exact sandbox/allow,
response framing headers, phase และจำนวนต่อการสร้าง frame ตรงหลักฐานเท่านั้น
Chromium/Firefox มี synthetic validator rejection controls 8 กรณีต่อ engine
โดย clone จาก actual native advisory แล้วเปลี่ยน original+metadata คู่กัน:
ข้อความที่ไม่รู้จัก, error type, จำนวนเกินขอบเขต, foreign page/source, sandbox ผิด,
headers หาย และ phase หาย ล้วน reject; นี่ไม่ใช่การสร้าง browser failure เพิ่ม
WebKit normal path ไม่มี advisory จึงระบุ controls ส่วนนี้ว่า not observed

ไม่มีการลด CSP, sandbox หรือ security headers คำเตือน same-origin trusted iframe
ถูกอธิบายตามจริง: iframe นี้ไม่ใช่ขอบเขตความปลอดภัยสำหรับรันโค้ดศัตรู
HTTP503 error ที่ตั้งใจสร้างใน disposable profile มี exact URL/status/phase
แยกไว้; error หรือคำเตือนอื่นยังทำให้ gate ล้มเหลว

ผล native `206` รับรองเฉพาะ owned loopback fixture ไม่ใช่ Cloudflare ปัจจุบัน
Physical iPhone/iPad/Safari, installed iOS PWA, BFCache positive restoration,
game authentication, throughput, RAM และ continuous game execution ไม่อยู่ใน
ขอบเขต qualification นี้ ไม่มีหลักฐานที่ทำให้ประกาศ full integration/Release ผ่านแล้ว

รายละเอียดที่ผูก source และผลดิบอยู่ใน
[evidence/download-integration/source-bound-proof.json](evidence/download-integration/source-bound-proof.json)
และตรวจ hash ซ้ำได้ด้วย `python web/docs/evidence/download-integration/verify.py`

## English handoff

This isolated candidate adds the two pinned owned Hello packages' Download UI to
Local Runtime Lab. It permits bounded decoded full responses but never appends a
full cached/network `200` to partial bytes or silently restarts them. The actual
public hosting probe did not establish Range support. Progress counts read/stored
bytes, including cache reads, rather than network throughput.

The current 61-file product passed the observed transport/Reopen/offline/manual
update portions of the preserved **FAILED384** local run. The separately approved
initial-load Retry continuation passed **107** assertions across three desktop
engines. These are explicitly scoped observations, **not a full local-suite pass**.
The published-source four-job CI and later Preview gate remain required. No main,
Production, version, existing workflow, Android source or external game was changed.

## Primary references

- [RFC 9110 §13.1.5 — If-Range](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.5)
- [RFC 9110 §14 — Range Requests](https://www.rfc-editor.org/rfc/rfc9110.html#section-14)
- [WHATWG Fetch — HTTP network fetch](https://fetch.spec.whatwg.org/#http-network-fetch)
- [Cloudflare Pages — Serving Pages](https://developers.cloudflare.com/pages/configuration/serving-pages/)

Technical references were read on 13 December 2026 (Asia/Bangkok). Actual headers
in the owned HTTP receipt, rather than a generic hosting assumption, determine
the candidate's disclosed resume limitation.
