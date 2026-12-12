# Wut Web roadmap — proposed acceptance gates

This is a proposed sequence, not a promise that later features already work. Web versions are independent of Android versions. This branch includes the reviewed v0.1.1 compatibility work and the v0.1.2 local file module and UI. Later runtime experiments require their own review and evidence before integration. No milestone means that an APK or an arbitrary native application can run in a web page.

## Checkpoint — 13 December 2026, Asia/Bangkok

- **PWA 0.1.1:** [PR #6](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/6), Web CI [49007560988](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49007560988), and the dedicated [HTTPS Preview](https://ee363529.wut-browser-web.pages.dev/) passed their recorded desktop-engine checks. Root separately matched all served shell bytes to CI and passed 126 live HTTPS/offline assertions in Chromium and Firefox. Production has not been replaced by this preview.
- **Local files 0.1.2:** storage core passed 431 assertions and its real product UI passed 281 across Chromium, Firefox and Linux WebKit. The actual before-fix UI refresh-race failure is retained alongside the corrected result in [local-files-v012 evidence](evidence/local-files-v012/manifest.json). See [LOCAL_FILES.md](LOCAL_FILES.md) and [LOCAL_LIBRARY_UI.md](LOCAL_LIBRARY_UI.md).
- The complete remote storage checkpoint `ca4ca321d3175af43622db4e6dfaef4043ff9bf5` has the same Git tree `02813f7b64d6a763c887d493558364232d2336e1` as reviewed local checkpoint `db8cf9c8a2303e9408e530064c537e39f60cf2e3`. This documentation update follows that checkpoint. The separate Web CI workflow now retains both local-file lanes. A GitHub CI result for this new branch and production deployment are still pending; local test results are not relabeled as CI.
- **Runtime and session research:** separate branches are being tested. They are not part of this local-files preview. A whole-browser app-shell update sequence is also being exercised separately; a successful stored-file read does not itself prove update migration.
- Physical iPhone/iPad, installed iOS PWA and macOS Safari remain **Not Tested**. Owner diagnostics are available in the app. No Google account login, Wolvesville gameplay, Roblox execution or arbitrary APK support is implied by any result above.

ไทย: ส่งซอร์สและหลักฐานขึ้นสาขาแยกแล้ว ระบบไฟล์เก็บข้อมูลที่ผู้ใช้เลือกไว้ภายในเครื่องและตรวจแฮชก่อนเขียน/อ่าน ไม่รันไฟล์เกมที่อัปโหลดเอง การลบไฟล์ต้องระบุเกมและรุ่นข้อมูลตรงกัน ระบบ Android และเว็บไซต์ Production เดิมยังไม่ถูกแทนที่จากสาขานี้

แผนนี้เป็นลำดับงานที่เสนอ ไม่ใช่รายการความสามารถที่ทำสำเร็จแล้ว เลขรุ่น Web แยกจาก Android ทุกขั้นต้องมีหลักฐานจริงตามขอบเขต ไม่ใช้ผลจากเครื่องมือจำลองแทนผลบน iPhone/iPad จริง และไม่อ้างว่าเปิด APK ได้ในเว็บ

## Versions and required proof

| Proposed Web version | Scope | Evidence needed before calling it supported |
|---|---|---|
| **0.1.1** | Safari/iPadOS PWA compatibility | Honest current-window/install status; English/Thai Home Screen instructions; safe-area and orientation layout; owner-run diagnostics; actual desktop-engine tests. A physical installed iPhone/iPad PWA and macOS Safari remain **NotTested** until separately observed. See [PWA_COMPATIBILITY.md](PWA_COMPATIBILITY.md). |
| **0.1.2** | Local Virtual File System and Game Library | Owned per-game namespaces; OPFS with explicit IndexedDB fallback; quota/write errors; atomic metadata and recoverable interrupted writes; export/import validation; exact owned-game deletion; real restart, update and crash tests. Never delete an entire origin to clear one game. |
| **0.1.3** | Virtual Profile and Multi-instance Research | A clear distinction between application namespaces and browser storage partitions. Test multiple installed PWAs and separate owned origins with actual cookie, localStorage, IndexedDB, CacheStorage and Service Worker markers, plus sessionStorage and fresh worker challenges. Results must identify which mechanism actually separates data. No claim that ordinary Wut panes isolate external-game cookies. |
| **0.2.0** | WebAssembly Game Runtime | Run only owned or authorized programs through an explicit capability interface. Measure actual module execution, bounded work, error handling, input/audio lifecycle and durable save recovery. WASM exposure alone is insufficient. WASI needs an implemented, restricted host interface; it is not supplied automatically by the browser. |
| **0.3.0** | GPU Acceleration and Adaptive Resource Scheduler | Verify actual rendered frames/readback, context loss and recovery, and per-workload frame timing in WebGPU/WebGL1/WebGL2 where usable. Use only available browser signals. Unavailable RAM, thermal, GPU and external-game metrics remain unknown. A scheduler must disclose its policy and provide accessible controls. |
| **0.4.0** | Virtual Application Runtime Prototype | A defined subset of owned applications, bounded capabilities and explicit unsupported operations. Tests cover permissions, lifecycle, save compatibility and failure isolation. This is not a general Android/Windows emulator and grants no access to other sites' sessions. |
| **0.5.0** | Game Compatibility and Virtual Platform Integration | Per-game, per-version evidence for authorized content and official launch routes. Record loading, authentication, return/popup behavior, real gameplay, input, audio, saves and update recovery separately. Observe publisher restrictions and browser eligibility. Do not bypass DRM, anti-cheat, authentication or platform security. |

## Capability matrix to grow with evidence

Future modules may examine WebAssembly, WebGPU, WebGL1/2, Workers, SIMD, SharedArrayBuffer, WebAudio, Gamepad and touch. Every entry must distinguish API exposure, a completed owned workload, performance measurement and a physical input/device test. Cross-origin isolation and an actual SharedArrayBuffer workload need a separately reviewed hosting policy; this compatibility branch does not change COOP/COEP or relax script CSP.

The current diagnostic performs only an empty WASM compile attempt, a challenged bundled Worker echo and creation/release of tiny GL contexts. It does not certify graphics output, WASM SIMD, WASI, gamepad hardware or game compatibility. A CSP-blocked WASM attempt is recorded as an exposed API with a blocked/failed probe, not as an unsupported platform. The [WebAssembly security model](https://webassembly.org/docs/security/) and the [WebGPU specification](https://www.w3.org/TR/webgpu/) describe capabilities and boundaries, not Wut test results.

## Storage acceptance

Use user-owned test files, never private game uploads. A useful local-storage release must demonstrate all of the following:

1. Quota estimates and denied/full-storage writes are handled without losing the last committed metadata.
2. Game/profile names cannot escape their reserved namespace; malformed or future schemas remain intact and block destructive mutation.
3. Import verifies format, bounds and content hashes before making a new dataset active. Export identifies what was included and never silently includes external cookies or account tokens.
4. Deleting one owned game preserves other games, unrelated origin files, browser caches and account data.
5. Fresh-process reopen, worker termination, interrupted import/write, browser crash and app-shell update each have an explicit readback protocol. A successful write in one document is not restart proof.
6. Persistence requests report the browser's actual decision, including a pending response. Backups remain necessary: an origin quota is an estimate, and users or the operating system can remove data. [WebKit storage policy](https://webkit.org/blog/14403/updates-to-storage-policy/) and [OPFS design](https://webkit.org/blog/12257/the-file-system-access-api-with-origin-private-file-system/) are the relevant platform constraints.

## iPad workspace and lifecycle acceptance

Future two/four-pane experiments need an owned physical iPad: portrait/landscape, resizable windows, keyboard and trackpad focus, touch input, safe areas, and both requested fullscreen presentations where the platform permits them. The evidence must show whether switching panes retains the same document. Background suspension, memory pressure and a terminated browser process may end live JavaScript; a reload or restored metadata must never be described as continuous gameplay.

Physical iOS/iPadOS installed-PWA behavior and macOS Safari remain **NotTested** in this branch. Linux Playwright WebKit/WPE is a separate automated engine result. It cannot verify Home Screen installation, actual cutouts/status bars, device rotation, iOS keyboard geometry, multitasking or OS background retention.

## External games and official routes

Wolvesville's real authentication popup/return and gameplay are still unverified in Wut Web. The previously observed direct loading/terms screen and the single failed cloud-browser iframe attempt are limited observations, not a compatibility pass and not proof of a specific response-header cause. This roadmap authorizes no new game probe or account action.

Roblox has an official Web Play beta. As checked on 12 December 2026, its support page describes Chrome on Windows, macOS and Android with account/device eligibility; iPhone/iPad and Safari are not yet supported by that beta. A future Wut launcher can link to the official route, while leaving eligibility and execution to Roblox. This does not imply embedded iOS support. Sources: [Roblox Support — Web Play beta](https://en.help.roblox.com/hc/en-us/articles/56268653893524-Play-Roblox-in-Your-Web-Browser-Web-Play-Beta), [official rollout announcement](https://devforum.roblox.com/t/web-play-public-beta-now-rolling-out/5011667), and [official WebGPU rendering update](https://devforum.roblox.com/t/sharper-web-play-rendering-with-webgpu/4996719).

## Delivery boundary

Keep a static deployment that fits the existing free hosting arrangement. Preserve separate preview/production branches, exact build hashes, manual app-shell activation and a documented rollback. Do not add server-side rendering, telemetry, external compute, private-game uploads or paid services as an implicit prerequisite. New permissions, CSP changes, libraries and artifact formats need their own concrete review. Acceptance records must identify source, build, engine/device, method, failures and untested areas; no future version is published merely by appearing in this table.

ไทย: งานถัดไปต้องรักษาข้อมูลเดิม แยกขอบเขตที่เก็บข้อมูลอย่างตรงไปตรงมา และทดสอบการปิด/เปิดใหม่กับอัปเดตจริง ไม่รับประกันว่าเกมจะทำงานเบื้องหลังตลอดเวลา ไม่ลดความปลอดภัยของเบราว์เซอร์เพื่อให้ผลทดสอบผ่าน และไม่ถือว่าการเข้าถึง API เท่ากับเล่นเกมหรือแยกบัญชีได้สำเร็จ
