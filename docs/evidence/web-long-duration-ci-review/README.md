# Long-duration CI preparation — not a completed duration result

13 ธันวาคม 2026 (Asia/Bangkok)

โค้ดทดสอบใหม่ตรวจ actual30/60/120minutes ของ owned Orbit Catch เท่านั้น แยกจาก30minute local soak เดิมที่ยังรันอยู่ ไม่เปลี่ยน product หรือยกเลิก job เดิม Root และ independent reviewer ตรวจ source, strict input guards30กรณี, YAML, source hashes และ actual shell exit7/stderr propagation แล้ว ดู [ROOT_REVIEW.json](ROOT_REVIEW.json) และ [peer-review.json](peer-review.json)

ชุดนี้เก็บ raw preflight checks, reproducible guard/visibility scripts และ original peer receipt ครบ การลองสลับสองหน้าของ headless Chromium จริง **ไม่ทำให้เกิด hidden transition** จึงไม่ถือว่า hidden-event negative control ผ่าน ไม่สร้าง event หรือแก้ Page Visibility API เพื่อให้ได้ผลที่ต้องการ ตัว gate มี passive native visibility witness และปฏิเสธ hidden/overflow ที่สังเกตได้จริง แต่ไม่รับประกัน OS scheduling หรือ event-delivery completeness

เอกสาร LONG_DURATION_TESTING.md หลัง review แก้เพียงประโยคอธิบาย concurrency ว่าไม่ยกเลิก active run อัตโนมัติ โดยไม่รับประกันว่าจะเก็บ pending run ทุกอัน ฉบับที่ reviewer อ่านเก็บใน reviewed-LONG_DURATION_TESTING.md ส่วน harness/helper/workflow ตรง reviewed bytes ทุกไฟล์

ขณะ checkpoint นี้ **ยังไม่มีผล actual CI duration** และไม่ถือ30input guardsหรือsyntax/YAMLว่าเป็นผลsoak ต้องตรวจ raw report, elapsed monotonic time, saves, Worker identities, source/build และ artifact หลังจบก่อนประกาศผล ไม่ทดสอบเว็บเกมภายนอก และไม่อ้าง physical Safari/iOS, background survival, crash recovery หรือ RAM/FPS/GPU benchmark
