# Wut Web roadmap — proposed acceptance gates

This is a proposed sequence, not a promise that later features already work. Web versions are independent of Android and the long-term platform milestones in [Issue #3](https://github.com/thanawutmalirum29-creator/Wut-Browser/issues/3). The deployed 0.2.0 preview includes the reviewed PWA compatibility and local file library, owned Session lab and an original WebAssembly sample. No milestone means that an APK or arbitrary native application can run in a web page.

## Checkpoint — 13 December 2026, Asia/Bangkok

Latest deployed product: shell `b8d8d5df3e8be268ac7de208`, exact main `77bdf15b382770bb06b3157335887b9f81a60c4c`. Android v0.1.3 completed its signed Preview release and production 0.1.2 → 0.1.3 upgrade gate before Web promotion. [main CI 49019346726](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49019346726) passed **5/5 jobs**; all five artifact digests, **31 raw reports** and **38 build files** were independently verified. Cloudflare Dashboard identifies **Production / main / `77bdf15`** at [immutable `9f8ccbe4`](https://9f8ccbe4.wut-browser-web.pages.dev/). The [primary site](https://wut-browser-web.pages.dev/) passed a fresh **37-asset and 7-header HTTPS binding** to those bytes. The earlier 259-assertion primary browser run retains its original source and was not counted as a new run. The repaired direct former-production 0.1.0 update separately passed **382 local assertions** across three engines. See [current evidence](TEST_RESULTS.md), [runtime](OWNED_RUNTIME.md) and [policy](OWNED_RESOURCE_POLICY.md).

The failed [main CI 49017891008](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49017891008) remains historical evidence. Six test-only repairs added native fullscreen readiness and retained Document-handle identity, including real reload negative controls; the complete fresh main gate now passes on unchanged product bytes. The exact earlier Firefox event sequence remains unproven. Earlier sparse-cadence and fullscreen-readiness failures also remain recorded. **GitHub Preview release [`web-v0.2.0`](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/web-v0.2.0) is published** at the tested source; [project status](../../PROJECT_STATUS.md) records the broader work. Physical-device and full external-game qualification remain separate.

- **Historical PWA 0.1.1:** [PR #6](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/6), Web CI [49007560988](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49007560988), and the dedicated [HTTPS Preview](https://ee363529.wut-browser-web.pages.dev/) passed their recorded desktop-engine checks. Root separately matched all served shell bytes to CI and passed 126 live HTTPS/offline assertions in Chromium and Firefox. This preview was not promoted separately; its reviewed functionality is now included in 0.2.0.
- **Local files 0.1.2:** storage core passed 431 assertions and its real product UI passed 281 across Chromium, Firefox and Linux WebKit. The actual before-fix UI refresh-race failure is retained alongside the corrected result in [local-files-v012 evidence](evidence/local-files-v012/manifest.json). See [LOCAL_FILES.md](LOCAL_FILES.md) and [LOCAL_LIBRARY_UI.md](LOCAL_LIBRARY_UI.md).
- The final remote storage checkpoint `2c81d9d2bfdbd208bbb6a8c12b566fb679579142` matches reviewed local tree `d83d49bd7315a9bbfe9984eb22c32c8e7d0f78dc`. Its [real HTTPS Preview](https://c7c9fab0.wut-browser-web.pages.dev/) passed 142 live assertions in Chromium/Firefox against the reviewed local build. That result is not relabeled as GitHub CI.
- **Historical owned runtime candidate:** shell `2981ffb659953e247ba73067` passed runtime 192, retained Launcher/export 73, actual adaptive UI 109 and bounded policy/Canvas diagnostic 107 assertions across the three tested desktop engines. Those results, and any sustained-run receipts pinned to that earlier shell, remain evidence for those bytes. The deployed `b8d8…` sample has its own CI and live receipts. It has real Workers, WASM, Canvas/WebGL rendering and explicit local saves; it does not execute imported game binaries.
- **Session research:** the final owned Session lab passed 1,601 assertions, including 2/4/8 contexts, five durable stores, fresh worker challenges and real process restarts. Same-origin contexts shared their origin data; separate controlled hostnames were distinct. Physical multiple Home Screen installs remain untested. This is not an external-game cookie isolation claim.
- **Actual update migration:** the repaired 0.1.1 → 0.1.2 → 0.2.0 protocol passed **962 local assertions** on `b8d8…`, then **486 in each current CI engine shard**, preserving old live panes, exact files/archives/saves and cold offline recovery across three independently launched processes per engine. Native Document identity and actual reload negative controls replace numeric clock identity. Shared checks repeat between shards. The earlier 866 local / 454-per-shard PR results remain historical. See [PWA_UPDATE_MIGRATION.md](PWA_UPDATE_MIGRATION.md).
- Physical iPhone/iPad, installed iOS PWA and macOS Safari remain **Not Tested**. Owner diagnostics are available in the app. No Google account login, Wolvesville gameplay, Roblox execution or arbitrary APK support is implied by any result above.

ไทย: Android v0.1.3 เผยแพร่แบบ Preview พร้อมหลักฐานลงลายเซ็นและอัปเดตจากรุ่นเก่าแล้ว เว็บไซต์หลักใช้ Web 0.2.0 ซึ่งประมวลผลไฟล์และ Runtime บนเครื่องผู้ใช้ ไม่รัน APK หรือไฟล์เกมที่อัปโหลดเอง หลังเก็บหลักฐาน CI ที่เคยล้มเหลวและแก้ชุดทดสอบ 6 ไฟล์ รอบ main `77bdf15` / `49019346726` ผ่านครบ 5 งาน ตรวจรายงานดิบ 31 ฉบับและ Build 38 ไฟล์ตรงกัน Production `9f8ccbe4` ผ่านการเทียบไฟล์ HTTPS 37 รายการและ Header 7 รายการ ผลทดสอบเว็บจริง 259 assertions เดิมยังอ้างอิง source เดิม ไม่ได้รายงานเป็นการรันใหม่ GitHub เผยแพร่ [`web-v0.2.0`](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/web-v0.2.0) แบบ Prerelease แล้ว และยังไม่มีผล Safari/iPhone/iPad จริง จึงไม่เรียกว่า Stable

## Relationship to the master plan in Issue #3

The owner’s issue was reread on 13 December 2026. Its platform version numbers and the later Web-specific proposal describe separate tracks; neither is a promise to publish an unqualified feature. Android 0.1.3 completed its exact-source CI and signed release first. Web and experimental runtime work remain separate from that published Android source and its signing evidence.

| Master milestone | Existing concrete work | Remaining acceptance |
| --- | --- | --- |
| Platform 0.1.x stabilization | Android v0.1.3 Preview released; exact-source CI 49013782478 and signed release 49016293729 passed, including real production-signed 0.1.2 → 0.1.3 update | Physical phone/game/Google-login qualification remains separate; current Web main CI passed with retained historical failures |
| Platform 0.2 library and clone manager | Saved websites, local game folders, stable file IDs, native WebView profiles and separate Firefox prototype | A virtual file namespace is not a third-party cookie store; physical PWA instance behavior and broader clone workflows remain separate |
| Platform 0.3 parallel runtime | Dedicated owned-game Workers, bounded messages/timeouts, retained panes, focus and saved recovery | Broader runtime adapters, crash recovery, sustained 30/60/120-minute qualification and physical-device pressure measurements |
| Platform 0.4 virtual installation/storage | Atomic local files, checked hashes, scoped deletion and backup/import | Verified package format, authorized download queue, installation/update/rollback transactions and actual runnable-package validation |
| Platform 0.5 Web/PWA | Owned shell/library/runtime, actual update evidence, current main CI 5/5 and exact primary HTTPS byte binding | Obtain real Home Screen device results and qualify remaining capability modules |
| Platform 0.6 Roblox | Official route and eligibility documented below | Authorized account/gameplay proof; no embedded iOS or arbitrary Roblox runtime claim |
| Platform 0.7/0.8 Android/desktop runtime | Feasibility boundary documented; modules are not part of the current runtime | Licensed owned guest/program, real execution/input/display/isolation proof and acceptable device cost before enabling |
| Platform 0.9/1.0 integration/stable | Modules are independently testable and evidence is source-bound | Complete scoped compatibility, security/performance/upgrade proof; experimental work may remain excluded |

The proposed 15 architectural responsibilities are implemented only where supported: Launcher/core, library, owned instance manager, renderer, local files, session storage, network boundaries, diagnostics and bounded presentation policy already have concrete modules. A general virtual package manager, Android/Windows execution engine and arbitrary runtime permission manager are not implemented. Issue #3 remains open for that unfinished work.

### Separate WASI experiment, not deployed product support

The [WASI Preview 1 experiment](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-wasi-preview-prototype/web/experiments/wasi-preview1)
is committed separately at `c1c89b3ef6811113cac22d6980b8a925c86742d8`.
Its original 191-byte WASM program really calls `fd_write` and `proc_exit` through
a restricted Worker host. The module bytes, size and import list are checked;
output is bounded and the guest has no filesystem, network, cookies or DOM.
Actual host checks passed 56 assertions and Chromium/Firefox/Linux WPE browser
checks passed 128, including eight independent Workers, individual cancellation,
corrupt module rejection and a real held-response deadline. The browser deadline
can be delayed by OS suspension and is not a hard CPU quota.

This experiment is outside the Vite production build. It supports one owned
command and two host operations, not arbitrary WASI applications, Android APKs,
Windows programs or Roblox. Physical Safari/iOS remains untested. Its source,
screenshots, exact test receipts and independent review are committed on that
branch; no broader capability is inferred from successfully storing a binary.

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

The 0.1.1 diagnostic performs only an empty WASM compile attempt, a challenged bundled Worker echo and creation/release of tiny GL contexts. Its historical CSP-blocked attempt is recorded as an exposed API with a blocked/failed probe, not as an unsupported platform. The 0.2.0 sample separately verifies actual owned WASM execution and rendered GL pixels while permitting only the specific `wasm-unsafe-eval` CSP token. Neither result certifies WASM SIMD, WASI, WebGPU, gamepad hardware or external game compatibility. The [WebAssembly security model](https://webassembly.org/docs/security/) and the [WebGPU specification](https://www.w3.org/TR/webgpu/) describe capabilities and boundaries, not Wut test results.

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
