# Wut Native Multi-Instance
ดู [จัดการเกม Android ผ่านแอป](../docs/ANDROID_GAME_MANAGER.md) สำหรับสาขาพัฒนา ขั้นตอนด้านล่างสำหรับโฮสต์ภายนอก

ฟังก์ชัน Native ใน 0.5.7 ใช้ Wut Web/PWA จากเครื่องเจ้าของร่วมกับ Android 11 ขึ้นไปที่ยอมรับ ADB ใช้ได้เฉพาะเครื่องและแอปที่มีสิทธิ์ทดสอบ ต้องตั้งค่าโฮสต์ Native จากซอร์สแยกต่างหาก ดู [ผลตรวจ](RESULTS.md)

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

build.sh สร้าง bridge.jar สำหรับ shell และ APK แอปทดสอบ dev.wut.fixture กับ dev.wut.cover ที่ลงนามด้วยกุญแจทดสอบภายใน build/ ไม่ใช้ keystore ของ Wut เก็บ build/fixture.jks เดิมเมื่อต้องติดตั้งทับแอปทดสอบเพื่อวัดความคงอยู่ของข้อมูล ขั้นตอนตรวจ Counter เปรียบเทียบ APK ทุกไบต์กับ native/build/fixture.apk หากเพิ่งเปลี่ยนโค้ดหรือเครื่องมือให้ติดตั้งทับด้วยกุญแจทดสอบเดิมบน AVD สำหรับทดสอบเท่านั้น ไม่ถอนแอปเพื่อแก้ปัญหาลายเซ็น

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

5. เลือกทางเข้าเครื่องรับตามแพลตฟอร์ม
   - Android เลือก **แท็บใหม่ → เชื่อมต่อโฮสต์ Android · Local** ใส่เฉพาะที่อยู่ HTTPS ของโฮสต์ จะเปิดเว็บในโปรไฟล์ Local ใหม่ เครื่องต้องรองรับ WebView หลายโปรไฟล์
   - Desktop เลือก **Android · Native** เปิดในแท็บ Local แยกต่างหาก ใช้ HTTPS บน LAN หรือ `http://127.0.0.1:8341` บนคอมพิวเตอร์ที่รัน broker เอง เปิดหลายโฮสต์ได้ด้วยแท็บแยกกัน แต่ละแท็บใหม่มีโปรไฟล์ของตัวเอง ให้กลับมาใช้แท็บเดิมเพื่อรักษากุญแจ
   - Web/PWA เลือก **+ → เชื่อมต่อโฮสต์** หรือ **Android · Native** จากหน้าหลัก หากอยู่บนเว็บที่ไม่มีบริการ Native ให้กรอกที่อยู่ HTTPS ของเครื่องเจ้าของแล้วเปิดในแท็บใหม่ บน iPad ใช้ Safari เข้า URL ของโฮสต์โดยตรงได้
   - เบราว์เซอร์ตรวจ `/native/status` บน origin เดียวกันก่อนแสดงช่องรหัส การตรวจนี้บอกเพียงว่าเว็บประกาศรองรับ Native ตรวจใบรับรองและที่อยู่กับเจ้าของเองเสมอ กรอกรหัสเฉพาะบนเว็บโฮสต์ที่ไว้ใจ ห้ามใส่รหัสลงใน URL หรือส่งให้บุคคลอื่น

   กรอกรหัสที่ได้จาก invite เป็นความลับเฉพาะเครื่อง ส่งให้เจ้าของเครื่องรับทางช่องทางที่ปลอดภัย ผู้ที่ใช้รหัสครั้งแรกจะผูกกุญแจของเบราว์เซอร์กับสิทธิ์นั้น ใช้ view แทน control เพื่อดูอย่างเดียว เปิด **สร้างชุดเกมใหม่** ตั้งชื่อและกลุ่ม หรือเลือก **เปิดเกม Android** แล้วเปิดจอจากชุดเดิม การสร้างชุดใช้หนึ่งพื้นที่ข้อมูลจริงที่อนุมัติไว้แล้ว คำสั่งนี้ไม่สร้าง Android user เอง ใช้แอปที่ไม่มีข้อมูลเดิมหากต้องการบัญชีใหม่
6. ใช้เมนูแบ่งจอเดิม ลากที่ ⠿ เลือกชื่อจอเพื่อขยาย และบันทึกผังด้วย Workspace กดในภาพเพื่อเลือกเป้าหมายอินพุต ตัวเลือก p และ FPS เป็นเพดานที่ขอ หมุนภาพเมื่อจำเป็น **พักภาพ** หรือปิดแท็บจะปล่อยอินพุตและหยุดรับภาพ การปิดเกมสั่งหยุดเฉพาะแพ็กเกจใน user ที่อนุมัติ มีผลกับทุก process ของแอปใน user นั้น การลบรายการทำได้เมื่อหยุดแล้วและยังคงข้อมูลแอปไว้
7. ตัดสิทธิ์ด้วย `python native/host.py revoke ipad` การล้างข้อมูลเว็บหรือเปลี่ยนโปรไฟล์เบราว์เซอร์ต้องออกสิทธิ์ใหม่ ปิดโฮสต์ด้วย Ctrl+C และเพิกถอน ADB เมื่อเสร็จ การปิด broker หรือถอด ADB ทำให้จอเสมือนและกิจกรรมบนจอนั้นสิ้นสุดได้ การหลุดเฉพาะ Wi-Fi เครื่องรับจะคง Android agent ไว้ เมื่อเว็บเชื่อมใหม่จะขอภาพจากชุดเดิม หากรีโหลด PWA ให้กรอกรหัสเดิมในโปรไฟล์เดิม
8. รุ่นนี้ผูกการอนุมัติกับการติดตั้ง ชุดที่อัปเดตหรือเปลี่ยนเครื่องต้องอนุมัติใหม่ หยุด broker เดิม เพิกถอน invite เดิม และใช้ `python native/host.py --db native/private/new.db ...` กับทุกคำสั่งเพื่อใช้แค็ตตาล็อกใหม่โดยไม่ลบฐานเดิม หากเปลี่ยน bridge.jar ต้องส่ง JAR ชุดใหม่ไปยังอุปกรณ์ผ่านขั้น approve เช่นกัน

## ตัวช่วยเตรียมโปรไฟล์ที่เครื่องเจ้าของ

ใช้กับเครื่องที่เจ้าของให้สิทธิ์และระบบรองรับ managed profile ผ่าน ADB เท่านั้น วิธีนี้สร้างโปรไฟล์ถาวรเพิ่มหนึ่งชุดด้วย user 0 เป็นผู้ใช้ปัจจุบัน แอปที่ระบุต้องติดตั้งจากแหล่งที่เชื่อถือได้ใน user 0 ก่อน ไม่มีการคัดลอกข้อมูลแอป การอนุมัติจอและออกสิทธิ์เครื่องรับยังทำแยกกันตามขั้นตอนข้างต้น

```sh
python native/profiles.py --serial emulator-5554 --create-managed-profile --package dev.wut.fixture
```

- ใช้ shell เป็นค่าเริ่มต้น บนเครื่องรูทที่อนุญาตแล้วเพิ่ม `--mode su` หรือใช้ `--mode aosp` เฉพาะ userdebug/eng ของ AOSP ตัวช่วยจะขอรูทเฉพาะคำสั่งตายตัวสร้างโปรไฟล์ใหม่ ชื่อแอปและข้อมูลจากเว็บจะไม่ถูกส่งไปเป็นคำสั่งรูท การเริ่มโปรไฟล์และเปิดใช้แอปเดิมทำด้วย shell
- โปรแกรมพิมพ์หมายเลข user ใหม่เมื่อสำเร็จ ใช้หมายเลขนั้นกับ `approve --user` หากสร้างแล้วแต่ติดตั้งไม่สำเร็จ ให้ตรวจ `adb -s SERIAL shell pm list users` และการตั้งค่า Android ก่อนลองอีกครั้ง ตัวช่วยเก็บโปรไฟล์เดิมไว้เสมอ ไม่มีคำสั่งลบหรือตั้งค่าเครื่องใหม่
- CI ใช้ `[profiles] [root]` เพื่อทดสอบ AOSP su ของ AVD แรกและ shell ของ AVD ที่เหลือ ตัวเลือก `[privacy]` ตรวจแอปทดสอบต่าง UID ที่แสดงบนจอเดียวกัน และเมื่อเปิด `[profiles]` จะตรวจการหยุด managed user ชั่วคราวเฉพาะ AVD เปล่าที่สร้างในงานนั้น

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

รองรับผู้ชมหนึ่งรายต่อชุดในเวลาเดียวกัน อินพุตต้องมีสิทธิ์ control จอที่เลือก และภาพสด ยกเลิกเมื่อเปลี่ยนเป้าหมายหรือหลุด แอปทั่วไปต้องใช้ Android ที่รองรับการระบุ UID ปลายทางด้วย หากระบบไม่รองรับหรือ bridge รุ่นเก่าไม่ยืนยันความสามารถนี้จะดูอย่างเดียว ยกเว้น Counter ที่มี APK ตรงกับไฟล์ทดสอบทุกไบต์บน Android รุ่นเก่า ระบบปฏิเสธการส่งอินพุตข้ามแอปได้ระหว่างเปลี่ยนหน้าต่าง ต้องตรวจ overlay การล็อกที่มีรหัส การสลับ user และ ROM เพิ่มก่อนใช้กับข้อมูลจริง เก็บกลไก MediaProjection และ consent เดิมแยกไว้ ไม่มีการกดปุ่มเกมอัตโนมัติ

## ภาพและทรัพยากร

ความละเอียดจอเสมือนกำหนดตอน approve ด้วย --width, --height และ --density ค่าเริ่มต้น 400×720 ที่ 160 dpi WebRTC ใช้ H.264 จาก MediaCodec เมื่อส่งขนาดเต็มและมี hardware encoder ตรวจเพดานที่ codec แจ้ง แล้วลองจัดสรรจริง กรณีใช้ไม่ได้หรือย่อภาพใช้ ImageReader → JPEG → software H.264 ผ่าน aiortc หากเบราว์เซอร์ไม่มี ICE candidate หรือเชื่อมไม่ได้ใช้ JPEG ผ่าน WebSocket จำกัด 5 FPS ภาพอาจช้ากว่าเพดาน รีไซเคิล Surface โดยคง Display ID เดิม ระหว่างพักภาพยัง drain ImageReader การลดภาระจริงจึงต้องวัดที่เครื่อง

performance.py ใช้แนวทางสุ่มวัดช้าแบบ AdaptivePerformanceManager แยกจากแอปหลัก ใช้ thermal status, CPU และ PSI ลดเป้าส่งภาพโดยไม่สั่งปิดเกม ค่าที่อ่านไม่ได้จะหายไป อุณหภูมิจาก dumpsys battery เป็นของแบตเตอรี่ ตัวเลข ms ใน UI คือ WebSocket RTT ตัวเลือกบนเครื่องรูท `python native/root_monitor.py SERIAL` ขอ su เฉพาะคำสั่งอ่าน zRAM และ Qualcomm GPU เมื่อมีไฟล์ที่รองรับ แยกโปรเซสและไม่มี API รับคำสั่งจากเว็บ ไม่ใช้ adb root ไม่ปรับ SELinux หรือ thermal policy เพิ่ม `--once` เมื่อต้องการอ่านครั้งเดียว หรือ `--aosp` เฉพาะ userdebug/eng ที่มี su ของ AOSP และได้รับอนุญาตแล้ว สถิติรูทไม่เปลี่ยนสิทธิ์ของตัวส่งภาพและอินพุต

## การตรวจแบบสั้น

```sh
(cd native && python -m unittest discover -s tests -v)
node web/tests/native.mjs
WUT_RECEIVER_ENGINE=webkit node web/tests/native.mjs
python native/qualify.py emulator-5554:0 emulator-5556:0
node web/tests/native-android.mjs emulator-5554:0 emulator-5556:0
WUT_RECEIVER_ENGINE=webkit node web/tests/native-android.mjs emulator-5554:0 emulator-5556:0
node web/tests/native-multihost.mjs emulator-5554:0 emulator-5556:0
WUT_RECEIVER_ENGINE=webkit node web/tests/native-multihost.mjs emulator-5554:0 emulator-5556:0
```

- สร้าง web/dist และติดตั้ง Playwright browsers ก่อน ระบุ WUT_PYTHON, WUT_TEST_CHROMIUM_EXECUTABLE และ WUT_TEST_WEBKIT_EXECUTABLE ได้ `native.mjs` ใช้ภาพจำลอง ส่วน `native-android.mjs` ใช้ AVD สองชุด ผ่าน broker ชั่วคราวบน loopback ส่วน `native-multihost.mjs` เปิด PWA สอง origin บน loopback คนละโปรเซสและคนละ AVD ใช้ขนาดหน้าจอ iPad Pro 11 แนวนอนแล้วตัดโปรเซสแรก ทั้งหมดรันบน Linux เรียกทีละคำสั่ง ปิด broker ที่กำลังใช้จอเหล่านี้ก่อน
- `qualify.py` ใช้ Counter เท่านั้น เพิ่ม SERIAL:USER ได้ตามทรัพยากร ตรวจ marker ในภาพและพื้นที่ข้อมูลจริง การค้างสองนิ้วกับปุ่ม การปล่อย การย่อภาพ การพัก และการเริ่มชุดแรกใหม่ มีช่วงวัด JPEG 15 วินาที ค่าหน่วงอ่านข้อมูลจาก ADB ไม่บอกเวลาจากนิ้วถึงภาพ เพิ่ม `--require-targeted` เพื่อบังคับให้ทุกจอมี API ระบุ UID
- สำหรับ Linux ที่มี KVM, avdmanager และ SDK image `system-images;android-30;default;x86_64` ใช้ `bash native/avd-pair.sh` หลัง build และเปิดใช้ venv สคริปต์สร้าง AVD ใหม่ใน native/private/ มี userdata แยกกัน ตรวจชื่อก่อนติดตั้ง และปิดเฉพาะ emulator ที่เปิดเอง ต้องมีพื้นที่สำหรับ AVD เหล่านี้ ใช้ `COUNT=4 PROFILES=true bash native/avd-pair.sh` เพื่อเปิด 4 AVD พร้อม managed profile แยกอีกชุดต่อเครื่องเท่าที่ Android อนุญาต
- ตัวเลือก `API_LEVEL=35` ใช้ image Android 15 และบังคับตรวจ UID ส่วน `PRIVACY=true` ตรวจ FLAG_SECURE และดับจอชั่วคราวเฉพาะ AVD เปล่าที่สคริปต์สร้าง `RECEIVER=true` ตรวจ Chromium กับ WebKit และ `DESKTOP=true` ใช้ Electron หลังติดตั้ง dependency กับ sync ตาม Desktop CI
- GitHub Actions ในสาขานี้ใช้ `[counter]` ในข้อความ commit เพื่อรันบน KVM และเลือกเพิ่ม `[final-only]` เพื่อตรวจเฉพาะจำนวนสุดท้าย หรือ `[four]`, `[eight]`, `[profiles]`, `[api35]`, `[privacy]`, `[receiver]`, `[desktop]` ตามต้องการ ส่วน `[app]` รัน Gradle tests และบิลด์ Debug โดยไม่มีการเผยแพร่ ตัวเลือก `[app-ui]` ใช้ AVD เปล่าต่างหาก กับ CA ทดสอบชั่วคราวที่เชื่อถือเฉพาะ loopback ใน Debug และไม่มีการส่งออก APK หรือกุญแจ ค่าเริ่มต้น API 37 เพิ่ม `[ui35]` สำหรับ API 35 หรือ `[ui-both]` สำหรับทั้งสองรุ่น ใน AVD ทดสอบ API 37.0 ใช้ ANGLE software และแถบนำทางสามปุ่มของ Android เพื่อตรวจเมนู Local ไม่มีการปรับเครื่องของผู้ใช้ ข้ามการทดสอบเครื่องจริงและรอบ 30/60/120 นาทีตามคำสั่งเจ้าของ

### การเปิดผังใหญ่และการควบคุมภาระต่อโฮสต์

ใช้ **เปิดจอที่กำลังทำงานทั้งหมด** เพื่อแสดงชุดที่กำลังทำงานและไม่มีผู้ชมรายอื่น โดยไม่เริ่มเกมที่ปิดอยู่ ถ้าแสดง Native เกิน 4 จอพร้อมกัน เครื่องรับจะขอ JPEG สูงสุด 240p ที่ 5 FPS ต่อจอ ลดขนาดหรือ FPS เองได้อีก เมื่อขยายจอระบบจะใช้เพดานเดิมที่เลือกไว้ จำนวนจอที่เปิดพร้อมกันได้ขึ้นอยู่กับ Android และทรัพยากรที่มี

กำหนดงบที่ broker ด้วย `python native/host.py serve --limits native/private/limits.json` ชื่อแต่ละโฮสต์ต้องตรงกับที่อนุมัติ ค่าในตัวอย่างเป็นเพียงตัวเลือกสำหรับเครื่องนั้น

```json
{
  "desk-a": {"displays": 2, "height": 480, "fps": 10, "reserveMiB": 128, "zramMiB": 512},
  "desk-b": {"displays": 1, "height": 720, "fps": 15}
}
```

- นับจอที่กำลังเริ่มและจอที่ซ่อนด้วย ถ้า MemAvailable ต่ำกว่าที่กำหนดหรืออ่านไม่ได้จะไม่เปิดจอใหม่บนโฮสต์นั้น ค่านี้เป็นการตรวจก่อนเริ่ม ไม่มีการจอง RAM ใน Android
- ถ้า RAM ที่เหลือต่ำกว่าเกณฑ์, zRAM ถึงเกณฑ์ หรืออ่านการใช้ GPU ได้ตั้งแต่ 95% ระบบลดเพดานภาพเหลือไม่เกิน 240p และ 5 FPS โดยไม่ปิดแอป สถิติ zRAM และ GPU มาจาก root_monitor.py เมื่อมีและยังสด ตัวอย่างนี้ไม่มีการปรับการทำงานของ SELinux, CPU หรือ thermal
- เพิ่ม `--recover-adb` เมื่อต้องการให้ broker ลองเปิดจอที่หลุดโดยมีผู้รับสิทธิ์ control กำลังรับภาพอยู่ ใช้ ADB serial เดิม ตรวจ sys.boot_completed หลังรอ 2, 3, 5, 10, 15, 20 และ 30 วินาทีตามลำดับ เมื่อระบบบูตพร้อมจะขอเริ่มครั้งเดียวด้วยข้อมูลการอนุมัติเดิม การเปลี่ยนเครื่อง การติดตั้งหรือโปรไฟล์ที่เปลี่ยนไปยังต้องให้เจ้าของอนุมัติใหม่ ไม่เล่นอินพุตซ้ำ การกู้จออาจสร้าง Activity ใหม่
- ใน CI ของสาขานี้เท่านั้น เพิ่ม `[reboot]` ร่วมกับ `[counter] [receiver]` เพื่อรีบูต AVD เปล่าตัวแรกที่เพิ่งสร้างในรอบ Chromium ตรวจ boot ID และการรักษาข้อมูล ไม่สั่งรีบูตผ่าน API ของ broker และไม่มีการปลดล็อกโดยระบบกู้จอ
- การตรวจภาพจำนวนมากใช้ `[counter] [eight] [profiles] [final-only] [grid]` สำหรับ 16 ชุด หรือแทน `[eight]` ด้วย `[nine]` สำหรับ 18 ชุด ตรวจ marker และการเปลี่ยนพิกเซลที่เครื่องรับจริงด้วย Chromium และ WebKit แยกจากการวัดที่ broker ใช้ Counter เท่านั้น

### หลาย broker ในผังเดียวกัน

ให้เจ้าของทั้งสองฝั่งอนุมัติ origin แบบเจาะจง ใช้ HTTPS กับใบรับรองที่เครื่องรับเชื่อถือ เปิดหน้าเว็บของเครื่อง A กรอกรหัสจาก A แล้วเลือกเครื่อง B ในเมนูโฮสต์และกรอกรหัสจาก B แยกกัน เปิดจอที่ต้องการแล้วเลือก **แบ่งหน้าจอ → ทั้งหมด** ใช้เครื่องรับเดียวกันต่อ WebSocket ตรงไปยังแต่ละเครื่อง กำหนดเครื่องเพิ่มด้วยการระบุ `--peer` ซ้ำได้

```sh
# เครื่อง A
python native/host.py serve --bind 192.168.1.20 --cert A.pem --key A.key --peer https://192.168.1.21:8341
# เครื่อง B
python native/host.py serve --bind 192.168.1.21 --cert B.pem --key B.key --receiver-origin https://192.168.1.20:8341
```

อนุญาตเฉพาะเว็บไซต์เครื่องรับที่ไว้ใจให้จัดการรหัสและภาพของเครื่อง B ได้ หน้าเว็บของ A ทำหน้าที่เป็นเครื่องรับทั้งคู่ กุญแจและสิทธิ์แยกตามโฮสต์และโปรไฟล์ B ตรวจ Origin และกุญแจของผู้รับทุกครั้ง ตัว broker A ไม่ส่งต่อรหัสไปยัง B ไม่มี wildcard และไม่อนุญาต HTTP ข้ามเครื่อง หลังเปลี่ยนการตั้งค่าให้โหลดหน้าแรกของ A ใหม่จากเซิร์ฟเวอร์เพื่อรับนโยบายการเชื่อมต่อที่ตรงกัน กรณีไม่ระบุสองตัวเลือกนี้ยังใช้ origin เดียวตามเดิม

ตรวจแยกแบบจำลองด้วย `node web/tests/native-peer-grid.mjs --mock` หรือระบุ AVD สองตัวแทน `--mock` เพื่อใช้ Counter ตัวจริง ใช้ `WUT_RECEIVER_ENGINE=webkit` สำหรับ WebKit ส่วน `native-multihost.mjs` ยังตรวจสองหน้าแยก origin เหมือนเดิม

ชุด unittest บน Linux มี `test_tls_peers.py` ตรวจสองที่อยู่ loopback ต่างกันในเครื่องเดียว ใช้ใบรับรองชั่วคราวที่เครื่องรับทดสอบตรวจจริงทั้ง HTTPS และ WSS ทดสอบสิทธิ์ control กับ view แยกกัน การค้นพบเฉพาะเครื่องที่อนุมัติโดยตรง และการถอนสิทธิ์เฉพาะเครื่อง B โดยไม่มีการเชื่อมต่อไปยังอุปกรณ์จริง
