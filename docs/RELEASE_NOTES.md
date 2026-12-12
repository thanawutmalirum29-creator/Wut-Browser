# Wut Browser v0.1.2 — Network Mode preview

รุ่นทดลอง Android ที่เพิ่มการเลือกเส้นทางเครือข่ายและตรวจสาเหตุการเชื่อมต่อ โดยคงการประมวลผลบนอุปกรณ์ ไม่มี Cloud Gaming, Wut Proxy, Remote Browser หรือเซิร์ฟเวอร์เก็บบัญชีเกม

**Android 8.0 / API 26 ขึ้นไป · `dev.wut.browser` · versionName 0.1.2 · versionCode 3**

## สิ่งที่ใช้งานได้ในรุ่นนี้

- **ตามการตั้งค่า Android เป็นค่าเริ่มต้น** เชื่อมต่อโดยตรงเมื่อไม่มี system proxy และใช้ VPN/Proxy ที่ Android กำหนดให้แอปอยู่แล้ว ไม่เลือกเส้นทางเพื่อข้าม VPN
- **Manual HTTP Proxy เมื่อ WebView รองรับ `PROXY_OVERRIDE`** ใช้กับทุก WebView และทุก Profile ในแอป; HTTPS/WSS ใช้ CONNECT ไม่ใช่ Proxy แยกแท็บ ไม่มี direct fallback หาก Proxy ที่เลือกใช้งานไม่ได้
- **DNS / TCP / CONNECT / TLS Diagnostics ตามที่ผู้ใช้กดตรวจ** จำกัดเวลา ขนาดข้อมูล และจำนวนงาน ไม่ใช่ ping เกม ไม่ส่ง cookies/password/session ของเกม และไม่เรียกตรวจเกมซ้ำเป็นวงรอบ
- **แยกข้อผิดพลาดหน้าหลักและทรัพยากรย่อย** ไม่ทำลายหรือรีโหลดหน้าเกมเพียงเพราะภาพ/เสียง/iframe บางรายการล้มเหลว กรณี TLS API ไม่ระบุ frame จะแสดงว่าเป็นการประเมิน ไม่รายงานเป็นข้อเท็จจริงเกิน API
- **ปฏิเสธใบรับรอง TLS ที่ไม่ผ่าน** ไม่มีปุ่มข้าม ไม่มี trust-all และไม่ปิดความปลอดภัย WebView
- **Updater ใช้เส้นทางที่เลือก** พร้อมตรวจแพ็กเกจ รุ่น SHA256 และลายเซ็นตามเดิม
- รักษา Multi-Tab, Multi-Profile ที่รองรับ, Split View, Adaptive Performance, การป้องกันแท็บเกม, ภาษาไทย/อังกฤษ และข้อมูลเดิม

เปิด **เมนู → เครือข่ายและตรวจการเชื่อมต่อ** เพื่อดูสถานะหรือเลือก Proxy ระบบจะไม่เปลี่ยนค่าหรือสั่งตรวจเครือข่ายโดยไม่ได้กดเลือก การเปลี่ยน route อาจกระทบ socket เดิมตามพฤติกรรม Android/WebView/เซิร์ฟเวอร์ จึงควรทำระหว่างพักเกม

## Storage และการอัปเดต

การตรวจอัปเดตแบ่งเป็น seed, ตรวจในโปรเซสใหม่ก่อนเปลี่ยน APK, และตรวจหลัง `adb install -r` โดยคง assertion Cookies, localStorage, IndexedDB และ CacheStorage ทั้งสี่ประเภท รวมถึง Tab/Profile ID และข้อมูลแอป

รอบ CI ก่อนแก้พบ CacheStorage เป็น null **ก่อนติดตั้งรุ่นใหม่** จึงไม่สรุปว่า migration เป็นสาเหตุ Logcat แสดงว่าตัวรันทดสอบหยุดโปรเซส 57 ms หลัง Activity ถูกทำลาย รุ่นนี้ปรับ test harness ให้ตรวจ readback ก่อน teardown เก็บข้อผิดพลาด Promise และรอช่วง persistence หลัง teardown ตาม scheduler ของ WebView ที่ทดสอบ จากนั้นบังคับตรวจในโปรเซสใหม่อีกครั้ง

การผ่านเงื่อนไขดังกล่าวเป็นหลักฐานของ **ข้อมูลที่มีช่วงให้ระบบบันทึกแล้ว** ไม่ใช่การรับประกันว่าทุก write จะรอดจากการฆ่าโปรเซสทันที, storage eviction, พื้นที่เต็ม หรือการล้างข้อมูลของระบบ/ผู้ใช้

Release workflow บังคับใช้หลักฐาน full-suite ของ source ที่เผยแพร่, source migration จาก v0.1.1, package/version/signer continuity และการติดตั้ง **production signed APK** ทับ APK v0.1.1 จริงบน emulator โดยตรวจ marker ผ่าน UI ของเว็บทดสอบที่อยู่ในแอป จำนวนผลทดสอบ Run URL และ SHA256 จริงจะเพิ่มท้ายข้อความนี้โดย workflow หลัง gate ผ่านเท่านั้น

## ติดตั้ง

ดาวน์โหลด `wut-browser-0.1.2.apk` พร้อม `SHA256SUMS` และ `apk-signature.txt` จาก assets ของ Release นี้ ติดตั้งทับแอปเดิมที่ใช้ package และ signing identity เดียวกันเพื่อเก็บข้อมูล ไม่จำเป็นต้องถอนการติดตั้งก่อน

Public certificate SHA-256:

```text
ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71
```

ค่า certificate นี้ระบุตัวผู้เซ็น ไม่ใช่ checksum ของไฟล์ APK Android จะขออนุญาตติดตั้งตามปกติ และการติดตั้งอาจหยุดเกมที่กำลังเปิดอยู่ ควรอัปเดตหลังจบเกม

## ข้อจำกัดที่ยังคงอยู่

- รุ่นนี้เป็น **experimental preview** ยังไม่อ้างความพร้อมแบบ stable หรือการเล่น Wolvesville ครบวงจร
- Android Wolvesville login, การเล่นแมตช์, เสียง, การกลับเข้าห้องเกมและความต่อเนื่องระยะยาวยังไม่ได้ยืนยันครบถ้วน ผลเก่าที่ถึง Loading sounds ไม่ใช่ผลผ่านการเล่นเกม
- Manual Proxy เป็นทั้งแอป ไม่ใช่รายแท็บ; ยังไม่รองรับ SOCKS, การกรอกรหัสผ่าน Proxy หรือ PAC override ใน Wut
- Controlled network fixtures ทดสอบ HTTPS/WSS/TLS และการไม่ fallback จริง แต่ผลไม่ได้ครอบคลุม VPN/PAC/Proxy ทุกยี่ห้อหรือเครือข่ายมือถือจริง ค่า DNS อาจเป็น unavailable/skipped อย่างถูกต้องเมื่อ resolve ที่ Proxy หรือใช้ IP ตรง
- ชุด Network ใช้ certificate ของ fixture เฉพาะ debug build ที่ opt-in เท่านั้น Release และ debug ปกติไม่บรรจุ fixture trust หรือ private test keys
- Multi-Profile/การล้างข้อมูลราย Profile ขึ้นกับ WebViewFeature อุปกรณ์ที่ไม่รองรับแสดงข้อจำกัด ไม่จำลองการแยกบัญชี
- การสร้าง Independent Profile เป็นค่าเริ่มต้นทุกแท็บเป็นงานรุ่นถัดไป; รุ่นนี้ยังใช้วิธีเลือก/สร้าง Profile ที่มีอยู่เดิม
- Android/WebView สามารถหยุด process/renderer ได้ การกู้คืน Tab/Profile metadata ไม่ใช่การกู้คืน JavaScript heap, SessionStorage หรือ WebSocket เดิม
- RAM ของ process หลักไม่ใช่ RAM รวมเกม/renderer; ไม่มีคำกล่าวอ้างว่าลด RAM เกมจริงกี่เปอร์เซ็นต์

[รายละเอียด Network Mode](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/v0.1.2/docs/NETWORK_MODE.md) · [ผลทดสอบและข้อจำกัด](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/v0.1.2/docs/NETWORK_TEST_RESULTS.md) · [สถานะรับช่วง](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/v0.1.2/PROJECT_STATUS.md)
