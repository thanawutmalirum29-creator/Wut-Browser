# Local Runtime Lab — Web 0.2.1 candidate

วันที่ 13 ธันวาคม 2026 (Asia/Bangkok). สถานะขณะจัดทำ: **candidate บน branch แยก; local qualification ผ่าน ยังไม่ได้เผยแพร่ Production**. การผ่าน Build หรือผลทดสอบในเครื่องไม่แทนผล CI และ Preview ของ integration นี้

## สิ่งที่เปิดใช้งานจริง

หน้าแรกของ Wut มีปุ่มเปิด **Local Runtime Lab (ทดลอง)** ผู้ใช้เป็นผู้เปิดพื้นที่นี้เอง ไม่สร้าง Lab iframe หรือ Hello Worker เพียงเพราะเข้า Launcher. พื้นที่ทดลองติดตั้งแพ็กเกจ Hello สองรุ่นที่ Wut เป็นเจ้าของ ตรวจ SHA-256 แล้วบันทึก bytes จริงใน IndexedDB ก่อนสร้าง Worker และรัน WebAssembly เมื่อกด Run

รายการที่บันทึกมีชื่อ, รุ่นแพ็กเกจที่ตรึงไว้, Instance ID, Profile ID และโน้ตของ Wut. Clone สร้าง ID ใหม่และโน้ตว่าง. การปิด runtime เก็บรายการและโน้ตไว้ การลบต้องยืนยันและลบเฉพาะรายการ/โน้ตที่เลือก. แพ็กเกจและโปรไฟล์อื่นยังอยู่. หากอีกหน้าถือ Web Lock ของโปรไฟล์เดียวกัน การ Run และลบจะถูกปฏิเสธ. เมื่อเปิดเบราว์เซอร์ใหม่ รายการกลับมาในสถานะ inactive ต้องกด Run เพื่อสร้าง Worker ใหม่

**นี่ไม่ใช่การรัน APK, Roblox หรือเกมภายนอก และไม่ใช่ Cookie Store อิสระของเว็บเกม.** โปรไฟล์นี้จัดระเบียบข้อมูลของ Wut เท่านั้น. Web Locks เป็นการประสานงานระหว่างหน้าที่ร่วมมือกันใน storage bucket เดียวกัน ไม่ป้องกันโค้ดอื่นที่มีสิทธิ์ same-origin. iframe อนุญาต scripts และ same-origin เพื่อใช้ module และ storage ที่ Wut เป็นเจ้าของ จึงไม่ใช่ sandbox สำหรับโค้ดที่ไม่น่าเชื่อถือ. ไม่รับไฟล์ executable ที่ผู้ใช้เลือกเอง

## การใช้งาน

1. เปิดหน้าแรก → Local Runtime Lab → เปิดพื้นที่ทดลอง
2. กดติดตั้ง/เลือก v1 หรือ v2 แล้วสร้างรายการด้วยรุ่นเดียวกัน
3. เพิ่มชื่อและโน้ตของโปรไฟล์ แล้วกด Run. stdout และ receipt มาจาก Worker ที่รัน bytes จริง
4. Clone เมื่อต้องการรายการ/โปรไฟล์โน้ตใหม่. ใช้ Delete พร้อมการยืนยันเมื่อต้องการลบข้อมูลถาวร

ภาษาครั้งแรกสืบทอดจาก Launcher. Lab มีตัวเลือกภาษาไทย/อังกฤษของตนเองหลังจากนั้น การเปลี่ยนหน้า Launcher ไม่โหลด Lab ใหม่และไม่รีเซ็ตข้อความที่ยังไม่กดบันทึก. การซ่อน iframe ด้วย CSS ไม่ใช่หลักฐานว่า `document.hidden` เปลี่ยน. นโยบาย runtime ยังคงใช้ Page Visibility จริงตามโมดูลเดิม

หาก Lab โหลดครั้งแรกไม่สำเร็จ จะมีปุ่ม **ลองเปิดหน้าทดลองอีกครั้ง**. ผู้ใช้กดแล้วจึงแทนที่เฉพาะ iframe ที่โหลดไม่สำเร็จ ไม่มี automatic retry. Launcher และ Orbit ที่เปิดอยู่เก็บ Document/Worker เดิม. เมื่อ Lab โหลดและติดตั้ง UI handler สำเร็จ ปุ่มจะถูกซ่อนและปิดใช้งาน; event ที่มาช้าจาก frame เก่าไม่สามารถเปลี่ยน frame ปัจจุบันหรือรีโหลด Lab ที่ใช้งานได้แล้ว

Launcher, Orbit Catch และ Local Files ใช้ระบบเดิม. Lab เป็น view ที่สร้างเมื่อกดและเก็บ Document เดิมไว้ระหว่างเปลี่ยนหน้า ไม่ส่งคำสั่ง reload/terminate ไปยัง Orbit หรือหน้าของเกมอื่น

## Build และ offline

`scripts/local-runtime-files.mjs` กำหนด dependency closure แบบ explicit จำนวน **16 ไฟล์**. `build-local-runtime.mjs` คัดลอก source เดียวจาก `web/experiments/` ไปยัง `dist/local-runtime/<content-hash>/` และตรวจ bytes อีกครั้ง. ไม่เผยแพร่ tests, evidence, Node scripts หรือหน้าทดลองอื่น. ไม่มี runtime implementation สำเนาอีกชุด

Vite สร้าง URL ของ Launcher จาก closure เดียวกัน. `build-shell.mjs` เพิ่มทุกไฟล์ในรายการ SHA-256 ของ offline shell. โมดูล, worker และ package ใช้ relative import ภายใน hash เดียวกัน จึงไม่ผสมโค้ดคนละรุ่นใน client เก่า. Service Worker ยังรอการยืนยันอัปเดตผ่าน UI เช่นเดิม ไม่มี `clients.claim()` หรือ forced reload

เมื่อเปลี่ยนรุ่น client เก่าที่เปิดอยู่ยังอ่าน hashed assets จาก cache เดิมได้ เฉพาะ URL ที่ระบุใน owned manifest เดิมอย่างตรงกัน. ขอบเขตเพิ่มเฉพาะ `local-runtime/<24 hex>/` และ canonical Lab HTML route. ไม่มี arbitrary-route caching, reverse proxy หรือการเก็บเกมภายนอก

**เปิดแบบออฟไลน์ได้เมื่อ Wut เตรียมไฟล์ที่จำเป็นครบแล้ว.** ตรวจสถานะ offline-ready จาก Launcher ก่อนออกจากเครือข่าย. Hello packages ที่เป็นของ Wut อยู่ใน shell และการติดตั้งจากไฟล์ที่เตรียมไว้เป็นการกระทำของผู้ใช้. เบราว์เซอร์/ระบบปฏิบัติการยังอาจล้างข้อมูล origin หรือยุติ process ได้ ไม่มีการรับประกันการกู้คืน Worker ที่กำลังรัน และไม่ใช่หลักฐานว่าเกมออนไลน์เล่น offline ได้

ไม่มีการเปลี่ยน global CSP, COOP/COEP, popup, login, permission หรือ header ของ Production. ไม่มี dependency upgrade. ใช้ `npm run build` และ `npm run preview` เพื่อทดสอบ output ที่ผ่าน allowlist และ integrity manifest จริง

## Provenance ของโมดูล

ต้นแบบที่ผ่าน qualification อยู่ที่ local commit `305079c` / public branch checkpoint `0e61252`. รายงาน 644 assertions และ manifest ใน `experiments/runtime-library/evidence/` ยังคง byte เดิมและเป็น **historical prototype evidence**

integration มี UI exceptions สองไฟล์: ข้อความสอง keys (`limits`, `footer`) ใน `runtime-library/main.mjs` ทั้งไทย/อังกฤษ เพื่ออธิบายพื้นที่ทดลองที่ฝังใน Wut และ offline แบบมีเงื่อนไข; และ rule เดียวใน `runtime-library/style.css` เพื่อขยายพื้นที่กด disclosure summary ที่วัดได้ว่าต่ำกว่า44px. ไม่มีการแก้ logic ของ library/coordinator/adapter/package host. อีก **14 ไฟล์** ของ closure ยัง byte-exact กับ qualification ต้นแบบ

| รายการ | SHA-256 |
|---|---|
| main.mjs ใน prototype เดิม | `a76ea2e227f232ff52b49a1d5f646d12f502090d4815ec8f1d011fc064028a1c` |
| main.mjs ข้อความ integration | `130cc150fc30cd3cead4e8db7a9a88189f76021514629fca3c427d3078814477` |
| style.css ใน prototype เดิม | `50a55541f9b9e77e6adbde021d0e793edce8b758b63fbc1ebb18ef2a426a17ac` |
| style.css เพิ่ม summary touch target | `e4d3e7d76a1a0370159d7abf1a64044b61d53fb75b106301392b4ce662b0639a` |

ข้อความเดิมระบุ separate source prototype / no PWA-offline; ข้อความใหม่ระบุ experimental space for two owned Wut Hello programs / offline requires all necessary files prepared. ข้อจำกัด no external cookies, no restored live runtime และ no game RAM measurement ยังคงอยู่. ติดตาม raw ผลของ source ใหม่แยกจาก historical report; ห้ามนำ hash/จำนวน assertions ของต้นแบบมาอ้างว่าเป็น integration gate

Candidate หลังแก้ initial-load recovery และ touch target: Lab closure `62e7a3003097312cd1a949e0`, shell `f1a18ac265fb3e88b4ef7626`. Build ตรวจ exact modules และ owned shell 47 assets รวม manifest. ต้องผูกผล final CI/Preview กับ bytes นี้หรือ candidate ที่แก้แล้วใหม่ก่อนส่งมอบ

## เกณฑ์ทดสอบ integration

- `test:local-runtime-lab` ตรวจ built distribution allowlist/integrity, opt-in ไทย/อังกฤษ, actual installed Hello WASM, saved profile/clone/scoped delete, native two-page Web Lock, exact native Document และ Orbit Worker ที่คงอยู่, input drafts, cold offline process และ canonical hash route
- Initial-load recovery ใช้ **HTTP 503 จริงหนึ่งครั้ง** ใน disposable profile แยก: เอาเฉพาะ owned Lab HTML ที่ทราบ hash แล้วออกจาก native cache เพื่อให้ root worker ขอจาก origin, จากนั้นตรวจ browser/origin receipt `[503, 200]` เมื่อผู้ใช้กด Retry. ตรวจไม่มี automatic request, exact Orbit/Launcher Documents และ Worker คงเดิม, ไม่มี Hello Worker ที่รันเอง. Probe late-event เป็น synthetic input ที่ติดป้ายแยกชัด. ปิดและลบ profile นี้ก่อนใช้ fresh profile ทำ positive/cold-offline qualification จึงไม่อ้าง offline จาก cache ที่ fixture แก้ไข
- Test prior-cache compatibility เป็น **synthetic owned-manifest fixture** แยกจาก release migration. ใส่ทั้งไฟล์ที่มีชื่อและไม่มีชื่อใน manifest ลง native CacheStorage แล้วตรวจว่า root worker ให้เฉพาะไฟล์ที่ระบุไว้. ไม่อ้างว่าเคยมี Lab release เก่า
- `test:local-runtime-lab-upgrade` ใช้ release `web-v0.2.0` จริง shell `b8d8d5df3e8be268ac7de208`, inventory 38 files SHA-256 `d713a8dc1597c21ed69b6434042044e81d42183b818356500fe68d506035272c`. ทดสอบ waiting/cancel/manual activation, old live Documents/Orbit Worker, old hash bytes, settings/history/favorite, Local Files bytes และ owned durable stores ก่อน cold offline restart
- ทั้งสอง harness ปิด origin server และ sockets จริง ใช้ uncached negative controls และเปิด browser process ใหม่. ใช้ native Document handle เป็น identity; `performance.timeOrigin` เป็นข้อมูลประกอบเท่านั้น

## ผล local qualification ที่รันจริง

| เกณฑ์ | ผล | ขอบเขตหลักฐาน |
|---|---|---|
| Build 0.2.1 | ผ่าน exit 0 | TypeScript, Vite, owned WASM reproducibility, exact closure16 และ manifest; distribution54files |
| Library suite หลังเปลี่ยนข้อความ ก่อนแก้ CSS | Historical: Chromium209, Firefox209, WebKit209 ผ่าน | 627 engine assertions +17 source checks; **ไม่ใช่ผล Library suite ของ CSS ใหม่** |
| Built integration + initial-load recovery | **310 ผ่าน** | 90×3 engines +40 shared checks บน current f1; raw [built-qualified-report.json](evidence/local-runtime-lab/touch/built-qualified-report.json) |
| Actual released b8 → final 0.2.1 candidate | **163 ผ่าน** | 53×3 engines +4 snapshot/source checks บน current f1; raw [upgrade-qualified-report.json](evidence/local-runtime-lab/touch/upgrade-qualified-report.json) |
| Viewport/layout + retained state | **309 ผ่าน, 24 cases** | 3 engines ×4 sizes ×ไทย/อังกฤษ; raw [qualified-f1-report.json](evidence/local-runtime-lab/viewport/qualified-f1-report.json) |
| Final Web/experimental CI / immutable Preview | ยังรอ | Current Library CSS ต้องผ่าน experimental CI บน final source; ไม่มีการอ้างผ่านหรือย้าย Production จากผล local |

รายงาน [source-bound-proof.json](evidence/local-runtime-lab/touch/source-bound-proof.json) ตรวจ hash ของทุก current raw report, harness, 54 built files และ closure16 หลังทดสอบเสร็จ. ทั้ง main-text exception และ style exception ถูกระบุแยก; อีก14ไฟล์ยัง byte-exact. Browser versions และเวลาจริงอยู่ใน raw reports. ทั้ง integration และ migration เปิด process ใหม่จริงจาก disposable profile เดิม แล้วลบ profile ทดสอบหลังจบ

Viewport probe ใช้375×812,812×375,768×1024,1024×768จริงใน automation ทั้งไทย/อังกฤษ มี saved cardsสองรายการและ actual Worker receipt ที่เปิดให้เห็น. ตรวจ parent/Lab scrollWidthไม่เกินclientWidth, interactive buttons/inputs/selects/textareas/summariesมีความสูงอย่างน้อย44CSSpxและไม่หลุดแนวนอน, native Documents, input drafts และ Orbit Workerเดิมคงอยู่หลัง resize. ไม่ override CSS/API ไม่ยิงโหลดเกมภายนอก. ขนาดจอจำลองนี้ไม่แทน Safari/อุปกรณ์จริง; [protocol และ probe](evidence/local-runtime-lab/viewport/README.md) บันทึกข้อจำกัดไว้

### ความล้มเหลวที่เก็บไว้

รอบ Library แรก Chromium/Firefox ผ่าน แต่ default WebKit launch ถูก host validation ปฏิเสธก่อนเปิด browser เพราะ GTK4/Graphene ไม่มีใน environment. รอบ WPE ใช้ explicit `pw_run.sh` เดียวกับ qualification เดิมแล้ว209 assertions ผ่าน ไม่มีการติดตั้ง dependency/แก้ source. Raw รอบแรกยังเป็น `failed` จึงไม่รายงานว่า run นั้นผ่านทั้งหมด

Built harness แรกเปรียบเทียบ byte length กับ Buffer โดยตรง จึงล้มก่อนเปิด browser; แก้ expected เป็น `Buffer.length`. รอบถัดมา Chromiumผ่าน แต่ Firefox/WPE ให้ iframe URL ว่างช่วงเพิ่ง attach; wait predicate เดิมโยน Invalid URL. แก้ให้รอ URL ที่ commit แล้ว โดยไม่ขยาย timeout หรือผ่อน document/output assertion

รอบถัดมาทุก engine ผ่าน functional checks แต่ WPE รายงาน native `FetchEvent.respondWith`/failed-fetch เป็น `pageerror` เมื่อ negative-control ขอไฟล์ที่มีอยู่ใน cache แต่ **ไม่มีใน owned manifest** ขณะ server ปิด. Final harness เก็บ raw errors ทั้งสองไว้พร้อม exact stage, URL และเวลา แยกเฉพาะเหตุการณ์ใน interval ของ negative-control นี้. ทั้ง `refused === true`, listed-file SHA-256 และข้อกำหนดไม่มี unexpected product errors ยังคงเข้มงวด. นี่ไม่ใช่การละเว้น page errors ทั่วไป และไม่ได้แก้ Production เพื่อทำให้ test ผ่าน

Candidate แรก shell `a9d73df7279d93496d287675` ผ่าน222 built/163 upgrade แต่การอ่าน source พบว่าการกดเปิดซ้ำไม่ฟื้น iframe ที่โหลดครั้งแรกผิดพลาด. จึงเพิ่ม explicit failed-only Retry และ actual503 test แล้วสร้าง candidateใหม่. หลักฐานเดิมใน [historical manifest](evidence/local-runtime-lab/manifest.json) ไม่ถูกแก้หรือเปลี่ยนป้ายเป็นรุ่นใหม่

Candidate shell `2f852f0a6806a958158f4b65` ผ่าน310 built/163 upgrade หลังแก้ retry; [historical retry evidence](evidence/local-runtime-lab/retry/manifest.json) ยังเหมือนเดิม. จากนั้น viewport gateครบ24casesพบ summary ที่กดเปิดรายละเอียดสูงเพียง19–25px (70 observationsต่ำกว่า44), แม้ไม่มี overflowหรือการสูญเสียDocument/Worker. จึงเก็บ [failed-2f-report.json](evidence/local-runtime-lab/viewport/failed-2f-report.json) ตามจริงและแก้เฉพาะ `summary{min-height:44px;padding:10px 0;cursor:pointer}` โดยคง native disclosure marker/semantics

Current shell `f1a18ac265fb3e88b4ef7626` ผ่านviewport309/24cases แล้วผ่าน affected built/offline/retry310 และ actualb8upgrade163บนasset paths/SRIใหม่. ไม่มี product source change ระหว่างสามชุดนี้. [Current touch evidence manifest](evidence/local-runtime-lab/touch/manifest.json) และ [viewport manifest](evidence/local-runtime-lab/viewport/manifest.json) แยกจากประวัติเดิม. Local Library209×3ไม่ถูกรันซ้ำในรอบCSS; current-style full Library suiteรอ experimental CI จาก final SHA

## Platform limits

Chromium, Firefox และ Playwright WebKit/WPE บน Linux เป็นคนละสภาพแวดล้อมกับ Safari บน iPhone/iPad. physical iOS/iPadOS, Add to Home Screen และการรีสตาร์ตอุปกรณ์จริงยัง **Not Tested** สำหรับ integration นี้. ไม่มีผล Google login/Wolvesville/Roblox เพิ่มจาก Hello Lab. ไม่แสดง RAM เกม, FPS เกม, GPU usage หรืออุณหภูมิที่ API ไม่ได้วัด

## English scope

Web 0.2.1 integrates the existing owned Hello library as an explicit, retained, local-only Lab view. It installs and validates two Wut-owned packages, executes their actual WASM in fresh native Workers, and persists Wut definition/profile-note data. Profiles do not isolate third-party cookies. Cached app-owned files can support offline launch after the root shell confirms readiness. Updates remain manual; existing clients are retained. This candidate requires source-bound browser qualification, full CI and Preview verification before any Production merge. Linux automated WebKit results must never be represented as physical Safari/iPhone/iPad results.
