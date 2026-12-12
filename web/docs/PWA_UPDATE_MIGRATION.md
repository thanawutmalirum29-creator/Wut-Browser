# PWA updates and saved data acceptance

This acceptance test exercises actual built Web **0.1.1 → 0.1.2 → 0.2.0** distributions at one disposable loopback origin. It is separate from publication and from installation on a physical device. **The current harness using native Document identity passed 962 local assertions across Chromium, Firefox and Linux Playwright WebKit, then 486 assertions in each fresh main CI shard**, on unchanged shell `b8d8d5df3e8be268ac7de208`. The historical 866-assertion local and 454-per-shard PR results remain recorded for their earlier harnesses.

## Current CI and actual deployment checkpoint

[main CI 49019346726](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49019346726) passed **5/5 jobs** at exact source `77bdf15b382770bb06b3157335887b9f81a60c4c`, Web tree `9428f831109bb1dc35c3259d5d0117a1e050efa2`. Five downloaded ZIP digests/sizes, **31 raw reports** and all **38 build files** were independently checked. Its migration lanes each passed **486 assertions**, including **238 per-engine checks plus 248 shared integrity checks**, three real process launches, 12 positive native Document observations and an actual same-URL reload negative control. Repeated shared checks are not distinct scenarios. See [current gate receipts](../../docs/evidence/web-release-0.2.0/main-ci-49019346726/handoff.json) and [31-report verification](../../docs/evidence/web-release-0.2.0/main-ci-49019346726/all-artifacts-verified.json).

Current Cloudflare deployment `9f8ccbe4-b61a-46cb-af65-b73350a5bc68` is observed as **Production / main / `77bdf15`**. Its [primary site](https://wut-browser-web.pages.dev/) matched **37 HTTPS assets and 7 header checks** to the current CI build, and its [immutable URL](https://9f8ccbe4.wut-browser-web.pages.dev/) returned the same shell manifest. The original primary functional run passed **259 assertions** at **02:44:25–02:45:02 Bangkok, 13 December 2026**, from source `15812c74963aa6b8aca86dd3089c73c90b6b759a` / deployment `252d12ae`. That report SHA-256 remains `8f06f4ae213c9f6b74d99410e2099750dec1ac6d68dd90a15742a18cde4ed967`; current product bytes match exactly, but no new 259-assertion run is claimed. The earlier PR merge/full-tree parity and 454-per-engine results remain in [the historical PR receipt](../../docs/evidence/web-release-0.2.0/handoff.json). GitHub Preview release [`web-v0.2.0`](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/web-v0.2.0) is published at the exact tested source; [project status](../../PROJECT_STATUS.md) records the broader work.

Cloud Browser separately observed an old 0.1.0 client discover the waiting update; explicit confirmation changed it to 0.2.0 while preserving Thai/dark/Auto settings and one saved item. No owned iframe was open in that manual observation. The controlled protocols below establish the separate retained-client and process-restart cases; the live observation does not infer game continuity or physical PWA installation.

The historical failed main [CI 49017891008](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49017891008) is retained. WebKit observed `timeOrigin` change from 1797104732264 to 1797104732263 while the stored nonce, frame references, count and frame document IDs matched. The repair compares the actual retained native Document handle plus those existing markers and records the clock diagnostically. Every engine must reject the old handle after a real same-URL reload. No epsilon, mocked clock/storage result or removed retention assertion is used. A local 40,000-read probe did not reproduce the clock variation; the exact historical clock mechanism and Firefox event sequence are not asserted as proven. The new local report passed **962 assertions**, SHA-256 `dff5ebabf17d0f9f2cd6eb2a19e959df423a1f82fc0bc5325bdcaf3413a15e49`, and the current main CI now passes. The first local negative-control portability failure is also preserved in the release evidence.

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

After the same clock-as-identity correction, this direct 0.1.0 → 0.2.0 protocol passed **382 local assertions** across all three engines, retaining the exact baseline/product bytes and three process launches per engine. Actual Document handles and the existing nonces/nodes now establish live retention; raw clocks remain diagnostic. Current report SHA-256: `f9480d2752660fd082cd1a075d7e5da3621a441c29faa916e6610cc96fb550e7`. This is separate local qualification, not a step in main CI `49019346726`.

The actual corrected Preview at [18b76618.wut-browser-web.pages.dev](https://18b76618.wut-browser-web.pages.dev/) also **passed 259 assertions** in strict-HTTPS Chromium and Firefox, using the independently downloaded GitHub static artifact from run `49015807264`. All 38 distribution files match the immutable build; all 37 live HTTP assets match that artifact. It checks local files, owned WASM/save restore, retained documents, actual full screen, fresh offline navigation and the real manual update check. That immutable Preview correctly reports no waiting update; actual version transitions are proven by the separate protocols above. Receipt: `evidence/runtime-sparse/live-preview-report.json`, SHA-256 `068a3a8f46a91ac069c31e28e1fa82d86df77e9387ef10a0883e7a994dfdc5a5`. The parent cloud-browser environment's full-screen denial is a separate observation, not overwritten by the qualified test-engine result. Release approval must also use the complete remote CI result of the eventual candidate. The cited historical run failed later adaptive-UI transition assertions despite its static artifact passing; it is not relabeled as a successful workflow.

## Limits and current status

- The repaired three-engine local update result and exact current main CI `49019346726` are **passed**; the earlier failed main run remains historical evidence. Rebuilding to different asset bytes requires qualifying those new bytes.
- Linux Playwright WebKit is an engine test. Physical installed iOS/iPadOS PWA and macOS Safari updates are **not tested** by this protocol.
- The migration origin is owned loopback. The separately observed main deployment and primary HTTPS acceptance have their own receipts; neither substitutes for a physical installed-PWA update.
- The test neither requests persistent-storage permission nor promises protection from browser eviction, OS cleanup or user deletion.
- No public game, login, popup authentication, player account, APK execution or browser-container isolation is tested here.

## ภาษาไทย

ชุดทดสอบนี้ใช้ไฟล์ build จริงของ Web 0.1.1 → 0.1.2 → 0.2.0 บน origin ทดสอบเดียวกัน ตรวจว่าอัปเดตที่กำลังรอไม่รีโหลดหน้าหรือ pane ที่ยังเปิดอยู่ ต้องกดยืนยันอัปเดตจริงจึงเปลี่ยนเวอร์ชัน และ launcher อีกหน้าต้องยังอยู่เหมือนเดิม

ตรวจการตั้งค่า ประวัติการกดเปิดเว็บ ข้อมูล Playground และไฟล์/ไฟล์สำรองของสองโฟลเดอร์เกมผ่าน UI จริง รวมถึงปิดแล้วเปิดโปรเซสเบราว์เซอร์ใหม่และอ่านข้อมูลเมื่อหยุดเซิร์ฟเวอร์จริง ข้อมูลทั้งหมดเป็นของชุดทดสอบ ไม่มีบัญชีผู้เล่นหรือเกมภายนอก **candidate ที่ตรวจรอบแรก `2981ffb659953e247ba73067` ผ่าน 866 assertions ใน Chromium, Firefox และ WebKit บน Linux** โดย Chrome/Firefox ใช้ OPFS ส่วน WebKit รุ่นทดสอบใช้ IndexedDB สำรอง แต่ละเอนจินเปิดโปรเซสใหม่จริงสามครั้ง ข้อมูลถาวรคงอยู่ ส่วน session cookie และ sessionStorage หายหลังปิดโปรเซสตามผลที่สังเกตจริง การทดสอบนี้ไม่ใช่ผล Safari หรือ PWA บน iPhone/iPad จริง และเป็นหลักฐานของ candidate รุ่นก่อนเท่านั้น

หลังแก้นโยบาย Adaptive ได้ตรวจ build ใหม่ `b8d8d5df3e8be268ac7de208` ซ้ำตาม protocol เดิมครบทั้งสามเอนจิน ผ่าน 866 assertions รวมการเปิดโปรเซสใหม่จริงและ cold offline ไม่ได้นำผลรุ่นก่อนมารายงานแทนรุ่นแก้ จากนั้น PR #7 ผ่าน CI ทั้ง 5 งาน และเว็บไซต์หลักเผยแพร่ Web 0.2.0 แบบ Preview พร้อมผล HTTPS จริง 259 assertions

การอัปเดตตรงจาก Production 0.1.0 ผ่าน 370 assertions ในรอบเดิม แล้วผ่าน **382 assertions** หลังเปลี่ยนการตรวจตัวตนเอกสารให้ใช้ Document handle จริง ชุดอัปเดต 0.1.1 → 0.1.2 → 0.2.0 รอบแก้ผ่าน **962 assertions ในเครื่อง** และ **486 ต่อเอนจินใน CI ใหม่** ซึ่งมีการเปิดโปรเซสจริงสามครั้งและทดสอบว่า reload จริงต้องทำให้ Document handle เดิมใช้ไม่ได้ ผล main `77bdf15` / `49019346726` ผ่านครบ **5/5 งาน** โดยคงรายงานล้มเหลว `49017891008` ตามจริง ตรวจ 31 รายงานดิบกับ Build 38 ไฟล์ และ Production `9f8ccbe4` ผ่าน HTTPS 37 ไฟล์กับ Header 7 รายการ ผลทดสอบเว็บจริง 259 assertions เดิมยังคง source/แฮชเดิม ไม่อ้างเป็นการรันใหม่ เผยแพร่ [`web-v0.2.0`](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/web-v0.2.0) แบบ Preview แล้ว และไม่ถือว่าผ่าน Safari/iPhone/iPad จริง
