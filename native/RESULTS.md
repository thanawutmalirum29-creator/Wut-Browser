# ส่งต่องาน Wut Native Multi-Instance ให้ AI ตัวถัดไป

**WIP ยังไม่ผ่านตรวจรับ** พัฒนาต่อบน `work/native-multi-instance` จาก main `fccfb0937da4ca6ca5a133100824e95a98e056f2` เท่านั้น อ่าน AGENTS.md, PROJECT_STATUS.md, ROADMAP.md, docs/RELEASE_PIPELINE.md และ [คู่มือ](README.md) ก่อนเริ่ม ตรวจ PR, release และ recovery ใหม่ทุกครั้ง ห้าม merge, tag, publish หรือเปลี่ยน production pin จนมีหลักฐานและเจ้าของอนุมัติ รุ่นฐาน Stable 0.5.6 code 32 dev.wut.browser มีหลักฐาน version-and-signer-continuity.json ตรงกับ 0.5.5 ห้ามเปลี่ยนคีย์ ระบบอัปเดต ข้อมูลหรือ Local/Cloud เดิม

## ผลที่ได้ก่อนส่งต่อ

- บิลด์ native/build.sh ด้วย JDK 21 และ Android SDK 35 ผ่าน ได้ bridge.jar และ Counter APK สำหรับทดสอบแยกจากแอปหลัก ติดตั้ง Counter บน AVD Android 11 x86_64 ด้วย adb install --no-incremental สำเร็จ การเปิดแอปบนจอเสมือนยังไม่ยืนยัน
- Python 3.12 unittest ผ่าน 9 รายการ ครอบคลุมแค็ตตาล็อก การตัดสิทธิ์ ลายเซ็นเครื่องรับ การเลือกเป้าหมาย 18 ชุดจำลอง และ WebRTC H.264 แบบซอฟต์แวร์
- Web build ผ่าน ทดสอบ web/tests/native.mjs กับ mock_broker.py ผ่าน Chromium (JPEG fallback) และ WebKit (WebRTC จอแรก แล้วบังคับ JPEG สำหรับตาราง) รวม 16 ภาพจำลอง 8 โฮสต์จำลอง ตรวจเปลี่ยนผัง อินพุต พักภาพ และเปิดแท็บเดิมหลังยืนยันสิทธิ์ซ้ำ
- ระหว่างพัฒนาทดสอบ multi-quality.mjs ผ่านทั้งสองเอนจินด้วยข้อมูลจำลอง และ test:tabs ผ่าน Chromium ควรรันซ้ำที่ commit ที่จะตรวจรับ
- **Not Tested** สำหรับการรัน Android จริงครบวงจร 1/2/4/8/12/16+ ชุด ความคงอยู่ของบัญชี แยกอินพุต การหลุดของโฮสต์เดียว อัตราเฟรมจริง RAM/PSS อุณหภูมิ ความหน่วง จำนวนเกมหยุด ฮาร์ดแวร์เข้ารหัส รูท มือถือปกติ iPad จริง Wolvesville และรอบ 30/60/120 นาที ห้ามอ้างผลจำลองเป็นผลเกม

## คำสั่งทำต่อ เริ่มที่ Phase 2

1. ตรวจ native/android/Bridge.java, Controls.java, Video.java และ native/runtime.py ให้ Counter บน AVD ที่มี KVM หรือเครื่องทดสอบที่ปลดล็อกแล้วแสดงภาพจริงหนึ่งจอก่อน ใช้ native/qualify.py ตามคู่มือ รันบน Counter เท่านั้น เครื่อง Cloud เดิมไม่มี /dev/kvm ใช้ TCG ช้ามาก มี Android watchdog รีสตาร์ต system_server ระหว่างบูตและติดตั้ง หลีกเลี่ยง incremental install ตัวช่วยรุ่นแรกเจอ SecurityException จาก Settings.Secure จึงเปลี่ยนเป็น UUID ของเครื่องใน /data/local/tmp ต้องยืนยันผลใหม่ หากใช้เครื่องเดิมตรวจ /workspace/scratch/again*.log และ probe*.log ก่อน ห้าม commit ข้อมูลเครื่อง กุญแจ token หรือ APK
2. ยืนยันสองชุดด้วยโปรไฟล์คนละ user หรือ AVD ที่มี userdata คนละชุด เก็บ marker, launch ID, frames และ touch counters ก่อน/หลังสลับผัง พักภาพ ปล่อยปุ่ม หลุดเครือข่าย และ restart ตรวจหน้าต่างซ้อน FLAG_SECURE จอล็อก และ race ตอนเปลี่ยนแอป โดยเฉพาะ API 30 ที่ไม่มี targeted UID ปฏิเสธเมื่อไม่มั่นใจ ห้ามส่งกลับจอหลัก
3. ต่อ Phase 3–6 ทดสอบ Android → broker → PWA จริง วัดการจัดสรร MediaCodec พร้อมกันและ fallback ทดสอบหลายโฮสต์จริงและกู้การเชื่อมต่อ เพิ่มการตรวจ ANR และงบทรัพยากรตามเครื่อง ปัจจุบันต้องเตรียมโปรไฟล์/VM เอง ใช้ ADB และ broker เดียว ฝั่งรูทมีเพียงตัวอ่านสถิติแยก ยังขาดการจัดการโปรไฟล์และทรัพยากรด้วยบริการรูทเต็มรูปแบบ การดับแผงจออย่างปลอดภัย และการเชื่อมกับ UI ของแอป Android/desktop โดยตรง
4. ขยาย 1/2/4/8/12/16+ ตามทรัพยากรจริงและทดสอบ 30/60/120 นาที บันทึกผลแยกรุ่นเครื่อง จำนวนเกม จำนวนภาพที่ส่ง และตัวเลขตามเกณฑ์ด้านบน ระบุ Not Tested หากขาดหลักฐาน ทดสอบ Wolvesville ด้วย APK ทางการเมื่อมีสิทธิ์เท่านั้น ห้ามแก้เกม เล่นอัตโนมัติ สมรู้ร่วมคิด หรือข้ามกลไกป้องกัน ไม่ปิด thermal หรือ SELinux
