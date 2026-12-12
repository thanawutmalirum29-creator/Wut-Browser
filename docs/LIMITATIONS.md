# v0.1.1 limitations and evidence boundaries

Wut Browser is an experimental Android browser. A feature's presence in source code, an APK building successfully, and a feature working on a particular device are different results. Use [TEST_RESULTS.md](TEST_RESULTS.md) and the corresponding Actions logs for executed checks; [TEST_PLAN.md](TEST_PLAN.md) lists the intended coverage.

## ข้อจำกัดที่ควรรู้ก่อนใช้งาน

- **การเปิดและล็อกอิน Wolvesville ใน Chrome ไม่ใช่ผลทดสอบ Wut บน Android** ต้องตรวจรายงานของ Android แยกต่างหาก
- **โปรไฟล์แยกต้องใช้ WebView ที่รองรับจริง** หากไม่รองรับ แอปจะไม่ทำโปรไฟล์ปลอมที่ใช้คุกกี้ร่วมกันโดยไม่บอก
- **คงการทำงานไม่ได้ป้องกัน Android ปิดแอป** เกมอาจหลุดเมื่อแอปอยู่เบื้องหลัง เครื่องร้อน หน่วยความจำต่ำ หรือระบบประหยัดพลังงานทำงาน
- **กู้คืนแท็บไม่เท่ากับกู้คืนแมตช์เดิม** หลังโปรเซสถูกปิด แอปคืนรายการแท็บและประวัติที่บันทึกได้ แต่ต้องสร้าง JavaScript และการเชื่อมต่อใหม่
- **FPS ที่แสดงเป็นจังหวะ callback ของ UI** ไม่ใช่ FPS เกม และ RAM/CPU ในแอปไม่รวมโปรเซส Renderer แยก
- **Google/OAuth บางช่องทางใช้ WebView ไม่ได้** เบราว์เซอร์ภายนอกมีคุกกี้ของตัวเองและไม่ย้ายการล็อกอินกลับเข้า Wut อัตโนมัติ
- **APK ต่างลายเซ็นอัปเดตทับกันไม่ได้** อย่าถอนการติดตั้งเพื่อแก้ปัญหาหากต้องการเก็บข้อมูลเดิม อ่านรายละเอียดไฟล์ใน Release ก่อนติดตั้ง

## Game compatibility

The official Wolvesville website's browser-play control was observed leading to `https://www.wolvesville.com/?play`. An authorized email sign-in reached the game lobby in the development session's cloud Chrome browser. That observation confirms the website route and that browser session's login, **not Android WebView compatibility, Android game rendering, or a completed match**. No player identity or credentials belong in project evidence.

Until a matching Android result is recorded, real-game login, sustained gameplay, WebSocket reconnect, WebGL/audio performance and game-specific input remain unverified on Wut Browser. Automated load tests use the owned local fixture, never Wolvesville's servers. Multiple browser tabs do not establish that a game allows concurrent sessions or accounts.

The installed WebView determines web-platform capabilities. The wrapper enables normal APIs; it cannot guarantee every WebGL extension, audio codec, DRM mechanism, passkey flow, service-worker behavior or popup/OAuth integration on every provider. Some providers reject embedded browsers entirely. Third-party cookies are disabled by default and may need an explicit user choice for a site's supported flow.

## Tabs, lifecycle and resources

- Switching or resizing an existing live tab preserves its WebView. Explicit reload, unload, profile reassignment, clearing, renderer loss and process recreation can reload content.
- `Suspended` means per-view `onPause()`. It is not a guaranteed stop of JavaScript, audio, WebSockets or all CPU use. Global timer pausing is deliberately avoided because it affects other tabs.
- Protected game tabs and visible/active views are retained by the automatic resource policy. Pinning and Keep running are preferences for ordinary background tabs, and may be overridden at critical pressure. None of these defeats Android memory management, thermal limits, background restrictions or process termination. If protected views alone exceed a safe budget, the app warns and defers new views instead of claiming that all active games can be guaranteed to survive.
- Restoration preserves saved tab/profile/settings metadata and supported navigation history, not an arbitrary JavaScript heap, live connection or every in-memory form/game state. Website session expiration remains under the website's control.
- Four-pane mode requires a qualifying large screen and a memory check. Available RAM can change after admission; this is not an eight-game or four-game performance promise.
- A page's actual audio-playing state is unavailable through the chosen general WebView APIs. The UI reports unknown instead of inventing an activity indicator. Per-tab mute works only when `MUTE_AUDIO` is supported.
- Renderer events shown in the app belong to the current app session. No remote crash reporting is configured.

## Profiles and storage

Isolation requires `MULTI_PROFILE`. Restored nondefault tabs are blocked if that capability becomes unavailable; they are not silently opened in the default session. Cookies/storage are shared intentionally between tabs of the same profile.

Complete profile clearing requires `DELETE_BROWSING_DATA`. Deleting a loaded profile can defer physical storage deletion until a new app process. Merely closing and reopening an Activity may reuse the same process.

App-owned metadata/history is encrypted with an Android Keystore key. WebView's own cookies/databases/cache remain managed by WebView and Android; this release does not add app-layer encryption to those files. Backup/transfer is disabled, and there is no profile export/sync or recovery of a lost Keystore key. An unreadable authenticated session snapshot is preserved and blocks replacement saves. An unreadable individual navigation-history file falls back to its saved URL without blocking unrelated saves.

## UI and platform scope

Phone tools are at the bottom and tablet tabs at the top. Split proportions and the floating return button can be adjusted. Android's large-screen policies can override an app's orientation request. Physical phones/tablets, large fonts, accessibility services and external input require acceptance checks beyond engine-level tests.

The app currently accepts HTTPS websites. It does not provide a full desktop-browser extension platform, developer tools, password manager, universal download manager, private/incognito mode, HTTP compatibility mode, network filter or browser synchronization. Blob/data downloads and provider-specific native authentication callbacks are not generically supported. File selection is implemented; a successful upload also depends on the website and user choice.

There are no iOS, iPadOS or Windows application builds. The Kotlin/JVM core and adapter separation provide an architecture for future work, not a completed cross-platform runtime.

## Performance and validation

Main-process PSS/CPU exclude separately hosted renderers. CPU can exceed 100% because the label uses one CPU core as 100%. Emulator instrumentation adds overhead. A memory sample is not a peak or a memory-leak diagnosis, and UI callback cadence is not a GPU or game-FPS measurement. Shared/isolated WebView renderer memory cannot be reliably attributed to individual games with the normal application APIs. A requested display refresh rate may be ignored by Android and does not control the game renderer. Thermal APIs can be unsupported or return no usable headroom; unknown values stay unavailable.

Treat physical-device sustained performance, actual OS low-memory killing, long-session leak behavior, real-game network loss/reconnect and production-signed upgrade preservation as unverified unless the test report supplies matching evidence. Synthetic trim callbacks, Activity recreation and an upgrade using a debug signer answer narrower questions.

## Updates

Checks and installation are user initiated. Installing an update can stop the app and disconnect a live game. The in-app verifier requires the same signer and a higher version code; signing-key rotation is not supported. Debug builds from different machines may have different keys. GitHub availability/rate limits and missing release digests can prevent automatic download/installation. There is no forced, silent or delta update flow.

For exact implementation boundaries, see [ARCHITECTURE.md](ARCHITECTURE.md), [SECURITY.md](SECURITY.md) and [UPDATES.md](UPDATES.md).

## Observed WebView storage boundary

In the first adaptive source-migration preparation, the unchanged baseline WebView124 lost a CacheStorage test marker after instrumentation stopped the process shortly after Activity destruction. Cookies, Local Storage, IndexedDB and encrypted metadata passed preceding checks; adaptive was not yet installed. The targeted follow-up passed all four markers before and after the actual version migration after adding a documented 30-second post-test teardown grace to the unchanged baseline test runner. It preserves every marker assertion and is evidence for that settled starting state only. See [TEST_RESULTS.md](TEST_RESULTS.md) for both outcomes. Android exposes no general public WebView API that guarantees an immediate durable flush of all web storage; the app's atomic metadata/cookie checkpoint cannot make that promise.

The official Android page smoke reached the Wolvesville “Loading sounds” screen after approximately 13 seconds with no reported main-frame load error. Login, a lobby, a completed match and sustained gameplay remain unverified. See the actual screenshot and separate result in [TEST_RESULTS.md](TEST_RESULTS.md).
