# App shell and Session lab worker coexistence

**Passed: 224 assertions across Chromium, Firefox and Linux Playwright WebKit** on the actual Web 0.2.0 candidate shell `2981ffb659953e247ba73067`. This is a scoped integration test of two real Service Worker registrations. It does not establish independent accounts for external games, physical Safari compatibility or installed iOS PWA behavior.

## Boundaries tested

The root app shell uses `/sw.js` with scope `/`. The Session lab uses `/session-lab/sw.js` with scope `/session-lab/`. The generated root offline allowlist excludes the Session lab. Its narrower worker handles only its own navigation and synthetic probe; it does not cache the application or game pages.

The harness serves the complete immutable built distribution with its actual production `_headers`. After the real first root-worker installation, it verifies that the existing launcher was not claimed automatically, then navigates normally to establish a root-controlled launcher. This explicit fixture navigation occurs before recording the launcher document baseline.

The actual Settings link opens the lab with `noopener`. From this point the lab document is retained through **Read → Write → Read → Reset**. No registration or storage result is mocked. The test checks:

- Read reports the actual controller state and creates no narrower registration.
- Explicit Write creates the narrower registration, obtains its real controller without reloading the lab, writes five synthetic stores and receives a fresh nonce through the worker's actual fetch handler.
- Both registrations coexist with the correct script URLs and scopes. A request to the lab probe from the root-controlled launcher reaches the ordinary server's HTTP 404, not the narrower worker. A second real lab page reads the stored markers.
- The original launcher's document ID, time origin and exact root worker object remain unchanged. Every root Cache Storage response retains its status, length and SHA-256 bytes through lab writing and reset.
- Reset deletes only the lab's exact markers and unregisters its narrower worker. It preserves the root registration and cache. The live lab controller can remain attached after unregistering; the result correctly reports that it is no longer bound to an active registration.
- A later lab navigation has no narrower controller. The real root launcher still opens in a new page after the actual origin listener and sockets are stopped, reads its saved Thai language and dark theme, and retains its exact offline cache. Both uncached host and browser negative controls fail.

The last check is a **new-page launch in the same browser process**. The separate [PWA update migration protocol](PWA_UPDATE_MIGRATION.md) proves actual cold browser-process restart across the three built versions.

## Actual engine observations

| Engine | Version | Initial lab popup controller | After reset and later navigation | Assertions | Result |
| --- | --- | --- | --- | ---: | --- |
| Chromium | 151.0.7922.34 | Root worker | Root worker | 71 | Passed |
| Firefox | 153.0 | None | None | 71 | Passed |
| Linux Playwright WebKit | 26.5 | Root worker | Root worker | 71 | Passed |

All three engines obtained the correct narrower controller after explicit Write. In every engine, the root launcher retained its own exact controller throughout. All three correctly reported the live lab controller after unregistering as present but no longer associated with a registered active worker. The remaining 11 assertions check source/manifest invariants. No off-origin request or unexpected page error occurred, and all disposable browser profiles were removed.

Firefox's lab popup being initially uncontrolled is an observed browser lifecycle boundary, not evidence of an independent cookie store. The UI reports that state directly. The harness preserves it without reloading the popup before probing or manufacturing a worker claim.

## Reproducible evidence

Execution: **13 December 2026, 01:53:49–01:54:00 Bangkok** (12 December, 18:53:49–18:54:00 UTC).

- Final receipt: `evidence/runtime-integration/session-lab-coexistence-report.json`, SHA-256 `578cc9cd183c80530fe5ab6b9ef84676060d9aa3689b01ce6d579b1f32eca38d`.
- Harness: `tests/session-lab-coexistence.mjs`, SHA-256 `708446facc1a6b6b52ef6fe6b57dbd57e7991766131be8110161712e275482b1`.
- Complete local execution: `web-test-tools/session-lab-coexistence-qualified-2981/`, including actual Thai lab screenshots and owned request paths. No browser profile or account data is included in committed evidence.
- Earlier failures are preserved in `evidence/runtime-integration/session-lab-coexistence-qualification.json`. The first harness incorrectly required the initial launcher to be automatically claimed, contrary to the app's deliberate no-claim update policy. The next two attempts incorrectly required the new Firefox lab page to have a root controller, including after ordinary reload. The corrected test records the actual root-or-uncontrolled lab state while retaining all root identity/cache/document, narrower-write/fetch and scoped-reset assertions. The production code was unchanged.

```sh
WUT_SESSION_LAB_COEXIST_DIST=/absolute/immutable/dist \
WUT_SESSION_LAB_COEXIST_EVIDENCE=/absolute/fresh/evidence \
node tests/session-lab-coexistence.mjs
```

The default runs all three engines. CI shards set `WUT_SESSION_LAB_COEXIST_ENGINES` to the actual lane's single engine; a single lane's result does not set `fullThreeEngineAcceptance`. The evidence directory must be fresh. Actual executable overrides use the project's `WUT_TEST_<ENGINE>_EXECUTABLE` variables.

## ภาษาไทย

ผลนี้ยืนยันว่า Service Worker ของหน้า Wut และของห้องทดลองอยู่ร่วมกันได้จริง การเขียนหรือล้างข้อมูลห้องทดลองไม่เปลี่ยนเอกสารเดิมของ Launcher ไม่ลบทะเบียน worker หลัก และไม่เปลี่ยนไบต์ในแคชออฟไลน์ของแอป ผ่าน 224 assertions ในเอนจินที่ระบุข้างต้น

Firefox เปิดหน้าห้องทดลองใหม่โดยยังไม่มี controller ในเงื่อนไขที่ทดสอบ จึงรายงานตามจริง เมื่อกดเขียน ห้องทดลองได้รับ controller ของตนและตรวจการตอบกลับจริงครบ ส่วนการ unregister ไม่ได้ทำให้ controller ของเอกสารที่ยังเปิดอยู่หายทันที ระบบแสดงความต่างนี้ชัดเจน ผลนี้ไม่ใช่การทดสอบ Safari/iPhone/iPad จริง และไม่ได้หมายความว่า Wut แยกบัญชีเว็บไซต์เกมภายนอกได้
