# Owned runtime long-duration gate

This gate exercises the original Wut Orbit Catch sample. It does not contact Wolvesville, Roblox or another game service. The source is under `web/tests/runtime-soak.mjs`; the separate workflow is `.github/workflows/web-runtime-soak.yml`.

The workflow runs only on its dedicated development branch or through an explicit manual dispatch. It does not publish or deploy anything. A branch push requests **120 actual minutes**; the manual choices are 30, 60 and 120. The current workflow requires product shell `b8d8d5df3e8be268ac7de208`, so a different build fails before launching a browser. Node 24.24.0 and the existing locked Playwright dependency are used. An active run is not canceled automatically. Runs for the same branch and duration share a concurrency group; this is not a promise to retain every pending run.

## What the gate observes

1. Build and hash every distribution file. Preserve a source-bound inventory and verify it again at the end, including the absence of additional files.
2. Open 1, 2, 4 and 8 actual Workers through the UI. Accept each real over-recommendation dialog individually. Pause each instance explicitly while comparing exact downloaded saves.
3. Perform 100 actual tab selections across two- and four-pane layouts. Require the same instance IDs, actual Worker objects and exact paused saves afterward.
4. Resume all eight Workers. Every minute, query every retained Worker, download eight actual WASM saves, require each simulation clock to advance, alternate two/four panes, and verify foreground visibility. A passive native `visibilitychange` witness also records transitions throughout the timed phase; any observed hidden interval or evidence overflow fails the gate. The witness does not replace the browser APIs or dispatch synthetic visibility events. No sample state is fabricated.
5. Require the full requested monotonic duration and one complete checkpoint per requested minute. Reject page/console errors, unexpected Worker termination or attempted off-origin traffic. Capture screenshots at minutes 5, 15, 30, 60 and 120 when reached.

A 120-minute run includes actual intermediate 30- and 60-minute observations. Those are checkpoints within one continuous run, not three independently started duration tests. A failed run remains failed even if it passed an earlier checkpoint. Raw per-instance saves, events, screenshots and failed-attempt reports are retained as Actions artifacts; copy the verified evidence to a durable repository checkpoint before the artifact expires.

## Running the same gate locally

From `web/`, install the existing locked dependencies and Chromium, build, then run:

```sh
npm ci
npx playwright install --with-deps chromium
npm run build
WUT_SOAK_MINUTES=30 WUT_SOAK_EXPECT_BUILD=b8d8d5df3e8be268ac7de208 node tests/runtime-soak.mjs
```

The default duration is 120 minutes. Only exact values `30`, `60` and `120` are accepted; there is no shortened mode that can report this gate passed. `WUT_SOAK_DIST` may select a previously frozen distribution. `WUT_SOAK_EVIDENCE` must point to an empty directory outside that distribution; choose a fresh path for each attempt. Existing evidence is never overwritten by the harness. The existing optional `WUT_TEST_CHROMIUM_EXECUTABLE` selects a real installed Chromium executable when needed.

## Scope and current qualification

This harness derives from the preserved 173-line local soak harness, SHA-256 `4defc610d13f6a780d5b0dac46b1bb8d22c5952519c7491400dafe18f5590998`. That original file and its in-progress 30-minute run are unchanged. The new version adds explicit duration and build inputs, a fresh complete inventory, evidence-directory protection, console-error rejection, a separately hashed passive visibility witness, and exact checkpoint-count validation. It does not change the product or replace a failed test with a shorter wait. Native visibility events are observations of the browser document, not proof that an operating system never suspends a process or delays event delivery.

At this source checkpoint the new CI gate has **not completed**. A syntax check or successful workflow upload is not a duration result. Publish a result only after inspecting the actual run, raw report, saved states, source and build identities.

The environment is desktop headless Chromium, with a foreground page and localhost static files using the built security headers. It is not a physical low-memory phone, Safari/iPadOS, installed PWA, background-process, abrupt-crash, authenticated-game or HTTPS compatibility result. RAM, renderer RAM, CPU usage, GPU usage and device temperature are unmeasured and remain null. WASM linear-memory size is not process RAM. This continuity gate makes no game-FPS or resource-saving claim.

ไทย: ชุดนี้ตรวจการทำงานต่อเนื่องของเกมตัวอย่างที่ Wut เป็นเจ้าของ 8 อินสแตนซ์จริง มีบันทึกเกมจาก Worker ทุกนาทีและรอครบเวลาจริง ไม่ทดสอบหรือสร้างโหลดกับเว็บเกมภายนอก ไม่ใช้ผล Linux Chromium แทน iPhone/iPad และไม่สร้างตัวเลข RAM/FPS เพื่ออ้างประสิทธิภาพ ผลต้องระบุ commit, build, ระยะเวลาจริง และรายงานดิบก่อนถือว่าผ่าน
