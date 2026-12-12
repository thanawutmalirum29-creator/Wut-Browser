# Wut Browser — Roadmap และเกณฑ์เผยแพร่

อัปเดต 13 ธันวาคม 2026 (Asia/Bangkok) ตามคำสั่งเจ้าของโครงการ เลข Web version เป็นเป้าหมายที่ปรับได้ตามผลตรวจจริง ไม่ใช่การประกาศว่าฟีเจอร์พร้อมแล้ว

Checkpoint Android ล่าสุด: PR #5 รวมที่ main `1ca8f4f3b9d9d46c5ef9512f14877ec329b54e63` แล้ว แต่ exact-main CI `49010665795` พบ WebView124 แสดงปุ่มของ fixture ในภาพแต่ไม่ส่ง HTML descendants ให้ accessibility ใน API35 จึงแก้เฉพาะตัวสังเกตปุ่มและตรวจ trusted physical gesture อย่างเข้มงวดหลัง peer review Build ของ test ใหม่ผ่านแล้ว; API35/37 บน source สุดท้ายและ signed upgrade ยังเป็นงานถัดไป ห้ามใช้ PR CI เก่าหรือ local compilation แทน release gate ดู [รายละเอียดพร้อม SHA256](docs/evidence/v0.1.3-main-api35-popup-observer.json)

## ลำดับที่ต้องรักษา

1. Android v0.1.2 เผยแพร่ preview พร้อม signed APK และหลักฐาน in-place update แล้ว เก็บ release เดิม
2. Android v0.1.3: รักษา Independent Sessions พร้อม Popup/Login return, Fullscreen สองแบบ, ยกเลิก hard tab cap และ Adaptive Performance รัน full API35/37 และ production-signed upgrade ก่อนเผยแพร่ ฟีเจอร์ปิดซูมถูกเจ้าของยกเลิกเมื่อ13ธันวาคม ไม่เป็น release gate
3. Web v0.1.0: รักษาเว็บไซต์ Cloudflare ปัจจุบัน รวม PR4 หลัง Android exact-main/release gate จบ ตรวจ main deployment/HTTPS/PWA/static bytes และจัด release evidence ให้ครบ
4. พัฒนา Web/PWA ช่วงถัดไปบน branch แยก งานที่ไม่กระทบ Android ทำขนานได้ แต่ไม่ปะปน source/release evidence

## Web PWA และ Local Virtual Game Platform

| รุ่นเป้าหมาย | ความสามารถ | เกณฑ์ก่อนประกาศรองรับ | สถานะ ณ checkpoint |
| --- | --- | --- | --- |
| Web0.1.1 | Safari/iPadOS PWA compatibility: A2HS ไทย/อังกฤษ, standalone, safe area, orientation, icons, offline shell, manual update และ owner diagnostics | Chromium/Firefox/WebKit automation แยกผล; อุปกรณ์ iPhone/iPad/macSafari/installed PWA ที่ไม่ได้เข้าถึงระบุ Not Tested; ไม่มีปุ่มติดตั้งหรือสถานะสำเร็จปลอม | เริ่มพัฒนาบน feature/web-ios-pwa-v0.1.1 |
| Web0.1.2 | Local Virtual File System/Game Library: OPFS เมื่อรองรับ, IndexedDB fallback, owned runtime/files/saves, quota estimate, per-game deletion, cache management, backup/import | ทดสอบ bytes/hash, namespace isolation, reopen, interrupted writes, migration, backup validation; ไม่รับประกัน OS eviction/restartเครื่องหากไม่มีผลทดสอบจริง | รอ implementation แยกต่อจาก compatibility |
| Web0.1.3 | Virtual Profile/Multi-instance Research | cookies, localStorage, IndexedDB, CacheStorage, Service Worker ทดสอบจริงต่อ origin/install context; แยก Wut namespaces ออกจาก external-game cookies | รอ controlled harness และอุปกรณ์จริง; Firefox container prototype มีหลักฐานแยกเดิม |
| Web0.2.0 | โมดูล WebAssembly Game Runtime ใช้ทรัพยากรอุปกรณ์ | โปรแกรม/เกมที่ได้รับอนุญาต, ตรวจ capabilities/asset integrity, worker lifecycle, input/audio/save/restore; WASI capabilities จำกัดตาม implementationจริง | ยังไม่ได้พัฒนา |
| Web0.3.0 | WebGL/WebGL2/WebGPU ที่รองรับและ Adaptive Resource Scheduler | วัด frame timing ของ owned runtime, foreground/background, quota/CPU/RAM hints เท่าที่ API ให้; ไม่สร้าง GPU/thermal/game FPS ปลอม | Launcher performance modes มีแล้ว; runtime scheduler ยังไม่ได้พัฒนา |
| Web0.4.0 | Virtual Application Runtime Prototype/Android-emulation feasibility | รันโปรแกรมที่มีสิทธิ์จริงพร้อมหลักฐาน; การเก็บ APK ไม่เท่ากับรัน APK; ไม่ข้าม DRM/anti-cheat/device integrity | ยังไม่ได้พัฒนา; ความเป็นไปได้ยังไม่ยืนยัน |
| Web0.5.0 | Game compatibility/platform integration | ทดสอบ Wolvesville login/popup/audio/render/background และเกมที่ได้รับอนุญาต; Robloxตรวจช่องทางทางการก่อน; ไม่ประกาศรองรับจากหน้าโหลดอย่างเดียว | Wolvesville external launcher ใช้ได้ในขอบเขตเปิดลิงก์; gameplay/authยังไม่ยืนยัน; Wutยังไม่รองรับ Roblox runtime; ทางการมี Web Play Beta สำหรับ Chrome บน Windows/macOS/Android แต่ยังไม่รองรับ iPhone/iPad |

## งานร่วมในแต่ละช่วง

- หลายเกมใน iPad: 2/4 panes ของ runtime/หน้าเว็บที่อนุญาต, ปรับขนาด, รักษา document เมื่อสลับ, fullscreen ปกติ/มี tab strip, keyboard/mouse/trackpad/touch; ไม่รับประกัน third-party iframe หรือ OS background survival
- Storage: ข้อมูลอยู่ใน origin ของ Wut ไม่มี backend กลาง; ขอ persistent storage เฉพาะ API ที่มีและแสดงผลจริง; แจ้ง quota estimate/unsupported/eviction ตามจริง; สำรองข้อมูลผู้ใช้เลือกเอง ไม่ uploadข้อมูลเกม
- Isolation: ต้องแยก cookies/session/storage ของ external game ออกจาก namespace/file tree ของ Wut การเพิ่ม PWAหลายไอคอนยังไม่ใช่หลักฐาน cookie-store isolation
- Runtime: ตรวจ WASM, SIMD, Workers, WebGL1/2, WebGPU, SharedArrayBuffer/cross-origin isolation, WebAudio, Gamepad และ touch ก่อนใช้งาน โมดูลที่ยังไม่ implement ต้องแสดง unavailable ไม่สร้างปุ่มที่อ้างว่ารันได้
- QA: independent Android/Web CI; test shardingตามทรัพยากรจริง, ไม่ยกเลิกงาน build/test/release เดิม; offline launch, update migration, persistence, crash recovery, fullscreen/multitasking และ memory pressure เท่าที่สภาพแวดล้อมพิสูจน์ได้
- Deployment: Cloudflare Free static assets เท่านั้น; preview/productionแยก, ย้อนกลับไป deployment เดิมได้, ตรวจไฟล์ runtime/hashก่อนใช้; ไม่แก้โปรเจกต์อื่น ไม่สร้าง KV/database/Durable Objects/paidบริการ

## สถานะและแหล่งหลักฐาน

[PROJECT_STATUS.md](PROJECT_STATUS.md) บันทึก source/branch/commit/run/artifact/ข้อผิดพลาดและขั้นถัดไป [docs/UPDATES.md](docs/UPDATES.md) ระบุ Android release gate ปัจจุบัน ทุก release ต้องเชื่อมผลกับ sourceที่เผยแพร่จริงและรักษาผลล้มเหลวเดิมไว้ Real Google login/แมตช์เกม/Safariอุปกรณ์จริงที่ไม่ได้รันต้องแสดง Not Tested อย่างชัดเจน

## ผลตรวจช่องทางทางการล่าสุด — Roblox

วันที่13ธันวาคม2026 ตรวจ [Roblox Web Play Beta](https://en.help.roblox.com/hc/en-us/articles/56268653893524-Play-Roblox-in-Your-Web-Browser-Web-Play-Beta) และ [ประกาศ Public Beta วันที่1ธันวาคม2026](https://devforum.roblox.com/t/web-play-public-beta-now-rolling-out/5011667): ช่องทางทางการรองรับ Chrome บน Windows/macOS/Android ตามสิทธิ์บัญชีและอุปกรณ์ ผู้ใช้กด Play in browser จากเว็บ Roblox เอง ขณะนี้ Roblox ระบุว่ายังไม่เปิดบน iPhone/iPad/Safari ดังนั้นการเพิ่ม Wut ไป Home Screen ไม่ทำให้ช่องทางนี้รองรับ iOS โดยอัตโนมัติ Wut ยังไม่ได้ทดสอบบัญชี/เกม Roblox จริงและไม่แก้ eligibility, browser identity หรือ security controls

สำหรับพื้นที่จัดเก็บใช้ [นโยบาย WebKit](https://webkit.org/blog/14403/updates-to-storage-policy/) และ [OPFS ของ WebKit](https://webkit.org/blog/12257/the-file-system-access-api-with-origin-private-file-system/) เป็นข้อจำกัดตั้งต้น แต่เลือก backend จาก API ที่ตรวจพบจริงและทดสอบ readback ไม่ใช้หมายเลข Safari เป็นหลักฐานว่าการเก็บข้อมูลสำเร็จ ค่า quota เป็นค่าประมาณและอาจถูก OS/browser ล้างได้
