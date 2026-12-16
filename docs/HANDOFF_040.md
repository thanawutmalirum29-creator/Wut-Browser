# รับงาน Wut Browser 0.4.0 และการทดลองลดขนาด

สถานะ ณ 16 ธ.ค. 2026 เวลา 11.06 น. ไทย ตรวจ GitHub อีกครั้งเมื่อเริ่ม เพราะ Actions ยังทำงานอยู่

## งานเผยแพร่ที่ต้องทำต่อก่อน

- PR #40 ผ่านการตรวจและรวม main แล้วที่ 4f195281d0ab3eda47c0c520b73ccad8f766cc68 ต้นไม้ db91a93d8b949778b638225bf977c43bc51dd0e1 ตรงกับ PR ที่ทดสอบ รหัสรุ่น Android 16 อัปเดตทับ 0.3.9 รหัส 15
- เจ้าของอนุมัติ Stable 0.4.0 ทุกแพลตฟอร์มและเว็บจริงเมื่อผ่านการตรวจ ข้ามเฉพาะการทดสอบ Cloud ต่อเนื่อง 30/60/120 นาที คงชุดสั้น 1, 2, 4, 6, 8 สตรีม อ่าน AGENTS.md, PROJECT_STATUS.md, ROADMAP.md, docs/RELEASE_PIPELINE.md และ docs/UPDATE_CENTER.md ก่อนทำงาน
- รอบ PR ใช้ Android 49708002377, Web 49708002381, Runtime 49708002404 ผ่านแล้ว รอบ main ใช้ [Android 49713327895](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49713327895) กำลังทำงาน Web 49713325547 และ Runtime 49713324997 ผ่านแล้ว ตอนบันทึก Latest ยังเป็น v0.3.9
- ห้ามขยับ main ระหว่างเผยแพร่ ดู workflow Signed Wut Browser release ที่เริ่มอัตโนมัติจาก CI main ตรวจ run จริงก่อนสั่งงานซ้ำ หากติดขัดให้ดู log และหลักฐาน ใช้ระบบ recovery เดิมตามสาเหตุ อย่าลบ tag ร่าง release หรือแทนไฟล์ที่เผยแพร่แล้ว
- ยืนยัน APK ลงนามเดิม ติดตั้งทับผ่าน adb install -r บน API 35 และข้อมูลเดิมยังอยู่ ตรวจ Latest v0.4.0 และ SHA256SUMS โดยต้องมี 24 assets รวม SHA256SUMS ตรวจ ZIP สี่ ABI และเทียบเนื้อหากับ APK รวมด้วย scripts/abi_packages.py ตรวจ receipt สองไฟล์และ Docker image จากนั้นตรวจ commit ที่เปลี่ยน web/production-web.json และ https://wut-browser-web.pages.dev/ ทั้ง sw.js, shell-manifest.json, direct-host.json, wut-update.json และการอัปเดตจากเว็บเดิม กรณีระบบเลื่อนเว็บสำเร็จแล้วอย่าสั่งซ้ำ
- ส่งลิงก์จริงให้เจ้าของเป็นภาษาไทย ครอบคลุม APK, Windows Setup และ Portable, Linux DEB และ AppImage, Web/PWA รวม Safari, Cloud ZIP และ Docker ระบุข้อจำกัดตามจริง ไม่มีผลเทียบ FPS โทรศัพท์จริงและไม่มี Authenticode บน EXE
- คำสั่งอ่านสถานะที่ใช้ได้จากคลังนี้

      gh run view 49713327895
      gh run list --workflow release.yml --limit 5
      gh release view v0.4.0 --json tagName,isDraft,isPrerelease,assets,url
      git fetch origin main
      git show origin/main:web/production-web.json

## งานทดลองของสาขานี้ ห้ามรวมไปกับรุ่นที่กำลังเผยแพร่

เจ้าของอยากติดตั้งเฉพาะส่วนที่ต้องใช้ตอนแรก โหลดส่วนเสริมในแอปเมื่อใช้ครั้งแรก ติดตั้งทับได้และต้องรักษาข้อมูลเดิม โดยไม่ลดความละเอียด คุณภาพ หรือ FPS

- 0.4.0 มี APK รวมและ ZIP แยก CPU แล้ว บิลด์ทดสอบที่ลงนามด้วยกุญแจชั่วคราวใช้ 62,747,960 ไบต์แบบรวม และ 26,788,656 ไบต์ ARM64 หรือ 19,729,405 ไบต์เมื่อบีบ ZIP ยืนยัน DEX, assets และไลบรารีของ CPU เดียวกันตรงกับตัวรวม ห้ามเผยแพร่ไฟล์ที่ลงนามทดสอบ
- ตรวจ libjingle_peerconnection_so.so เทียบกับ APK สาธารณะ 0.3.9 พบ SHA-256 เหมือนกันทุก CPU รวม 48,210,324 ไบต์ เฉพาะ ARM64 ใช้ 12,328,304 ไบต์ (ขนาดใน APK ก่อนบีบ ZIP) ใช้เฉพาะ AndroidTabPublisher ฝั่ง Host ส่งวิดีโอ ส่วนรับภาพทำผ่าน WebView
- สาขา experiment/lean-android-delivery มีต้นแบบเปรียบเทียบ R8 กับ Core ที่กันการประกาศส่งวิดีโอเมื่อไม่มีไลบรารี เปลี่ยน applicationId เฉพาะ trial ป้องกันทับแอปจริง ยังต้องบิลด์ ทดสอบ และออกแบบการติดตั้งส่วนเสริมจริง ยังไม่มีการดาวน์โหลดไลบรารีมาโหลดเอง ตรวจการอ้างอิงและ FileProvider ของ trial ก่อนทดสอบ
- หลัง 0.4.0 เสร็จ แตกสาขาทำงานจากสาขานี้หรือเทียบกับ main ล่าสุด ใช้ JDK 21 Android SDK 36 เก็บ outputs คนละโฟลเดอร์ก่อนบิลด์ถัดไป

      bash gradlew -PwutReleaseSlices=true -PwutLeanTrial=true :app:assembleRelease
      bash gradlew -PwutReleaseSlices=true -PwutCoreOnly=true :app:assembleRelease
      python3 scripts/measure_android_delivery.py /path/to/wut-browser-0.3.9.apk app/build/outputs/apk/release/*.apk

- ทางเลือกที่ควรทดลองคือ feature split ที่ Android PackageInstaller ตรวจด้วย package ID, versionCode และ signer ตรงกัน หรือสร้าง APK เต็มจากข้อมูลเดิมกับส่วนต่างแล้วตรวจ SHA-256 และลายเซ็น APK ทั้งไฟล์ก่อนยืนยันผ่าน Android ทุกครั้ง ห้ามรันโค้ดจากไฟล์ดาวน์โหลดโดยตรง เก็บ fallback APK รวมไว้ ทดสอบฐานออฟไลน์, สิทธิ์ Host, การยกเลิก, เน็ตหลุด, ไฟล์เสีย, ไม่ดาวน์โหลดซ้ำ, การติดตั้งทับพร้อมข้อมูลเกม, WebRTC 15/30 FPS เทียบต้นฉบับ อย่าอ้างประสิทธิภาพเท่าเดิมหากยังไม่มีผลวัด
- ไม่ต้องเปิด PR หรือออก Stable เพิ่มจากสาขาทดลองโดยอัตโนมัติ คำอนุมัติเผยแพร่ที่มีอยู่ครอบคลุม 0.4.0
