# Limitations and evidence boundaries

Wut Browser is an experimental Android browser. A feature's presence in source code, an APK building successfully, and a feature working on a particular device are different results. Use [TEST_RESULTS.md](TEST_RESULTS.md) and the corresponding Actions logs for executed checks; [TEST_PLAN.md](TEST_PLAN.md) lists the intended coverage.

## ข้อจำกัดที่ควรรู้ก่อนใช้งาน

- **รายงานล็อกอิน Wolvesville ใน Chrome เป็นบันทึกที่รับช่วงจาก session ก่อนหน้า** ไม่ได้ทำซ้ำในการทำงานรอบนี้ และไม่ใช่ผลทดสอบ Wut บน Android; รอบนี้เห็นเพียงการโหลด/หน้าข้อตกลง ต้องตรวจผลของแต่ละแพลตฟอร์มแยกกัน
- **โปรไฟล์แยกต้องใช้ WebView ที่รองรับจริง** หากไม่รองรับ แอปจะไม่ทำโปรไฟล์ปลอมที่ใช้คุกกี้ร่วมกันโดยไม่บอก
- **คงการทำงานไม่ได้ป้องกัน Android ปิดแอป** เกมอาจหลุดเมื่อแอปอยู่เบื้องหลัง เครื่องร้อน หน่วยความจำต่ำ หรือระบบประหยัดพลังงานทำงาน
- **กู้คืนแท็บไม่เท่ากับกู้คืนแมตช์เดิม** หลังโปรเซสถูกปิด แอปคืนรายการแท็บและประวัติที่บันทึกได้ แต่ต้องสร้าง JavaScript และการเชื่อมต่อใหม่
- **FPS ที่แสดงเป็นจังหวะ callback ของ UI** ไม่ใช่ FPS เกม และ RAM/CPU ในแอปไม่รวมโปรเซส Renderer แยก
- **Google/OAuth บางช่องทางใช้ WebView ไม่ได้** เบราว์เซอร์ภายนอกมีคุกกี้ของตัวเองและไม่ย้ายการล็อกอินกลับเข้า Wut อัตโนมัติ
- **APK ต่างลายเซ็นอัปเดตทับกันไม่ได้** อย่าถอนการติดตั้งเพื่อแก้ปัญหาหากต้องการเก็บข้อมูลเดิม อ่านรายละเอียดไฟล์ใน Release ก่อนติดตั้ง

## Game compatibility

The official browser-play route is `https://www.wolvesville.com/?play`. Earlier project records report that an authorized email sign-in reached the lobby in a previous development session's cloud Chrome browser. This is an **inherited report, not a sign-in reenacted or independently established during the 12 December 2026 work**. It cannot establish Android WebView compatibility, Android game rendering or a completed match. No player identity or credentials belong in project evidence.

During the 12 December 2026 work, direct Chrome navigation reached loading and age/data-consent/Terms screens. The terms were not accepted, and no sign-in or gameplay was performed. The separately archived Android page smoke reached “Loading sounds” after approximately 13 seconds with no reported main-frame error. These observations establish only the recorded initial loading states; they do not establish completed startup, login, a lobby or a match. See the observation history in [PROJECT_STATUS.md](../PROJECT_STATUS.md) and [TEST_RESULTS.md](TEST_RESULTS.md).

Real-game login, sustained gameplay, WebSocket reconnect, WebGL/audio performance and game-specific input require their own matching Android evidence and remain outside these loading observations. Automated load tests use the owned local fixture, never Wolvesville's servers. Multiple browser tabs do not establish that a game allows concurrent sessions or accounts.

The installed WebView determines web-platform capabilities. The wrapper enables normal APIs; it cannot guarantee every WebGL extension, audio codec, DRM mechanism, passkey flow, service-worker behavior or popup/OAuth integration on every provider. Some providers reject embedded browsers entirely. Third-party cookies are disabled by default and may need an explicit user choice for a site's supported flow.

## Tabs, lifecycle and resources

- Switching or resizing an existing live tab preserves its WebView. Explicit reload, unload, profile reassignment, clearing, renderer loss and process recreation can reload content.
- `Suspended` means per-view `onPause()`. It is not a guaranteed stop of JavaScript, audio, WebSockets or all CPU use. Global timer pausing is deliberately avoided because it affects other tabs.
- Protected game tabs and visible/active views are retained by the automatic resource policy. Pinning and Keep running are preferences for ordinary background tabs, and may be overridden at critical pressure. None of these defeats Android memory management, thermal limits, background restrictions or process termination. Opening additional views above the recommendation requires a one-time risk confirmation. Android may still terminate any view or the whole app.
- Restoration preserves saved tab/profile/settings metadata and supported navigation history, not an arbitrary JavaScript heap, live connection or every in-memory form/game state. Website session expiration remains under the website's control.
- Four-pane mode requires a large screen. A request above the current pane recommendation can proceed after confirmation. Available RAM can change after admission; this is not an eight-game or four-game performance promise.
- A page's actual audio-playing state is unavailable through the chosen general WebView APIs. The UI reports unknown instead of inventing an activity indicator. Per-tab mute works only when `MUTE_AUDIO` is supported.
- Renderer events shown in the app belong to the current app session. No remote crash reporting is configured.

## Profiles and storage

Independent sessions require `MULTI_PROFILE`. On a supporting provider, the new-tab and duplicate flows create fresh profile IDs by default; duplicate copies the address and label, not the source profile's website data. Explicitly selecting an existing profile shares that profile's cookies/storage, and a user-gesture website popup shares its opener's profile. Restored nondefault tabs are blocked if the capability disappears; they are not silently opened in Default. Closing a tab retains its profile; reopening may load a new document even when persistent website data remains. See [INDEPENDENT_SESSIONS.md](INDEPENDENT_SESSIONS.md).

Complete profile clearing requires `DELETE_BROWSING_DATA`. Missing capability is reported as unsupported, not as a successful clear. Clear/delete affect the selected profile, including other tabs intentionally sharing it. Deleting a loaded profile can defer physical storage deletion until a new app process, with the exact intent retained in the encrypted journal. Merely closing and reopening an Activity may reuse the same process. A completion callback is not a claim that every byte has been physically overwritten.

App-owned metadata/history is encrypted with an Android Keystore key. WebView's own cookies/databases/cache remain managed by WebView and Android; the wrapper does not add app-layer encryption to those files. Backup/transfer is disabled, and there is no profile export/sync or recovery of a lost Keystore key. An unreadable authenticated session snapshot is preserved and blocks replacement saves. An unreadable individual navigation-history file falls back to its saved URL without blocking unrelated saves.

## UI and platform scope

Phone tools are at the bottom and tablet tabs at the top. Split proportions and the floating return button can be adjusted. Android's large-screen policies can override an app's orientation request. Physical phones/tablets, large fonts, accessibility services and external input require acceptance checks beyond engine-level tests.

The app currently accepts HTTPS websites. It does not provide a full desktop-browser extension platform, developer tools, password manager, universal download manager, private/incognito mode, HTTP compatibility mode, network filter or browser synchronization. Blob/data downloads and provider-specific native authentication callbacks are not generically supported. File selection is implemented; a successful upload also depends on the website and user choice.

There are no iOS, iPadOS or Windows application builds. The Kotlin/JVM core and adapter separation provide an architecture for future work, not a completed cross-platform runtime.

## Performance and validation

The in-app main-process PSS/CPU values exclude separately hosted renderers. The controlled matrix records main PSS and separately attributes renderer PSS through observed process/service identities; it reports a combined total only when attribution is available. Sequential shared/independent 2/4/8 populations are not per-profile memory costs, fresh-process benchmarks or a universal overhead multiplier. CPU can exceed 100% because the label uses one CPU core as 100%, and the matrix CPU value is for the main process only. Emulator instrumentation adds overhead. A sample is not a peak or a memory-leak diagnosis, and UI callback cadence is not GPU or game FPS. See [RAM_CPU_REPORT.md](RAM_CPU_REPORT.md).

A requested display refresh rate may be ignored by Android and does not control the game renderer. Thermal APIs can be unsupported or return no usable headroom; unknown values stay unavailable. Provider-calibrated thermal policy does not establish physical-device heat, battery or sustained-play performance.

Controlled independent-profile runtime checks have executed: the canonical API37 lane of [run 48993579257](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48993579257) passed its full suite and the profile/source/ordinary upgrade phases. Its separate API35 lane had a UI observation failure, so that run did not pass overall. This is a historical checkpoint, not a claim about a later commit's acceptance or publication. [TEST_RESULTS.md](TEST_RESULTS.md) records the source/provider, successes and failures; release approval requires full exact-source evidence from both lanes and the separate signed UI gate in [UPDATES.md](UPDATES.md).

Treat physical-device sustained performance, actual OS low-memory killing, long-session leak behavior and real-game network loss/reconnect as unverified unless a matching report supplies those results. Synthetic pressure, Activity recreation, debug-signed migration and production-signed settled-fixture updates each answer different questions. No one of them guarantees a live match survives an app or provider update.

## Updates

Checks and installation are user initiated. Installing an update can stop the app and disconnect a live game. The in-app verifier requires the same signer and a higher version code; signing-key rotation is not supported. Debug builds from different machines may have different keys. GitHub availability/rate limits and missing release digests can prevent automatic download/installation. There is no forced, silent or delta update flow.

The reviewed v0.1.3/code 4 publication contract uses the published v0.1.2/code 3 production APK as its signed-update baseline. It requires exact-source full CI on the merged source, both device lanes, eight-profile debug process/update evidence, actual published-source migration and a separate production-signed four-store UI update. The contract describes what must pass; publication and the observed APK/signer results must be checked in the tagged release and its attached evidence. It does not promise live JavaScript, SessionStorage, connections or authenticated game state across installation.

For exact implementation boundaries, see [ARCHITECTURE.md](ARCHITECTURE.md), [SECURITY.md](SECURITY.md) and [UPDATES.md](UPDATES.md).

## Historical WebView storage boundary

During the historical v0.1.1 adaptive source-migration preparation, the unchanged baseline WebView124 lost a CacheStorage test marker after instrumentation stopped the process shortly after Activity destruction. Cookies, Local Storage, IndexedDB and encrypted metadata passed preceding checks; adaptive was not yet installed. The targeted follow-up passed all four markers before and after the actual version migration after adding a documented 30-second post-test teardown grace to the unchanged baseline test runner. It preserves every marker assertion and is evidence for that settled starting state only. See [TEST_RESULTS.md](TEST_RESULTS.md) for both outcomes. Android exposes no general public WebView API that guarantees an immediate durable flush of all web storage; the app's atomic metadata/cookie checkpoint cannot make that promise.
