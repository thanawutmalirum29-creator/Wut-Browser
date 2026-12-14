# Wut Universal Cloud Runtime 0.1.6

## ตั้งแต่รุ่น 0.2.0

ดู [คู่มือ Host และข้อจำกัดเครือข่าย](../docs/GAME_LIBRARY_020.md) สำหรับ WUT2 และการใช้ WUT1 บนเว็บ ยกเลิกเพดานแท็บและโควตาเซสชันของรุ่นเดิม ค่าความจุและตัวแปรจำกัดจำนวนในคำแนะนำรุ่นเก่าด้านล่างใช้กับ Host รุ่นเก่าเท่านั้น

Android 0.1.6 (versionCode 7) ใช้แพ็กเกจเดิม `dev.wut.browser` ต่อจาก [v0.1.5](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.5) ส่วน Web Edition ใช้ 0.3.1 ต่อจาก 0.3.0 ทั้งสองเปิดตัวเล่นที่ใช้โปรโตคอลเดียวกัน การสร้างจากซอร์สยังไม่ใช่การเผยแพร่ APK ที่ลงนามแล้ว

## เริ่มใช้งาน

1. **Android** ดาวน์โหลด `wut-browser-0.1.6.apk` และ `SHA256SUMS` จาก [GitHub Releases](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.6) ตรวจค่า SHA-256 และติดตั้งทับ v0.1.5 หลังจบเกม หาก Android ปฏิเสธลายเซ็น ให้หยุดและเก็บแอปเดิมไว้
2. **Web** จาก checkout ครบทั้งรีโปใช้ Node.js 22.12 ขึ้นไป รัน `cd web && npm ci --ignore-scripts && npm run build` แล้วให้บริการ `web/dist` ตาม [คู่มือ Web](../web/README.md) ผ่าน HTTPS เปิดครั้งแรกให้ Service Worker เก็บไฟล์ครบ และยืนยันการอัปเดตเมื่อพร้อม
3. **Cloud** อัปเดตเซิร์ฟเวอร์และไฟล์ตัวเล่นจาก revision เดียวกัน อ่าน [การติดตั้ง Linux, systemd และ Compose](MULTICLOUD.md) และ [การตั้งค่า HTTPS](README.md) สำหรับเครื่องใหม่ ติดตั้ง dependency ด้วย `cd cloud && npm ci --ignore-scripts --omit=dev` ใช้บัญชีแยกที่ไม่มีสิทธิ์ root ตั้งค่าตาม `deploy/runtime.env.example` แยกไฟล์ลับจากซอร์ส จากนั้นใช้ `node --env-file=/absolute/path/runtime.env server.mjs` หลังตรวจ preflight แล้ว
4. บน Android เข้า **เมนู → เล่นบนคลาวด์** บน Web เลือก **เล่นบนคลาวด์** เพื่อเปิดหน้าตัวเล่นจากโฮสต์ HTTPS ที่เชื่อถือได้ เข้าใช้ด้วยคีย์ผู้เล่นหรือ PIN ของอุปกรณ์ที่อนุมัติ เลือกเครื่อง เกม และวิธีส่งภาพ ใช้ **+ เปิดเกม** เพื่อเพิ่มจอ แล้วแตะจอที่ต้องการควบคุม เมื่อใช้งานข้ามโฮสต์ ให้กำหนด `WUT_PLAYER_ORIGINS` เป็น origin ของตัวเล่นที่ไว้ใจอย่างเจาะจง

## แป้นพิมพ์บนเครื่องผู้เล่น

- แตะช่องพิมพ์ หรือแตะปุ่มแป้นพิมพ์ในจอเกมที่เลือก สลับภาษาไทยเกษมณี/อังกฤษด้วยรูปโลก ใช้ Shift ครั้งเดียวหรือสองครั้งเพื่อล็อก กด Backspace ค้างเพื่อลบต่อเนื่อง เลือก `?123` สำหรับตัวเลขและสัญลักษณ์ ปุ่มเลือกทั้งหมด คัดลอก ตัด วาง และลูกศรอยู่แถวบน เมื่อต่อเดสก์ท็อปมี Ctrl, Alt และ Tab เพิ่ม
- แตะรูปแป้นพิมพ์ในแถวเครื่องมือเพื่อเปลี่ยนไปใช้ IME ของโทรศัพท์ชั่วคราว เมื่อ IME ปิดให้กลับมาใช้ Wut หากระบบไม่รายงานการปิด ให้แตะ **Wut ⌨** บน Web การกดซ่อนหรือเปลี่ยนจอจะยกเลิกการผูกกับจอเดิม
- Android ใช้ Compose ทับแท็บเว็บไซต์ ใช้ WebView ของตัวเล่นแยกต่างหากสำหรับ Cloud Play ทั้งสองกัน InputConnection จนกว่าจะเรียก IME เอง ยกเว้นตัวเล่นบน WebView เก่าที่ไม่มีช่องข้อความแบบระบุ origin ซึ่งใช้ `inputmode=none` แทน ตัวเล่นใช้พอร์ต Clipboard เฉพาะ main frame ของ `https://wut-cloud.invalid` ไม่มีพอร์ตนี้ในเว็บบุคคลอื่น
- Web และ PWA แสดงแป้นพิมพ์ในเอกสารที่ Wut ควบคุมได้บนอุปกรณ์สัมผัส ใช้ `inputmode=none` และ `virtualKeyboardPolicy=manual` เมื่อมี API เบราว์เซอร์และ Safari บางรุ่นอาจไม่ยอมปิด IME หรือไม่อนุญาตให้เปิดด้วยสคริปต์ หน้าเว็บภายนอกที่ Launcher เปิดในแท็บของเบราว์เซอร์อื่นอยู่นอกขอบเขตของ Wut ฟอร์มข้าม origin, closed shadow DOM, ตัวแก้ไขที่วาดบน Canvas และช่องตั้งค่า Android นอกพื้นที่เว็บไซต์/เกมมีข้อจำกัดต่างกัน
- ตัวอักษร SVG และโค้ดอยู่ในแอปหรือชุดไฟล์ PWA การพิมพ์ในหน้าออฟไลน์ไม่ต้องเชื่อมเครือข่าย Cloud Play และการเปิดเว็บไซต์ยังต้องมีเครือข่ายตามปกติ คีย์บอร์ดไม่เปิดระบบคำแนะนำ ไม่อ่าน Clipboard ล่วงหน้า และไม่มีประวัติการวาง
- ใช้เฉพาะข้อความธรรมดาตามสิทธิ์ระบบ กรณีตัดต้องคัดลอกสำเร็จและข้อความที่เลือกยังตรงกัน ห้ามส่งออกการเลือกจากช่องรหัสผ่านผ่านปุ่ม Copy/Cut ปุ่ม Paste ส่งข้อความ Unicode หลายบรรทัดครั้งเดียว สูงสุด 32,768 หน่วย UTF-16 ต่อคำสั่ง Cloud หากเกินจะปฏิเสธทั้งคำสั่ง เนื้อหาที่พิมพ์จะไปถึงเว็บไซต์หรือเครื่องปลายทางที่เลือกตามปกติ ควรใช้เฉพาะเครื่องที่ไว้ใจได้

## การส่งภาพและคำสั่ง

`POST /api/config` ประกาศ `protocol.version=1`, `control=1` และรูปแบบ Snapshot โฮสต์เก่าที่ยังไม่มีความสามารถนี้ใช้เส้นทาง WebRTC เดิม อัปเดตทั้งสองฝั่งเพื่อใช้แป้นพิมพ์ระยะไกล

| โหมด | วิธีทำงาน |
| --- | --- |
| Auto | เลือก Snapshot เมื่อเกมมีรหัสที่มีคำว่า wolvesville หรือไม่มี WebRTC กรณีอื่นใช้ WebRTC โฮสต์ผ่าน Agent ใช้ Snapshot |
| Snapshot | HTTPS แบบไม่มีเสียง WebP หรือ JPEG ความสูง 360, 480, 720 หรือ 1080 ตามเพดานโฮสต์ คุณภาพ 20–95 เริ่มที่ 360p และ 65 |
| Economy | Snapshot 360p คุณภาพ 45 |
| WebRTC / Performance | ใช้วิดีโอและเส้นทาง ICE ของ Runtime ที่รองรับ Performance ใช้ค่าคุณภาพแบบเน้นประสิทธิภาพของตัวเล่น |

จอที่เลือกขอภาพทุกประมาณ 1 วินาที จอที่ไม่ได้เลือกประมาณ 4 วินาที ไม่หยุดเกม มีคำขอภาพได้ครั้งละหนึ่งรายการ ส่ง hash ภาพที่ฝั่งรับวาดแล้วใน `known` ภาพเหมือนเดิมตอบ 204 หลังรับอินพุตจะขอภาพใหม่โดยรวมการกดที่ใกล้กันไว้และเว้นระยะหลังการวาดประมาณ 195 มิลลิวินาที การลดข้อมูลภาพที่ส่งไม่ได้ลดงานจับภาพทุกกรณี

`/api/snapshot` ผูก request ID กับผู้เล่นและ origin ตลอดอายุเซสชัน `/api/frame` และ `/api/control` ใช้ capability และ session ID ของจอนั้น คำสั่งไม่รอรอบภาพ ส่งตามลำดับ ยืนยันทีละชุดสูงสุด 64 คำสั่ง เมื่อคำตอบหายให้ส่งชุดเดิมด้วยเลขเดิม ฝั่งรับตรวจลำดับและแฮชก่อนทำงานซ้ำ เก็บผลคัดลอกในหน่วยความจำเพื่อรอการยืนยันไม่เกิน 30 วินาที ไม่มีการเขียนเนื้อหาอินพุตลง Log

การรับประกันลำดับอยู่ในเซสชันที่ยังทำงานอยู่ การปิดแอป รีสตาร์ต Runtime หมดสิทธิ์ หรือขาดการติดต่อ Snapshot นานกว่า 120 วินาทีอาจยุติเซสชัน ไม่เล่นซ้ำข้อความค้างในเซสชันใหม่ เมื่อ Agent หรือ provider ไม่ยืนยันคำสั่งภายในเวลาให้ตรวจผลจากหน้าจอก่อนส่งใหม่ การเชื่อมต่อกลับไม่ย้ายสถานะเกมข้ามเครื่อง

## อัปเดต AWS EC2 เดิมและย้อนรุ่น

สำหรับเครื่อง Ubuntu 24.04 ที่มี Node.js 22, Chrome Stable, Caddy, `/opt/wut-runtime` และ `/etc/wut-runtime` อยู่แล้ว ตรวจรุ่นย่อยของ Node และเส้นทางจริงจาก unit ก่อนทำตามตัวอย่าง การทดสอบรอบนี้ไม่ได้เข้าเครื่อง AWS ของเจ้าของ

1. ตรวจผู้ใช้บริการ, WorkingDirectory, ExecStart และ EnvironmentFile ในเครื่องโดยไม่ส่งค่าลับออกมา เก็บสำเนาแบบจำกัดสิทธิ์ของ unit, Caddyfile และ `/etc/wut-runtime` นอก web root ตรวจพื้นที่ว่าง อย่าเขียนทับโฟลเดอร์ 0.1.5 หรือติดตั้งระบบปฏิบัติการและเบราว์เซอร์ซ้ำ
2. วางซอร์สที่ตรวจแล้วในโฟลเดอร์ใหม่ เช่น `/opt/wut-runtime-0.1.6` คงโครงสร้าง `cloud/`, `app/src/main/assets/cloud/` และ `web/public/runtime/` ให้ครบ ใช้ผู้ใช้บริการเดิมในการติดตั้งและตรวจ sandbox ตัวอย่างนี้สมมติว่า runtime.env เป็นไฟล์ที่ Node อ่านได้และมี `WUT_KEYS_FILE` เดิม

```bash
cd /opt/wut-runtime-0.1.6/cloud
npm ci --ignore-scripts --omit=dev --no-audit --no-fund
cfg=/etc/wut-runtime/runtime.env
node --env-file="$cfg" deploy/check.mjs preflight
node --env-file="$cfg" deploy/check.mjs health
```

3. คง HTTPS, URL, คีย์ผู้เล่น, รายการเกม, proxy headers และ Chrome sandbox เดิม ให้ Caddy ส่งไฟล์ตัวเล่นและ `/api/*` ไปยัง listener บน loopback หากเปิด Agent จึงเพิ่มเฉพาะ POST `/internal/agent` ผ่าน TLS พร้อมขนาดและ timeout เพียงพอสำหรับ long poll 10 วินาที ห้ามเปิด `/internal/drain` ต่ออินเทอร์เน็ต ห้ามบันทึก Authorization หรือเนื้อหา request/response ใน proxy หรือระบบติดตาม
4. ตรวจว่าไม่มีผู้เล่นและไม่มีการจองค้าง ใช้ `node --env-file="$cfg" deploy/check.mjs drain` กับบริการเดิมเมื่อมี `WUT_MACHINE_ID` และคีย์ drain แยกที่ใช้ได้ ถ้าไม่ผ่านให้หยุดการสลับรุ่น หากเดิมไม่มี drain ให้ปิดรับเฉพาะการจองและเปิดเกมใหม่ที่ proxy รอจน session และ reservation เป็นศูนย์จาก health ที่ยืนยันตัวตนแล้ว จึงดำเนินการต่อ
5. ชี้เฉพาะ WorkingDirectory และเส้นทาง server.mjs ของ unit เดิมไปยังโฟลเดอร์ใหม่ คงผู้ใช้ โหมดจำกัดสิทธิ์ และการตั้งค่าอื่น ในกรณี systemd ให้ daemon-reload และ restart เฉพาะบริการ Runtime หลัง drain แล้ว ตรวจ health ซ้ำ เปิด Orbit Catch แบบ Snapshot 360p หนึ่งจอ จากนั้นลอง WebRTC แยกกัน ค่อยเปิดรับผู้เล่นเพิ่มตาม CPU, RAM, ACK และปริมาณการรับส่งจริง
6. **ย้อนรุ่น** หากเริ่มไม่ได้หรือ health ไม่ผ่าน ให้ปิดรับเกมใหม่ รอให้ว่างก่อนคืนค่า unit และไฟล์ตั้งค่าเดิม ชี้กลับไปยัง `/opt/wut-runtime` แล้วโหลด unit เริ่มบริการเดิมและตรวจ health อีกครั้ง คืนการตั้งค่า proxy เดิม ตรวจว่าไม่มี endpoint ภายในเปิดค้างไว้ เก็บทั้งสองรุ่นจนตรวจรับเสร็จ

**Orbit Catch** ใช้ไฟล์ตัวอย่างภายใน หาก Snapshot ทำงานแต่ WebRTC ล้มเหลว ให้ตรวจเส้นทาง ICE/STUN/TURN และ proxy แยกจากการเปิดเกม อย่าสรุปว่าเป็นสาเหตุบน AWS จนกว่าจะตรวจเครื่องจริง

**Wolvesville** รักษาการปฏิเสธ HTTP 403 จากเว็บไซต์ หากหน้าแรกปฏิเสธ ตัวเล่นรายงาน game-denied ผ่าน HTTP 422 แยกจากสิทธิ์เข้า Wut ที่ตอบ 403 กำหนดเฉพาะ origin ที่เจ้าของอนุญาตใน `assets` และ `sockets` ด้วยรูป `https://ชื่อโฮสต์` โดยส่วน sockets ไปยัง WSS เท่านั้น จำกัดหน้าเริ่มต้นตาม URL เดิมและไม่ตาม redirect อัตโนมัติ หน้า challenge ที่ตอบ 200 อาจยังเล่นไม่ได้ ไม่มีการแก้ challenge หรือข้ามมาตรการของเว็บไซต์

แยกบัญชีเกมและเครือข่ายของ process ที่เปิดเว็บ อุดเส้นทางออกไปหา metadata, เครือข่ายภายใน และ local services ใน firewall ของ workload ทั้ง IPv4 และ IPv6 รวมถึงหลัง DNS resolution ใช้ IMDSv2 หรือปิด IMDS หากไม่จำเป็น การกรอง URL ในแอปอย่างเดียวกัน DNS rebinding ไม่ได้ ให้คงการแยกสิทธิ์และงบประมาณใน [Controller](controller/README.md) ไม่ต้องสร้างเครื่องเพิ่มเพื่ออัปเกรด

## อุปกรณ์ที่อนุมัติและ PIN สาธารณะ

ต้องมี HTTPS ที่เชื่อถือได้พร้อม `WUT_ORIGIN` คง `WUT_KEYS_FILE` สำหรับเส้นทางผู้ดูแลตามปกติ ในตัวอย่างให้บัญชีบริการสร้างไฟล์ใหม่ในไดเรกทอรีส่วนตัว คำสั่งไม่พิมพ์ PIN ออกจอ

```bash
cd /opt/wut-runtime-0.1.6/cloud
umask 077
set +x
read -rsp 'PIN (6 digits) ' device_pin
printf '%s' "$device_pin" | node deploy/init-devices.mjs /etc/wut-runtime/devices.json
unset device_pin
```

1. ตั้ง `WUT_DEVICE_AUTH_FILE=/etc/wut-runtime/devices.json` ตอนเตรียมอัปเกรด ไฟล์เก็บ verifier ของ scrypt กับรายการ `approved` ว่าง ปกป้องไฟล์เหมือนรหัสผ่านเพราะ PIN มีจำนวนค่าที่เป็นไปได้จำกัด อย่าตั้ง `WUT_PRIVATE_PAIRING` หรือ `WUT_PAIRING_PIN` บนโฮสต์สาธารณะ
2. ตรวจ origin ในตัวเล่นแล้วเลือก **จับคู่อุปกรณ์กับเซิร์ฟเวอร์ HTTPS → ลงทะเบียนอุปกรณ์** อุปกรณ์สร้างคู่กุญแจ P-256 เก็บกุญแจส่วนตัวแบบส่งออกไม่ได้ใน IndexedDB แยกตาม origin ของ Runtime ให้เจ้าของเทียบ fingerprint 64 ตัวกับอุปกรณ์ตัวจริงผ่านช่องทางที่เชื่อถือได้ แล้วเพิ่มสตริงนั้นลงใน `approved` เก็บ permission 0600 และแก้ไฟล์แบบ atomic
3. เลือกช่อง PIN ของอุปกรณ์ที่อนุมัติ แล้วป้อน PIN เพื่อเข้าใช้ ต้องผ่าน challenge ที่ลงนามและใช้ครั้งเดียว อายุ 60 วินาที จำกัดการลองผิดที่ 5 ครั้งต่อ 5 นาที และ 30 ครั้งต่อชั่วโมงต่ออุปกรณ์ Access token อายุสูงสุด 15 นาที หมุน refresh token ในกรอบ 24 ชั่วโมง ทั้งสองเก็บในหน่วยความจำ เมื่อปิดหน้าต้องป้อน PIN ใหม่
4. ถอนสิทธิ์ด้วยการลบ fingerprint จากรายการของเซิร์ฟเวอร์ ระบบตรวจเมื่อใช้สิทธิ์และตรวจเซสชันทุก 15 วินาที การลืมอุปกรณ์ในตัวเล่นลบเฉพาะกุญแจฝั่งนั้น ห้ามใช้ origin ของตัวเล่นร่วมกับสคริปต์ที่ไม่ไว้ใจ ระบบปฏิบัติการอาจล้าง IndexedDB ทำให้ต้องอนุมัติใหม่

## ลงทะเบียนเครื่องและแยกสิทธิ์

เปิดเฉพาะเมื่อเจ้าของต้องการ Agent ระบุ `WUT_GATEWAY_FILE` เป็น path เต็มของไฟล์ registry ส่วนตัว เช่น `/etc/wut-runtime/registry.json` ตัวอย่างต่อไปนี้ต้องแทนค่าที่อยู่ในวงเล็บมุมทั้งหมดก่อนใช้

```json
{
  "agents": [{
    "id": "office-1",
    "name": "Office",
    "provider": "Personal",
    "region": "TH",
    "keyHash": "<SHA-256 hex of agent key>",
    "players": ["<SHA-256 hex of a single play key or approved device fingerprint>"],
    "apps": ["orbit-catch"],
    "minFreeMiB": 512
  }]
}
```

- สร้างคีย์ Agent จากค่าสุ่มอย่างน้อย 32 ไบต์เป็น base64url แยกเครื่องและแยกจาก play key, drain key, Controller และ provider secret คำนวณ SHA-256 จากข้อความ UTF-8 ของคีย์ทีละรายการโดยไม่รวมบรรทัดใหม่ สำหรับอุปกรณ์ที่ได้รับอนุมัติใช้ fingerprint ได้โดยตรง อย่าแฮชซ้ำ ตั้งสิทธิ์ไฟล์ 0600 หรือ ACL เฉพาะบัญชีผู้ใช้บน Windows
- ระบุ `maxSessions` และ `minFreeMiB` ตามผลวัดจริง ไม่กำหนดค่า RAM ขั้นต่ำให้ Agent ที่ไม่มีข้อมูลหน่วยความจำ เช่น Android รุ่นนี้ อาจระบุ `rate` และ `currency` ต่อชั่วโมงได้ ตัวเลขนี้เป็นข้อมูลจากเจ้าของ เกณฑ์คัดเลือก Pool และงบของ Controller ยังแยกกัน ไม่มีการซื้อ เริ่ม หรือหยุดเครื่องอัตโนมัติจากการลงทะเบียน
- ในเครื่อง Agent ใช้ไฟล์ JSON ส่วนตัว `{"id":"office-1","gateway":"https://play.example.org","key":"<agent key>"}` กำหนด `browser` เป็นเส้นทาง executable ที่อนุญาตหากตรวจไม่พบ และ `games` ตาม schema ของ `WUT_GAMES` บน Linux/Windows/macOS การเปิดเว็บไซต์ต้องใช้ Chrome, Chromium หรือ Edge ที่เข้ากันได้กับ Playwright และมี sandbox ใช้งานได้
- Agent เชื่อมออกผ่าน HTTPS โดยแยก long poll สำหรับ session, input และ capture ใช้ Machine ID เดิมเมื่อ IP เปลี่ยน เครื่องที่ลงทะเบียนปรากฏเมื่อเข้าใช้หรือรีเฟรชรายการทุกประมาณ 60 วินาทีในหน้ารายการที่มองเห็น กด **ตรวจอัปเดต** เพื่อรีเฟรชทันที ขาดการติดต่อเกิน 35 วินาทีแสดง offline สถานะนี้ไม่ยืนยันว่าเครื่องดับ
- รายการที่เห็นมาจากสิทธิ์ผู้เล่นและแอปที่อนุมัติทั้งสองฝั่ง หากจะให้สิทธิ์แก่บุคคลใหม่ ให้ตรวจว่าแอปและโปรไฟล์ที่แชร์ไม่มีข้อมูลของผู้ใช้เดิมอยู่ ไม่มีการสแกนเครือข่าย ไม่มี SSH หรือคำสั่งจากผู้เล่น อัปเดตรายการทั่วไปจาก `cloud/directory.mjs` และ `WUT_UPDATES_FILE` ได้ [รายละเอียดการค้นหาบัญชีผ่าน Controller](controller/README.md)

### ติดตั้ง Agent และอัปเดตแบบตรวจลายเซ็น

ใช้ Node.js 22.12 ขึ้นไป บนเครื่องที่มีอยู่แล้วใช้ `WUT_AGENT_FILE=/absolute/path/agent.json node cloud/agent.mjs` หลังติดตั้ง dependencies จาก lockfile อย่ารันเป็น root ปกป้อง source checkout และ bootstrap ด้วยช่องทางที่ตรวจสอบได้

เจ้าของระบบจัดการกุญแจ Ed25519 เอง แยกกุญแจส่วนตัวออกจากเครื่องปลายทางและรีโป ตรวจ fingerprint ของ public key ผ่านช่องทางอิสระก่อนติดตั้ง จาก checkout ที่ตรวจแล้วบนเครื่องลงนามใช้ `node cloud/deploy/agent-package.mjs pack /secure/out/agent.wut /secure/signing-key.pem` จะได้ไฟล์คู่ `agent.wut` และ `agent.wut.sig` เครื่องติดตั้งใช้เฉพาะ public key ที่ pin ไว้ ยืนยันลายเซ็นก่อนอ่านแพ็กเกจและเรียก npm ci ตาม lockfile ต้องมี npm registry หรือแคชที่ครบสำหรับติดตั้ง Agent

| ระบบ | วิธีติดตั้งและเริ่ม |
| --- | --- |
| Linux | วาง enrollment ที่ `~/.config/wut/agent.json` แล้วรัน `bash cloud/deploy/install-agent.sh /path/agent.wut /path/trusted-agent.pub` ตรวจ unit ก่อน `systemctl --user daemon-reload` และ `systemctl --user start wut-agent` เปิด `enable` ต่อเมื่ออนุญาตให้เริ่มเมื่อเข้าสู่ระบบ |
| Windows x64 | ใช้ Node 64 บิตใน Program Files วางคู่แพ็กเกจข้าง `cloud/deploy/WutAgent.iss` และ build ด้วย Inno Setup 6 ตรวจสอบและลงนาม EXE ก่อนแจก วาง public key ที่ `%LOCALAPPDATA%\Wut\trusted-agent.pub` และ enrollment ที่ `%LOCALAPPDATA%\Wut\agent.json` ทำงานในบัญชีผู้ใช้ เลือกเริ่มเมื่อ sign in ได้ ยังไม่ได้สร้างหรือตรวจ EXE บน Windows |
| Android | ติดตั้ง APK ตามขั้นตอน Android เลือกเว็บไซต์ HTTPS ในโปรไฟล์ที่ต้องการ ใช้เส้นทางเครือข่ายระบบ เลือกเมนูแชร์แท็บกับ Wut Gateway เลือกไฟล์ enrollment จากแหล่งที่เชื่อถือได้ ตรวจชื่อเว็บไซต์และเกตเวย์แล้วยืนยัน อนุมัติ `wut-tab` ใน registry แชร์ทีละแท็บเฉพาะขณะเปิดแอปอยู่ หยุดเมื่อสลับแท็บ เปลี่ยน origin ออกจาก foreground หรือกดหยุด ห้ามแชร์ระหว่างกรอกข้อมูลส่วนตัว ภาพอาจไม่รวมพื้นผิว GPU และวิดีโอที่ป้องกันไว้ |
| Docker | ใช้ [Dockerfile](Dockerfile) และ [Compose](MULTICLOUD.md) ของ Runtime สำหรับเครื่องที่รองรับ sandbox หากใช้ Agent ให้ mount enrollment แบบอ่านอย่างเดียว กำหนด `WUT_AGENT_FILE` และเปลี่ยน command เป็น `node agent.mjs` ใช้การตรวจสถานะผ่าน registry แทน healthcheck ของ Runtime |

Linux และ Windows วางไฟล์เวอร์ชันใหม่แยกโฟลเดอร์ เปลี่ยนไฟล์ `active` หลังตรวจสอบและติดตั้งสำเร็จเท่านั้น โปรเซสที่ใช้งานอยู่รับรุ่นใหม่เมื่อเริ่มครั้งถัดไป รอจนจบเซสชันก่อนรีสตาร์ต หากต้องย้อนรุ่นให้ตรวจทาน release เดิมที่เก็บไว้แล้วเปลี่ยน `active` กลับเป็นเลขรุ่นเดิมแบบ atomic ในโฟลเดอร์ `~/.local/share/wut-agent` หรือโฟลเดอร์ที่ติดตั้งบน Windows ผู้ดูแลยังต้องอนุมัติและส่งแพ็กเกจเอง ไม่มีการดาวน์โหลดโค้ดอัตโนมัติจาก catalog

### ตัวเชื่อมโปรแกรมและเดสก์ท็อป

ในไฟล์ Agent เพิ่ม `providers` สำหรับระบบที่มี API ซึ่งได้รับอนุญาต เช่น

```json
[{"runtime":"application","origin":"https://provider.example.org","key":"<separate provider credential>","apps":[{"id":"editor","title":"Editor"}]}]
```

รองรับสัญญา API สำหรับ `application`, `desktop` และ `android` อย่างละหนึ่ง adapter ต่อ Agent ต้องอนุมัติ app ID ใน registry ด้วย ฝั่ง provider ต้องรองรับ `POST /wut/v1/session` พร้อม Bearer ผ่าน HTTPS ไม่ตาม redirect ทุกคำขอมี `session` และ `action`

| action | ข้อมูลที่ส่งและผลตอบกลับ |
| --- | --- |
| open | ส่ง id, runtime และ snapshot ฝั่งปลายทางต้องตรวจสิทธิ์ผู้ใช้จริงก่อนตอบ `{"authorized":true,"session":"<same session>"}` |
| input | ส่ง command ตาม [control.mjs](control.mjs) ตอบ ok และ focus เมื่อเปลี่ยนฟิลด์ ตอบ text เมื่อขอ copy โดยชัดแจ้งเท่านั้น |
| frame | ส่ง known ตอบ 204 เมื่อเหมือนเดิม หรือส่ง format เป็น jpeg/webp, hash เป็น SHA-256 base64url และ data เป็น base64 |
| close | ปิดเฉพาะ session ที่ระบุ คืน 204 แนะนำให้กำหนด idle timeout ฝั่ง provider เมื่อขาดการติดต่อ |

ผู้ให้บริการต้องดูแลการแยกบัญชี การขอสิทธิ์ และการรับรอง session เอง API นี้ไม่ใช่ไคลเอนต์ RDP, VNC, SPICE หรือ SSH สำเร็จรูป ห้ามเปิดพอร์ตเหล่านี้หรือ ADB สู่สาธารณะ
