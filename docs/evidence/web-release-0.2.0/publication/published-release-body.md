## Wut Web Edition v0.2.0 — Local Runtime Preview

**เปิดใช้งาน: https://wut-browser-web.pages.dev/** · [คู่มือภาษาไทย](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/main/web/docs/USER_GUIDE_TH.md)

รุ่น Preview สำหรับ Launcher, PWA, ไฟล์ภายในเครื่อง และเกมตัวอย่าง Orbit Catch ที่ Wut มีสิทธิ์จัดการ การประมวลผลอยู่บนอุปกรณ์ผู้ใช้ Cloudflare ให้บริการไฟล์ static เท่านั้น ไม่มี Cloud Gaming, reverse proxy เกม หรือ backend เก็บบัญชีเกม

### ความสามารถที่เผยแพร่

- Launcher ภาษาไทย/อังกฤษ รายการโปรด ประวัติที่ Wut รับรู้ และเปิดเว็บไซต์เกมจริงผ่านเบราว์เซอร์
- PWA app shell แบบ offline, คำแนะนำ Add to Home Screen, safe area และการตรวจ capability ตาม API ที่มีจริง
- Local game library และพื้นที่ไฟล์ของ Wut พร้อมตรวจความสมบูรณ์ สำรอง/นำเข้าข้อมูล และลบเฉพาะข้อมูลที่เลือก
- Orbit Catch ตัวอย่างเกมภายในเครื่อง รัน WebAssembly ใน Worker แยก instance, split view, ตัวเลือกเต็มจอ และ save/restore ตามขอบเขตที่ทดสอบ
- Adaptive policy ปรับภาระ UI และ runtime ที่ Wut ควบคุมได้ ผู้ใช้เลือกอัปเดตเอง ไม่มีการบังคับ reload เกมเพื่อเปลี่ยนรุ่น

### Release gate และหลักฐาน

- Source/tag target: **77bdf15b382770bb06b3157335887b9f81a60c4c**
- Product shell: **b8d8d5df3e8be268ac7de208**
- [Exact-main CI 49019346726](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49019346726): **5/5 jobs success**; ตรวจ raw reports 31 รายงานจาก artifact ทั้งห้าแล้ว
- ตรวจ SHA-256/ขนาด ZIP ของ CI ทุกชุดกับ metadata ของ GitHub; ไฟล์ build 38 ไฟล์ตรงกับ candidate ที่ทดสอบ
- Production ปัจจุบันตรวจ HTTPS assets 37 ไฟล์และ security headers 7 ข้อตรงกับ build; [immutable deployment](https://9f8ccbe4.wut-browser-web.pages.dev/) จาก source เดียวกัน
- การตรวจใช้งานบน Production 259 assertions ก่อนหน้านี้ใช้ product bytes เดียวกัน โดยเก็บ source, เวลา และ deployment เดิมไว้ในหลักฐาน ไม่อ้างว่าเป็นการรันทดสอบใหม่
- เก็บ original CI failures, การวิเคราะห์และการแก้ harness, raw results และข้อจำกัดไว้ใน evidence ZIP ไม่ลบหลักฐานรอบที่ล้มเหลว

### ดาวน์โหลดและตรวจไฟล์

Static ZIP มี 38 ไฟล์สำหรับโฮสต์แบบ static; evidence ZIP มี 116 entries รวม raw CI reports และหลักฐานการตรวจ Production ใช้ SHA256SUMS ตรวจไฟล์แนบ และอ่าน ROOT_REVIEW.json สำหรับผลตรวจสุดท้ายก่อนเผยแพร่

`wut-web-0.2.0-static.zip` SHA-256:
`79457148b6c543ffdc182a4519be392e774f48d6d8a39aba41cad060f323bb75`

`wut-web-0.2.0-evidence.zip` SHA-256:
`3971f73880abd3c2ee60225b6f17c8834ea41ee74d84b11790cc0d7243863b37`

เอกสารใน assets เป็น checkpoint ที่มีเวลาอ้างอิง ข้อความ draft/pending ในหลักฐานเก่าคงไว้เพื่อรักษาลำดับเหตุการณ์ โดย ROOT_REVIEW.json อนุมัติ exact frozen assets ชุดนี้หลัง gate ผ่าน

### ข้อจำกัด / tested scope

**Preview — ยังไม่ใช่ Stable.** Browser automation ใช้ Chromium, Firefox และ Playwright WebKit บน Linux; WebKit automation ไม่ใช่ผลทดสอบ Safari หรือ iPhone/iPad จริง การติดตั้ง PWA บน iOS/iPadOS และ macOS Safari จริงยังเป็น **Not Tested** มีหน้าตรวจบนอุปกรณ์ให้เจ้าของทดสอบได้โดยไม่ส่งบัญชีเกม

Wut virtual profiles/ไฟล์ที่แยกตาม instance ไม่ได้แยก Cookies ของเว็บไซต์เกมภายนอก ระบบปฏิบัติการอาจพักหรือปิดหน้าเว็บได้ การคืน save ไม่ใช่การคืน JavaScript heap, socket หรือเกมที่กำลังรันเดิม ตัวเลข memory/FPS ใช้เฉพาะสิ่งที่ API วัดได้และระบุขอบเขต

ยังไม่มีผลยืนยัน authenticated Wolvesville gameplay/Google login ครบวงจร และไม่รองรับการรัน APK, EXE หรือ Roblox ทั่วไป การทดลอง WASI package และ RuntimeCoordinator อยู่บน branch แยก ไม่รวมใน release นี้

Web releases ใช้ prefix `web-v` แยกจาก Android; [Android v0.1.3](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.3) และ signing identity เดิมไม่เปลี่ยน

