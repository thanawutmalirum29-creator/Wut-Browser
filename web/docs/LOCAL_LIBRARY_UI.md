# Local Game Library — Web v0.1.2 development

This development work adds a **Local files** destination to the existing Wut Web application. It has not been deployed or released. **Saved sites** continues to manage website shortcuts; **Local files** manages files supplied by the user in one Wut-owned local library.

The view stores and downloads data. It does not run, preview or emulate an uploaded HTML file, JavaScript program, APK or game. Its game folders do not create independent website cookie stores, browser profiles, accounts or authenticated game sessions. The namespace is the fixed `local-owner` identifier in [the reviewed storage module](LOCAL_FILES.md).

## ใช้งานภาษาไทย

1. เปิด **ไฟล์เกม** แล้วรอให้คลังพร้อมใช้งาน สร้างโฟลเดอร์เกมด้วยชื่อที่ต้องการ หรือเลือกโฟลเดอร์เดิม
2. เลือกหนึ่งไฟล์ ระบุพาธสัมพัทธ์ เช่น `saves/slot-1.bin` แล้วตรวจ SHA-256 ที่คำนวณ หากมีแฮชจากแหล่งที่เชื่อถือสามารถใส่เพื่อตรวจเทียบก่อนบันทึกได้ แฮชยืนยันข้อมูล ไม่ได้ยืนยันผู้เผยแพร่หรือความปลอดภัยของโปรแกรม
3. กด **บันทึกไฟล์ที่เลือก** หากพาธนั้นมีไฟล์อยู่แล้ว Wut แสดงคำยืนยันพร้อมรุ่นข้อมูลเดิม หากข้อมูลเปลี่ยนระหว่างตัดสินใจ คำขอจะถูกปฏิเสธ ให้ตรวจรายการใหม่ก่อนลองอีกครั้ง
4. ดาวน์โหลดหรือลบเฉพาะไฟล์ได้จากการ์ดของไฟล์ การลบไฟล์หรือโฟลเดอร์เกมต้องยืนยันและไม่มีปุ่มย้อนกลับใน Wut ควรส่งออกสำรองก่อนหากยังต้องการข้อมูล
5. **ส่งออกข้อมูลสำรองเกม** ให้ไฟล์ JSON ของ Wut สำหรับหนึ่งเกม การนำเข้าตรวจทุกไฟล์ก่อนแทนที่ชื่อและรายการไฟล์ของเกมที่เลือก โฟลเดอร์เกมอื่นไม่ถูกแทนที่
6. การปิดหน้าคลังหรือเปลี่ยนเมนูไม่ปิดมุมมองเว็บไซต์ที่กำลังทำงาน ไม่โหลดหน้าใหม่ และไม่ทิ้งแบบร่างในหน้าคลัง การเปิดเบราว์เซอร์ใหม่อ่านไฟล์ที่บันทึกไว้ได้ตามนโยบายการเก็บข้อมูลของเบราว์เซอร์ แต่ไม่รับประกันว่าเกมที่เปิดอยู่จะคงสถานะในหน่วยความจำ

ตัวเลขพื้นที่และโควตาเป็นค่าประมาณรวมของ origin นี้ ไม่ใช่พื้นที่ว่างที่รับประกัน หากไม่พร้อมใช้งานจะแสดงตามจริง การขอเก็บข้อมูลแบบถาวรเป็นการตัดสินใจของเบราว์เซอร์ หากยังไม่ตอบในห้าวินาที Wut แสดงว่ารอคำขอเดิมและยังใช้ปุ่มจัดการไฟล์ได้ โดยไม่ส่งคำขอซ้ำ การเก็บแบบถาวรไม่แทนข้อมูลสำรอง

## What each action commits

| Action | Actual behavior |
| --- | --- |
| Create or rename | Creates a random game identifier in `local-owner`, or changes the selected folder's name. It creates no website account or browser profile. |
| Choose a file | A native file chooser accepts one file. Wut rejects an oversized file before reading its contents, then reads and hashes permitted bytes. Nothing is stored merely by choosing a file. |
| Store a new file | Validates a canonical relative path and checks the displayed game limits. The storage call requires that the path still be absent. |
| Replace a file | Shows the exact displayed file revision in a confirmation. The final write requires that revision; it does not silently replace a concurrent winner. |
| Download a file | Reads and checks the byte count and SHA-256, requires the displayed file revision, then requests a browser download using `application/octet-stream`. It does not display the content in an iframe or execute it. |
| Remove a file | Confirms the selected path and displayed revision. The storage module removes that exact file's records and schedules its owned blob for cleanup. |
| Export a game | Downloads a version 1 Wut JSON archive. A concurrent change causes a conflict instead of downloading a mixed backup. |
| Import an archive | Requires an explicit replacement confirmation with the displayed game revision. Validates every file before the storage module atomically publishes the new complete file list and title. |
| Delete a game | Requires an irreversible-action confirmation and the displayed game revision. It does not clear another game, launcher shortcuts, caches or website storage. |
| Recover interrupted writes | Calls only `library.recover()`. Active or uncertain staging is retained; no origin-wide cleanup is available in this view. |

Deletion distinguishes committed logical removal from the number of owned blobs awaiting physical cleanup. A pending cleanup is not a remaining visible file. Zero pending blobs is not a secure-erasure guarantee. If completion cannot be confirmed, the UI asks the user to inspect the current records before retrying; it does not claim that a partially completed operation never happened.

The accepted limits are 32 MiB per file, 128 MiB and 1,024 files per game, and 180 MiB per encoded archive. These are input bounds, not memory or quota reservations. The in-memory archive format can consume several times its payload size; lower available memory or browser quota can reject a smaller operation. See [LOCAL_FILES.md](LOCAL_FILES.md) for the storage protocol and its physical-device limits.

## Same-document integration API

```ts
const { mountLocalLibrary } = await import('./library');
const controller = mountLocalLibrary(host, {
  language: 'th',
  onClose: () => navigate('home'),
});
await controller.ready;
```

`mountLocalLibrary` appends one owned subtree. It does not replace its host, query another website's content or rebuild existing iframe nodes. Its returned controller provides:

- `element` and `ready`: the owned root and initialization completion. While mounted, the root's `data-state` records `loading`, `ready` or `blocked`; initialization completion alone is not a success claim. Disposal removes the view.
- `show()` and `hide()`: retain the same DOM, selected game, input drafts and library connection. Hiding cancels an outstanding confirmation; it does not replay or approve it.
- `detach()` and `attach(host?)`: remove and reattach that same subtree while retaining the controller and data connection. The caller must retain the controller reference.
- `setLanguage('en' | 'th')`: updates this view's labels. The Wut integration follows its actual persisted language setting.
- `dispose()`: final application teardown only. It closes this connection and removes the owned subtree without deleting stored files. Ordinary navigation uses `hide()`, not `dispose()`.

`main.ts` creates the view lazily once. A single in-flight import prevents duplicate mounts. A late module load cannot force the user back from another view. The separate navigation CSS accommodates the sixth destination on narrow screens without altering existing PWA install-context code or global security headers.

## Readiness, native decisions and privacy

An unknown schema or unavailable pinned backend exposes a blocking reason and disables library writes. The view offers no reset or replacement database. Backend information comes from the persisted storage header; unsupported native quota and persistence readings remain unavailable rather than becoming zero or a claimed success.

Persistent-storage requests begin only after the user presses the dedicated button. One unresolved native promise stays in flight across the five-second observation window. The request button remains disabled, while ordinary file controls remain usable. Refreshing or hiding the view does not send a duplicate request or grant a permission. The eventual native Boolean or unavailable result is displayed when it resolves.

The library adds no network service, telemetry, automatic backup upload, account access or remote game request. All imported names are rendered as text. User-provided files and archives are never inserted as HTML, script, CSS, a worker URL or an iframe source. Browser downloads are explicit user actions. The storage module's worker is the bundled Wut OPFS implementation, not an uploaded program.

## Actual local verification

The UI suite is [tests/local-files-ui.mjs](../tests/local-files-ui.mjs). It serves the actual generated `dist` with its security headers and canonical HTML redirects. It uses native file chooser events, browser downloads and two actual Wut Playground iframes. It does not substitute a mock library or call production mutation APIs through a test global.

The final three-engine UI run on 2026-12-12, **18:10:48–18:11:28 UTC**, passed **281 assertions** against shell `a4588e98c0bd051d8882352a`. All runtime/test input hashes remained unchanged. Its complete report has SHA-256 `70d993f7ecd396d588da4cb8dafa5c5f097cf05425a364ced2dc60b5ca87a2ae`.

| Actual desktop engine | UI assertions in that run | Stored backend | Native persistence observation |
| --- | ---: | --- | --- |
| Chromium 151.0.7922.34 headless shell | 92 | OPFS | Declined; files remained intact. |
| Firefox 153.0 Playwright | 95 | OPFS | Still pending after 5.109 seconds; no duplicate request. |
| Linux Playwright WebKit WPE 26.5 | 93 | IndexedDB | API unavailable. |

One additional assertion bound all tested source hashes before and after execution. The scenarios include binary and inert-HTML readback, mismatched digest and oversized-file rejection, exact archive hashes, malformed-archive preservation, two-game isolation, cancellation, actual concurrent stale overwrite and delete conflicts, scoped recovery, English/Thai rendering at 390 pixels, native keyboard and injected touch input, retained documents and drafts, actual browser-process relaunch, and future-schema preservation.

Independent review found an additional refresh race: newer game metadata could become internally available before the corresponding file-list read completed, while the previous revision remained in the DOM. The fix publishes the next games, selected identifier and files together after the final refresh-token check. A destructive action therefore captures only a revision already rendered.

The regression physically expands the revision details and requires a visible, nonempty UUID. It then holds only delivery of an actual completed read-only IndexedDB transaction while another real UI page renames the game. The old build displayed one revision but put the newer revision in its delete confirmation; the test failed before approving deletion. The corrected build puts the displayed old revision in the confirmation and the storage transaction rejects it as stale. This passed in all three engines. No native data read or commit result is fabricated by the receipt hold.

| Reproduction provenance | Value |
| --- | --- |
| Exact old `src/library/index.ts` SHA-256 | `05a28ee82a4e8b4521a12595aa5d794f1797c595c3887627fc3f2627559e98de` |
| Corrected `src/library/index.ts` SHA-256 | `1aecb743c30403ab7df019c88d0f56bcfb2b44e703011e6907b9ae287c245c40` |
| Old rebuilt shell, in an isolated source copy | `d5679eb8c8a6675acbf9528c` |
| Before-fix failure report SHA-256 | `7239e18e6fa6d45b123da9c129fc9aec674fa9ebba2c361c0d7054a46802c6c8` |
| Current reviewed shell | `a4588e98c0bd051d8882352a` |

The complete `npm test` integration run at 18:05:10–18:08:34 UTC passed launcher storage **7 cases × 2 engines**, PWA lifecycle **both engines**, hosting **169 assertions**, existing product UI **124**, PWA compatibility **237**, storage core **431**, and the earlier library UI **263**. That run preceded the narrow refresh correction and is historical integration evidence. The final 281-assertion UI run covers the corrected source, rebuilt shell, all three engines and the added race. The storage core's six reviewed files remain byte-identical to its final handoff. No main-branch CI or deployment is claimed by these local results.

For offline verification the runner removes request interception, stops the actual owned HTTP listener and its sockets, proves that independent and browser uncached requests fail, then reloads the application and downloads the exact saved file through the cached lazy view and worker. This does not rely solely on a simulated offline flag. Its request observer remains active throughout. The source report contains the shell build, source hashes, engine versions, owned game identifiers, expected download hashes and scoped failure observations.

Physical iPhone/iPad, installed iOS/iPadOS PWA and macOS Safari remain **NotTested**. Linux Playwright WebKit is a separate engine result. No local test is a hosted deployment, a completed main-branch CI gate, a proof against browser eviction or a promise that a live external game survives process death.

```sh
npm run build
npm test
# Includes test:local-files (storage protocol) and test:local-files-ui (actual UI).
# Additional qualified local WebKit lane:
WUT_TEST_WEBKIT=1 npm run test:local-files-ui
```

The existing explicit browser executable variables select already qualified local toolchains. `WUT_LOCAL_FILES_UI_EVIDENCE` selects the UI report directory. Tests use newly created disposable browser profiles and owned fixture bytes. The release evidence allowlist should include reports and screenshots, excluding browser profiles, trust databases and private fixture keys.
