# Wut Browser · Feature progress

Working branch `feature/universal-host-next` from main `eefcbb0`. Scope follows [Master Task](docs/MASTER_PLAN.md), [01](docs/plan/01-browser-release.md), [02](docs/plan/02-streaming-host.md), [03](docs/plan/03-android-recovery.md), [04](docs/plan/04-autonomous-development.md), [Roadmap](ROADMAP.md) and the latest owner request.

<!-- summary -->

* **Feature Development Progress** 77.7% (73/94)
* **Testing & QA Progress** 35.0% (7/20)
* **Release Progress** 0.0% (0/10)
<!-- end -->

Count one point per implemented behavior in the table. Partial, in progress and unstarted behaviors remain in the denominator with zero credit. This conservative score measures code present in this branch within the stated scope. It does not estimate effort. QA and release have independent checklists below. They count accepted milestones for this work only. Never average the three percentages.

**ยกเลิกตามคำสั่งผู้ใช้** · Remote audio excluded entirely from scope, denominators and release gates. Local site playback and keyboard feedback stay available.

| ID | Behavior and code reference or missing scope | Status |
|---|---|---|
| B01 | Local & cloud tabs on Android, Desktop, Web · BrowserEngine, tabs.cjs, browser-tabs.ts | พัฒนาครบแล้ว |
| B02 | Saved sites, folders, stable file IDs and clone management · model, library | พัฒนาครบแล้ว |
| B03 | Isolated Android profiles, Desktop partitions, Firefox containers | พัฒนาครบแล้ว |
| B04 | Local quality, per-view mute and resource recovery · ResourcePolicy, desktop/local-quality.cjs | พัฒนาครบแล้ว |
| B05 | Proxy selection and TLS error reporting · NetworkPolicy | พัฒนาครบแล้ว |
| B06 | PWA offline launch and worker upgrade · web/src/pwa.ts | พัฒนาครบแล้ว |
| B07 | Split panes, resizing, fullscreen and tab restoration · split-view, floating-tabs | พัฒนาครบแล้ว |
| B08 | Wut Keyboard TH/EN, digits, symbols, IME choice · keyboard.js, WebsiteKeyboard | พัฒนาครบแล้ว |
| B09 | Explicit copy, paste and masked fields · editor.js, control.mjs | พัฒนาครบแล้ว |
| B10 | Overlay controls, touch, drag, wheel, long press and context suppression · unified.js | พัฒนาครบแล้ว |
| B11 | WutOS keyboard spec sync and stable APK integration process · docs/KEYBOARD_OVERLAY.md | พัฒนาครบแล้ว |
| B12 | Consistent touch targets and no layout shift across every shell and orientation | พัฒนาบางส่วน |
| C01 | QR camera, image import and paste · direct-camera, direct-qr and Android ZXing | พัฒนาครบแล้ว |
| C02 | WUT1 device grants and lost pairing recovery · devices.mjs | พัฒนาครบแล้ว |
| C03 | WUT2 encrypted pairing, saved grants and lost reply recovery · PeerWire, direct-worker | พัฒนาครบแล้ว |
| C04 | Rename, forget and revoke devices · PrivateHost, devices.js | พัฒนาครบแล้ว |
| C05 | Direct route discovery and authorized relay fallback · peer.mjs, direct-worker | พัฒนาครบแล้ว |
| C06 | Route failures, recovery hints and NAT limitations · direct-diagnostics | พัฒนาครบแล้ว |
| C07 | Host selection per tab and concurrent hosts · accounts, manager, cloud-play | พัฒนาครบแล้ว |
| C08 | WUT2 capability negotiation and fallback for older hosts · protocol, stream-controls | พัฒนาครบแล้ว |
| C09 | Session-bound input ordering and stale command retirement · control.mjs, remote.js, unified.js | พัฒนาครบแล้ว |
| C10 | Disconnect release and input lease · host.mjs, browser.mjs | พัฒนาครบแล้ว |
| C11 | Full cross-edition connection matrix including external endpoints · docs/CONNECTIONS_021.md | พัฒนาบางส่วน |
| S01 | WebRTC video with adaptive encoder · publisher.js | พัฒนาครบแล้ว |
| S02 | Full JPEG and WebP snapshots · snapshot.mjs | พัฒนาครบแล้ว |
| S03 | Independent viewport and transmitted size · browser.mjs, snapshot.mjs | พัฒนาครบแล้ว |
| S04 | Custom FPS and interval including 60, 120, 300 and 600 seconds · stream-budget | พัฒนาครบแล้ว |
| S05 | Per-view JPEG quality and height including 64p up to host limit · stream-controls | พัฒนาครบแล้ว |
| S06 | 1440p and 2160p negotiation on capable hardware | พัฒนาบางส่วน |
| S07 | Pause, freeze and manual refresh · stream-controls | พัฒนาครบแล้ว |
| S08 | Update after input and automatic hybrid mode · unified.js | พัฒนาครบแล้ว |
| S09 | Change probes and suppression of identical snapshots · stream-controls, browser.mjs | พัฒนาครบแล้ว |
| S10 | Changed-region transport with full recovery · desktop/host/region.mjs and unified.js | พัฒนาครบแล้ว |
| S11 | Multi-tile delta for separated changes · desktop/host/region.mjs | พัฒนาครบแล้ว |
| S12 | Simultaneous global and per-screen snapshot budgets · stream-budget | พัฒนาครบแล้ว |
| S13 | Custom, automatic, unlimited and experimental 4–32 kbps options | พัฒนาครบแล้ว |
| S14 | Image, control and system shares · stream-budget.config | พัฒนาครบแล้ว |
| S15 | Shared scheduling across WUT1, WUT2 and live WebRTC · shared within each receiver, no cross-origin traffic ceiling | พัฒนาบางส่วน |
| S16 | Hour/day/session thresholds with warn, lower, slower, pause · stream-budget | พัฒนาครบแล้ว |
| S17 | Control focus separate from stream priority · unified.js | พัฒนาครบแล้ว |
| S18 | Touch, manual and locked main screen · stream-controls | พัฒนาครบแล้ว |
| S19 | Rotation participation, change, oldest and hybrid focus · stream-budget | พัฒนาครบแล้ว |
| S20 | Equal, weighted, priority, main-only and sequential allocation · stream-budget | พัฒนาครบแล้ว |
| S21 | Hidden view suspension and background intervals without closing game · unified.js | พัฒนาครบแล้ว |
| S22 | Single outstanding capture and discard of outdated decodes · capture-lifetime, unified.js | พัฒนาครบแล้ว |
| S23 | Presets from ultra saver and text to balanced, high and performance · stream-budget | พัฒนาครบแล้ว |
| S24 | Named profiles and site or Host associations · stream-controls | พัฒนาครบแล้ว |
| S25 | Measured image sizes, cadence, latency, capture/decode and cumulative data · stream-controls | พัฒนาครบแล้ว |
| S26 | Full network accounting including transport overhead and total resource telemetry | พัฒนาบางส่วน |
| S27 | Resource warnings across every runtime without arbitrary tab caps | พัฒนาบางส่วน |
| A01 | Foreground service, notification and owner stop · CloudHostService | พัฒนาครบแล้ว |
| A02 | Concurrent Local and background Host · PrivateHost, BrowserEngine | พัฒนาครบแล้ว |
| A03 | Screen-off and power handling within Android limits · CloudHostService | พัฒนาครบแล้ว |
| A04 | Owner opt-in boot and stop policy · HostRecovery | พัฒนาครบแล้ว |
| A05 | Network monitoring, reconnect and backoff · HostGateway, PeerWire | พัฒนาครบแล้ว |
| A06 | Persisted tab IDs, URLs, profiles and session grants · HostSessions | พัฒนาครบแล้ว |
| A07 | Renderer recovery and profile retirement · HostedWebView, HostSessions | พัฒนาครบแล้ว |
| A08 | Per-tab virtual display, WebView and capture · HostedWebView | พัฒนาครบแล้ว |
| A09 | Management, preview and grid modes · HostMonitor | พัฒนาครบแล้ว |
| A10 | Independent Host preview cadence · HostRates | พัฒนาครบแล้ว |
| A11 | Host metrics and connection state · CloudHostSwitch, HostRates | พัฒนาครบแล้ว |
| A12 | Complete thermal, battery and permission lifecycle across vendor restrictions | พัฒนาบางส่วน |
| A13 | Android Host WebRTC video in addition to snapshots | พัฒนาบางส่วน |
| H01 | Native Windows 10/11 x64 Host without Docker · desktop/host | พัฒนาครบแล้ว |
| H02 | Windows EXE setup and portable packaging · electron-builder.yml | พัฒนาครบแล้ว |
| H03 | One-command signed PowerShell install · web/src/host-install.ts | พัฒนาครบแล้ว |
| H04 | Windows Server 2022/2025 service and headless compatibility | พัฒนาบางส่วน |
| H05 | Windowed guest and authorized window capture options | พัฒนาบางส่วน |
| H06 | Background supervisor and owner login startup · desktop/supervisor | พัฒนาครบแล้ว |
| H07 | Restart and encrypted device/session recovery · desktop/host | พัฒนาครบแล้ว |
| H08 | Linux Docker direct setup with QR and wut management CLI · cloud/install-direct.sh | พัฒนาครบแล้ว |
| H09 | Native Linux desktop Host and one-command install · desktop/host, host-install.ts | พัฒนาครบแล้ว |
| H10 | HTTPS, WSS and direct route without manual gateway for supported setups | พัฒนาครบแล้ว |
| H11 | Low-memory preflight, restart, verified upgrades and recovery on every VPS target | พัฒนาบางส่วน |
| H12 | Multi-provider adapters and authenticated agent routing · cloud/controller, gateway | พัฒนาครบแล้ว |
| H13 | Self-contained native headless Linux operation · cloud/deploy/install-native.sh | พัฒนาครบแล้ว |
| U01 | Stable/Preview selection and changes on Web · update-center.js | พัฒนาครบแล้ว |
| U02 | Same-origin activation and manual return to compatible cached versions · sw-source.js | พัฒนาครบแล้ว |
| U03 | Android Stable and prerelease checks, verified install-over · ReleaseUpdater | พัฒนาครบแล้ว |
| U04 | Signed Desktop installer verification and downloads · updates.cjs | พัฒนาครบแล้ว |
| U05 | Desktop Preview and explicit earlier Stable retrieval · updates.cjs | พัฒนาครบแล้ว |
| U06 | Unified compatibility reporting across Android, Desktop, Host and Web | พัฒนาบางส่วน |
| U07 | Data-preserving rollback on all native platforms subject to OS and schema limits | พัฒนาบางส่วน |
| R01 | Owned WASM execution, library and local saves · web/src/runtime | พัฒนาครบแล้ว |
| R02 | Parallel owned workers and checkpointing · web/runtime | พัฒนาครบแล้ว |
| R03 | Unified parallel scheduler for multiple game runtimes · 0.3 | พัฒนาบางส่วน |
| R04 | Scoped OPFS/IDB storage, hashes, backup and import · web/src/storage | พัฒนาครบแล้ว |
| R05 | Full virtual package install and resumable download integration · 0.4 | พัฒนาบางส่วน |
| R06 | Optional SIMD, WebGPU, WASI and x86 modules in current shell · 0.5 | พัฒนาบางส่วน |
| R07 | External game eligibility and official Roblox play integration · 0.6 | พัฒนาบางส่วน |
| R08 | Licensed Android guest installation and isolated execution · 0.7 | ยังไม่เริ่ม |
| R09 | Desktop guest program runtime and filesystem isolation · 0.8 | ยังไม่เริ่ม |
| R10 | Unified catalog, diagnostics, recovery and multilingual UI across runtimes · 0.9 | พัฒนาบางส่วน |
| R11 | Stable platform compatibility and security scope · 1.0 | พัฒนาบางส่วน |

## QA milestones

- [x] Isolated real Chrome WebRTC video, input, customized quality, pause and reconnect
- [x] Android Host targeted JVM policy checks
- [x] Desktop recovery and grant tests
- [x] Receiver patch, bad base, fallback and cadence checks
- [x] WUT1 input loss, snapshots and keyboard recovery
- [x] Desktop region savings and fallback on real captures
- [ ] Smart Streaming interaction, focus and budget integration
- [x] Channel selection, tamper rejection and compatibility
- [ ] Native setup, startup and packaging
- [ ] Android build, JVM, lint and emulator suite
- [ ] Signed data-preserving upgrades
- [ ] Real Android boot, screen-off, Force Stop, revocation, network switch and crash
- [ ] Real iPhone/iPad, Safari, PWA, multitasking and storage
- [ ] Windows Desktop and Server matrix
- [ ] Native Linux, Docker, low-memory VPS and external routes
- [ ] Cross-device pairing, revocation and multi-host input isolation
- [ ] Shaped 4–1024 kbps and 1/2/4/6/8 screen measurements
- [ ] Final short CI, Web, runtime, Host, security and review gates
- [ ] Final Preview 30 and 60 minutes
- [ ] Stable 120 minutes and physical gameplay acceptance

## Release milestones

- [ ] Reviewed final candidate and version assignment
- [ ] Required CI and source-bound evidence accepted
- [ ] Signed packages, hash manifests and install-over accepted
- [ ] Preview artifacts published and downloads verified
- [ ] Web Preview verified separately
- [ ] Stable eligibility accepted
- [ ] Stable packages published and verified
- [ ] Production Web verified
- [ ] WutOS signed integration verified
- [ ] Archive, branch and deployment review complete

No credit from tests or publication of an earlier source. See [handoff](AI_HANDOFF.md) for limitations.
