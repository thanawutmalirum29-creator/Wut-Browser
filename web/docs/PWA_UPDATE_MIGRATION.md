# PWA updates and saved data acceptance

This acceptance test exercises actual built Web **0.1.1 → 0.1.2 → 0.2.0** distributions at one disposable loopback origin. It is separate from publication and from installing the app on a physical device. **The corrected shell `b8d8d5df3e8be268ac7de208` passed 866 local assertions across Chromium, Firefox and Linux Playwright WebKit.** The separate current deployment is a Web 0.2.0 preview; its exact PR CI, live proof and later post-merge failures are recorded below.

## Current CI and actual deployment checkpoint

[PR #7 CI 49017062468](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49017062468) passed all **5/5 jobs** at source `48473ddee336d0b4510f72700c93f7c4b26dc7e7`. Its migration protocol passed **454 assertions in each Chromium, Firefox and Linux WebKit shard**, including actual version transitions, process restarts and cold offline readback. Those per-shard counts repeat shared integrity checks and must not be treated as 1,362 distinct scenarios. [The raw-report verification](../../docs/evidence/web-release-0.2.0/runtime-pwa-verification.json) records their exact hashes.

The tested PR merge `be3e208fd0332caf4dd29a8af182ff51653e4e8f` and actual main merge `15812c74963aa6b8aca86dd3089c73c90b6b759a` have equal full trees, `6986b562e6175b0bc6d05862bb1066448de9d370`. Cloudflare deployment `252d12ae-f7d6-42da-834d-9bf7d546e0ad` succeeded from that main merge. The [primary HTTPS site](https://wut-browser-web.pages.dev/) passed **259 assertions** at **02:44:25–02:45:02 Bangkok, 13 December 2026**, matching 37 served resources to the qualified PR artifact and exercising actual owned local files, saves, two Workers/WASM, offline reads and restore. Production report SHA-256: `8f06f4ae213c9f6b74d99410e2099750dec1ac6d68dd90a15742a18cde4ed967`.

Cloud Browser separately observed an old 0.1.0 client discover the waiting update; explicit confirmation changed it to 0.2.0 while preserving Thai/dark/Auto settings and one saved item. No owned iframe was open in that manual observation. The controlled protocols below establish the separate retained-client and process-restart cases; the live observation does not infer game continuity or physical PWA installation.

The later main push [CI 49017891008](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49017891008) has a Firefox runtime failure and a WebKit migration failure under investigation. WebKit observed a 1 ms difference in a `timeOrigin` reading while the recorded document/token/frame identities remained the same; that is an observation requiring root-cause review, not permission to remove a retention assertion. Post-merge acceptance is still open. The successful PR/primary results and this later failure are all retained; the preview is not called Stable.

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

## Earlier candidate acceptance — 13 December 2026, 01:50–01:51 Bangkok

The unchanged reviewed harness `d1a90d88886d220bffcde187797e02792feb57d2f9801f718883199ea347a9e2` ran complete immutable builds `78ff61a73b7fcaa82f10937a` → `a4588e98c0bd051d8882352a` → **`2981ffb659953e247ba73067`**. The last build includes the retained owned runtime, final Session lab and integrated adaptive presentation policy.

All **866 assertions passed**: 206 real engine/UI/data assertions per engine and 248 shared distribution integrity, snapshot and inventory checks. Every engine performed both actual manual updates, including cancellation, kept the other live launcher and pane unchanged, read the byte-identical older files and complete archives, and opened the bounded migrated sample save in a real paused WASM worker. Every engine launched three separate browser processes, including the final cold launch after the real origin listener and sockets were stopped. Both host and browser uncached negative controls failed as required. No off-origin request or unexpected page error occurred. Disposable browser profiles were removed.

| Engine actually tested | Version | Local file backend actually used | Assertions | Result |
| --- | --- | --- | ---: | --- |
| Chromium | 151.0.7922.34 | OPFS | 206 | Passed |
| Firefox | 153.0 | OPFS | 206 | Passed |
| Linux Playwright WebKit | 26.5 | IndexedDB fallback | 206 | Passed |

The Playground session cookie and `sessionStorage` were absent after each full process restart; durable storage and local file readback passed. `navigator.onLine` remained true even with the real origin stopped, which is why this protocol proves unreachability with actual requests instead of treating that flag as a connectivity guarantee.

Receipt: `evidence/runtime-integration/platform-upgrade-final-report.json`, SHA-256 **`b62c2ea0e18b014041fcb3be762e1beb134914ae737d5e7213d5a892f976a336`**. The complete execution directory remains at `web-test-tools/platform-upgrade-final-2981/`; its report pins all three complete distribution inventories and per-stage downloads/screenshots. Actual execution was 12 December 2026, 18:50:48–18:51:47 UTC.

## Corrected candidate acceptance — 13 December 2026, 02:22–02:23 Bangkok

After the adaptive presentation policy correction, the complete protocol ran again against the new immutable product build **`b8d8d5df3e8be268ac7de208`**, with both actual previous-version builds unchanged. All **866 assertions passed** in Chromium 151.0.7922.34, Firefox 153.0 and Linux Playwright WebKit 26.5. Each engine again launched three real processes and verified both manual updates, exact stored files and full archives, a paused owned WASM save, unchanged older live clients, and the final cold launch after the origin and all sockets stopped. Durable readback and both uncached negative controls passed. No unexpected page error or off-origin request occurred; all disposable profiles were removed.

This is new acceptance for the corrected bytes, not a relabeling of the earlier `2981` run. The unchanged harness SHA-256 is `d1a90d88886d220bffcde187797e02792feb57d2f9801f718883199ea347a9e2`. Receipt: `evidence/runtime-sparse/migration-report.json`, SHA-256 **`93b19a96d2ded09948c65f2f26fa657ad25cb7a9207a328a3e41ee7d02b4983a`**. Full local evidence: `web-test-tools/runtime-sparse-b8d8/migration/`. Actual execution was 12 December 2026, 19:22:46–19:23:45 UTC.

The policy correction follows preserved failed Web CI runs [49013794231](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49013794231) and [49014867834](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49014867834). The second run captured a genuinely visible foreground WebKit document with sparse callbacks: the rolling two-second window could not reach the old twelve-sample minimum, so sustained pressure was never recognized. The fix admits repeated sparse pressure observations while retaining the dense recovery evidence and existing pressure/recovery dwell. The migration test itself was unchanged. Both original failed policy receipts are preserved under `evidence/runtime-sparse/failed-ci49013794231-policy.json` and `failed-ci49014867834-policy.json`; the latter includes actual native callback and visibility data. The corrected policy receipt is `evidence/runtime-sparse/policy-146-qualified-report.json` (146 assertions, including all three native diagnostic engines).

This chain starts at Web 0.1.1. The separate `tests/production-launcher-upgrade.mjs` protocol also **passed 370 assertions** for the actual deployed Web 0.1.0 shell `639d1c2675a1028ef41f0419` directly to corrected `b8d8d5df3e8be268ac7de208`. Its baseline bytes are bound to the real production deployment; every engine performs three process launches and requires the cold offline launcher to have the actual root controller and a ready acknowledgement naming the new shell. It checks real launcher export/preferences, pin/favorite state, launch history, retained old clients/panes and older assets. This is separate acceptance, not an inference from the 0.1.1 chain. Receipt: `evidence/runtime-sparse/production-direct-upgrade-report.json`, SHA-256 `6f88c21ea57dfd4d60c3fbc38378b8a2babbfac04acb76da9cf03d3e92e2aec1`.

The actual corrected Preview at [18b76618.wut-browser-web.pages.dev](https://18b76618.wut-browser-web.pages.dev/) also **passed 259 assertions** in strict-HTTPS Chromium and Firefox, using the independently downloaded GitHub static artifact from run `49015807264`. All 38 distribution files match the immutable build; all 37 live HTTP assets match that artifact. It checks local files, owned WASM/save restore, retained documents, actual full screen, fresh offline navigation and the real manual update check. That immutable Preview correctly reports no waiting update; actual version transitions are proven by the separate protocols above. Receipt: `evidence/runtime-sparse/live-preview-report.json`, SHA-256 `068a3a8f46a91ac069c31e28e1fa82d86df77e9387ef10a0883e7a994dfdc5a5`. The parent cloud-browser environment's full-screen denial is a separate observation, not overwritten by the qualified test-engine result. Release approval must also use the complete remote CI result of the eventual candidate. The cited historical run failed later adaptive-UI transition assertions despite its static artifact passing; it is not relabeled as a successful workflow.

## Limits and current status

- The three-engine local update result and the exact PR CI are **passed**; the later main WebKit migration failure remains open. Rebuilding to different asset bytes requires qualifying those new bytes.
- Linux Playwright WebKit is an engine test. Physical installed iOS/iPadOS PWA and macOS Safari updates are **not tested** by this protocol.
- The migration origin is owned loopback. The separately observed main deployment and primary HTTPS acceptance have their own receipts; neither substitutes for a physical installed-PWA update.
- The test neither requests persistent-storage permission nor promises protection from browser eviction, OS cleanup or user deletion.
- No public game, login, popup authentication, player account, APK execution or browser-container isolation is tested here.

## ภาษาไทย

ชุดทดสอบนี้ใช้ไฟล์ build จริงของ Web 0.1.1 → 0.1.2 → 0.2.0 บน origin ทดสอบเดียวกัน ตรวจว่าอัปเดตที่กำลังรอไม่รีโหลดหน้าหรือ pane ที่ยังเปิดอยู่ ต้องกดยืนยันอัปเดตจริงจึงเปลี่ยนเวอร์ชัน และ launcher อีกหน้าต้องยังอยู่เหมือนเดิม

ตรวจการตั้งค่า ประวัติการกดเปิดเว็บ ข้อมูล Playground และไฟล์/ไฟล์สำรองของสองโฟลเดอร์เกมผ่าน UI จริง รวมถึงปิดแล้วเปิดโปรเซสเบราว์เซอร์ใหม่และอ่านข้อมูลเมื่อหยุดเซิร์ฟเวอร์จริง ข้อมูลทั้งหมดเป็นของชุดทดสอบ ไม่มีบัญชีผู้เล่นหรือเกมภายนอก **candidate ที่ตรวจรอบแรก `2981ffb659953e247ba73067` ผ่าน 866 assertions ใน Chromium, Firefox และ WebKit บน Linux** โดย Chrome/Firefox ใช้ OPFS ส่วน WebKit รุ่นทดสอบใช้ IndexedDB สำรอง แต่ละเอนจินเปิดโปรเซสใหม่จริงสามครั้ง ข้อมูลถาวรคงอยู่ ส่วน session cookie และ sessionStorage หายหลังปิดโปรเซสตามผลที่สังเกตจริง การทดสอบนี้ไม่ใช่ผล Safari หรือ PWA บน iPhone/iPad จริง และเป็นหลักฐานของ candidate รุ่นก่อนเท่านั้น

หลังแก้นโยบาย Adaptive ได้ตรวจ build ใหม่ `b8d8d5df3e8be268ac7de208` ซ้ำตาม protocol เดิมครบทั้งสามเอนจิน ผ่าน 866 assertions รวมการเปิดโปรเซสใหม่จริงและ cold offline ไม่ได้นำผลรุ่นก่อนมารายงานแทนรุ่นแก้ จากนั้น PR #7 ผ่าน CI ทั้ง 5 งาน และเว็บไซต์หลักเผยแพร่ Web 0.2.0 แบบ Preview พร้อมผล HTTPS จริง 259 assertions

การอัปเดตตรงจาก Production 0.1.0 ไปยัง build แก้ใหม่ผ่านอีก 370 assertions ในสามเอนจิน ผลตรวจ Preview เดิมและ Production ใหม่เป็นคนละรอบและมีแฮชรายงานของตนเอง ส่วน CI หลัง merge 49017891008 พบปัญหา Firefox runtime และ WebKit migration ที่กำลังตรวจต้นเหตุ จึงยังไม่ประกาศ Stable หรือว่าผ่าน main CI ทั้งหมด ผลที่ผ่านและผลที่ล้มเหลวเก็บแยกกันตาม source และการทดสอบจริง
