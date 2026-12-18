# Wut Native Multi-Instance

ต้นแบบในสาขาแยก ใช้ Wut Web/PWA จากเครื่องเจ้าของร่วมกับ Android 11 ขึ้นไปที่ยอมรับ ADB ใช้ได้เฉพาะเครื่องและแอปที่มีสิทธิ์ทดสอบ ยังไม่ผ่านเกณฑ์ Stable ดู [ผลตรวจ](RESULTS.md)

## เตรียมเครื่อง

ใช้ Python 3.12, Node ตาม web/package.json, Java 21 และ Android SDK ที่มี platform-tools, platforms;android-35 และ build-tools;35.0.0 ตั้ง ANDROID_HOME และเพิ่ม platform-tools ใน PATH บน Windows ใช้ Bash สำหรับ build.sh และ Python ของโฮสต์ที่มองเห็น adb

```sh
# เริ่มจาก root ของ repository
(cd web && npm ci && npm run build)
./native/build.sh
python3 -m venv native/private/venv
. native/private/venv/bin/activate
pip install -r native/requirements.txt
adb devices -l
```

build.sh สร้างเฉพาะ bridge.jar สำหรับ shell และ APK แอปทดสอบ dev.wut.fixture ที่ลงนามด้วยกุญแจทดสอบภายใน build/ ไม่ใช้ keystore ของ Wut เก็บ build/fixture.jks เดิมเมื่อต้องติดตั้งทับแอปทดสอบเพื่อวัดความคงอยู่ของข้อมูล

1. ให้เจ้าของสร้างและปลดล็อกโปรไฟล์ผ่านการตั้งค่า Android ที่ ROM รองรับ หรือตั้ง AVD ใน Device Manager แยกตัวพร้อม userdata ถาวรของตัวเอง เปิดแต่ละ AVD แล้วตรวจชื่อด้วย `adb -s emulator-5554 emu avd name` ห้ามคัดลอก userdata หลังล็อกอิน ห้ามใช้ -wipe-data หรือแชร์อิมเมจเขียนได้ระหว่างบัญชี
2. เจ้าของเปิด USB debugging เฉพาะเครื่องที่ไว้ใจ ยืนยันคีย์ ADB และตรวจ `adb -s SERIAL shell pm list users` กับ `adb -s SERIAL shell pm list packages -3 --user 0` ก่อนอนุมัติ สำหรับหลายเครื่องใช้ ADB ที่เจ้าของจับคู่ไว้ เช่น USB หรือ Wireless debugging แบบจับคู่ หากใช้ AVD บนคอมพิวเตอร์อื่นให้ใช้ช่องทางส่วนตัวที่รักษาการยืนยันตัวตน ADB และมี serial แยกกัน ห้ามเปิดพอร์ต ADB สู่สาธารณะ
3. ติดตั้งเกมจากผู้จัดจำหน่ายอย่างเป็นทางการในแต่ละโปรไฟล์ ทำตามกฎผู้ให้บริการ ไม่ดัดแปลง APK ไม่เก็บข้อมูลล็อกอินใน Wut ตรวจด้วย Counter ก่อนเสมอ
4. ลงทะเบียนจาก CLI บนเครื่องผู้ดูแลเท่านั้น ตัวอย่างนี้มีสอง AVD ใช้แทนด้วย serial และชื่อ AVD จริง สำหรับโทรศัพท์ละ --vm ออก หากใช้หลายโปรไฟล์ในโทรศัพท์เดียวให้ใช้ --host และ --serial เดิม เปลี่ยน --user เป็นหมายเลขของแต่ละโปรไฟล์

```sh
adb -s emulator-5554 install --no-incremental -r native/build/fixture.apk
adb -s emulator-5556 install --no-incremental -r native/build/fixture.apk
python native/host.py approve --serial emulator-5554 --host desk-a --vm Wut1 --user 0 --package dev.wut.fixture
python native/host.py approve --serial emulator-5556 --host desk-b --vm Wut2 --user 0 --package dev.wut.fixture
python native/host.py list
python native/host.py invite ipad control SLOT_UUID_1 SLOT_UUID_2
python native/host.py serve
```

serve เปิดที่ http://127.0.0.1:8341 สำหรับเครื่องเดียว บน LAN ให้ใช้ `python native/host.py serve --bind 192.168.1.20 --cert /path/cert.pem --key /path/key.pem` โดยเปลี่ยน IP ให้ตรงกับเครื่องและ SAN ของใบรับรองที่อุปกรณ์เชื่อถือ เก็บกุญแจและฐานข้อมูลไว้นอก web/dist เปิด https://192.168.1.20:8341 ใน Safari แล้วเพิ่มไปยังหน้าจอโฮมหากต้องการ ใช้ origin นี้สำหรับ Native เส้นทางนี้ไม่ต้องตั้ง STUN, TURN, Relay หรือ Cloudflare เว็บสาธารณะรุ่นปัจจุบันยังไม่มี endpoint /native การเชื่อมข้าม LAN และ NAT ไม่อยู่ในผลทดสอบ

5. กด **+ → เชื่อมต่อโฮสต์** กรอกรหัสที่ได้จาก invite เป็นความลับเฉพาะเครื่อง ส่งให้เจ้าของเครื่องรับทางช่องทางที่ปลอดภัย ผู้ที่ใช้รหัสครั้งแรกจะผูกกุญแจของเบราว์เซอร์กับสิทธิ์นั้น ใช้ view แทน control เพื่อดูอย่างเดียว เปิด **สร้างชุดเกมใหม่** ตั้งชื่อและกลุ่ม หรือเลือก **เปิดเกม Android** แล้วเปิดจอจากชุดเดิม การสร้างชุดใช้หนึ่งพื้นที่ข้อมูลจริงที่อนุมัติไว้แล้ว คำสั่งนี้ไม่สร้าง Android user เอง ใช้แอปที่ไม่มีข้อมูลเดิมหากต้องการบัญชีใหม่
6. ใช้เมนูแบ่งจอเดิม ลากที่ ⠿ เลือกชื่อจอเพื่อขยาย และบันทึกผังด้วย Workspace กดในภาพเพื่อเลือกเป้าหมายอินพุต ตัวเลือก p และ FPS เป็นเพดานที่ขอ หมุนภาพเมื่อจำเป็น **พักภาพ** หรือปิดแท็บจะปล่อยอินพุตและหยุดรับภาพ การปิดเกมสั่งหยุดเฉพาะแพ็กเกจใน user ที่อนุมัติ มีผลกับทุก process ของแอปใน user นั้น การลบรายการทำได้เมื่อหยุดแล้วและยังคงข้อมูลแอปไว้
7. ตัดสิทธิ์ด้วย `python native/host.py revoke ipad` การล้างข้อมูลเว็บหรือเปลี่ยนโปรไฟล์เบราว์เซอร์ต้องออกสิทธิ์ใหม่ ปิดโฮสต์ด้วย Ctrl+C และเพิกถอน ADB เมื่อเสร็จ การปิด broker หรือถอด ADB ทำให้จอเสมือนและกิจกรรมบนจอนั้นสิ้นสุดได้ การหลุดเฉพาะ Wi-Fi เครื่องรับจะคง Android agent ไว้ เมื่อเว็บเชื่อมใหม่จะขอภาพจากชุดเดิม หากรีโหลด PWA ให้กรอกรหัสเดิมในโปรไฟล์เดิม
8. รุ่นนี้ผูกการอนุมัติกับการติดตั้ง ชุดที่อัปเดตหรือเปลี่ยนเครื่องต้องอนุมัติใหม่ หยุด broker เดิม เพิกถอน invite เดิม และใช้ `python native/host.py --db native/private/new.db ...` กับทุกคำสั่งเพื่อใช้แค็ตตาล็อกใหม่โดยไม่ลบฐานเดิม หากเปลี่ยน bridge.jar ต้องส่ง JAR ชุดใหม่ไปยังอุปกรณ์ผ่านขั้น approve เช่นกัน

## ขอบเขตสิทธิ์และการเลือก Runtime

| ทางเลือก | การนำมาใช้และเงื่อนไข |
|---|---|
| [AOSP Multi-User](https://source.android.com/docs/devices/admin/multi-user) | แยกข้อมูลจริงตาม UID และ user serial ใช้ user หรือโปรไฟล์ที่พร้อมอยู่แล้ว Android อาจระงับ user ที่ไม่ได้อยู่เบื้องหน้า หรือ ROM ไม่ให้รันหลายโปรไฟล์พร้อมกัน |
| [Virtual Display](https://developer.android.com/reference/android/hardware/display/DisplayManager) และ [นโยบายเปิดกิจกรรม](https://source.android.com/docs/core/display/multi_display/activity-launch) | Android shell ที่เจ้าของอนุมัติสร้างจอ private, own-content-only, ไม่ใช้ secure หรือ auto mirror ตรวจผู้ใช้ แพ็กเกจ การล็อก และ task บนจอ ก่อนส่งภาพหรืออินพุต แอปที่ย้ายจอหรือ ROM ไม่รองรับต้องหยุดส่ง ไม่มี fallback ไปจอหลัก |
| [scrcpy](https://github.com/Genymobile/scrcpy/blob/master/doc/virtual-display.md) | ใช้เป็นข้อมูลอ้างอิงเรื่องอายุจอและ Surface แยกขนาดเกมออกจากขนาดส่งภาพ การสร้างจออย่างเดียวไม่แยกข้อมูล จึงต้องมีการผูก user/VM และตรวจสิทธิ์ที่ agent เพิ่มเติม |
| [Shizuku](https://github.com/RikkaApps/Shizuku-API) และ [libsu](https://github.com/topjohnwu/libsu) | Shizuku ต้องได้รับสิทธิ์ shell ใหม่หลังรีบูตบางเครื่อง libsu ให้บริการ IPC บนเครื่องรูท ยังไม่ได้ฝัง SDK ทั้งสองใน browser ตัวช่วยจอรับเฉพาะ UID shell การดูสถิติรูทอยู่ในโปรแกรมแยก |
| [Android Emulator](https://developer.android.com/studio/run/managing-avds) และ [AVF](https://source.android.com/docs/core/virtualization) | เลือก AVD ที่เปิดอยู่และมีพื้นที่เขียนแยกสำหรับ Desktop ไม่ถือว่า Microdroid ให้ Android UI, Play Services หรือความเข้ากันได้กับเกมทุกตัว โฮสต์เดียวรวม serial จากหลายอุปกรณ์ได้ |
| ทางเดิม 0.5.6 | AppShare.kt มี selected/stream หนึ่งคู่ต่อสิทธิ์ และ AppWindowService.kt เลือก focused window บน DEFAULT_DISPLAY จับ JPEG ผ่าน accessibility ยังคงใช้ได้ตามเงื่อนไขเดิมบนเครื่องที่ไม่เปิด ADB |

แค็ตตาล็อก SQLite ใช้ UUID ประจำ slot และ instance แยกจาก run UUID และ stream UUID แต่ละครั้ง ชื่อเครื่อง ชื่อ VM และ serial เป็นข้อมูลที่เจ้าของกำหนด เครื่องจริงมี UUID ใน /data/local/tmp/wut-device-v1 และมี file lock ต่อการติดตั้งบนเครื่องเดียวกัน การอัปเดตโปรไฟล์ การติดตั้งใหม่ และการเปลี่ยน serial ไม่ควรนำสิทธิ์เดิมไปใช้กับเครื่องอื่น เก็บ token เฉพาะหน่วยความจำหน้าเว็บ เซิร์ฟเวอร์เก็บ SHA-256 และ public key การเชื่อมใหม่ตรวจ P-256 กับ nonce ใหม่ทุกครั้ง ห้ามให้เว็บไซต์อื่นใช้ origin นี้หรือให้ผู้ใช้ที่ไม่ไว้ใจเข้าถึง ADB การถือสิทธิ์ shell มีขอบเขตกว้างกว่าระบบแชร์แอปเดิม

รองรับผู้ชมหนึ่งรายต่อชุดในเวลาเดียวกัน อินพุตต้องมีสิทธิ์ control จอที่เลือก และภาพสด ยกเลิกเมื่อเปลี่ยนเป้าหมายหรือหลุด เฉพาะ Android ที่มี API ฉีดอินพุตระบุ UID ได้จะมีการตรวจ UID อีกชั้น รุ่นเก่ายังพึ่ง task และ private display มีโอกาสเกิด race ระหว่างตรวจหน้าต่างกับส่งคำสั่ง จึงยังไม่ควรให้เข้าถึงข้อมูลจริงหรือการชำระเงิน ต้องทดสอบ overlay, หน้าต่างปลอดภัย, การล็อก, การสลับ user และ ROM ก่อนใช้งาน เก็บกลไก MediaProjection และ consent เดิมแยกไว้ ไม่มีการกดปุ่มเกมอัตโนมัติ

## ภาพและทรัพยากร

ความละเอียดจอเสมือนกำหนดตอน approve ด้วย --width, --height และ --density ค่าเริ่มต้น 400×720 ที่ 160 dpi WebRTC ใช้ H.264 จาก MediaCodec เมื่อส่งขนาดเต็มและมี hardware encoder ตรวจเพดานที่ codec แจ้ง แล้วลองจัดสรรจริง กรณีใช้ไม่ได้หรือย่อภาพใช้ ImageReader → JPEG → software H.264 ผ่าน aiortc หากเบราว์เซอร์ไม่มี ICE candidate หรือเชื่อมไม่ได้ใช้ JPEG ผ่าน WebSocket จำกัด 5 FPS ภาพอาจช้ากว่าเพดาน รีไซเคิล Surface โดยคง Display ID เดิม ระหว่างพักภาพยัง drain ImageReader การลดภาระจริงจึงต้องวัดที่เครื่อง

performance.py ใช้แนวทางสุ่มวัดช้าแบบ AdaptivePerformanceManager แยกจากแอปหลัก ใช้ thermal status, CPU และ PSI ลดเป้าส่งภาพโดยไม่สั่งปิดเกม ค่าที่อ่านไม่ได้จะหายไป อุณหภูมิจาก dumpsys battery เป็นของแบตเตอรี่ ตัวเลข ms ใน UI คือ WebSocket RTT ตัวเลือกบนเครื่องรูท `python native/root_monitor.py SERIAL` ขอ su เฉพาะคำสั่งอ่าน zRAM และ Qualcomm GPU เมื่อมีไฟล์ที่รองรับ แยกโปรเซสและไม่มี API รับคำสั่งจากเว็บ ไม่ใช้ adb root ไม่ปรับ SELinux หรือ thermal policy

## การตรวจ

```sh
(cd native && python -m unittest discover -s tests -v)
node web/tests/native.mjs
WUT_RECEIVER_ENGINE=webkit node web/tests/native.mjs
python native/qualify.py emulator-5554:0 emulator-5556:0
python native/qualify.py --minutes 120 emulator-5554:0 emulator-5556:0
```

ทดสอบเว็บหลัง build และติดตั้ง Playwright browsers ใน web แล้ว ระบุ WUT_PYTHON และ WUT_TEST_CHROMIUM_EXECUTABLE ได้ เครื่องมือ qualify เปิดเฉพาะ Counter บนเป้าหมายที่ระบุ ต้องติดตั้ง Counter และปิด broker ที่ถือจอนั้นก่อน รอบ 120 นาทีเก็บจุดตรวจ 30, 60, 120 ในรอบเดียว ระบุ --minutes 30 หรือ 60 เพื่อแยกรอบ เพิ่ม SERIAL:USER ตามจำนวนจอจริง ค่าหน่วงอ่านข้อมูลจาก ADB มิใช่ความหน่วงจากนิ้วถึงภาพ การทดสอบนี้ไม่ยืนยัน iPad, เกมจริง หรือการกู้เครือข่าย
