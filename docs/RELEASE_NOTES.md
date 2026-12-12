# Wut Browser v0.1.3 — Independent Sessions preview

รุ่นทดลอง Android ที่สร้างโปรไฟล์อิสระให้แท็บใหม่เป็นค่าเริ่มต้น เมื่อ Android System WebView รองรับ Multi-Profile ข้อมูลเกมยังประมวลผลบนอุปกรณ์และเชื่อมต่อเว็บไซต์เกมโดยตรง ไม่มีเซิร์ฟเวอร์ของ Wut สำหรับเก็บบัญชีหรือแยก Session

**Android 8.0 / API 26 ขึ้นไป · `dev.wut.browser` · versionName 0.1.3 · versionCode 4**

## พฤติกรรมใหม่

- แท็บปกติที่สร้างใหม่ได้รับ Profile ID ใหม่และบันทึกความสัมพันธ์กับ Tab ID ก่อนสร้าง WebView หรือโหลดเว็บไซต์ การสลับแท็บและแบ่งหน้าจอรักษา Profile เดิม
- การทำสำเนาแท็บสร้างโปรไฟล์ใหม่และเปิด URL เดิม ไม่คัดลอกบัญชีหรือ Cookies ส่วนการเลือกใช้โปรไฟล์เดิมโดยตรงเป็นการแบ่งปัน Session โดยตั้งใจ
- หน้าต่างย่อยที่เว็บไซต์เปิดจากการกดของผู้ใช้ใช้โปรไฟล์เดียวกับแท็บต้นทาง เพื่อคง flow ของเว็บไซต์ มีคำอธิบายแสดงว่าใช้ Session ร่วมกัน ไม่อ้างว่าหน้าต่างย่อยแยกบัญชี
- ตั้งชื่อแท็บและโปรไฟล์ได้ ปิดแท็บแล้วเก็บโปรไฟล์และตำแหน่งเว็บไซต์ไว้ เปิดโปรไฟล์คืนได้ด้วย Profile ID เดิม การปิดแท็บไม่ใช่การลบข้อมูลบัญชี
- ล้างข้อมูลเฉพาะโปรไฟล์เมื่อ provider รองรับ scoped browsing-data deletion ปิด WebView ที่ใช้โปรไฟล์นั้นก่อนล้าง และยืนยันความสำเร็จหลังบันทึกผลการล้างอย่างถาวร แท็บที่ใช้โปรไฟล์เดียวกันได้รับผลร่วมกัน
- ลบโปรไฟล์ด้วย intent ที่ระบุ Profile ID/ชื่อ/แท็บที่เกี่ยวข้องอย่างชัดเจน หาก WebView ยังถือโปรไฟล์ไว้จะแสดงว่ารอเริ่มแอปใหม่ ไม่รายงานว่าลบเสร็จแล้ว และไม่กวาดลบ native profiles ที่ไม่พบใน registry
- การบันทึกล้มเหลว ข้อมูล metadata เสียหาย หรือการเปิดแอปหลาย instance ที่แข่งขันกันจะแสดงสถานะและหยุดการสร้าง Session ที่ไม่แน่นอน แทนการเปลี่ยนไปใช้ Default โดยเงียบ ๆ
- แก้คำอธิบาย validation ของ Proxy ภาษาอังกฤษ และรักษา Network Mode, TLS validation, app-wide proxy/no silent fallback และการป้องกันแท็บเกมจากรุ่นก่อน

## ใช้งาน

กดเพิ่มแท็บเพื่อสร้างโปรไฟล์ใหม่ หรือเปิด **เมนู → โปรไฟล์เบราว์เซอร์** เพื่อดู ตั้งชื่อ เปิดคืน ล้าง หรือลบโปรไฟล์ อ่านชื่อโปรไฟล์และจำนวนแท็บในหน้าต่างยืนยันก่อนทำรายการ การล้าง/ลบออกจากบัญชีในโปรไฟล์นั้นและไม่สามารถเรียกข้อมูลที่ลบกลับได้

หาก WebView ไม่รองรับ Multi-Profile แอปจะแสดงข้อจำกัดและให้ใช้ Default ร่วมกันอย่างชัดเจน โปรไฟล์อิสระเดิมจะไม่ถูกสับเปลี่ยนเป็น Default การรองรับขึ้นกับ provider และเวอร์ชัน WebView ที่ติดตั้งจริง ไม่ใช่ Android API level เพียงอย่างเดียว

## หลักฐานก่อนเผยแพร่

Release workflow ต้องตรวจ full-suite ของ source commit เดียวกับที่เผยแพร่, Network scenarios เดิม, UI ไทย/อังกฤษ, 2/4/8 independent/shared populations, Cookies/localStorage/IndexedDB/CacheStorage/Service Worker, synthetic login/logout, popup sharing, scoped clear และ profile lifecycle

การคงข้อมูลแยกตรวจ code 4 seed → ตรวจในโปรเซสใหม่ → code 5 ติดตั้งทับสำหรับ 8 โปรไฟล์ รวมโปรไฟล์ที่ปิดเก็บไว้ จากนั้นทดสอบ source migration จาก v0.1.2/code 3 → v0.1.3/code 4 และ ordinary upgrade เดิม ส่วน production gate ใช้ APK ลงลายเซ็นจริงจาก Release v0.1.2 ติดตั้งทับด้วย v0.1.3 โดยตรวจ Default-profile fixture ผ่าน UI

API35 regression รันแยกจาก provider หลักที่รองรับ scoped clear ความสามารถที่ไม่รองรับต้องรายงาน skipped/unsupported ตามจริง ห้ามนำมานับเป็น native clear ที่ผ่าน ตัวเลข Run URL, checksum และผล gate จริงจะถูกเติมโดย workflow หลังผ่านเท่านั้น

ข้อมูลที่ใช้เป็นของเว็บทดสอบที่ควบคุมเอง ไม่มีบัญชีผู้ใช้จริงหรือ stress traffic ไปยัง Wolvesville การทดสอบ login จำลองใช้เซิร์ฟเวอร์ HTTPS ในเครื่องระหว่างทดสอบ ส่วนการคง Cookies ข้าม process/APK ตรวจด้วย marker แยก ไม่กล่าวอ้างว่าเซิร์ฟเวอร์จำลองเดิมมีชีวิตข้ามการอัปเดต

## ประสิทธิภาพและการกู้คืน

Adaptive Performance คงความสำคัญของแท็บเกมไว้ก่อนแท็บทั่วไป ไม่มีการ Reload, Suspend, ทำลาย WebView, ล้าง Storage หรือหยุด WebSocket ของเกมโดยนโยบายของแอป การเปิดโปรไฟล์อิสระเพิ่มต้นทุนทรัพยากรได้ จำนวนแท็บ resident และ split panes ขึ้นกับข้อจำกัดอุปกรณ์และนโยบายที่แสดงจริง

หลักฐาน RAM แยก main/instrumentation process, renderer ที่ยืนยัน PID/การผูกกับแอปได้ และข้อมูลเครื่องทั้งหมด ค่า unavailable ไม่ถูกแปลงเป็นศูนย์หรือผลรวม และผล fixture ไม่ใช่คำกล่าวอ้างว่าลด RAM/FPS/ping ของเกมจริง

Cookies และ persistent stores ยังอยู่ภายใต้ quota, eviction, พื้นที่ว่าง และ lifecycle ของ WebView/OS ผลผ่านเป็นข้อมูลที่มีช่วงให้ระบบบันทึกแล้ว ไม่รับประกันการเขียนล่าสุดเมื่อถูกฆ่าโปรเซสทันที ไม่รับประกัน JavaScript heap, document identity, SessionStorage หรือ WebSocket เดิมหลัง process restart

## ติดตั้งและข้อจำกัด

ดาวน์โหลด `wut-browser-0.1.3.apk`, `SHA256SUMS` และ `apk-signature.txt` จาก Release นี้ อัปเดตทับแอปเดิมที่ใช้ package/signing identity เดียวกันได้โดยไม่ต้องถอนการติดตั้ง ควรอัปเดตหลังจบเกมเพราะ Android อาจหยุดแอปเพื่อเปลี่ยน APK

Public certificate SHA-256:

```text
ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71
```

- **Experimental preview**: ยังไม่ประกาศ Stable หรือการเล่น Wolvesville ครบวงจร
- ผลเปิด Wolvesville เดิมถึง Loading sounds/หน้าข้อตกลงไม่ใช่ผลผ่าน Login, เสียง, เล่นแมตช์, กลับเข้าห้อง หรือความต่อเนื่องระยะยาว ยังไม่มีผลครบถ้วนบนอุปกรณ์จริง
- Manual Proxy ใช้ทั้งแอปและทุก Profile ไม่ใช่รายแท็บ ไม่มี silent direct fallback, trust-all หรือข้าม TLS
- Multi-Profile และ scoped clear อาจรองรับไม่เท่ากัน แอปแสดงความสามารถจริงและไม่ใช้ global CookieManager ล้างแท็บเดียว
- ระบบปฏิบัติการยังสามารถหยุด process/renderer ได้ การป้องกันเกมของแอปไม่ใช่การรับประกันว่า Android จะไม่หยุดเกม

[คู่มือ Independent Sessions](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/v0.1.3/docs/INDEPENDENT_SESSIONS.md) · [Network Mode](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/v0.1.3/docs/NETWORK_MODE.md) · [สถานะงาน](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/v0.1.3/PROJECT_STATUS.md)
