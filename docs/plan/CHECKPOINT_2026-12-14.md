# บัญชีสาขา ไฟล์ และผล CI เมื่อส่งต่อ 14 ธันวาคม 2569

อ่าน [AI_HANDOFF.md](../../AI_HANDOFF.md) ก่อน ใช้สถานะโค้ดเวลา 16:38 UTC ก่อน commit เอกสารส่งต่อ เปรียบเทียบประวัติด้วย Git และรายชื่อสาขาจาก GitHub ไม่มีการลบสาขา Tags หรือ Releases

## สาขาใน GitHub ทั้งหมด

คำว่าอยู่ใน main หมายถึง commit ปลายสาขาเป็น ancestor ของ main ตาม Git เท่านั้น การ squash หรือ cherry-pick อาจทำให้ผลต่างกัน ต้องตรวจ patch, งานที่ยังค้าง และการอ้างอิงใน Deployment กับ Workflow ก่อนจัดสาขาเสมอ

| สาขา | Commit | ความสัมพันธ์กับ main | จำนวน commit ที่ main ยังไม่มีตามประวัติ | PR ที่เปิด |
| --- | --- | --- | ---: | --- |
| [`build/wut-0.1.7-2599c18`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/build/wut-0.1.7-2599c18) | [`d01267e`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/d01267eb42d95d0829379974948ccb77ebc6a98a) | ต้องตรวจความต่าง | 1 | — |
| [`ci/verified-merge-evidence`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/ci/verified-merge-evidence) | [`d391da7`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/d391da70b281a6e7d023d05337d8ceddd9cd2345) | อยู่ใน main | 0 | — |
| [`ci/wut-0.1.8-packaging-retries`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/ci/wut-0.1.8-packaging-retries) | [`1de5ff1`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/1de5ff1abf53df7eaaec64c1d6cd145f28b4e262) | อยู่ใน main | 0 | — |
| [`docs/keyboard-browser-ci-evidence`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/docs/keyboard-browser-ci-evidence) | [`4d14880`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/4d14880ca93fccbfa995da8baf40eede2734f517) | อยู่ใน main | 0 | — |
| [`feat/cloud-play-0.1.4`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feat/cloud-play-0.1.4) | [`d006b84`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/d006b849b7e45a9656a81e101a194989635dd427) | อยู่ใน main | 0 | — |
| [`feat/wut-keyboard-standard`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feat/wut-keyboard-standard) | [`fae0810`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/fae0810e7b510d5942dec6168944ca5002151586) | อยู่ใน main | 0 | — |
| [`feature/game-library-hosts-020`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/game-library-hosts-020) | [`93b2fdb`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/93b2fdbc8c8566aae6ab29f8508b1b2bf8509139) | อยู่ใน main | 0 | — |
| [`feature/independent-sessions-v0.1.3`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/independent-sessions-v0.1.3) | [`6ebc062`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/6ebc062649442a1e4fd7febad9af94c4321a3a9c) | อยู่ใน main | 0 | — |
| [`feature/multiscreen-cloud-v0.1.5`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/multiscreen-cloud-v0.1.5) | [`282c850`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/282c8509e3b96c203bc3fb41d3db7b8bd9bc316a) | อยู่ใน main | 0 | — |
| [`feature/network-mode-v0.1.2`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/network-mode-v0.1.2) | [`7189626`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/7189626a8288dd8ed76841da76b60641ccc1ef00) | อยู่ใน main | 0 | — |
| [`feature/smart-stability-019`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/smart-stability-019) | [`49bfb37`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/49bfb37e15262a0cecac4ccc161712ef4310d530) | อยู่ใน main | 0 | — |
| [`feature/smart-streaming-host`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/smart-streaming-host) | [`f402b08`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/f402b08dc25e9c5882f659419a94687acf9b58ed) | งานต่อจาก #30 เก็บไว้ | 34 | — |
| [`feature/unified-browser-0.1.7`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/unified-browser-0.1.7) | [`2599c18`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/2599c187686c4deef1556f55d22ab1aa36b523a5) | อยู่ใน main | 0 | — |
| [`feature/universal-multicloud-0.1.5`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/universal-multicloud-0.1.5) | [`12069ae`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/12069ae3f163afb89ff4888e6d664e83470dd584) | อยู่ใน main | 0 | — |
| [`feature/universal-runtime-keyboard-0.1.6`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/universal-runtime-keyboard-0.1.6) | [`0f5cc35`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/0f5cc35d67dca5f26b52c3361ca17f9e0a25a76d) | อยู่ใน main | 0 | — |
| [`feature/web-crash-recovery-ci`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-crash-recovery-ci) | [`1b1a2ab`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/1b1a2ab7984c75866d8850db7ef02bf2f6ff71de) | ต้องตรวจความต่าง | 12 | — |
| [`feature/web-download-manager-prototype`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-download-manager-prototype) | [`74ff831`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/74ff831bc14f37a0ff9e7599554ce5a4593df05a) | ต้องตรวจความต่าง | 18 | — |
| [`feature/web-edition`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-edition) | [`1ad24fa`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/1ad24faecdbf1d2da2bf48a307686c5fbdc70403) | ต้องตรวจความต่าง | 1 | — |
| [`feature/web-ios-pwa-v0.1.1`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-ios-pwa-v0.1.1) | [`62ed04f`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/62ed04f624de06cc4af83413083e77982e74e014) | อยู่ใน main | 0 | — |
| [`feature/web-iphone-cloud-play`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-iphone-cloud-play) | [`426a171`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/426a1712a2932e651f0c83c84e45f29f2799c632) | อยู่ใน main | 0 | — |
| [`feature/web-lab-long-run-ci`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-lab-long-run-ci) | [`e86f026`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/e86f026c6094a0856395f72c7a000ffe932196c4) | ต้องตรวจความต่าง | 2 | — |
| [`feature/web-library-backup-prototype`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-library-backup-prototype) | [`0a2f41f`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/0a2f41feec2b2c0e19888fad28f146ae516df385) | ต้องตรวจความต่าง | 8 | — |
| [`feature/web-local-download-lab`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-local-download-lab) | [`3c13e85`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/3c13e85f9ce03090b2793604c055073e6f4f6854) | ต้องตรวจความต่าง | 20 | — |
| [`feature/web-local-runtime-lab`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-local-runtime-lab) | [`2b28ce0`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/2b28ce045a6a85a29325d275f4d98153822df307) | อยู่ใน main | 0 | — |
| [`feature/web-local-runtime-v0.2.0`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-local-runtime-v0.2.0) | [`48473dd`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/48473ddee336d0b4510f72700c93f7c4b26dc7e7) | อยู่ใน main | 0 | — |
| [`feature/web-local-storage-v0.1.2`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-local-storage-v0.1.2) | [`2c81d9d`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/2c81d9d2bfdbd208bbb6a8c12b566fb679579142) | อยู่ใน main | 0 | — |
| [`feature/web-long-run-60m-ci`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-long-run-60m-ci) | [`a74f95f`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/a74f95f8f1d51cbc5fb95b1d652ce818e391ffe7) | ต้องตรวจความต่าง | 6 | — |
| [`feature/web-long-run-ci`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-long-run-ci) | [`a34cd3c`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/a34cd3ca6f1c3502fc43be5ec3071bf4b0ef7dbf) | ต้องตรวจความต่าง | 4 | — |
| [`feature/web-runtime-capabilities-prototype`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-runtime-capabilities-prototype) | [`0f274d2`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/0f274d2c5eb3258be5dd7194c2092717e9a2e2d5) | ต้องตรวจความต่าง | 17 | — |
| [`feature/web-runtime-coordinator-prototype`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-runtime-coordinator-prototype) | [`c8ecca8`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/c8ecca8ebd9110127ebe3c270709f325f0832eeb) | ต้องตรวจความต่าง | 10 | — |
| [`feature/web-runtime-library-prototype`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-runtime-library-prototype) | [`0e61252`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/0e61252d9c593e8c7bc27f4697082d4fe1ba6c50) | ต้องตรวจความต่าง | 13 | — |
| [`feature/web-wasi-package-prototype`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-wasi-package-prototype) | [`4156f30`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/4156f307f9e6f55f9da4ebe5fb0169b1345582ee) | ต้องตรวจความต่าง | 7 | — |
| [`feature/web-wasi-preview-prototype`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-wasi-preview-prototype) | [`c1c89b3`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/c1c89b3ef6811113cac22d6980b8a925c86742d8) | ต้องตรวจความต่าง | 2 | — |
| [`feature/web-x86-guest-prototype`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/web-x86-guest-prototype) | [`f621894`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/f62189434904305d92d0e55a0709af8d84ada97d) | ต้องตรวจความต่าง | 12 | — |
| [`feature/wut-0.1.8-direct-parallel`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/wut-0.1.8-direct-parallel) | [`fe35935`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/fe35935c0954ca483ada89090d2c2136976396f8) | อยู่ใน main | 0 | — |
| [`fix/cloud-webkit-video`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/fix/cloud-webkit-video) | [`b7eef1a`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/b7eef1a6a9eaa2b40dd5085a1b7f4bf5f8302b60) | อยู่ใน main | 0 | — |
| [`fix/publish-checkpoint-reuse`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/fix/publish-checkpoint-reuse) | [`62fbb0a`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/62fbb0a032473f8a9653ae7ee5e53a7215cde944) | อยู่ใน main | 0 | — |
| [`fix/recover-v019-publication`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/fix/recover-v019-publication) | [`e4ffd05`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/e4ffd058cedbd0c9c88bc980f3d762d85c68ae2d) | อยู่ใน main | 0 | — |
| [`fix/signed-upgrade-0.1.7`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/fix/signed-upgrade-0.1.7) | [`c8d6973`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/c8d69734c30a46cd0676cc4aa870bfd195cc8d11) | ต้องตรวจความต่าง | 4 | — |
| [`fix/v0.1.8-signed-upgrade-evidence`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/fix/v0.1.8-signed-upgrade-evidence) | [`500af8d`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/500af8d890b1ad89ada6dc77433da0d023deb04a) | ต้องตรวจความต่าง | 3 | — |
| [`fix/verified-020-publication`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/fix/verified-020-publication) | [`4132866`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/4132866e3088f7c8b8e18e4cea3b5f62eeafee47) | อยู่ใน main | 0 | — |
| [`fix/web-direct-recovery`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/fix/web-direct-recovery) | [`39685fd`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/39685fd0ac70f20f2dd24cc11a1c4ada738bb8ae) | อยู่ใน #30 เก็บไว้ | 19 | [#29 Draft](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/29) |
| [`gateway/termux-bootstrap`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/gateway/termux-bootstrap) | [`fb5b460`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/fb5b460c010b2f8050e524285a20f8edd22c2843) | ต้องตรวจความต่าง | 2 | — |
| [`main`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/main) | [`f38df59`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e) | Production source | 0 | — |
| [`release/complete-v0.1.7`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/release/complete-v0.1.7) | [`28a2394`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/28a239465edbb5f84a6e4ea79c5d182224f20673) | อยู่ใน main | 0 | — |
| [`release/connections-021`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/release/connections-021) | [`1e2e203`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/1e2e20384d0cf37c08bb3623ec726ef0bee02436) | กำลังตรวจ CI เก็บไว้ | 27 | [#30](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/30) |
| [`release/recover-v0.1.8`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/release/recover-v0.1.8) | [`a6a39a5`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/a6a39a50bc2246e9b82169e54fa204a30c9932a3) | อยู่ใน main | 0 | — |
| [`setup/vps-one-command`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/setup/vps-one-command) | [`c434519`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/c43451930726529ec042c77a110aac275cb4e0b4) | ต้องตรวจความต่าง | 3 | — |
| [`test/android-v0.1.3-endurance`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/test/android-v0.1.3-endurance) | [`2265668`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/22656687a5e770df6e2449307f343d7af7f99bb3) | ต้องตรวจความต่าง | 3 | — |
| [`web/0.3.0-game-ui`](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/web/0.3.0-game-ui) | [`9c5cf05`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/9c5cf05ff62024c56e05e97d24e1fa687ee3a90d) | อยู่ใน main | 0 | — |

## งานของ PR #30 จาก GitHub Actions

ชุด [49328541180](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49328541180) ปลายสาขา [`1e2e203`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/1e2e20384d0cf37c08bb3623ec726ef0bee02436) สถานะเวลา 16:37:55 UTC ทีมถัดไปต้องอ่าน GitHub อีกครั้ง ผลของสาขา feature ต้องแยกชุดทดสอบ

| งาน | สถานะ | เริ่ม UTC | จบ UTC |
| --- | --- | --- | --- |
| `desktop-linux` | success | 15:58:07 | 16:00:35 |
| `desktop-windows` | success | 15:58:07 | 16:03:29 |
| `evidence` | success | 15:58:07 | 15:58:28 |
| `cloud-host` | success | 15:59:19 | 16:02:37 |
| `cloud-endurance-120` | in_progress | 15:58:32 | — |
| `build` | success | 15:59:42 | 16:04:27 |
| `cloud-endurance-30` | success | 15:58:32 | 16:29:24 |
| `cloud-endurance-60` | in_progress | 15:58:32 | — |
| `cloud-play` | success | 15:59:45 | 16:00:23 |
| `cloud-smoke-8` | success | 15:58:38 | 15:59:12 |
| `cloud-smoke-1` | success | 15:59:58 | 16:00:26 |
| `cloud-smoke-4` | success | 15:59:10 | 15:59:49 |
| `cloud-smoke-2` | success | 15:59:52 | 16:00:18 |
| `cloud-smoke-6` | success | 15:59:14 | 15:59:55 |
| `retire` | skipped | 15:58:29 | 15:58:29 |
| `device-tests-api35-regression` | success | 16:04:30 | 16:21:04 |
| `device-tests` | success | 16:04:30 | 16:22:22 |
| `device-api37-same-source-upgrade` | success | 16:11:12 | 16:15:52 |
| `device-api37-controls` | success | 16:04:30 | 16:11:10 |
| `device-api37-profile-upgrade` | success | 16:09:19 | 16:14:43 |
| `device-api37-browser-cloud` | success | 16:04:30 | 16:12:58 |
| `device-api37-published-source-migration` | success | 16:09:58 | 16:14:43 |
| `device-api37-localization` | success | 16:04:30 | 16:09:16 |
| `device-api37-network-profiles` | success | 16:04:30 | 16:09:56 |
| `device-api37-isolation` | success | 16:04:30 | 16:12:13 |
| `verify-complete-evidence` | รอผลรอบยาว | — | — |

## ไฟล์ที่เปลี่ยนตามลำดับการพัฒนา

ข้อมูลจาก git diff --name-status --no-renames ระหว่าง commit ที่ระบุ A เพิ่ม M แก้ไข D เอาออกในประวัติเดิม ไฟล์เดียวกันอาจถูกแก้มากกว่าหนึ่งช่วง จำนวนไฟล์จึงบวกกันโดยตรงไม่ได้ เอกสารส่งต่อรอบสุดท้ายเพิ่ม AI_HANDOFF.md กับบัญชีนี้ และปรับ HANDOFF.md เท่านั้น

### Web 0.3.6 · #29 จาก main

[`f38df59`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e) → [`39685fd`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/39685fd0ac70f20f2dd24cc11a1c4ada738bb8ae) · 73 ไฟล์ · [เปิด Diff](https://github.com/thanawutmalirum29-creator/Wut-Browser/compare/f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e...39685fd0ac70f20f2dd24cc11a1c4ada738bb8ae)

```text
M	HANDOFF.md
M	PROJECT_STATE.md
M	app/src/main/assets/cloud/direct-client.js
M	app/src/main/assets/cloud/direct-worker.js
M	app/src/main/assets/cloud/smart-network.js
M	app/src/main/assets/cloud/unified.css
M	app/src/main/assets/cloud/unified.html
M	app/src/main/assets/cloud/unified.js
A	cloud/bootstrap.sh
A	cloud/compose.prebuilt.yaml
M	cloud/control.mjs
M	cloud/deploy/container-smoke.mjs
M	cloud/deploy/container.cjs
A	cloud/deploy/direct-low-memory.sh
A	cloud/deploy/direct-tls-smoke.sh
M	cloud/deploy/direct_endpoint.py
A	cloud/deploy/prepare-direct.sh
A	cloud/deploy/wut
M	cloud/install-direct.sh
M	cloud/public/direct-cli.mjs
M	cloud/public/direct.mjs
M	cloud/public/protocol.mjs
M	cloud/public/server.mjs
M	cloud/public/test/direct-e2e.mjs
M	cloud/public/test/direct.test.mjs
M	cloud/public/test/frame-options.test.mjs
M	cloud/public/test/network-e2e.mjs
M	cloud/runtime.mjs
M	cloud/test/smart-network.test.mjs
M	desktop/host/browser.mjs
M	desktop/host/index.mjs
M	desktop/host/sender.mjs
M	desktop/host/sessions.mjs
M	desktop/host/test/runtime.test.mjs
M	desktop/test/network-smoke.mjs
A	docs/WEB_DIRECT_036.md
A	docs/screenshots/web036/android-menu.png
A	docs/screenshots/web036/home.png
A	docs/screenshots/web036/install.png
A	docs/screenshots/web036/menu.png
A	docs/screenshots/web036/split.png
M	scripts/desktop_evidence.py
M	scripts/test_direct_endpoint.py
A	scripts/test_direct_install.py
M	web/package-lock.json
M	web/package.json
M	web/public/_headers
A	web/public/direct-host.json
A	web/public/direct-test/index.html
A	web/public/direct-test/test.css
A	web/public/direct-test/test.js
M	web/scripts/build-shell.mjs
M	web/scripts/create-upgrade-plan.mjs
A	web/src/android-shell.css
M	web/src/browser-tabs.ts
A	web/src/direct-camera.ts
A	web/src/direct-diagnostics.ts
M	web/src/direct-qr.ts
M	web/src/floating-tabs.ts
M	web/src/i18n.ts
M	web/src/main.ts
A	web/src/split-view.ts
M	web/tests/cloud-play.mjs
A	web/tests/direct-ui.mjs
M	web/tests/local-runtime-lab-upgrade.mjs
M	web/tests/local-runtime-lab.mjs
M	web/tests/local-runtime-retry-fixture.mjs
M	web/tests/platform-upgrade.mjs
M	web/tests/smart-network.mjs
M	web/tests/unified-tabs.mjs
M	web/tests/web-profiles-upgrade.mjs
M	web/tests/web-profiles.mjs
M	web/vite.config.ts
```

### Hotfix · #30 ต่อจาก #29

[`39685fd`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/39685fd0ac70f20f2dd24cc11a1c4ada738bb8ae) → [`1e2e203`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/1e2e20384d0cf37c08bb3623ec726ef0bee02436) · 69 ไฟล์ · [เปิด Diff](https://github.com/thanawutmalirum29-creator/Wut-Browser/compare/39685fd0ac70f20f2dd24cc11a1c4ada738bb8ae...1e2e20384d0cf37c08bb3623ec726ef0bee02436)

```text
M	.github/workflows/ci.yml
M	.github/workflows/release.yml
M	HANDOFF.md
M	PROJECT_STATUS.md
M	README.md
M	ROADMAP.md
M	app/build.gradle.kts
M	app/src/androidTest/java/dev/wut/browser/AndroidHostDeviceTest.kt
M	app/src/main/assets/cloud/direct-client.js
M	app/src/main/assets/cloud/index.html
M	app/src/main/assets/cloud/unified.js
A	app/src/main/java/dev/wut/browser/data/DirectGrants.kt
M	app/src/main/java/dev/wut/browser/data/SessionStore.kt
M	app/src/main/java/dev/wut/browser/engine/CloudDirectory.kt
M	app/src/main/java/dev/wut/browser/engine/DirectHosts.kt
M	app/src/main/java/dev/wut/browser/host/HostSessions.kt
M	app/src/main/java/dev/wut/browser/host/HostedWebView.kt
M	app/src/main/java/dev/wut/browser/host/PeerWire.kt
M	app/src/main/java/dev/wut/browser/ui/BrowserScreen.kt
M	app/src/main/java/dev/wut/browser/ui/RemoteViewInput.kt
M	app/src/main/java/dev/wut/browser/ui/TabShare.kt
A	app/src/test/java/dev/wut/browser/engine/DirectRecoveryTest.kt
M	app/src/test/java/dev/wut/browser/host/HostSessionsTest.kt
M	app/src/test/java/dev/wut/browser/host/PeerWireTest.kt
M	cloud/agent.mjs
M	cloud/bootstrap.sh
M	cloud/compose.host.yaml
M	cloud/compose.prebuilt.yaml
M	cloud/deploy/WutAgent.iss
M	cloud/deploy/container-smoke.mjs
M	cloud/deploy/direct-low-memory.sh
M	cloud/deploy/direct-smoke.sh
M	cloud/package-lock.json
M	cloud/package.json
M	cloud/public/package-lock.json
M	cloud/public/package.json
M	cloud/public/test/direct-e2e.mjs
M	cloud/server.mjs
M	desktop/host/peer.mjs
M	desktop/host/test/peer.test.mjs
M	desktop/host/test/runtime.test.mjs
M	desktop/package-lock.json
M	desktop/package.json
M	desktop/test/network-smoke.mjs
A	desktop/test/peer-recovery.test.cjs
M	desktop/test/updates.test.cjs
M	desktop/vault.cjs
A	docs/CONNECTIONS_021.md
M	docs/RELEASE_NOTES.md
M	docs/RELEASE_PIPELINE.md
M	scripts/SignDesktop.java
M	scripts/android_versions.py
M	scripts/check-release-source.sh
M	scripts/cloud_evidence.py
M	scripts/desktop_evidence.py
M	scripts/impact.py
M	scripts/package-cloud.sh
M	scripts/test_channels.py
M	scripts/test_merge_evidence.py
M	scripts/test_packaging_attempts.py
M	scripts/verify-ci.py
M	scripts/verify-release-evidence.py
M	settings.gradle.kts
M	web/public/direct-host.json
M	web/src/browser-tabs.ts
M	web/src/direct-diagnostics.ts
M	web/src/i18n.ts
M	web/src/main.ts
M	web/vite.config.ts
```

### Smart Streaming, Universal Host และ Update Center ต่อจาก #30

[`1e2e203`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/1e2e20384d0cf37c08bb3623ec726ef0bee02436) → [`f402b08`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/f402b08dc25e9c5882f659419a94687acf9b58ed) · 43 ไฟล์ · [เปิด Diff](https://github.com/thanawutmalirum29-creator/Wut-Browser/compare/1e2e20384d0cf37c08bb3623ec726ef0bee02436...f402b08dc25e9c5882f659419a94687acf9b58ed)

```text
M	HANDOFF.md
M	ROADMAP.md
M	app/src/main/AndroidManifest.xml
M	app/src/main/assets/cloud/direct-client.js
M	app/src/main/assets/cloud/direct-worker.js
A	app/src/main/assets/cloud/stream-budget.js
A	app/src/main/assets/cloud/stream-controls.js
M	app/src/main/assets/cloud/unified.css
M	app/src/main/assets/cloud/unified.html
M	app/src/main/assets/cloud/unified.js
M	app/src/main/java/dev/wut/browser/data/SessionStore.kt
M	app/src/main/java/dev/wut/browser/engine/CloudTabReceiver.kt
M	app/src/main/java/dev/wut/browser/engine/DirectHosts.kt
M	app/src/main/java/dev/wut/browser/host/CloudHostService.kt
A	app/src/main/java/dev/wut/browser/host/HostRecovery.kt
M	app/src/main/java/dev/wut/browser/host/HostSessions.kt
M	app/src/main/java/dev/wut/browser/host/HostedWebView.kt
M	app/src/main/java/dev/wut/browser/host/PeerWire.kt
M	app/src/main/java/dev/wut/browser/host/PrivateHost.kt
M	app/src/main/java/dev/wut/browser/ui/CloudHostSwitch.kt
M	app/src/test/java/dev/wut/browser/host/HostSessionsTest.kt
M	app/src/test/java/dev/wut/browser/host/PeerWireTest.kt
M	cloud/public/protocol.mjs
M	cloud/public/relay.mjs
M	cloud/public/test/direct-e2e.mjs
A	cloud/test/stream-budget.test.mjs
M	desktop/host/browser.mjs
M	desktop/host/test/peer.test.mjs
M	docs/CONNECTIONS_021.md
A	docs/MASTER_PLAN.md
A	docs/WEB_PEER.md
A	docs/plan/01-browser-release.md
A	docs/plan/02-streaming-host.md
A	docs/plan/03-android-recovery.md
M	web/public/sw-source.js
A	web/public/update-center.js
M	web/scripts/build-shell.mjs
M	web/scripts/network.mjs
A	web/scripts/pack-stable.py
M	web/src/direct-diagnostics.ts
M	web/src/i18n.ts
M	web/src/main.ts
A	web/tests/update-center.mjs
```
