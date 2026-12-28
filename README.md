# Wut Browser

## งานเตรียมรุ่นถัดไป · Hay Day และ WutFlow (ยังไม่เผยแพร่)

โฮสต์ Android 14 ขึ้นไป ใน **แชร์แอปให้เครื่องนี้ → เลือก Hay Day** ระบบเสนอเลือก WutFlow ทางการที่ติดตั้งคู่กันโดยอัตโนมัติ สามารถยกเลิกติ๊กก่อนยืนยันได้ สิทธิ์เก่าต้องยืนยันรายการใหม่เพื่อรวม WutFlow เปิดหน้าต่างลอย W จาก WutFlow ตามปกติบนโฮสต์ แล้วเปิด Hay Day ในแท็บเว็บเดิม ระบบจะตรวจหน้าต่าง W ที่มองเห็นอยู่บนจอเดียวกันและรวมภาพจากหน้าต่างที่อนุญาตเท่านั้น รองรับการแตะ กดค้าง และลากด้วยสิทธิ์ควบคุม ไม่ส่งภาพทั้งเครื่อง ไม่ให้สิทธิ์แอปอื่น และไม่เปิดบริการ WutFlow หรือขอสิทธิ์แทนเจ้าของ

ยังต้องทดสอบภาพจากหน้าต่างลอยจริงบน Redfinger ผ่าน Web Edition รวมถึงตำแหน่งหลังหมุนจอ การลาก และการเปิดปิด W ก่อนเผยแพร่ รุ่นนี้ยังไม่ได้เพิ่ม multi-touch ให้เส้นทางแชร์แอปเดิม ดู [แผนตรวจรับ](docs/WUTFLOW_OVERLAY_TH.md)

## 0.6.3 · คงผังหลายจอเมื่อใช้ปุ่มเกม

กด **เริ่มเกม** หรือ **เล่นกับเพื่อนอีกครั้ง** ได้ในผังเดิม บน Android เปิด **เมนู → เครือข่ายและตรวจการเชื่อมต่อ** เพื่อเทียบข้อผิดพลาดของจอ Local ในช่วง 60 วินาทีล่าสุด [วิธีใช้และอัปเดต](docs/RELEASE_NOTES.md)

## 0.6.2 · ศูนย์เกมและแถบคุมหลายจอ

กดปุ่ม **ทุกจอ** บนแถบแท็บเพื่อดูหลายจอพร้อมกัน หรือเลือก **แบ่งหน้าจอ** เพื่อจัดชุดใหม่ แสดงยอดคำขอย้อนหลัง 60 วินาทีแยกระหว่างเครื่องรับกับ WebView บน Android ดู[วิธีใช้งานและอัปเดต](docs/RELEASE_NOTES.md)

## 0.6.1 · กลับมาเปิดแท็บเดิมและหาปุ่มบล็อกโฆษณา

แตะปุ่มลอยสี่ช่องเพื่อเปิดหรือปิด **บล็อกโฆษณาภายนอก** หรือกดเฟืองข้างปุ่มโหลดใหม่เพื่อเปิดตั้งค่า บน iPad ควรอัปเดตผ่านหน้าต่างเดิมที่ยังเชื่อมกับโฮสต์ แล้วรอแท็บออนไลน์ก่อนปิดแอป ดู[วิธีคืนแท็บและข้อจำกัด](docs/RELEASE_NOTES.md) · [ดาวน์โหลด Stable](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest)

## 0.5.7 · จัดหลายจอจาก Android ของคุณ

เชื่อม Android, Desktop และ Web/PWA กับ [โฮสต์ Native](native/README.md) ที่คุณตั้งค่าเอง เลือกหน้าต่างเดียวหรือหลายจอ สลับผังและพักภาพรายจอได้ [ผลตรวจด้วย Counter บน Emulator](native/RESULTS.md) ครอบคลุม 18 ชุด จำนวนจอที่ใช้ได้จริงขึ้นกับโฮสต์และแอป ดู [วิธีเริ่มต้น](docs/RELEASE_NOTES.md)

## 0.5.6 · ปรับความละเอียดขณะเล่น

แตะตัวเลขข้างเมฆบน [เว็บ](https://wut-browser-web.pages.dev/) แล้วเลือกความละเอียดรายจอ เลือกบางจอ หรือปรับทั้ง 8 จอที่เห็นพร้อมกันได้ทันที กดแท็บค้างเพื่อเปลี่ยนชื่อ ปักหมุด หรือย้ายจอโดยคงเกมเดิม ดู [วิธีใช้และข้อจำกัดของ 0.5.6](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.5.6)

## 0.5.5 · เล่นเกมที่แชร์ในแท็บเดิม

ผู้รับเลือกเกมได้จากหน้าว่างหรือเมนู **+** รายการอัปเดตตามสิทธิ์ของแต่ละเครื่องโดยไม่ต้องสแกน QR ซ้ำ โฮสต์ Android 14 ขึ้นไปรับการแตะ กดค้าง และลากด้วยนิ้วเดียวในเกมที่อนุญาต ดู[วิธีใช้และข้อจำกัด](docs/RELEASE_NOTES.md)

## 0.5.4 · แท็บใหม่บน iPad และทางลัด Wolvesville

แตะ **เล่น Wolvesville** บนหน้าว่างหรือหน้าสร้างแท็บเพื่อเปิดเกม หรือแตะ **สแกน QR** เพื่อจับคู่แบบเต็มจอ เมื่อแชร์แอป Android ให้เปิดแอปนั้นบนโฮสต์และเลือกสิทธิ์ควบคุมแยกตามเครื่องรับ [วิธีเปิดแอปและแก้หน้ารอ](docs/RELEASE_NOTES.md) · [เปิด Wut Browser](https://wut-browser-web.pages.dev/) · [ดาวน์โหลด Stable](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest)

## 0.5.3 · ขนาดเกมรายแท็บและการแชร์แอป

เลือกขนาดเกมแยกแต่ละแท็บ จัดผังและสลับแท็บจากปุ่มลอยบน Web/PWA ได้ โฮสต์ Android 14 ขึ้นไปเลือกแอปและเครื่องรับที่จะให้ดูหรือควบคุมได้ การควบคุมขึ้นอยู่กับปุ่มที่แอปเปิดให้ Android เข้าถึง

เปิด **Cloud Host** ที่เครื่องส่ง แล้วเลือก **สแกน QR** บน [เว็บหลัก](https://wut-browser-web.pages.dev/) หรือแอปเครื่องรับ ระบบเลือกโฮสต์ให้เมื่อจับคู่สำเร็จ เก็บ QR แบบใช้ซ้ำไว้เป็นส่วนตัวและเพิกถอนสิทธิ์แยกตามเครื่องได้ ดู [วิธีใช้และอัปเดต](docs/RELEASE_NOTES.md) และ [ดาวน์โหลด Stable](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest)

## 0.5.1 · ตรวจปุ่มเกมโดยคงขนาดหน้าเดิมบน Android

เมื่อใช้คำสั่งด่วน แอปจะขยายภาพชั่วคราวโดยคงขนาดหน้าเกม รอภาพนิ่งก่อนแตะ และให้เวลาปุ่ม **เข้าร่วม** ปรากฏหลังเปิดซอง หากต้องการดูว่าแต่ละจอพบปุ่มอะไร ให้แตะ **ดูผล** ด้านบน หรือเปิดปุ่มตารางสีม่วงแล้วเลือก **ผลคำสั่งล่าสุด**

[วิธีใช้และอัปเดต](docs/RELEASE_NOTES.md) · [ดาวน์โหลด Stable](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest)

## 0.5.0 · แชร์จอเกมเดิมและขอจอเพิ่มจากโฮสต์

เลือกแชร์จอ Wolvesville ที่เปิดอยู่บน Android ให้เครื่องที่จับคู่ เครื่องรับดูจอเดิมได้โดยใช้เซสชันที่โฮสต์ เมื่อเลือกให้แตะได้ เครื่องรับส่งคำขอเพิ่มเซสชันให้โฮสต์อนุมัติได้ด้วย แอปปรับเกมให้พอดีแต่ละช่อง และตรวจจอที่อาจมีเส้นหรือรอการยืนยันด้วยตัวเอง

[วิธีแชร์และตรวจจอ](docs/RELEASE_NOTES.md) · [ดาวน์โหลด Stable](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest)

## 0.4.9 · ตรวจปุ่มเกมทีละจอบน Android

เลือกคำสั่งจากปุ่มตารางสีม่วง แอปจะขยายจอในผังทีละจอ แสดงลำดับที่กำลังตรวจ แล้วคืนผังเดิมเมื่อเสร็จ ครอบคลุมทุกแท็บ Wolvesville ที่เปิดอยู่ รวมแท็บที่ซ่อนและพักไว้ แม้เปิดเกิน 8 แท็บ

ดู [วิธีใช้ปุ่มเกมและอัปเดต](docs/RELEASE_NOTES.md) หรือ [ดาวน์โหลด Stable](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest)

## 0.4.8 · Stable ทุกแพลตฟอร์ม

ปุ่มเกมบน Android ตรวจทุกแท็บ Wolvesville ที่เปิดอยู่ รวมจอ Local และ Cloud ที่ซ่อนอยู่หรือพักไว้ กด **รับคำเชิญ** เพื่อเปิดซองแล้วแตะ **เข้าร่วม** โดยจอหน้าสุดยังอยู่ที่เดิม

ดู [วิธีอัปเดตและการใช้ปุ่มเกม](docs/RELEASE_NOTES.md) หรือ [ดาวน์โหลด Stable](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest)

## 0.4.7 · Stable ทุกแพลตฟอร์ม

เปิด [เว็บหลัก](https://wut-browser-web.pages.dev/) จากไอคอนเดิม เลือก **ตั้งค่า → ตรวจการอัปเดต → อัปเดตหน้านี้** แล้วกดยืนยัน ใน 0.4.6 ให้เลื่อนลงไปที่ส่วนติดตั้ง เมื่อขึ้น 0.4.7 ปุ่มจะอยู่ด้านบน พร้อมเลขบิลด์สำหรับการแก้ไขภายในรุ่นเดิม

ดู [วิธีจับคู่ QR และอัปเดตแต่ละแพลตฟอร์ม](docs/RELEASE_NOTES.md) และตรวจ [รุ่นที่เผยแพร่ล่าสุด](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest)

## 0.4.6 · Stable ทุกแพลตฟอร์ม

ใช้ [เว็บหลักและ PWA](https://wut-browser-web.pages.dev/) หรือ [ดาวน์โหลดรุ่น 0.4.6](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.4.6) สำหรับ Android, Windows, Linux และ Cloud Host หากมีแท็บเดิมเปิดอยู่ให้บันทึกงานก่อนเปิดใช้รุ่นใหม่ ไม่ต้องล้างข้อมูล

เปิด Cloud Host บนเครื่องส่ง รอให้พร้อม จากนั้นเปิด [หน้าสแกน QR](https://wut-scan-qr.thanawutmalirum29.workers.dev/) บน iPad แล้วแตะ **สแกน QR** ไม่ต้องกรอก Relay เอง

## 0.4.5 · Cloud Host และการแชร์แท็บ

เปิด **Cloud Host** ที่เครื่องส่ง แล้วสแกน QR จาก **Native Cloud** หรือหน้าเพิ่มแท็บของเครื่องรับ กด **ตรวจสอบการเชื่อมต่อ** เพื่อดูเส้นทางและยืนยันสิทธิ์ หากต่างเครือข่ายและเชื่อมตรงไม่ได้ ต้องอนุญาต Relay เดียวกันบนทั้งสองเครื่อง ดู [วิธีเชื่อมต่อและผลทดสอบ](docs/CLOUD_HOST_045.md) และ [APK รวม](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.4.5/wut-browser-0.4.5.apk)

## 0.4.4 · เลือกเอนจินและเปิด Native Cloud ได้เมื่อไม่มี WebView

เลือกเอนจินในหน้าตั้งค่า หรือใช้ค่าอัตโนมัติ เครื่องที่รองรับ GeckoView จะใช้โปรไฟล์และแท็บแยกจาก System WebView เมื่อเลือกเอนจินนี้ แอปจะขอให้ยืนยันก่อนเปลี่ยน ระหว่างจัดหลายจอ แอปเก็บวิวเดิมไว้เพื่อลดการกะพริบ

เปิด **Wut Update Center** เพื่ออัปเดตตามชิป หรือดาวน์โหลด [APK รวม](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.4.4/wut-browser-0.4.4.apk) และติดตั้งทับรุ่นเดิม ดู [ตารางชิปและผลทดสอบในเครื่อง](docs/MULTI_ENGINE.md)

## 0.4.3 · ลูกบอลคำสั่งบน Android

แตะลูกบอลรูปสี่ช่อง หรือลากเพื่อย้ายตำแหน่ง เลือก **รับคำเชิญ**, **เริ่มเกม**, **ดำเนินการต่อ** หรือ **เล่นกับเพื่อนอีกครั้ง** เพื่อสั่งครั้งเดียวทุกจอ Wolvesville ที่กำลังแสดง จอที่ไม่มีปุ่มตรงกันจะถูกข้าม ต้องแตะเลือกเองสำหรับแต่ละขั้น

เลือก **Cloudflare · ขยายเพื่อแตะเอง** แล้วแตะช่องยืนยันบนเว็บ ใช้ลูกศรเลื่อนไปยังจออื่น กด × เพื่อคืนผังเดิม ดู[วิธีใช้และข้อจำกัด](docs/RELEASE_NOTES.md) กับ[ขั้นตอนเผยแพร่](docs/RELEASE_PIPELINE.md)

## 0.4.2 · Smart Multi-Screen และ Workspace

บน Android เลือกแท็บใน **แบ่งหน้าจอ** แล้วแตะจอที่ต้องการควบคุม เปิด **เมนู → Workspace · Smart Multi-Screen** เพื่อจำชุดโปรไฟล์ ลำดับ สัดส่วนตัวแบ่ง และจอที่เลือก ดู[วิธีใช้และข้อจำกัด](docs/PERFORMANCE_042.md) รวมถึงการเทียบผลเกมและการกลับเข้า Cloud Play เมื่อเน็ตหลุด

[ดาวน์โหลดรุ่นหลักล่าสุด](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest) · [วิธีอัปเดต](docs/UPDATE_CENTER.md) · [รายละเอียดรุ่น](docs/RELEASE_NOTES.md)

ใช้ **การตั้งค่า → Wut Update Center** เพื่อติดตั้งทับโดยเก็บข้อมูลเดิมไว้ 0.4.0 ยังต้องโหลดแพ็กเกจสำหรับชิปของเครื่องหนึ่งครั้ง ตั้งแต่ 0.4.1 ระบบเลือกแพตช์ที่เล็กกว่าเมื่อ APK ต้นทางตรงกัน และขอคำยืนยันก่อนโหลดไฟล์เต็ม

เปิด **เมนู → วัดผลเกม · แชร์แอปและส่งออกผล** ในแอปหลักเพื่อเลือกเกม จับเวลา ดูประวัติและบันทึก JSON/CSV การดูแอปเดียวหรือบันทึก PNG/MP4 ต้องขอสิทธิ์รายครั้งบน Android 15 ขึ้นไปที่รองรับ ยังไม่มีการส่งภาพแอปภายนอกข้ามเครื่อง

## 0.4.0 · Wut Update Center

เปิด **การตั้งค่า → Wut Update Center** เพื่อเลือกเวลาตรวจและติดตั้ง ดาวน์โหลดต่อเมื่อเน็ตหลุด หรืออัปเดตเกณฑ์วิเคราะห์ Cloud ที่ลงลายเซ็นโดยไม่ต้องเปลี่ยนแอป Android versionCode 16 ติดตั้งทับ 0.3.9 ได้ เลือก APK รวม หรือแตกไฟล์ APK ZIP ให้ตรง CPU โค้ด ทรัพยากร และไลบรารีของ CPU ที่เลือกผ่านการเทียบกับ APK รวมระหว่างจัดแพ็กเกจ

[ดาวน์โหลดรุ่นล่าสุด](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest) · [เว็บและ PWA](https://wut-browser-web.pages.dev/) · [วิธีอัปเดตและกู้คืน](docs/UPDATE_CENTER.md) · [รายละเอียด 0.4.0](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.4.0)

## 0.3.9 · การส่งภาพและกู้การเชื่อมต่อของ Android Host

Android 8 ขึ้นไป (versionCode 15), Windows x64, Linux x64, Web และ Cloud ใช้เลขรุ่น 0.3.9 ร่วมกัน

เมื่อเปิดแอป Android ใหม่ แท็บเดิมจะอยู่ในรายการ แตะเพื่อโหลด หรือพิมพ์ที่อยู่เพื่อเปิดเว็บ เลือกเกมจากคลังได้ตามเดิม อัปเดตทั้งเครื่องส่งและเครื่องรับเพื่อใช้ Snapshot อัตโนมัติ 1–10 FPS ค่าจริงขึ้นกับภาพที่เปลี่ยน เครื่อง และเครือข่าย

เปิด **Cloud Host** ได้ตั้งแต่ Android 8 โหมดเต็มใช้หลายโปรไฟล์ได้ โหมดจอเดียวใช้พื้นที่แยกต่อการเปิดโฮสต์ เมื่อไม่มี WebView มีตัวอ่านเว็บข้อความ HTTPS ที่ไม่รองรับเกมหรือ JavaScript ดู[ความสามารถตามเครื่อง](docs/PERFORMANCE_042.md)

เมื่อจับคู่ผ่าน WUT2 โฮสต์ Android 10 ขึ้นไปที่มีตัวเข้ารหัสฮาร์ดแวร์รองรับวิดีโอแบบไม่มีเสียง เลือกเป้าหมาย 15 หรือ 30 FPS ได้เมื่อเครื่องรองรับ ถ้าใช้วิดีโอไม่ได้ แอปจะกลับไปใช้ภาพ JPEG ในแท็บเดิม อัตราที่วัดได้จริงขึ้นกับเครื่องและเครือข่าย

กด Esc หรือ F11 เพื่อออกจากเต็มจอบน Desktop ได้แม้โฟกัสอยู่ในเกม มีปุ่มออกเหนือหน้าต่างเกม ใช้แป้นพิมพ์จริงเป็นค่าเริ่มต้นและเปิด Wut Keyboard ได้ตามต้องการ ดู [สิ่งที่เปลี่ยนและขอบเขตการตรวจสอบ](docs/RELEASE_NOTES.md)

[ไฟล์รุ่นที่เผยแพร่จริง](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest) · [วิธีเชื่อมต่อและตรวจปัญหา](docs/CONNECTIONS_021.md) · [เกณฑ์เผยแพร่](docs/RELEASE_PIPELINE.md)

ใช้ WUT1 กับ Host แบบ HTTPS/WSS ใน Android, Desktop และเว็บ ใช้ WUT2 ระหว่างแอป Android และ Desktop บนเครือข่ายที่เชื่อมถึงกันได้ หากสแกนแล้วเครือข่ายหลุด ให้ตรวจเครื่องที่บันทึกไว้ก่อนขอ QR ใหม่ การอัปเดต Android ให้ติดตั้งทับโดยไม่ถอนแอปหรือเคลียร์ข้อมูล

### ประวัติ

## 0.2.0 · Game Library and Clone Manager

Android 0.2.0 (11) · Desktop/Cloud 0.2.0 · Web 0.3.5 ต่อจาก [Stable 0.1.9](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.9) ดู [คลังเกมและ Host ส่วนตัว](docs/GAME_LIBRARY_020.md) กับ [เกณฑ์เผยแพร่](docs/RELEASE_PIPELINE.md) เปิดแท็บได้ตามทรัพยากรของเครื่อง การเชื่อมข้ามเครือข่ายต้องมีเส้นทางเข้าถึงได้หรือ Relay ที่ได้รับอนุญาต ยังไม่มี Relay สาธารณะที่กำหนดไว้

Preview ใช้ 30 และ 60 นาที Stable รวมถึงเว็บจริงใช้ 30, 60 และ 120 นาทีต่อเนื่อง ใช้หลักฐานเดิมได้เมื่อตรวจสอบแหล่งที่มา สภาพแวดล้อม และไฟล์ที่เกี่ยวข้องครบถ้วน ตรวจรุ่นเผยแพร่จริงจาก [Latest](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest)

## บันทึกรุ่นก่อนหน้า

## Smart Performance & Stability · 0.1.9 (Web 0.3.4)

ดู [ฟีเจอร์ที่พัฒนาและข้อจำกัด](docs/SMART_0.1.9.md) และ [สถานะการทดสอบ](PROJECT_STATUS.md) สำหรับการติดตั้งให้ตรวจ [รุ่นที่เผยแพร่จริง](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest) ก่อนเสมอ

**Android browser with local tabs and opt-in Cloud Play, plus a Web/PWA launcher.**

## Wut Browser 0.1.8 และ Web Edition 0.3.3

### เชื่อมต่อ Direct Cloud ด้วยรหัสเดียว

1. ดาวน์โหลดแพ็กเกจ Cloud จาก [รุ่น Stable ล่าสุด](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest) ตรวจ SHA256SUMS และแตกไฟล์บนเครื่อง Linux ที่คุณดูแล
2. จากโฟลเดอร์หลักรัน `bash cloud/install-direct.sh` ตัวติดตั้งจะตรวจหา HTTPS ที่รองรับ WebSocket และแสดงรหัสใช้ครั้งเดียวเมื่อผ่านการตรวจทั้งสองช่องทาง
3. เปิด **แท็บใหม่** ใน Android หรือ **เล่นบนคลาวด์** ใน [Web Edition](https://wut-browser-web.pages.dev/) วางรหัสภายใน 10 นาที แล้วกด **เชื่อมต่อ** ครั้งต่อไปเลือกโฮสต์ที่บันทึกไว้หรือ **Auto Cloud**

ดู [ข้อกำหนดของ AWS, Google Cloud, Azure, RunPod และ Linux รวมถึงวิธีเพิกถอนอุปกรณ์](docs/cloud-host-container.md) ผลทดสอบ Direct ใน CI ใช้ loopback ยังไม่ได้ยืนยันบนเครือข่าย 4G/5G จริง

### ใช้ Cloud Runtime แบบเดิม

ดู [การตั้งค่า Runtime](cloud/UNIVERSAL.md) และ [ตารางผลทดสอบ](cloud/COMPATIBILITY.md) สำหรับการใช้งานร่วมกับโฮสต์เดิม

1. บน Android เลือก **เมนู → เล่นบนคลาวด์** บน [Web Edition](https://wut-browser-web.pages.dev/) เปิด **เล่นบนคลาวด์** แล้วไปที่ตัวเล่นของโฮสต์ HTTPS ที่ไว้ใจ ใช้คีย์จากเจ้าของเซิร์ฟเวอร์ หรือ PIN ตามวิธีจับคู่ที่โฮสต์อนุญาต
2. เลือกเกม กด **+ เปิดเกม** เพื่อเพิ่มจอจากเครื่องเดิม หรือ **เปลี่ยนเซิร์ฟเวอร์หรือคีย์** เพื่อเพิ่มจากโฮสต์อื่น ต้องตั้งสิทธิ์ที่โฮสต์ปลายทางแต่ละเครื่องก่อนใช้งานข้ามเซิร์ฟเวอร์บนเว็บ
3. แตะจอเพื่อเลือกเกมที่รับคีย์บอร์ด ใช้ **ขยาย** เพื่อดูเกมเดียวและ **คืนจอ** เพื่อกลับมาที่ผังเดิม เลื่อนแถบเครื่องมือเพื่อสลับตำแหน่ง ปรับขนาด ตั้งค่าคุณภาพ ดูสถิติ หรือหยุดเฉพาะเกมที่เลือก
4. ค่าเริ่มต้นรับเฉพาะภาพ หากต้องการเสียงให้เปิดก่อนเริ่มเกมนั้น เลือกฟังเฉพาะเกมที่กำลังควบคุมหรือปิดเสียงทั้งหมดได้ใน **คุณภาพ / เสียง**

ในโหมด Browser Runtime เกมแต่ละเกมเปิดใน Chromium ของเซิร์ฟเวอร์ที่เลือก เครื่องผู้เล่นถอดรหัสวิดีโอและส่งอินพุต ความสามารถจริงขึ้นกับทั้งเซิร์ฟเวอร์ เครือข่ายและอุปกรณ์ ไม่มีโฮสต์สาธารณะที่ให้มาในแอป เกมในแท็บปกติยังทำงานบนเครื่องผู้เล่น

[ตั้งเซิร์ฟเวอร์ส่วนตัวและทดสอบ](cloud/README.md) · [รายละเอียดรุ่น Android](docs/RELEASE_NOTES.md) · [เกณฑ์ตรวจรับ](docs/CI_CLOUD_PLAY.md)

## ใช้งานรุ่นที่เผยแพร่แล้ว

- [ดาวน์โหลด Android, Windows, Linux, Cloud และ Web พร้อม SHA256SUMS](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest) ตรวจเลขรุ่นบนหน้าดาวน์โหลดก่อนติดตั้ง
- **Web Edition** · [เปิดเว็บไซต์](https://wut-browser-web.pages.dev/) · [คู่มือภาษาไทย](web/docs/USER_GUIDE_TH.md) · [Web/PWA](web/README.md)
- **สถานะงานและงานที่ยังเหลือ:** [PROJECT_STATUS.md](PROJECT_STATUS.md) · [ROADMAP.md](ROADMAP.md) · [แผน Platform ใน Issue #3](https://github.com/thanawutmalirum29-creator/Wut-Browser/issues/3)

Web Edition มี Launcher, คลังไฟล์ในเครื่อง, PWA/Offline App Shell, หน้า diagnostics และเกมตัวอย่าง Orbit Catch ที่โครงการสร้างเองและประมวลผลด้วย WebAssembly/Workers บนอุปกรณ์ ไม่ได้แปลง APK หรือ Roblox ให้เล่นได้บน iPhone และไม่สร้าง Cookie Store อิสระให้ทุกแท็บของเกมภายนอก การทดสอบ Linux WebKit แยกจาก Safari/iPhone/iPad จริงที่ยัง Not Tested

## Android Edition

Wut Browser uses Kotlin, Jetpack Compose, Android System WebView and AndroidX WebKit. Pages run on the player's device and connect to websites through Android's assigned network or an explicitly selected administrator-approved proxy. Cloud Play runs only on explicit request and uses a separately managed host. The receiver sends game input over WebRTC, with no access to the local tab through a JavaScript bridge.

The first target game is **Wolvesville**. The game library links to [`https://www.wolvesville.com/?play`](https://www.wolvesville.com/?play), reached through the official site's Play in browser control. Wut Browser is an independent project and is not affiliated with or endorsed by Wolvesville.

**Android v0.1.8** / versionCode `9` · **Application ID** `dev.wut.browser` · **Minimum Android** 8.0 / API 26

Check the matching SHA256SUMS file in the [release](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest) before installing over v0.1.7. Keep the existing app installed to retain its data.

[Releases and APK downloads](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases) · [Build and device test runs](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions) · [Test results](docs/TEST_RESULTS.md) · [Known limitations](docs/LIMITATIONS.md)

## เล่นเกมใน v0.1.3

- กด **โหมดเกม** แล้วเลือก **เต็มจอปกติ** หรือ **เต็มจอพร้อมแถบแท็บ** แถบด้านบนเลื่อนซ้ายขวาได้ แตะเพื่อสลับเกม กดค้างเพื่อจัดการแท็บ เลือก **จำตัวเลือกนี้** หรือไปที่ **เมนู → ตั้งค่าและอัปเดต → เต็มจอ** เพื่อเปลี่ยนหรือกลับมาถามทุกครั้ง
- การซูมและการสัมผัสหลายจุดใช้พฤติกรรมปกติของเว็บไซต์และ Android WebView ตามคำสั่งยกเลิกฟีเจอร์ปิดซูม
- ป๊อปอัปใช้โปรไฟล์เดียวกับแท็บที่เปิดมา กด **กลับเว็บเดิม** หากเว็บไม่ปิดหน้าต่างให้เอง การปิดเองยกเลิกขั้นตอนที่ยังไม่เสร็จ
- หาก Google ไม่รับการล็อกอินใน WebView ให้เลือก **เปิดหน้าเกม** แล้วกด Google ใหม่ในเบราว์เซอร์ระบบ หรือเริ่มที่ **เมนู → เปิดเกมเพื่อล็อกอิน Google** ตั้งแต่แรก เมื่อปิดหน้าต่างจะกลับแท็บเดิมใน Wut การล็อกอินอยู่ในเบราว์เซอร์ระบบเท่านั้น หากต้องการเล่นใน Wut ให้ใช้ช่องทางที่เกมรองรับใน WebView
- เมื่อเปิดเกินจำนวนแนะนำ กด **ยอมรับความเสี่ยงและเปิด** เพื่อโหลดต่อได้ การอนุมัติใช้กับคำขอนั้นครั้งเดียว แท็บที่บันทึกแต่ยังไม่โหลดไม่ใช้ WebView หากหน่วยความจำไม่พอ Android อาจปิดเกมหรือแอปได้

## โหมดเครือข่าย

รุ่น 0.1.2 ต่อจาก v0.1.1 ที่เผยแพร่แล้ว เพิ่ม **เมนู → เครือข่ายและตรวจการเชื่อมต่อ** ค่าเริ่มต้นทำตาม Android รวมถึง VPN และ Proxy ของระบบ เมื่อ WebView รองรับ สามารถใช้ HTTP Proxy ที่ผู้ดูแลเครือข่ายอนุญาตได้กับทุกแท็บและทุกโปรไฟล์ การตรวจ DNS/TCP/TLS ทำเมื่อกดตรวจครั้งละหนึ่งงาน มีเวลาและขนาดข้อมูลจำกัด ตัวเลขเวลาเป็นผลของการตรวจ ไม่ใช่ ping เกม

ข้อผิดพลาดของทรัพยากรย่อยไม่ทำให้แอปสั่งปิดหรือรีโหลดทั้งแท็บ ใบรับรอง TLS ที่ไม่ผ่านยังถูกปฏิเสธทุกครั้ง โหมดแท็บปกติไม่มี Proxy สาธารณะของ Wut, การข้าม HTTPS หรือ direct fallback เมื่อ Proxy ที่เลือกใช้ไม่ได้ อ่าน [เทคโนโลยีและขอบเขต](docs/NETWORK_MODE.md) และ [ผลทดสอบ Network Mode](docs/NETWORK_TEST_RESULTS.md)

## ปรับให้เหมาะกับเครื่องสเปกต่ำ

รุ่น 0.1.1 เพิ่มโหมด **อัตโนมัติ** เป็นค่าเริ่มต้น ประเมิน RAM ที่เหลือ ความร้อน แบตเตอรี่ และ CPU ของกระบวนการแอป แล้วปรับงบ WebView พร้อมช่วงรอคืนระดับเพื่อลดการสลับไปมา รายการแท็บมีได้มากกว่าจำนวน WebView ที่โหลดอยู่ เปิดเมนูแท็บเพื่อกำหนด **แท็บเกม**; Wolvesville และเกมที่เปิดจากรายการโปรดได้รับการป้องกันเซสชัน เกมที่แสดงอยู่ไม่ถูกรีโหลดเพียงเพราะระบบปรับงบทรัพยากร

การลดคุณภาพฝั่งเบราว์เซอร์มีตัวเลือกลดเอฟเฟกต์ UI และขอหน้าจอ 60 Hz เมื่อระบบรองรับ ส่วนกราฟิกภายในเกมต้องใช้ตัวเลือกของเกมเอง แอปไม่แก้ JavaScript ของเว็บไซต์หรืออ้างว่าตั้ง FPS ของเกมได้ อ่าน [นโยบายประสิทธิภาพ](docs/ADAPTIVE_PERFORMANCE.md) และ [ผลทดสอบจริง](docs/TEST_RESULTS.md) เพื่อดูขอบเขตที่ตรวจแล้ว

## เริ่มใช้งานภาษาไทย

1. เปิดหน้า **Releases** ดาวน์โหลด APK และอ่านชนิดการเซ็นไฟล์กับข้อจำกัดของรุ่นนั้นก่อนติดตั้ง อนุญาตการติดตั้งจากแหล่งนี้เมื่อ Android ถาม
2. เปิด Wut Browser แล้วเลือก Wolvesville จากคลังเกม ใช้ช่องทางเข้าสู่ระบบที่เว็บไซต์รองรับ การเข้าสู่ระบบผ่านเบราว์เซอร์ภายนอกจะไม่ย้ายคุกกี้กลับเข้าโปรไฟล์ Wut โดยอัตโนมัติ
3. กด **+** เพื่อเปิดแท็บใหม่ กดค้างบนแท็บเพื่อทำสำเนา ปักหมุด ย้าย เปลี่ยนโปรไฟล์ หรือจัดการทรัพยากร
4. แท็บใหม่ใช้โปรไฟล์อิสระเป็นค่าเริ่มต้นเมื่อ WebView รองรับ เปิด **เมนู → โปรไฟล์เบราว์เซอร์** เพื่อตั้งชื่อ เปิดโปรไฟล์ที่ปิดเก็บไว้ หรือล้าง/ลบเฉพาะโปรไฟล์ การปิดแท็บเก็บข้อมูลโปรไฟล์ไว้; หน้าต่างย่อยของเว็บไซต์ใช้โปรไฟล์ของแท็บต้นทาง หากไม่รองรับ แอปแสดงข้อจำกัดและให้เลือก Default ร่วมกันโดยตรง
5. ใช้ **แบ่งหน้าจอ** เพื่อเลือกสองแท็บ หรือสี่แท็บบนจอใหญ่ ลากตัวแบ่งเพื่อปรับขนาด แตะหน้าต่างเพื่อเลือกควบคุม
6. เลือก **เต็มจอปกติ** เพื่อซ่อนเครื่องมือ ลากปุ่ม **W** เพื่อย้ายตำแหน่ง และแตะเพื่อกลับสู่เบราว์เซอร์ ปัดแถบเล็กด้านล่างเพื่อสลับแท็บ

สำหรับการทดสอบหลายแท็บ ให้ใช้ **เมนู → เปิดเว็บทดสอบในเครื่อง** ซึ่งไม่ส่งโหลดไปยังเซิร์ฟเวอร์เกม ห้ามใช้หลายแท็บหรือหลายโปรไฟล์เพื่อสมรู้ร่วมคิดหรือฝ่าฝืนกฎของเกม

**ข้อจำกัดสำคัญ:** Android อาจพักหรือปิดแอปได้ แม้เปิด “คงการทำงาน” การกู้คืนหลังโปรเซสถูกปิดจะคืนรายการแท็บและข้อมูลที่บันทึกไว้ ไม่สามารถคืน JavaScript หรือการเชื่อมต่อเกมเดิมได้ทั้งหมด ตัวเลขเฟรม UI ในหน้าประสิทธิภาพไม่ใช่ FPS ของเกม อ่านรายละเอียดใน [ข้อจำกัด](docs/LIMITATIONS.md)

## Browser features

| Area | Behavior |
| --- | --- |
| Websites | HTTPS navigation, editable/reorderable favorites, JavaScript and DOM storage enabled, user-initiated popups, upload picker and explicit permission prompts |
| Network | Android system routing/VPN; feature-gated app-wide authorized HTTP proxy; on-demand bounded DNS/TCP/CONNECT/TLS diagnostics; scoped WebView error reporting |
| Tabs | Multiple live WebViews; switching and resizing reuse existing instances; duplicate, pin, reorder, close protection, last-session metadata and navigation-history restoration |
| Profiles | Independent new tabs behind `MULTI_PROFILE`; durable tab/profile mapping; rename and reopen retained profiles; intentional same-profile/popup sharing; scoped clearing and exact pending deletion with honest capability gating |
| Split view | Two panes on phones/tablets; four panes on qualifying large screens; draggable proportions, pane focus, tab selection and expand-to-single-pane |
| Gaming mode | Full screen with a scrollable tab strip or a floating return control, remembered mode, screen-awake setting, orientation and keyboard shortcuts |
| Resources | Active / Background / Suspended / Unloaded / Disconnected states, five resource modes with AUTO default, thermal/RAM adaptation, lazy resident views, protected game tabs and explicit renderer recovery |
| Diagnostics | Measured main-process RAM/CPU, available system RAM, thermal/battery state, WebView budgets, tab-state counts, UI callback cadence, WebView version and renderer events |
| Updates | User-initiated GitHub release check, APK download, digest/package/version/signer checks and Android's installation confirmation |
| Appearance | Dark/light/system themes, Thai/English/system language, phone tools at the bottom and tablet tabs at the top |

These describe implemented behavior, not a promise of compatibility with every game or Android provider. WebSocket, Canvas, WebGL, audio, IndexedDB and service-worker behavior depends on the installed WebView, device and website. No game scripts are rewritten, and no JavaScript bridge is exposed to game pages.

## Build

Install **JDK 21**, Android SDK Platform **36**, Build Tools **36.0.0**, and Android SDK command-line/platform tools. Set `ANDROID_HOME` to your SDK directory, or put `sdk.dir=/absolute/path/to/Android/sdk` in an untracked `local.properties` file. Accept the Android SDK's licenses using its normal setup flow.

```sh
git clone https://github.com/thanawutmalirum29-creator/Wut-Browser.git
cd Wut-Browser
chmod +x gradlew scripts/*.sh
./gradlew :core:test :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
```

On Windows use `gradlew.bat`. The checked-in wrapper downloads Gradle **8.13** and verifies its distribution checksum. The project pins AGP **8.13.2**, Kotlin **2.2.20**, Compose BOM **2025.10.01**, and AndroidX WebKit **1.14.0**. Feature checks, not the library dependency alone, determine whether a device supports profiles and audio muting.

The debug APK is written to:

```text
app/build/outputs/apk/debug/app-debug.apk
```

Install on a connected test device:

```sh
adb devices
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

The `-r` option requests an in-place update. Android requires a compatible signing identity; a locally built debug APK cannot replace an installation signed with an unrelated key. Do not uninstall an installation whose browsing data you need to keep.

## Test

The bundled lab uses `WebViewAssetLoader` at `https://appassets.androidplatform.net/test/index.html`; this address is served inside the app. Stress tests must use it instead of a public game server.

```sh
# On a fresh disposable API37.0/google_apis/x86_64 emulator with the pinned CI provider:
bash scripts/device-tests.sh
# Separately, on a fresh disposable API35/google_apis/x86_64 emulator:
bash scripts/api35-regression-tests.sh
```

These harnesses build their explicitly opted-in local HTTPS fixtures, record device/provider provenance and validate machine-readable evidence. Use the CI image and job configuration in [ci.yml](.github/workflows/ci.yml). Do not run the full harness on a personal installation: after completed evidence is collected, its published-source migration boundary resets only the two disposable Wut test packages. There is no uninstall, data clear or downgrade between the seed/preflight/update phases of an individual preservation proof.

The canonical suite requires real Multi-Profile and scoped-clear capability and covers shared/independent 2/4/8 resident WebViews, live-document identity, all five persistent stores, trusted popup input and return, visible fullscreen and resource-warning controls, 65 encrypted tab/profile metadata records, localization, network security and three distinct upgrade proofs. The owner cancelled zoom suppression and its dedicated gesture tests; natural WebView zoom remains enabled. The separate older-provider lane reports unsupported scoped operations explicitly. A listed test, successful compilation or an allowed capability skip is not evidence that its device behavior passed. Real Google login and real-game compatibility are outside the owned fixture's acceptance claims.

See [TEST_PLAN.md](docs/TEST_PLAN.md) for precise acceptance checks and [TEST_RESULTS.md](docs/TEST_RESULTS.md) for the recorded execution outcomes. Physical-device gaming performance, network recovery and long-duration leak analysis require their own evidence.

## Continuous integration and signing

`.github/workflows/ci.yml` runs unit tests, lint, debug APK assembly, the full canonical API37.0 emulator suite with required real profile capabilities, and a focused API35 regression lane. Web-only changes are excluded from Android automatic CI. It retains reports and explicitly labelled debug APK artifacts.

`.github/workflows/release.yml` builds a version tag using a dedicated signing key supplied through **GitHub Secrets**. It refuses to publish when signing secrets are absent. See [UPDATES.md](docs/UPDATES.md) for exact secret names, verification rules and release instructions. No signing key or password belongs in the repository.

The supported update path keeps the same application ID, signing certificate and WebView profile identifiers. An update can stop live gameplay; installation is always initiated by the user.

## Controls

| Control | Action |
| --- | --- |
| Long press a tab | Tab management menu |
| Tap a split pane | Select the pane for browser controls |
| Drag a split divider | Resize existing panes |
| Drag / tap **W** | Move the floating control / leave Gaming mode |
| Swipe the small bottom handle | Previous/next tab in Gaming mode |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next/previous tab |
| `Ctrl+T` / `Ctrl+W` / `Ctrl+R` | New tab / request close / reload |
| `F11` / `Esc` | Toggle Gaming mode / leave full screen |

WebView forwards ordinary mouse, keyboard and touch events to the site. Game-specific input behavior still requires device testing.

## Documentation

- [Independent Sessions and evidence requirements](docs/INDEPENDENT_SESSIONS.md)
- [Thai project handoff and release status](PROJECT_STATUS.md)
- [Architecture and lifecycle](docs/ARCHITECTURE.md)
- [Security and data boundaries](docs/SECURITY.md)
- [Limitations and unverified behavior](docs/LIMITATIONS.md)
- [Test plan](docs/TEST_PLAN.md)
- [Test results](docs/TEST_RESULTS.md)
- [Update/signing contract](docs/UPDATES.md)

The core model and policy module is separate from Android adapters. There are currently **no native iOS, iPadOS or Windows builds**, and `core` is a Kotlin/JVM module, not an existing Kotlin Multiplatform implementation. The separate [Web/PWA Edition](web/README.md) uses the user's browser engine and has its own dependencies, tests, version and static deployment. It does not replace the native operating system or guarantee external-game compatibility.
