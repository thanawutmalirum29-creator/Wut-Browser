# Actual CI browser-process crash recovery

ตรวจรับ 13 ธันวาคม 2026 เวลา 06:24 น. (Asia/Bangkok) จาก [CI49039291484](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49039291484), source `1b1a2ab7984c75866d8850db7ef02bf2f6ff71de`, tree `0cd5939608920383c9cbeb0498b8dc15e359b36e`.

**ผ่าน 78 assertions** บน actual Ubuntu runner, Chrome158.0.8127.88. ก่อนเข้า product ทั้งสองโปรเซสมี native sandbox status จริง: Namespace/PID/Network/Seccomp-BPF ผ่าน โดยไม่เปลี่ยน launch arguments, permissions หรือ kernel settings. มี native UI 7 rows และ process identity ครบใน [raw report](report.json); ไม่ใช่การตรวจ kernel ทุก thread.

หลังยืนยัน native Library4 และ VFS3 transactions พร้อม OPFS write แล้ว ส่ง SIGKILL ให้เฉพาะ owned child หนึ่งครั้ง เปิดโปรเซสใหม่ด้วย profile/originเดิม และอ่าน definitions/notes2รายการ/package/ไฟล์256bytes ตรงทุกbyte. หลัง recovery ต้องกด Run ใหม่จึงเกิด Hello Worker; ไม่อ้างกู้ live heap.

Distribution54files ตรงกับ f1 ของ actual main artifact16641241867. [Root review](ROOT_REVIEW.json) ตรวจ freshAPI, original79ZIPmembers, exactbytes/source, native sandbox observations และ compactZIP100%แล้ว. [original-evidence.zip](original-evidence.zip) มี96payload+MANIFEST ขนาด476,524bytes SHA256 `2e8ad2be811f5bbd883aef9e48527a5bc8770c0b3073f872ed20e685c4e7c9ca`. MANIFESTในโฟลเดอร์นี้อธิบายไฟล์ภายในZIP ไม่ได้อ้างว่า payloadทั้งหมดถูกแตกข้างREADME.

ประวัติ CI49037596020/49037939115 ที่หยุดก่อน browser และ local pre-CDP socket failure6assertions ยังคงเป็นFAILEDบน branch `feature/web-crash-recovery-ci`. Local78เดิมไม่มี positive native sandbox-UI witness จึงไม่ใช้แทน CIใหม่นี้. ไม่อ้าง OS reboot, power loss, uncommitted write durability, physical iOS หรือบัญชีเกมภายนอก.
