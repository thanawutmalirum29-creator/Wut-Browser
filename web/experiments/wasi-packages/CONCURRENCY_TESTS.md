# Actual IndexedDB stale-writer qualification

This additional Issue #3 checkpoint tests the existing package prototype's revision comparison using two actual same-origin pages and separate native IndexedDB connections. **No package/runtime product source changes are needed.** The original 55 host and 251 browser assertion receipts remain byte-identical and their source bindings were checked again.

## Result — 13 December 2026, Asia/Bangkok

The final focused run passed **222 assertions**: 71 in each of Chromium 151.0.7922.34, Firefox 153.0 and Linux WPE WebKit 26.5, plus nine shared source-binding assertions. Each engine ran these cases in a fresh disposable browser context:

| Case | Actual competing operations | Required result |
| --- | --- | --- |
| Stale install | A observes v1/revision 1; B commits v2/revision 2 and a new note before A resumes | A's real write transaction reads revision 2, aborts with `package-state-conflict`, issues no PUT and preserves B's exact package/hash/note |
| Overlapping installs | A and B hold the same already-completed real revision 1 observation, then both install operations resume | Exactly one activation commits revision 2; the competing operation aborts; both connections read the same winner and retained note |
| Stale rollback | A observes v2/revision 2 with v1 retained; B reactivates v2/revision 3 and changes the note before A resumes | A's rollback reads revision 3 and aborts; v2, retained v1 and B's note remain intact |

After every conflict, the previously aborted writer performs a fresh valid install. The test records an actual completed read/write transaction and verifies that its connection ID is the same native connection object that aborted. A real dedicated Worker then executes the newly installed package bytes with the expected version, stdout, exit status and package hash. All nine cases passed.

The overlapping-install case does not assume which caller wins. In the final 222-assertion receipt, B (v2) won in Chromium and Firefox, while A (v1) won in WPE WebKit. Both observed orders preserved the successful writer's result. No parallel CPU execution or simultaneous database commits are claimed: conflicting IndexedDB writes are serialized by the browser.

## Why this is a real concurrency test

The fixture calls the unchanged `OwnedPackageStore` methods. Its only delivery gate wraps a particular store instance's public `inspect()` method **after the original method has finished its actual readonly transaction and produced its real result**. It keeps that exact result pending while another page commits; it does not change the returned data, IndexedDB implementation, clock or transaction outcome.

Passive listeners record the real native transaction object, its connection object, `active` reads, PUT requests, completion and abort events. The losing operation must attempt one actual write transaction, read the newer revision inside that transaction, abort without a PUT and never emit completion. Merely receiving an expected JavaScript error is insufficient to pass.

Each page's trace is bounded to 256 entries, with no dropped entries in this run. The fixture holds no long-lived database transaction and does not poll a request to keep a transaction artificially alive. It uses two overlapping asynchronous operations with deliberately stale observations. There are no mocked successful writes, fixed sleeps, retry-until-pass loops, backend requests or browser security-disabling options.

The first focused run passed 204 assertions. The final run adds 18 direct observations/assertions proving that the recovery commit uses the exact aborted connection. The original receipt remains available in the development handoff; `evidence/concurrency-report.json` is the complete source-bound **222** receipt. No earlier failed run is being relabeled as passed.

## Reproduce

From `web/` with the existing locked dependencies and installed Playwright engines:

```sh
node experiments/wasi-packages/test-concurrency.mjs
```

`WUT_PACKAGE_CAS_EVIDENCE` chooses the output folder; `WUT_PACKAGE_CAS_ENGINES` optionally selects a comma-separated engine subset. The default runs all three. Existing `WUT_TEST_<ENGINE>_EXECUTABLE` variables can select installed real browsers. The harness serves only its owned fixture, fixed package resources and unchanged console host on loopback, records off-origin/HTTP-method/page-error observations, then closes only its own contexts and browser processes.

The supplemental manifest binds this new harness and report to the original source hashes and records the untouched 55/251 receipts. The original package manifest is retained as its original checkpoint, rather than rewritten to imply these concurrency tests were part of the earlier run.

ไทย: ผ่านการทดสอบตัวเขียนข้อมูลที่ล้าสมัยจริง 222 assertions บนสาม engine โดยใช้สองหน้าเว็บและคนละการเชื่อมต่อ IndexedDB ตัวเขียนที่ถือ revision เก่าต้องอ่าน revision ใหม่จริงในธุรกรรมเขียน แล้ว abort โดยไม่มี PUT ข้อมูลของตัวเขียนที่สำเร็จยังอยู่ครบ จากนั้น connection ที่เคย abort ยังบันทึกรุ่นใหม่และรัน WASM ที่ติดตั้งไว้ได้ การกั้นเพื่อทดสอบทำเฉพาะการส่งคืนผลอ่านที่เสร็จแล้ว ไม่ปลอมผลฐานข้อมูล งานนี้ยังเป็น prototype แยก ไม่ใช่ผลบน iPhone/iPad จริง ไม่เพิ่มความสามารถ APK/Roblox/PWA/offline หรือการแยก Cookies ของเกมภายนอก
