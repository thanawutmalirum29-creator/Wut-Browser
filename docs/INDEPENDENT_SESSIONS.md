# Independent Tab Sessions — Android

เอกสารนี้อธิบายการใช้ Independent Sessions และขอบเขตหลักฐานสำหรับโค้ด Android v0.1.3/code 4 มีผลทดสอบ runtime ของ controlled fixture แล้วตามหัวข้อด้านล่าง แต่คู่มือนี้ไม่ได้ยืนยันว่า APK รุ่นใดเผยแพร่แล้ว การติดตั้งและผลยอมรับต้องตรวจ [Release ที่ติด tag](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases), [PROJECT_STATUS.md](../PROJECT_STATUS.md), [TEST_RESULTS.md](TEST_RESULTS.md) และ artifact ของ source commit นั้น

## การใช้งาน

เมื่อ Android System WebView รองรับ `WebViewFeature.MULTI_PROFILE` การกดแท็บใหม่ เปิดเกมจากรายการ หรือทำสำเนาแท็บ จะสร้าง Profile ID ใหม่เป็นค่าเริ่มต้น แต่ละโปรไฟล์มีพื้นที่ข้อมูลเว็บไซต์ของตัวเอง การทำสำเนาคัดลอกที่อยู่เว็บไซต์และชื่อแท็บ ไม่คัดลอกบัญชีหรือข้อมูลเว็บไซต์จากต้นฉบับ

ชื่อโปรไฟล์แสดงใต้ชื่อแท็บ กดแท็บค้างเพื่อตั้งชื่อแท็บ เปลี่ยนโปรไฟล์ ปักหมุด จัดลำดับ หรือปิดแท็บ เมนู **โปรไฟล์เบราว์เซอร์** แสดงทั้งโปรไฟล์ที่มีแท็บเปิดอยู่และโปรไฟล์ที่เก็บไว้หลังปิดแท็บ ตั้งชื่อโปรไฟล์หรือเปิดกลับไปยังที่อยู่ล่าสุดได้จากที่นี่

การปิดแท็บไม่ลบ Cookies หรือข้อมูลเว็บไซต์ของโปรไฟล์ การเปิดโปรไฟล์เดิมอาจต้องโหลดหน้าใหม่และเชื่อมต่อเกมใหม่ สถานะ login ยังขึ้นกับอายุบัญชี/session และนโยบายของเว็บไซต์ด้วย

หากเลือกโปรไฟล์เดิมอย่างชัดเจนให้กับหลายแท็บ แท็บเหล่านั้นใช้บัญชีและข้อมูลเว็บไซต์ร่วมกัน หน้าต่างย่อยที่เว็บไซต์เปิดจากการกระทำของผู้ใช้ใช้โปรไฟล์ของแท็บต้นทาง เพื่อให้ขั้นตอน login/redirect ของเว็บไซต์ทำงานในเซสชันเดิม ข้อนี้แตกต่างจากปุ่มสร้างแท็บอิสระของ Wut Browser

## Popup, เต็มจอ และจำนวนแท็บ

หน้าต่างที่เว็บไซต์เปิดจากการกดของผู้ใช้ใช้ native popup transport และ Profile เดียวกับต้นทาง เพื่อรักษา `window.opener`, `postMessage` และ Cookies ของ flow นั้น การปิดด้วยเว็บ, Android Back หรือ **กลับเว็บเดิม** คืนแท็บต้นทางในช่องเดิมโดยไม่สั่ง reload หากต้นทางยังมีชีวิตอยู่ การปิดแอปหรือ Android ทำลาย process เป็นคนละกรณีและไม่รับประกันเอกสารเดิม

เมื่อ Google หรือผู้ให้บริการไม่อนุญาต embedded login แอปอธิบายข้อจำกัดและเสนอเปิด **หน้าเกมต้นทาง** ในเบราว์เซอร์ระบบ ผู้ใช้เข้าสู่ระบบใหม่และเล่นต่อในเบราว์เซอร์นั้น แอปไม่ส่ง detached OAuth URL ไปให้ flow ที่ไม่มี opener และไม่คัดลอก Cookies กลับเข้า Wut ผลทดสอบ redirect/ปุ่มใน controlled fixture ไม่ใช่หลักฐานว่า Google account จริงล็อกอินแล้ว

กดโหมดเกมหรือ F11 เพื่อเลือกเต็มจอปกติหรือเต็มจอพร้อมแถบแท็บ ตัวเลือก **จำตัวเลือก** บันทึกใน encrypted settings และเปลี่ยนกลับเป็น **ถามทุกครั้ง** ได้ใน Settings การสลับแท็บที่โหลดอยู่รักษา WebView และเอกสารเดิม ปิดเฉพาะการซูมของ WebView โดยยังส่ง multi-touch ให้เว็บไซต์; กล้อง/การซูมที่เกมเขียนเองหรือ Android accessibility เป็นคนละระบบ

ไม่มีข้อจำกัดจำนวนแท็บแบบคงที่ 32 แท็บ จำนวน WebView/ช่องที่แนะนำยังคำนวณตามเครื่องและ pressure หากเกินจะให้ยกเลิกหรือยอมรับความเสี่ยงต่อคำขอนั้น เมื่อปฏิเสธแท็บปกติใหม่ รายการที่บันทึกไว้ยังอยู่แต่ยังไม่โหลด; popup ที่ปฏิเสธจะยกเลิก pending transport และกลับต้นทาง แท็บเกมไม่ถูกทำลายโดยนโยบายของแอป ขนาด encrypted metadata ยังมีขอบเขต 8 MiB เพื่ออ่านข้อมูลอย่างปลอดภัย และไม่รับประกันว่าทุกเครื่องเปิดเกมจำนวนมากได้

## อุปกรณ์ที่ไม่รองรับ

แอปตรวจความสามารถจาก WebView ที่ติดตั้งจริง ไม่ตัดสินจากหมายเลข Android เพียงอย่างเดียว ถ้าไม่รองรับ Multi-Profile จะอธิบายว่าใช้ได้เฉพาะ Default ร่วมกัน การเปิดแท็บใหม่ต้องเลือก Default อย่างชัดเจน ไม่มีการแสดงว่าแยกบัญชีสำเร็จ

โปรไฟล์แยกที่กู้คืนมาจะไม่ถูกแทนที่ด้วย Default เมื่อ provider ไม่รองรับ หากข้อมูลแท็บอ้างถึง Profile ID ที่ไม่มีในทะเบียน แอปคง ID ไว้และบล็อกการโหลด ผู้ใช้จึงไม่ถูกย้ายไปบัญชีอื่นโดยเงียบ ๆ การเลือกเปลี่ยนไปยังโปรไฟล์ที่มีอยู่เป็นการกระทำแยกที่ต้องยืนยันในแอป

## ล้างข้อมูลกับลบโปรไฟล์

| การกระทำ | ผลที่ตั้งใจ | ขอบเขต |
| --- | --- | --- |
| ปิดแท็บ | ปิดหน้าและเก็บโปรไฟล์ไว้เปิดคืน | ไม่ลบข้อมูลเว็บไซต์ |
| ล้างข้อมูลโปรไฟล์ | ปิด WebView ของโปรไฟล์นั้นและล้างข้อมูลผ่าน WebKit API ที่รองรับ | ทุกแท็บที่เลือกใช้โปรไฟล์เดียวกันได้รับผล; โปรไฟล์อื่นไม่ถูกล้าง |
| ลบโปรไฟล์ | นำแท็บและรายการโปรไฟล์ที่เลือกออก พร้อมขอลบพื้นที่ native ของ ID นั้น | เป็นการลบข้อมูลถาวร มีคำยืนยันแยกจากการปิดแท็บ |

แอปไม่ใช้ CookieManager แบบ global เพื่อล้างแท็บเดียว `WebStorageCompat.deleteBrowsingData` ใช้ WebStorage ของโปรไฟล์ที่ระบุเท่านั้น และต้องมี `DELETE_BROWSING_DATA` หาก provider ไม่มี API แอปจะแสดงข้อจำกัด ไม่แสดงว่าสำเร็จ

ระหว่างล้างข้อมูล แอปบล็อกการเปิดหน้าใหม่ของโปรไฟล์นั้น รอ callback ของ provider แล้วบันทึกผลให้สำเร็จก่อนปลดบล็อก Timeout หรือบันทึกไม่สำเร็จยังคงสถานะงานค้าง สามารถลองบันทึกใหม่หรือเริ่มโปรเซสใหม่ตามข้อความจริง ไม่เรียกการรอหมดเวลาว่าล้างเสร็จ

WebView บางรุ่นไม่อนุญาตให้ลบโปรไฟล์ที่เคยโหลดในโปรเซสปัจจุบัน แอปจะเก็บคำสั่งลบ ID นั้นไว้และดำเนินการเมื่อเริ่มโปรเซสใหม่ สถานะรอลบยังปรากฏในเมนูโปรไฟล์ แม้รายการแท็บถูกปิดแล้ว การตอบรับของ provider ไม่ใช่คำรับประกันว่าทุกไบต์ถูกเขียนทับบนอุปกรณ์ทันที

## การบันทึกและกู้คืน

- Tab ID กับ Profile ID ถูกบันทึกลง encrypted snapshot ก่อนสร้าง native profile หรือโหลด WebView ใหม่ การบันทึกล้มเหลวจะแสดงปุ่มลองบันทึกแท็บอีกครั้ง
- ชื่อแท็บที่ผู้ใช้กำหนดแยกจากชื่อหน้าเว็บ; การเปลี่ยน title โดยเว็บไซต์ไม่ทับชื่อที่ตั้งไว้
- โปรไฟล์เก็บที่อยู่ล่าสุดและชื่อสำหรับเปิดคืน การปิด popup ไม่ทับที่อยู่หลักของโปรไฟล์ด้วยหน้าต่าง login ชั่วคราว
- คำสั่ง clear/delete มี token และรายการ Tab ID ที่เกี่ยวข้องอยู่ใน snapshot เดียวกับทะเบียนแท็บ/โปรไฟล์ เขียน intent ให้สำเร็จก่อนล้าง native storage และเก็บสถานะ native-complete ก่อนเอา journal ออก
- การกู้คืนงานค้างทำก่อนโหลดหน้าเว็บของโปรไฟล์นั้น ใช้เฉพาะ ID และไฟล์ประวัติที่บันทึกไว้ ไม่ไล่ลบ native profiles ที่ไม่รู้จัก
- ข้อมูลรุ่นเดิมที่ไม่มีฟิลด์ profile ยังคง Default เดิม การอัปเดตไม่ย้าย Cookies หรือบัญชีเดิมไปโปรไฟล์ใหม่โดยอัตโนมัติ
- ถ้า snapshot หรือ legacy deletion journal อ่านไม่ได้ แอปเก็บไฟล์เดิมและหยุดเปิดเซสชัน ไม่สร้างข้อมูลว่างมาทับ
- หนึ่ง session directory มี BrowserEngine ที่ถือสิทธิ์เขียนเพียงตัวเดียว หน้าต่าง Activity ที่ซ้ำจะแสดงให้กลับไปหน้าต่างเดิม เพื่อไม่ให้สอง engine แย่งเขียนหรือล้างข้อมูลของเกมกัน

## ขอบเขตของข้อมูลเว็บไซต์

| ข้อมูล | สิ่งที่ตรวจใน owned fixture | ข้อจำกัด |
| --- | --- | --- |
| Cookies / สถานะบัญชี | marker แยกกันและ synthetic server login/logout เฉพาะโปรไฟล์ | การยืนยันตัวตนจริงอาจต้อง redirect, passkey หรือ policy เฉพาะเว็บไซต์ |
| LocalStorage | key เดียวกันแต่ค่าแยกแต่ละโปรไฟล์ | quota และการล้างข้อมูลโดย OS/provider |
| IndexedDB | database/store/key เดียวกันแต่ข้อมูลแยกกัน | Promise สำเร็จไม่เท่ากับรับประกัน crash durability ทุก provider |
| CacheStorage | cache/request เดียวกันแต่ response แยกกัน | native disk persistence อาจเกิดหลัง JavaScript Promise เสร็จ |
| Service Worker | scope/script เดียวกันแต่ registration และ worker response แยกตามโปรไฟล์ | worker อาจหยุดและเริ่มใหม่ตาม browser lifecycle |
| SessionStorage | ค่าแยกตาม browsing context และตรวจขณะหน้าเดิมยังอยู่ | ไม่รับประกันหลังปิดแท็บ, process death หรือ update |
| JavaScript heap / WebSocket | ตรวจ document identity เมื่อสลับแท็บหรือแบ่งจอ | ไม่อ้างว่ากู้คืน connection หรือ heap เดิมหลังโปรเซสถูกทำลาย |

ตารางนี้ระบุสิ่งที่ตรวจและข้อจำกัดของแต่ละชนิดข้อมูล ผล runtime ที่เกิดขึ้นแล้วระบุแยกด้านล่าง การยอมรับ source ที่จะเผยแพร่ต้องใช้ CI และ artifact ที่ตรง commit นั้น Test สำหรับ profile isolation ใช้ origin/ชื่อ key/cache/database/scope เดียวกันทั้งหมด โดยเปลี่ยนเฉพาะค่า เพื่อให้ตรวจพบการแชร์ storage ที่ไม่ตั้งใจ การอ่านกลับหลัง restart/update ต้องไม่เขียน marker หรือลงทะเบียน worker ใหม่เพื่อทำให้ผลดูเหมือนคงอยู่

## ประสิทธิภาพและเกม

แท็บใหม่ที่อยู่เบื้องหลังยังไม่สร้าง WebView จนจำเป็น โหมด Adaptive ลดภาระแท็บทั่วไปก่อน และคงการป้องกันแท็บเกมเดิม ไม่ reload, unload, suspend หรือล้างข้อมูลเกมจากนโยบายทรัพยากรของแอปโดยพลการ

โปรไฟล์ที่มากขึ้นอาจเพิ่มต้นทุน memory/process การวัดต้องแยก main-process PSS, renderer process ที่ระบุได้ และ memory ทั้งอุปกรณ์ Matrix ที่รันแล้วเปรียบเทียบ shared/independent 2/4/8 resident WebViews ตามลำดับ พร้อมหลักฐาน process identity; ไม่ใช่ค่า RAM ต่อโปรไฟล์หรือ benchmark จากโปรเซสใหม่ทุกครั้ง CPU เป็นค่าของ main process เท่านั้น ตัวเลขจากเว็บทดสอบใน emulator ไม่ใช่ผลว่า RAM ของ Wolvesville ลดลง เกมจริงและอุปกรณ์จริงต้องรายงานแยกใน [RAM_CPU_REPORT.md](RAM_CPU_REPORT.md)

Android สามารถหยุดแอปหรือ renderer ได้ และเว็บไซต์สามารถยกเลิก session เอง แอปคง metadata และแสดงสถานะตามจริง แต่ไม่รับประกันป้องกัน OS kill, background throttling หรือการหลุดจากเกมทั้งหมด

## ผล runtime ที่บันทึกไว้

Checkpoint ของ [CI 48993579257](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48993579257) วันที่ 12 ธันวาคม 2026 ใช้ PR merge source `b9fc324b874eba92064fdf0a3f772cec0c16e974` บน API37/WebView 145.0.7632.218 Canonical lane จบครบ: ชุดหลัก 55 รายการ = ผ่าน 47 / ข้ามตาม phase หรือขอบเขต optional 8 / ล้มเหลว 0 แล้วรัน profile upgrade, published-source migration และ ordinary upgrade จนจบ นี่เป็นบันทึกของ source ดังกล่าว ไม่ใช่การใช้ผลเก่ารับรอง commit ใหม่

- ทั้ง 5 กรณี IndependentSession ผ่าน: matrix 2/4/8, synthetic server login/logout พร้อม shared controls, rename/duplicate/close/reopen, actual user-gesture popup ที่ใช้ opener profile และนโยบายป้องกันเอกสารเกมขณะจำลอง resource pressure
- Matrix มี 6 populations (shared Default และ independent อย่างละ 2/4/8), สลับรวม 600 ครั้ง และอ่านกลับ 28 ชุดครบห้า persistent stores พร้อม worker challenge ใหม่ทุกครั้ง ค่า SessionStorage และ document identity ตรวจขณะเอกสารเดิมยังอยู่ มี split ที่เปิดจริง 2 pane; คำขอ 4 pane ถูกจำกัดเหลือ 2 ตาม budget จึงไม่ใช่ผลผ่าน four-pane rendering
- การล้าง native profile ผ่านสองรอบคร่อม Activity recreation โดยตรวจ durable completion ก่อน callback สำเร็จและข้อมูลโปรไฟล์อื่นคงเดิม การลบที่โหลดแล้วตรวจ intent ค้าง และ phase ในโปรเซสใหม่ตรวจว่าลบเฉพาะ ID ที่ขอ โดยไม่แตะ native profile ที่ไม่ได้อยู่ในทะเบียนของแอป
- Eight-profile proof ตรวจ seed code 4 → preflight ในโปรเซสใหม่ → `install -r` code 5 ด้วย source เดียวกัน ตรวจ exact ID ทั้ง 8, marker ของห้า stores, โปรไฟล์ปิดเก็บไว้ 1 รายการและ metadata เดิมครบ ทั้งสาม phase มี PID ต่างกัน ไม่มี uninstall/data clear/downgrade ระหว่าง phase และไม่มีการ reseed ระหว่าง readback

API35 ของ run เดียวกันผ่าน 27 / ข้าม native operations ที่ไม่รองรับ 2 / ล้มเหลว 1 ที่ stale UI observation ในการตรวจ profile controls ภาษาอังกฤษก่อนถึงภาษาไทย ดังนั้น **run นี้ไม่ผ่านทั้ง workflow** แม้ canonical และทั้ง 4 independent cases ที่เลือกใน API35 ผ่าน รายงานเก็บ failure ไว้แยกจากการแก้และการรันครั้งถัดไป ดูรายละเอียดและผลของ commit อื่นใน [TEST_RESULTS.md](TEST_RESULTS.md)

Synthetic login/logout เป็นผลของเซิร์ฟเวอร์ HTTPS ที่ควบคุมเองระหว่าง test ส่วน cookie persistence ข้ามโปรเซส/APK ใช้ marker แยก ไม่อ้างว่าเซิร์ฟเวอร์จำลองหรือการ login เกมจริงมีชีวิตต่อข้ามการอัปเดต ไม่มีผลทดสอบใดในชุดนี้รับรองการเล่น Wolvesville ครบวงจร

## หลักฐานที่ต้องผ่านก่อนเผยแพร่

ใช้ full CI ของ **exact merged main commit** ที่จะเผยแพร่ โดย job build, canonical API37.0 และ focused API35 ต้องผ่านทั้งหมด PR merge evidence, artifact คนละ SHA หรือ migration-only ไม่แทนผลดังกล่าว Canonical ต้องตรวจ `MULTI_PROFILE` และ `DELETE_BROWSING_DATA` ที่รองรับจริง พร้อมบังคับ independent-profile/scoped-operation cases ผ่านโดยไม่ skip ส่วน regression ของ provider เดิมต้องรายงาน unsupported ตามจริง

Gate ตรวจ full source inventory/JUnit, critical network ทั้ง 12 กรณี, English/Thai UI, matrix และห้า stores, auth/logout/popup/lifecycle, scoped clear/delete และ eight-profile fresh-process/code 4→5 proof เพิ่มจากนั้นต้องผ่าน actual source migration จาก published v0.1.2/code 3 → candidate code 4 และ ordinary same-source code 4→5 โดยรักษา marker/metadata assertions ทุกข้อ

การเผยแพร่ v0.1.3/code 4 ยังมี **production-signed UI gate แยกต่างหาก**: APK v0.1.2/code 3 ที่เผยแพร่แล้วและตรวจ pinned SHA → seed/restart/preflight → `install -r` APK candidate ที่ใช้ package/signer เดิม ตรวจ Default-profile fixture ผ่าน UI ให้คง Cookies/localStorage/IndexedDB/CacheStorage ครบสี่ชนิด การตรวจนี้ไม่ใช้ instrumentation APK และไม่ได้แทน eight-profile/five-store proof รายละเอียด signer, baseline pin, ลำดับและเงื่อนไข settle อยู่ใน [UPDATES.md](UPDATES.md)

Gate กำหนด `prerelease=true` และเพิ่ม Run URL, source, checksum, certificate และผลจริงลง Release Notes หลังทุกขั้นผ่าน คู่มือนี้อธิบายข้อกำหนด ไม่ใช่คำประกาศว่าเผยแพร่แล้วหรือเป็น Stable การ update สามารถหยุดโปรเซสและตัดการเชื่อมต่อได้; ไม่รับประกัน SessionStorage, JavaScript heap, WebSocket หรือแมตช์เดิมหลัง restart/update

ไม่ใช้ Wolvesville เป็น stress fixture ไม่ใช้ session isolation เพื่อหลบแบน Anti-Cheat หรือเงื่อนไขของเกม
