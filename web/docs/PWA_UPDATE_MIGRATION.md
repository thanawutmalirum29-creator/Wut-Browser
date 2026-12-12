# PWA updates and saved data acceptance

This acceptance test exercises actual built Web **0.1.1 → 0.1.2 → 0.2.0** distributions at one disposable loopback origin. It is separate from publication and from installing the app on a physical device. **The final candidate passed 866 assertions across Chromium, Firefox and Linux Playwright WebKit.** No result below implies that Web 0.2.0 has been released.

## What the test checks

The 0.1.1 launcher saves Thai language, dark theme, a performance preference, an owned site card and one actual launch-attempt history entry through its UI. Two live Playground panes write and read owned storage. A second launcher retains its own live pane during both updates.

Each candidate is a complete, immutable distribution. The test checks every generated worker asset against its SHA-256 integrity value and pins the actual shell build. It changes the server's distribution pointer only after the previous stage is ready. It does not edit generated JavaScript, invent build identifiers, synthesize Service Worker installation events, or replace storage results.

The actual **Check for update** action must produce a waiting worker. Before a decision and after canceling the update dialog, the main document, iframe nodes and document markers must be unchanged. Only the actual confirmation requests activation and reloads that launcher. Its panes then disappear as disclosed; the other launcher and its live pane must remain intact. The old client's exact hashed asset must still be readable.

After 0.1.2 is active, native file choosers create two game folders in the single Wut-owned `local-owner` namespace. The test imports an archive through the actual replacement warning and checks the displayed revision. Binary bytes and a bounded, synthetic save for Wut's bundled sample are retained. After 0.2.0 activation, actual downloads and complete archive exports must match, and all recorded game identities, generations, revisions, backend metadata and IndexedDB bytes must be unchanged. The runtime opens the imported sample save through its saved-game UI, starts a real worker/WASM instance, remains paused, and exports the exact bounded state. Uploaded files are not executed.

The browser process is then closed and relaunched with the same disposable profile. A further cold restart occurs with the real HTTP listener stopped and all accepted sockets destroyed. Actual uncached Node and browser requests must fail while the retained app shell, files, archives and owned runtime save still read correctly. Request interception is absent during this offline phase because it bypasses Firefox's Service Worker navigation path in the qualified automation protocol. Any actual failure is retained as a failure, not relabeled as an offline pass.

## Meaning of “migration” here

The existing launcher and Local files formats currently remain at schema 1. This protocol proves an update can read the earlier committed data; it does not claim a database version change occurred. The library first appears at Web 0.1.2, so it is seeded at that stage, not fabricated inside 0.1.1.

The Playground's cookie is a session cookie. Its cookie and `sessionStorage` values are required within the original browsing session and are recorded separately after a browser-process restart. Durable readback requirements cover local storage, IndexedDB, Cache Storage and the actual library files. Live JavaScript documents and worker instances are recreated after a restart; the test does not promise their survival.

## Run with pinned distributions

Create an external JSON plan with these fields, replacing the candidate path and build with the reviewed immutable snapshot. Optional `treeSha256` pins the complete distribution inventory using the encoding implemented in the harness.

```json
{
  "schema": 1,
  "distributions": [
    {"version": "0.1.1", "dist": "/absolute/immutable-v011/dist", "build": "78ff61a73b7fcaa82f10937a"},
    {"version": "0.1.2", "dist": "/absolute/immutable-v012/dist", "build": "a4588e98c0bd051d8882352a"},
    {"version": "0.2.0", "dist": "/absolute/reviewed-v020/dist", "build": "REPLACE_WITH_ACTUAL_24_HEX_BUILD"}
  ]
}
```

```sh
WUT_PLATFORM_UPGRADE_PLAN=/absolute/upgrade-plan.json \
WUT_PLATFORM_UPGRADE_EVIDENCE=/absolute/fresh-evidence-directory \
node tests/platform-upgrade.mjs
```

Use the project's qualified Playwright browser environment. `WUT_TEST_CHROMIUM_EXECUTABLE`, `WUT_TEST_FIREFOX_EXECUTABLE` and `WUT_TEST_WEBKIT_EXECUTABLE` select already-qualified executables where required. The default runs Chromium, Firefox and Linux Playwright WebKit. A diagnostic `WUT_TEST_ENGINES` selection is recorded and cannot produce the full three-engine acceptance flag.

The evidence directory must be fresh and outside the source worktree. It contains the exact input plan, immutable distribution copies and complete hash inventories, per-engine stage receipts, owned downloads, PNGs and a final `report.json`. Disposable browser profiles are created separately and removed; they are not evidence artifacts. No NSS database, credentials, real cookies, external game uploads or account state are collected.

## Preliminary harness qualification

On 12 December 2026, **18:21:48–18:22:02 UTC**, Chromium **151.0.7922.34** passed the complete protocol against an interim 0.2.0 shell `84817aeddaf4d8fcc6cd894d`. The two baseline shells were the exact pins above. There were **451 assertions**: 206 engine/UI checks and 245 distribution integrity, snapshot and inventory checks. The Local files backend was OPFS. Three separately launched browser processes read the exact owned files, archives and bounded runtime save, including the final cold offline restart. Both uncached negative controls failed as required. There were no off-origin requests or unexpected page errors, and the disposable profile was removed.

This is preliminary harness qualification, **not final three-engine acceptance**. The report explicitly records `fullThreeEngineAcceptance: false`. The actual cookie and `sessionStorage` values were absent after process restart; the durable stores and owned files remained intact.

External receipt: `web-test-tools/platform-upgrade-preliminary-1/report.json`, SHA-256 `f6e54030f245a9ae58ac1cddc8472b72ff6c23ae8e20e2fdb94d212c54b6812f`. Tested harness SHA-256: `bf49cff6eccc2d8cf1c285109d29d32cf451cea1d30c26412ab2ad887e2adfc4`. The interim snapshots and receipt remain separate from the eventual final run.

Firefox **153.0** subsequently passed the same immutable interim distributions at **18:23:16–18:23:38 UTC**, also with 451 assertions, OPFS and three process launches. Both old-client asset requests returned HTTP 200 with the exact expected bytes, and cold offline readback passed. Its receipt is `web-test-tools/platform-upgrade-preliminary-firefox-2/report.json`, SHA-256 `69d50b5fe250bb8426c88cc70219f987fe80d7dfda04798b4d0e846fa2bd29d1`; the reviewed harness SHA-256 is `d1a90d88886d220bffcde187797e02792feb57d2f9801f718883199ea347a9e2`.

The first Firefox attempt is retained at `web-test-tools/platform-upgrade-preliminary-firefox-1/report.json`, SHA-256 `13d42962d0d024df730b729a4c0798b1f216d7dc71076e58cb8c9215461e93ef`. It failed in the harness before update testing because a newly attached frame temporarily had an empty URL. The corrected readiness predicate waits for a parsable, exact owned-origin `/lab/` URL within the original deadline. It retains all document, iframe-count and identity assertions. No application source, storage data or update result was changed to obtain the pass.

## Final candidate acceptance — 13 December 2026, 01:50–01:51 Bangkok

The unchanged reviewed harness `d1a90d88886d220bffcde187797e02792feb57d2f9801f718883199ea347a9e2` ran complete immutable builds `78ff61a73b7fcaa82f10937a` → `a4588e98c0bd051d8882352a` → **`2981ffb659953e247ba73067`**. The last build includes the retained owned runtime, final Session lab and integrated adaptive presentation policy.

All **866 assertions passed**: 206 real engine/UI/data assertions per engine and 248 shared distribution integrity, snapshot and inventory checks. Every engine performed both actual manual updates, including cancellation, kept the other live launcher and pane unchanged, read the byte-identical older files and complete archives, and opened the bounded migrated sample save in a real paused WASM worker. Every engine launched three separate browser processes, including the final cold launch after the real origin listener and sockets were stopped. Both host and browser uncached negative controls failed as required. No off-origin request or unexpected page error occurred. Disposable browser profiles were removed.

| Engine actually tested | Version | Local file backend actually used | Assertions | Result |
| --- | --- | --- | ---: | --- |
| Chromium | 151.0.7922.34 | OPFS | 206 | Passed |
| Firefox | 153.0 | OPFS | 206 | Passed |
| Linux Playwright WebKit | 26.5 | IndexedDB fallback | 206 | Passed |

The Playground session cookie and `sessionStorage` were absent after each full process restart; durable storage and local file readback passed. `navigator.onLine` remained true even with the real origin stopped, which is why this protocol proves unreachability with actual requests instead of treating that flag as a connectivity guarantee.

Receipt: `evidence/runtime-integration/platform-upgrade-final-report.json`, SHA-256 **`b62c2ea0e18b014041fcb3be762e1beb134914ae737d5e7213d5a892f976a336`**. The complete execution directory remains at `web-test-tools/platform-upgrade-final-2981/`; its report pins all three complete distribution inventories and per-stage downloads/screenshots. Actual execution was 12 December 2026, 18:50:48–18:51:47 UTC.

## Limits and current status

- The three-engine candidate update result is **passed**. Rebuilding to different asset bytes requires qualifying that new candidate.
- Linux Playwright WebKit is an engine test. Physical installed iOS/iPadOS PWA and macOS Safari updates are **not tested** by this protocol.
- The origin is owned loopback. Live deployment HTTPS, hosting configuration and production-branch transitions need their own receipts.
- The test neither requests persistent-storage permission nor promises protection from browser eviction, OS cleanup or user deletion.
- No public game, login, popup authentication, player account, APK execution or browser-container isolation is tested here.

## ภาษาไทย

ชุดทดสอบนี้ใช้ไฟล์ build จริงของ Web 0.1.1 → 0.1.2 → 0.2.0 บน origin ทดสอบเดียวกัน ตรวจว่าอัปเดตที่กำลังรอไม่รีโหลดหน้าหรือ pane ที่ยังเปิดอยู่ ต้องกดยืนยันอัปเดตจริงจึงเปลี่ยนเวอร์ชัน และ launcher อีกหน้าต้องยังอยู่เหมือนเดิม

ตรวจการตั้งค่า ประวัติการกดเปิดเว็บ ข้อมูล Playground และไฟล์/ไฟล์สำรองของสองโฟลเดอร์เกมผ่าน UI จริง รวมถึงปิดแล้วเปิดโปรเซสเบราว์เซอร์ใหม่และอ่านข้อมูลเมื่อหยุดเซิร์ฟเวอร์จริง ข้อมูลทั้งหมดเป็นของชุดทดสอบ ไม่มีบัญชีผู้เล่นหรือเกมภายนอก **candidate สุดท้าย `2981ffb659953e247ba73067` ผ่าน 866 assertions ใน Chromium, Firefox และ WebKit บน Linux** โดย Chrome/Firefox ใช้ OPFS ส่วน WebKit รุ่นทดสอบใช้ IndexedDB สำรอง แต่ละเอนจินเปิดโปรเซสใหม่จริงสามครั้ง ข้อมูลถาวรคงอยู่ ส่วน session cookie และ sessionStorage หายหลังปิดโปรเซสตามผลที่สังเกตจริง การทดสอบนี้ไม่ใช่ผล Safari หรือ PWA บน iPhone/iPad จริง และไม่ได้อ้างว่า Web 0.2.0 เผยแพร่แล้ว
