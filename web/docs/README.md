# Wut Browser Web Edition — คู่มือและผลทดสอบ

เอกสารปัจจุบันอยู่บนสาขา `main` ของ Repository เดิม:

- [คู่มือใช้งานภาษาไทย](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/main/web/docs/USER_GUIDE_TH.md)
- [Web Edition overview and setup](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/main/web/README.md)
- [PWA: Safari/iPadOS การติดตั้งและข้อจำกัด](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/main/web/docs/PWA_COMPATIBILITY.md)
- [ไฟล์เกมในเครื่องและการสำรองข้อมูล](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/main/web/docs/LOCAL_LIBRARY_UI.md)
- [Orbit Catch: Runtime และการบันทึกเกมที่สร้างเอง](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/main/web/docs/OWNED_RUNTIME.md)
- [Adaptive Performance: ค่าที่วัดได้และขอบเขต](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/main/web/docs/OWNED_RESOURCE_POLICY.md)
- [การแยกเซสชันของเว็บและ Firefox Containers](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/main/web/docs/SESSION_OPTIONS.md)
- [ผลทดสอบการอัปเดตและการรักษาข้อมูล](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/main/web/docs/PWA_UPDATE_MIGRATION.md)
- [แผนพัฒนาและงานที่ยังเหลือ](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/main/web/docs/PWA_ROADMAP.md)
- [สถานะโครงการและหลักฐาน Android/Web ล่าสุด](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/main/PROJECT_STATUS.md)

เปิดใช้งานที่ [wut-browser-web.pages.dev](https://wut-browser-web.pages.dev/)
ข้อมูลของ Wut อยู่ในอุปกรณ์ของผู้ใช้ การเปิดเกมภายนอกเชื่อมต่อเว็บไซต์เกมโดยตรง
ไฟล์ที่นำเข้าในคลังจะไม่ทำงานเอง และการเก็บ APK ไม่ได้ทำให้รันแอป Android ได้

ผล Linux WebKit automation แยกจาก Safari บน iPhone/iPad และ PWA ที่ติดตั้งจริง
สถานะการรองรับบนอุปกรณ์ต้องอ่านตามหลักฐานในคู่มือและรายงานแต่ละรายการ
หน้า Settings มีวิธีเพิ่มไปยังหน้าจอโฮมและหน้าตรวจสอบอุปกรณ์สำหรับผู้ใช้

## English

Use the linked `main` documents for current capabilities, installation guidance,
local saves, backups, tested engine versions and remaining limitations. This
directory remains reachable from existing shipped app versions; historical files
in this branch are not the current release status. The included owned sample,
external website launcher and separately published runtime experiments have
different capabilities and evidence. None implies a general APK/Roblox runtime
or independent third-party cookie stores inside an ordinary PWA.
