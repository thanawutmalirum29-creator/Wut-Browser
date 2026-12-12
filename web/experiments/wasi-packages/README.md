# Owned local package prototype / ต้นแบบแพ็กเกจภายในเครื่อง

This isolated [Issue #3](https://github.com/thanawutmalirum29-creator/Wut-Browser/issues/3) experiment installs **two original versions of one small Wut Hello program**, executes the installed bytes, updates the active version and explicitly rolls back while retaining its app data. It is based on the reviewed `wasi-preview1` console prototype and reuses that unchanged host. It is **outside the Vite build, production deployment, PWA cache and Android release gates**.

ไทย: ต้นแบบนี้ติดตั้งแพ็กเกจ Hello ที่ Wut สร้างเองสองรุ่นลงใน IndexedDB แล้วรันโปรแกรมจริงผ่าน Worker มีการอัปเดต ย้อนกลับ และเก็บโน้ตเฉพาะแพ็กเกจไว้ครบ ไม่ใช่ตัวติดตั้งแอปทั่วไป ไม่รัน APK หรือ Roblox และยังไม่รวมเข้าหน้า Launcher รุ่นใช้งานจริง

## What works

- The page has working Thai/English controls to download either original package, import it from a local file, install/activate v1, install/update v2, run the active installed version, retain a local note, and explicitly roll back.
- The versioned JSON envelope contains the schema, package ID, exact version, license, ABI, capability list and a bounded base64 WASM module. Validation copies caller bytes before asynchronous work, checks exact allowed keys and both catalog hashes, then compiles the module and checks its actual imports and exports.
- Only the two exact checked-in envelopes are accepted. Changes to their bytes, unknown versions/IDs/capabilities, malformed input, oversized files and APK files are rejected. The import is local; there is no upload API or arbitrary URL/program input.
- Actual IndexedDB transactions write the package record and active pointer together. Completion is reported after the transaction completes, not after a single request succeeds. A revision comparison rejects stale writes. The preceding version stays installed; rollback revalidates its bytes and changes the active pointer in a transaction. Installation/rollback never clears the `appData` store.
- The note is stored under `[package ID, "note"]` and survives the tested update and rollback. It is an app-data example, **not a guest filesystem or SaveGame API**. Only one package ID is supported; multi-package isolation is not claimed.
- Execution reads and validates the installed envelope from IndexedDB, transfers a private copy to a new dedicated Worker, validates again in that Worker and executes its actual WASM bytes. It never fetches a replacement program during execution. v1 and v2 have genuinely different stdout.
- A run clears its previous displayed output before beginning, then shows the actual completed version, stdout, exit code and Worker receipt. Cancellation applies only to the current short command or pending installation action.

The transaction design follows the [IndexedDB transaction lifecycle and abort model](https://w3c.github.io/IndexedDB/#transaction-lifecycle). The narrow guest capability boundary follows the [WASI host capability model](https://wasi.dev/security). These specifications describe the underlying model; the receipts below document the exact behavior observed in this experiment.

## Trusted programs and bounds

Both programs and this experiment use the existing [owned runtime MIT license](../../runtime-source/LICENSE). `build-packages.mjs` generates the deterministic envelopes without downloading a compiler. Its v1 binary is byte-identical to the original `wasi-preview1/hello.wasm`.

| Version | Envelope bytes | WASM bytes | Actual stdout, followed by newline |
| --- | ---: | ---: | --- |
| 1.0.0 | 647 | 191 | `Wut owned WASI program` |
| 2.0.0 | 651 | 194 | `Wut owned WASI program v2` |

| Version | Envelope SHA-256 | WASM SHA-256 |
| --- | --- | --- |
| 1.0.0 | `b8917cf5b9f2cc6895fb36d65036e965f8677fc4aa5ff6bc0cb00eb018326263` | `cf006afadce9f0bad6609213c1f7bf8c80ca1ac59973b262cd3752cc484cf0fd` |
| 2.0.0 | `9c7b5d21d7de03124143e54ad8d277ce1e0f5de792ed2c3425c6f4c4e91a80ec` | `b43f87b7f42256de76bf4c241415d6a18e0c1e80986f57872622677d479c68d1` |

The envelope limit is 4,096 bytes; the decoded module limit is 512 bytes. Accepted catalog envelopes are smaller and must match their exact lengths. The note limit is 1,024 UTF-8 bytes. The host supplies only `fd_write` and `proc_exit`; combined stdout/stderr is bounded to 4,096 bytes. Each program has exactly one 65,536-byte WASM linear memory page with no growth. **That number is not process RAM.**

The guest receives no filesystem, network, environment, DOM, cookies or account capabilities. The JavaScript Worker itself is ordinary same-origin JavaScript, not a sandbox for arbitrary hostile scripts; such scripts are never accepted here. A requested 15-second browser Timer limits each short command and pending UI operation. OS suspension may delay the Timer: it is not a hard real-time CPU quota and is not applied to game Workers.

## Actual evidence — 13 December 2026, Asia/Bangkok

Deterministic package regeneration/check passed. The final host run passed **55 assertions**. The final browser run passed **251 assertions**: 79 in each of three actual engines plus 14 shared source-integrity assertions.

| Engine actually launched | Real install/update/rollback | Real aborted write | Browser process reopen | Actual installed-byte execution |
| --- | --- | --- | --- | --- |
| Chromium 151.0.7922.34 | Passed | Passed | Passed | Passed |
| Firefox 153.0 | Passed | Passed | Passed | Passed |
| Linux WPE WebKit 26.5 | Passed | Passed | Passed | Passed |

Every engine downloaded the original v1 envelope through the browser, imported it through the file input, executed v1 and saved a local note. Seven different invalid imports preserved the exact active record, package hash and note. A genuinely held HTTP package response was cancelled through the UI; releasing the late response did not install it.

For atomicity, the browser harness temporarily observes the real package `put()` request and invokes the real `IDBTransaction.abort()` when that request succeeds. All engines recorded `requestSucceeded: true`, `aborted: true`, `completed: false`. Reading the actual database afterward found the original v1 and note with no orphaned v2. This is transaction fault injection; it is not a mocked IndexedDB result and does not simulate physical power loss.

Each engine then installed and executed v2, explicitly rolled back and executed v1, closed its persistent browser context, and invoked a fresh `launchPersistentContext` using the same disposable profile. After that browser-process reopen, the active/previous versions, both envelopes and note were restored. Actual installed v1 executed while package-file requests were blocked; no package request was even attempted. The page and JavaScript still came from the local server, so this is **not an offline app-launch test**.

Separate Worker-boundary checks cancelled one command while an unrelated command completed and rejected a changed envelope in the Worker before guest execution. The four UI runs had four different actual Worker receipts. Each engine observed six Worker creation events; the immediately cancelled seventh Worker object terminated before the instrumentation observed it. No test requires a cancelled command to begin guest execution. No off-origin requests, uploads or unexpected page errors were observed.

Raw evidence is in [evidence/host-report.json](evidence/host-report.json), [evidence/browser-report.json](evidence/browser-report.json) and [evidence/chromium-installed-package.png](evidence/chromium-installed-package.png). The reports bind their actual source hashes. The original first browser run also passed 224 assertions; the final run adds cancellation/Worker boundary coverage and is the source-qualified result above. No failed test attempt was discarded or represented as passed.

ไทย: ผ่านจริง 55 host assertions และ 251 browser assertions บน Chromium, Firefox และ Linux WebKit ครอบคลุมการเขียนแล้ว abort ธุรกรรมจริง การยกเลิกดาวน์โหลด อัปเดตจาก v1 เป็น v2 ย้อนกลับ v1 และเปิดกระบวนการเบราว์เซอร์ใหม่โดยใช้ข้อมูลเดิม ผล Linux WebKit ไม่ใช่ผลบน iPhone/iPad จริง ยังไม่ได้ทดสอบไฟดับ รีบูตอุปกรณ์ การล้างข้อมูลโดยระบบ หรือการเปิดแอปออฟไลน์

## Reproduce and review

From `web/` with the existing locked dependencies and Playwright browser builds installed:

```sh
node experiments/wasi-packages/build-packages.mjs --check
node experiments/wasi-packages/test-host.mjs
node experiments/wasi-packages/test-browser.mjs
```

`WUT_PACKAGE_HOST_EVIDENCE` and `WUT_PACKAGE_BROWSER_EVIDENCE` select output directories. `WUT_PACKAGE_ENGINES` can select a comma-separated subset of `chromium,firefox,webkit`; the final receipt above used all three. `WUT_TEST_<ENGINE>_EXECUTABLE` can select an already installed actual browser. No browser security-disabling flags or HTTPS-validation bypass are used.

The browser harness serves an explicit allowlist of prototype resources plus the unchanged console host on a temporary loopback origin, uses only its own temporary browser profiles, and closes/removes those profiles after recording results. It never deletes an existing user profile/database. The package-response hold and IDB abort injection exist only in the harness.

For manual development review, serve `web/` as static files over localhost or HTTPS and open `/experiments/wasi-packages/`. There is no new production route, deployment configuration, dependency, backend, Service Worker or permission request.

## Remaining boundaries

This is a source prototype, not an app store, general WASI implementation, Android emulator or compatibility claim for Wolvesville/Roblox/APK. The owned commands have no graphics, audio, gamepad, guest file access or SaveGame protocol. Their app-data namespace does not isolate third-party browser cookies. Storage is subject to the browser and device's retention behavior; a successful graceful browser-process reopen does not prove survival of power loss, storage eviction, a crashed OS, uninstall or a future schema migration. Physical Safari/iOS/iPadOS, installed PWA and offline launch remain **Not Tested** here.

Before integration, the separate work still needs a reviewed package trust/distribution policy, actual supported game/runtime formats, migration and storage-recovery rules, and a product decision about app-data capabilities. This checkpoint does not mark the Virtual Application Runtime roadmap complete.
