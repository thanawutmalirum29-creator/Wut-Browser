# Session options / ทางเลือกสำหรับเซสชัน

Evidence checkpoint: **12 December 2026**. This guide describes the current implementation and observed tests. It does not promise support for additional browsers or games.

## English

### Choose the boundary you need

| Option | Current Wut behavior |
| --- | --- |
| Ordinary Web Edition or installed PWA | A launcher and optional panes. Saved cards and pane IDs do not create separate website accounts or cookie stores. |
| Firefox Containers developer prototype | A separate extension creates real Firefox container identities and opens ordinary tabs with their exact `cookieStoreId`. Its controlled runtime checks passed. |
| Wut-managed browser profiles or a native companion for Web Edition | Not implemented. No Chrome or Safari companion extension is provided. |

Browser privacy partitioning follows browser rules, including the embedded origin and top-level site. An arbitrary pane name does not become another storage partition. `sessionStorage` being separate between tabs also does not establish separate cookies or durable website storage. See Mozilla’s [state-partitioning explanation](https://developer.mozilla.org/en-US/docs/Web/Privacy/Guides/State_Partitioning), [`sessionStorage` reference](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage), and the broader [platform boundaries](PLATFORM_BOUNDARIES.md).

### What the Firefox prototype actually does

Each new session creates a native container. **Reopen** selects an existing tab or opens the saved launch address in the same retained container. **Open shared tab** deliberately shares that container. **Rename** updates its label. **Close tabs** keeps the container and its website data. Only IDs created and recorded by this extension are managed; unavailable or malformed records cause an error. There is no deletion or global cleanup.

The extension requests `contextualIdentities`, `cookies`, and `storage`. Firefox needs the `cookies` permission to select a container for a tab; the extension does not call cookie-reading APIs. It has no host permissions or content scripts, and remembers only entered names and launch addresses. It does not follow later navigation. The actual implementation is in [the extension directory](../../extensions/firefox-containers/README.md); the APIs are documented by Mozilla under [contextual identities](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Work_with_contextual_identities) and [`tabs.create`](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs/create).

### Observed evidence and limits

The final run used **official Firefox 162.0**, **GeckoDriver 0.37.1**, and **Selenium 4.55.0**, on **12 December 2026 at 15:09:05–15:09:28 UTC**. All **1,159 individual assertions** passed; this count is not the number of independent scenarios.

- **2, 4, and 8 containers:** one owned origin, identical storage keys, different markers. Cookies, localStorage, IndexedDB, Cache Storage, and service-worker-backed state stayed separate. Fresh challenge responses verified the active worker and its own IDB/cache data.
- **Authentication and lifecycle:** actual synthetic server login/logout, deliberate same-container sharing, unaffected Default/unmanaged controls, rename, and close/reopen passed. Duplicate or empty record IDs were rejected before any tab changed.
- **Restart:** after controlled tabs were closed and Firefox quit, a second Firefox process used the same disposable profile and the temporary add-on was loaded again. All 14 retained registry records matched; eight profiles passed read-only storage/worker checks without reseeding. This does not restore live game connections or prove permanent signed-extension installation.

The [summary](../../extensions/firefox-containers/tests/evidence/firefox-162-2026-12-12/summary.json), [complete report](../../extensions/firefox-containers/tests/evidence/firefox-162-2026-12-12/report.json), screenshots, [fixture](../../extensions/firefox-containers/tests/fixture/fixture.js), and [runner](../../extensions/firefox-containers/tests/run_firefox.py) are the evidence. Report SHA-256: `68e6c9d175cb6ec79bd8eb3ebca6e5c33873fea7bd52817a24eae6a7c7bf08cb`.

These tests used disposable synthetic data over HTTP loopback, not a public game, real account, HTTPS test, performance benchmark, or mobile-browser acceptance test. Containers do not supply a separate IP address or browser fingerprint. Test automation used Firefox’s explicit `--allow-system-access` opt-in only for the owned extension page in the disposable process. Certificate checking, signature enforcement, Fission, and strict file-origin guards remained enabled; a local proxy refused external HTTP/HTTPS requests. See [Firefox’s automation security documentation](https://source.firefox.dev/docs/remote/Security.html).

To try the prototype, use Firefox **153 or later** and load its `manifest.json` with **about:debugging → This Firefox → Load Temporary Add-on**. The minimum version supports the dynamic [color](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/contextualIdentities/getSupportedColors) and [icon](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/contextualIdentities/getSupportedIcons) queries. Only Firefox 162.0 was tested here. The add-on is unsigned, must be loaded again after Firefox restarts, and has not been submitted to an extension store. Normal use does not require the WebDriver test opt-in.

## ภาษาไทย

### เลือกวิธีที่ตรงกับการใช้งาน

**Web Edition และ PWA ปกติเป็นตัวเปิดเว็บไซต์และพื้นที่แบ่งหน้าจอ** การเพิ่มการ์ดหรือเปิดอีกช่องไม่ได้แยกบัญชี คุกกี้ หรือข้อมูลเว็บไซต์ให้อัตโนมัติ กฎแบ่งพื้นที่เก็บข้อมูลของเบราว์เซอร์อิงเว็บไซต์และต้นทาง ไม่ได้อิงชื่อช่องของ Wut ส่วน `sessionStorage` ที่แยกตามแท็บก็ไม่ได้หมายความว่าคุกกี้หรือข้อมูลถาวรแยกด้วย ([กฎแบ่งพื้นที่เก็บข้อมูล](https://developer.mozilla.org/en-US/docs/Web/Privacy/Guides/State_Partitioning), [`sessionStorage`](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage))

**ต้นแบบ Firefox Containers เป็นส่วนขยายแยกต่างหาก** ใช้ container จริงของ Firefox และเปิดแท็บด้วย `cookieStoreId` ของ container นั้น ทุกเซสชันใหม่จะได้ container ใหม่ ปุ่ม **Reopen** เปิดเซสชันเดิมหรือเลือกแท็บที่เปิดอยู่ ปุ่ม **Open shared tab** ตั้งใจให้แท็บใช้ข้อมูลร่วมกัน ปุ่ม **Rename** เปลี่ยนชื่อ และ **Close tabs** ปิดแท็บโดยเก็บ container กับข้อมูลเว็บไซต์ไว้ ต้นแบบดูแลเฉพาะรายการที่สร้างเอง ไม่มีปุ่มลบหรือคำสั่งล้างข้อมูลทั้งหมด

ส่วนขยายเก็บชื่อและที่อยู่เริ่มต้นที่กรอกไว้ ไม่อ่านคุกกี้หรือประวัติการท่องเว็บ ไม่ติดตามที่อยู่ที่เปลี่ยนภายหลัง และไม่มี host permissions หรือ content scripts สิทธิ์ `cookies` ที่ขอใช้มีไว้สำหรับระบุ container ตอนเปิดแท็บ ([API ของ Mozilla](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Work_with_contextual_identities))

### ผลที่ทดสอบแล้ว

ทดสอบด้วย **Firefox ทางการ 162.0, GeckoDriver 0.37.1 และ Selenium 4.55.0** วันที่ **12 ธันวาคม 2026 เวลา 15:09:05–15:09:28 UTC** ผ่านเงื่อนไขตรวจสอบย่อย **1,159 ข้อ** ตัวเลขนี้ไม่ใช่จำนวนสถานการณ์อิสระ

- ทดสอบ **2, 4 และ 8 containers** บนเว็บไซต์ทดสอบต้นทางเดียวกัน โดยใช้คีย์เก็บข้อมูลชื่อเดียวกันแต่ค่าต่างกัน ข้อมูลในคุกกี้, localStorage, IndexedDB, Cache Storage และสถานะที่ยืนยันผ่าน service worker แยกจากกันจริง การตอบคำท้ารอบใหม่ยืนยันว่า worker ทำงานและอ่านข้อมูลของตนเอง
- การเข้าสู่ระบบจำลองและออกจากระบบตรวจที่เซิร์ฟเวอร์จริงของชุดทดสอบ เซสชัน A กับแท็บที่ตั้งใจแชร์กันออกจากระบบร่วมกัน ส่วน B, Default และ container ควบคุมอีกชุดยังคงเดิม การเปลี่ยนชื่อและปิดแล้วเปิดใหม่ผ่านด้วย รายการที่มีรหัสซ้ำหรือว่างถูกปฏิเสธก่อนเปลี่ยนแท็บใด ๆ
- หลังปิดแท็บทดสอบทั้งหมดและออกจาก Firefox ได้เปิด Firefox เป็นโปรเซสใหม่ด้วยโปรไฟล์ทดสอบเดิม แล้วโหลดส่วนขยายชั่วคราวอีกครั้ง รายการที่เก็บไว้ **14 รายการ** ตรงกัน และอ่านข้อมูลของ **8 โปรไฟล์** ได้ครบโดยไม่เขียนค่าทดสอบซ้ำ ผลนี้ไม่ได้รับรองการคืนสถานะเกมสดหรือการติดตั้งส่วนขยายถาวรที่ลงลายเซ็นแล้ว

อ่าน [สรุปหลักฐาน](../../extensions/firefox-containers/tests/evidence/firefox-162-2026-12-12/summary.json) และ [รายงานฉบับเต็ม](../../extensions/firefox-containers/tests/evidence/firefox-162-2026-12-12/report.json) ได้โดยตรง ชุดทดสอบใช้ข้อมูลจำลองในโปรไฟล์ที่สร้างใหม่กับเซิร์ฟเวอร์ loopback เท่านั้น ไม่ได้ทดสอบบัญชีจริง เกมสาธารณะ HTTPS ประสิทธิภาพ หรือเบราว์เซอร์มือถือ และ container ไม่ได้ทำให้ IP หรือ fingerprint ของเบราว์เซอร์แยกกัน

ระบบอัตโนมัติเปิดสิทธิ์ `--allow-system-access` เฉพาะโปรเซสทดสอบที่แยกไว้เพื่อควบคุมหน้าส่วนขยายของเรา โดยยังตรวจว่าการตรวจใบรับรอง การบังคับใช้ลายเซ็น Fission และกฎ file-origin ทำงานอยู่ และใช้พร็อกซีท้องถิ่นปฏิเสธ HTTP/HTTPS ภายนอก การใช้ส่วนขยายตามปกติไม่ต้องเปิดสิทธิ์ทดสอบนี้

### วิธีลองใช้และสิ่งที่ยังไม่มี

ใช้ Firefox **153 ขึ้นไป** เปิด **about:debugging → This Firefox → Load Temporary Add-on** แล้วเลือก `manifest.json` ใน [โฟลเดอร์ส่วนขยาย](../../extensions/firefox-containers/README.md) รุ่นขั้นต่ำนี้รองรับ API สำหรับสอบถามสีและไอคอน; ผลทดสอบข้างต้นเป็นของ Firefox **162.0** เท่านั้น ส่วนขยายยังไม่ได้ลงลายเซ็นหรือส่งขึ้นร้านส่วนขยาย และต้องโหลดอีกครั้งหลังออกจาก Firefox

**ยังไม่มีระบบที่ Wut Web จัดการ browser profiles ให้ และยังไม่มี native companion สำหรับ Web Edition หรือส่วนขยาย Chrome/Safari** เอกสารนี้ไม่ได้สัญญาว่าจะเพิ่มสิ่งเหล่านี้ หรือรับรองว่าเกมใดจะใช้งานได้ อ่านข้อจำกัดอื่นที่ [PLATFORM_BOUNDARIES.md](PLATFORM_BOUNDARIES.md)
