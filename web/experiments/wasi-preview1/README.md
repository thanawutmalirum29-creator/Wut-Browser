# Owned WASI console prototype

This separate experiment advances the restricted runtime work in [Issue #3](https://github.com/thanawutmalirum29-creator/Wut-Browser/issues/3). It is **not included in the Web 0.2.0 production build** and changes no Android source or release gate.

## What actually runs

The original 191-byte `hello.wasm` imports the real `wasi_snapshot_preview1.fd_write` and `proc_exit` interfaces. Its `_start` function asks the host to read the guest's iovec, writes `Wut owned WASI program` and a newline to stdout, and passes the returned error code to `proc_exit`. The host writes the actual byte count into guest memory; tests read that location separately. `hello.wat` is a readable reference; `build-fixture.mjs` reproducibly emits and validates the checked-in binary without a downloaded compiler. The program and experiment use the existing [owned-runtime MIT license](../../runtime-source/LICENSE).

SHA-256: `cf006afadce9f0bad6609213c1f7bf8c80ca1ac59973b262cd3752cc484cf0fd`.

Each invocation uses a new dedicated Worker, a new WebAssembly instance and one 65,536-byte linear memory with a maximum of one page. This is **linear memory only**, not browser/process RAM. The Worker fetches only the fixed first-party binary, bounds its response, checks the hash and checks the exact import list before instantiation. The program receives stdout, stderr and exit capabilities. It receives no filesystem, network, environment, DOM, cookies, clocks or account data.

The host validates every iovec and the result pointer before changing any output. Invalid later spans do not leave partially written console output. Combined stdout/stderr is bounded to 4 KiB; quota exhaustion returns an error and preserves earlier output. Multibyte UTF-8 fragments are joined before decoding. An explicit cancellation or a requested 15-second browser Timer terminates only that short command's Worker. Background/OS suspension may delay the Timer; this is not a hard real-time CPU quota. This deadline is not applied to game Workers.

## Evidence — 13 December 2026, Asia/Bangkok

- **56 host assertions passed**, including actual execution of the binary in eight independent memories, real exit status/guest byte count, denied file descriptors, out-of-bounds pointers, atomic invalid-iovec rejection, bounded output and split Thai UTF-8.
- **128 browser assertions passed** across Chromium 151.0.7922.34, Firefox 153 and Linux WebKit 26.5. These exercised the real UI and eight simultaneous real Workers, cancellation of one while another completes, corrupt/oversized binary rejection, a genuinely held module response reaching its deadline, and a later successful invocation. There were no off-origin requests or unexpected page errors.
- The first host assertion incorrectly expected 22 output bytes; the literal newline-terminated message is 23 bytes. The expected byte count and the readable WAT data length were corrected. The generated binary already wrote the correct 23 bytes. This was not recorded as a passing attempt.
- This is local prototype evidence, **not GitHub CI, production deployment, full WASI conformance, physical Safari/iOS or arbitrary-game support**. Raw browser observations and source hashes are in the adjacent evidence record.

## Reproduce

From `web/` with the locked dependencies and Playwright browsers installed:

```sh
node experiments/wasi-preview1/build-fixture.mjs --check
node experiments/wasi-preview1/test-host.mjs
node experiments/wasi-preview1/test-browser.mjs
```

The browser harness serves only the eight prototype resources on a disposable loopback origin with restrictive CSP, uses actual browser Workers, closes its browser contexts and writes a machine-readable report. `WUT_WASI_EVIDENCE` selects its report directory, `WUT_WASI_ENGINES` optionally selects engines, and `WUT_TEST_WEBKIT_EXECUTABLE` can select the qualified Linux WebKit build. Serving this folder as static files over HTTPS or localhost opens the bilingual prototype page; it is deliberately not added to the app shell cache or the main Launcher yet.

## Compatibility boundary

WASI is a set of host interfaces; an ordinary browser does not automatically supply them to a WASM module. This adapter implements **two console/exit functions**, not the rest of Preview 1, newer Component Model interfaces, a C standard library, an operating system or Android ART. Unknown program IDs and changed binary bytes are rejected. Uploading an APK or another binary cannot run it here. Separate Worker memories do not isolate third-party website cookies or prove OS process isolation. No guest file access or persistence is implemented; the existing Local files module remains separate.

The authority boundary is the restricted import object provided to the pinned guest. A same-origin JavaScript Worker itself is not a security sandbox for arbitrary hostile JavaScript. This prototype never accepts such scripts or arbitrary guest binaries. No WebAssembly security, CSP, TLS, DRM, game integrity or browser-origin restriction is disabled.

Primary specifications checked on 13 December 2026: [WASI Preview 1 interfaces](https://wasi.dev/releases/wasi-p1), [WASI capability model](https://wasi.dev/security), and [WebAssembly security](https://webassembly.org/docs/security/). Those describe the platform; the test report above describes only Wut's owned sample.

ไทย: Prototype นี้รันโปรแกรม WASM ที่ Wut สร้างเองจริงและมีผลทดสอบ แต่ยังไม่ใช่ระบบรันแอป Android ไม่รองรับ Roblox/APK/ไฟล์โปรแกรมที่นำเข้ามาเอง การแยก Worker และหน่วยความจำไม่ใช่การแยกบัญชีเว็บไซต์ภายนอก งานถัดไปต้องกำหนดสิทธิ์และรูปแบบโปรแกรมที่รองรับอย่างชัดเจนก่อนเพิ่มการอ่าน/เขียนไฟล์หรือรวมเข้าผลิตภัณฑ์หลัก
