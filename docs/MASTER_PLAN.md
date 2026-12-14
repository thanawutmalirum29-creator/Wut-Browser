# แผนพัฒนาและเกณฑ์ส่งมอบ Wut Browser

ปรับตามคำสั่งเจ้าของ 14 ธันวาคม 2569 เก็บรายละเอียดตามลำดับที่ได้รับ ตรวจสถานะล่าสุดจาก [Actions](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions), [PR](https://github.com/thanawutmalirum29-creator/Wut-Browser/pulls) และ [HANDOFF](../HANDOFF.md) ก่อนลงมือ งานในเอกสารนี้เป็นข้อกำหนด รายการใดมีผลทดสอบแล้วให้ดูหลักฐานที่ผูกกับ commit นั้น

## งานเดิม

พัฒนาแอป Android, Desktop, Cloud Host และ Web ให้เชื่อมต่อกันได้ครบ แก้ปัญหาที่พบ ออกรุ่นใหม่ ทยอยบันทึกโค้ดพร้อมผลทดสอบลง GitHub บ่อย ๆ ให้คนอื่นทำต่อได้เมื่อโควตาหมด รายงานเปอร์เซ็นต์แยกตามฟีเจอร์ บอกสิ่งที่แก้ สิ่งที่ยังต้องพัฒนา สถานะทดสอบ และสถานะเผยแพร่

เก็บ [ข้อกำหนด CI เดิม](https://github.com/thanawutmalirum29-creator/Wut-Browser/issues/3), [Roadmap](../ROADMAP.md), [การนำผลทดสอบมาใช้ซ้ำ](CI_REUSE.md), [Release Pipeline](RELEASE_PIPELINE.md) และ [มาตรฐาน Wut Keyboard](KEYBOARD_OVERLAY.md) ไว้ร่วมกัน ห้ามทำให้ข้อมูลเดิมหาย

## รายละเอียดงานทั้งหมด

1. [พัฒนา Browser การเชื่อมต่อ ตัวติดตั้ง Adaptive Multi-Screen, Update Center, การทดสอบ และการจัดสาขา](plan/01-browser-release.md)
2. [Smart Streaming และ Universal Host รวมเกณฑ์รับงานทั้ง 14 ข้อ](plan/02-streaming-host.md)
3. [Android Always-On Host และการกู้คืนอัตโนมัติ พร้อมเงื่อนไขการหยุด](plan/03-android-recovery.md)
4. [การรับช่วงและพัฒนาต่อเนื่องด้วยทีม AI Agents ตาม Master Task ล่าสุด](plan/04-autonomous-development.md)

## ลำดับการส่งมอบและข้อจำกัด

| ขั้น | สิ่งที่ต้องตรวจ |
| --- | --- |
| แก้ปัญหาเดิม | ยืนยันว่า #30 สืบต่อ #29 ตรวจ QR, Windows failover, Web 0.3.6, Android 0.2.1 และผลทดสอบรอบยาว แยกรุ่นที่ทดสอบไว้จากงานระหว่างพัฒนา |
| Smart Streaming | งบระดับ Client, โฟกัสภาพอิสระจากการควบคุม, โหมดภาพ, สถิติและโปรไฟล์ ทดสอบหลายจอ หลาย Host และเครือข่ายช้า |
| Update Center | Stable และ Preview ภายใต้ Origin เดิม ตรวจความเข้ากันได้ ความสมบูรณ์ การคงข้อมูล และย้อนรุ่นเมื่อผู้ใช้เลือกเอง |
| Universal Host | ให้ความสำคัญ Android ก่อน รวมการกู้คืนและ Dashboard ต่อด้วย Windows, Linux, QR, HTTPS/WSS และ Relay ที่เจ้าของอนุญาต |
| Preview | แยกผล Preview ออกจาก Production เก็บรุ่นที่ใช้งานได้และ Wut Keyboard ตรวจติดตั้งทับและเกณฑ์ทดสอบตามช่องทาง |
| อุปกรณ์จริง | ตรวจ VPS ใหม่ที่ได้รับอนุญาต iPad โทรศัพท์จริงและเครือข่ายจริง แยกผลจากเครื่องจำลองและ loopback ไม่รับรองผลเว็บไซต์ภายนอกโดยไม่มีหลักฐาน |
| Stable และส่งต่อ | เผยแพร่เมื่อเกณฑ์ครบ ตรวจไฟล์ เว็บไซต์และ WutOS ตรวจประวัติ สาขา Deployment และ PR ทีละรายการก่อนลบเฉพาะสาขาที่ไม่จำเป็น เก็บ Tags และ Releases |

ไม่ใช้ IP ของ VPS เดิม ไม่เช่าเครื่องหรือเปิด Public Relay เอง ไม่สร้าง Cloud Phone หรือ Cloud PC ไม่เลี่ยงการยืนยันตัวตน ไม่เปลี่ยน Production ก่อนผ่านเกณฑ์
