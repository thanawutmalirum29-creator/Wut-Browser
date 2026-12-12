# Download integration — exact branch CI

ตรวจรับ13ธันวาคม2026 เวลา06:24น. (Asia/Bangkok). [CI49039388391](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49039388391) **4/4 jobs passed**, source `3c13e85f9ce03090b2793604c055073e6f4f6854`, tree `74668216681aeabfda8888741f937a540eb5d7b0`, local equivalent `92a7dca9c6b503f64d25ccf1efdf84136fa99a89`. Branch `feature/web-local-download-lab`; ยังไม่รวม main/Production.

Chromium198 / Firefox198 / LinuxWebKit197 reported assertions รวม repeated setup/source62ต่อengine; behavior136/136/135รวม407และhost33+16แยกกัน. ไม่ใช้ assertion count เป็นจำนวนฟีเจอร์. Candidate61filesยังเป็น shell15b86338429cde467b7b5721เดิม; baseline54files rebuild pinnedf997และตรง actual f1 artifact16641241867ทุกbyte.

Observed package fetchจริง3ครั้งต่อengine; close/reopenไม่มี fetchหรืองานManagerเพิ่ม และ metadata/data/Workers/offline/manualf1update/actual503→explicitRetryผ่าน. Native root SW request1รายการกับ **synthetic negative metadata controls8รายการ** เป็นคนละขอบเขต: [label-correction.json](label-correction.json) แก้ชื่อ fieldใน receiptเดิมที่ใช้คำผิด โดยไม่แก้ raw/results/ZIPที่ตรึงแล้ว.

ผลเดิม CI49036994367 Firefox107และ global request85 ที่ไม่ทราบinitiator ยังคงFAILED; การรันใหม่ไม่ reproduceหรือพิสูจน์ว่าrequestเดิมมาจากSW. Strict classifierยอมรับเฉพาะ native SW headers+exactpath/method/status/build/servedbytes/hash/MIME และยังปฏิเสธ unknown/missing metadata.

[Root review](ROOT_REVIEW.json) ตรวจ actual4ZIP/424members,511provenance+108rawsourcehashchecks,61candidate+54baselineต่อlaneและครบ100compactentries. [original-evidence.zip](original-evidence.zip) ขนาด1,555,863bytes SHA256 `01a35119e5be90e318d48902936b578fb69208e976e8913f5a4c461369bcb83c`; MANIFESTอธิบายpayloadภายในZIP. ไม่อ้าง physicalSafari/iOS, APK execution, externalcookies หรือgamebenchmark.
