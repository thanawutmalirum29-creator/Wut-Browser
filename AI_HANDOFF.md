# Wut Browser — current handoff

Updated: 2026-12-15 09:45 Asia/Bangkok. Root owns refs, PR integration and release. Main remains `eefcbb041b2a285bc1145794867d6aa33c948ba8` (tree `26aef40623b7afb5bad8d280fa76d1f26ba35428`).

## Current decision

**Preview 0.2.1 is published and independently verified.** [Release](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.1-preview), [completed release run](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49446128395). Public prerelease has 19 assets; Stable Latest remains v0.2.0, production Web remains 0.3.5. This is not a Stable promotion.

The owner's urgent Desktop/Cloud report takes priority: Windows Host a6eabf/session 6, hardware keyboard default, reliable Escape/F11/exit overlay. These are **unaccepted P0 fixes on separate branches**, not part of the published Preview. Do not merge or call them fixed until actual acceptance is complete. No new release version has been selected.

## Actual release evidence

- Main CI49436365369 attempt2 passed. The only retry was localization input-download setup failure: original zero cases; fresh job152204962748 executed 1/1 successfully. Aggregate152207356709 passed unchanged validators.
- The **single final** actual-main 30/60-minute pair passed with original producer attempt1. No endurance retry occurred. No intermediate30/60 tests; retain final release criteria.
- Signed production APK code11→12 in-place upgrade passed; production signer matched and four persistent stores survived. Candidate APK SHA256 `b6b9639241081544f86f4a17295d01a2bde64a2edc78c3a1e9bdf36a1a59d066`.
- Host and QA independently viewed all12 ordinary Thai/English menu/network PNGs from localization2, canonical and API35 originals. No physical phone claim.
- Source/build/package/sign/upgrade/verify/post receipts agree. All19 public downloads matched; Web0.3.6 ZIP independently downloaded and hash/CRC/member checked. Desktop signing here means update-metadata signing, not Authenticode.
- Details and originals: [closure evidence](docs/evidence/release-v0.2.1-preview-49446128395/release-closure.json), [Web independent review](docs/evidence/release-v0.2.1-preview-49446128395/web/independent-review.json), [QA provenance](docs/evidence/release-v0.2.1-preview-49446128395/qa/release-49446128395/release-provenance-independent-review.json).
- The prior09:18 checkpoint is archived at [handoff](docs/handoffs/2026-12-15-0918-AI_HANDOFF.md) and [status](docs/handoffs/2026-12-15-0918-PROJECT_STATUS.md); earlier evidence/history is retained.

## Active team / ownership

4/4 real agents, no fifth agent. Base is exact eefcbb04; do not edit main.

| Agent | Isolated branch | Active work |
| --- | --- | --- |
| Root | fix/desktop-fullscreen-p0 | Main-process native Escape/F11, separate window/site state, sandboxed always-above-game exit view; preserve bounds/menu/focus/tab state. Initial source exists; TS/Vite/WASM build passed, native acceptance pending. |
| host_android | fix/host-recovery-p0 | Actual restart regression and consent-bound durable WUT2 authority/grants/replay. Source proves current authority is in-memory while tabs persist. Do not assert this is the user's actual cause without diagnostics. |
| web_streaming | fix/desktop-hardware-keyboard-p0 | Desktop hardware default/optional Wut Keyboard, local/Cloud IME and target ownership, typed reconnect reasons, preserve Android/iPad. |
| qa_security | isolated QA worktree | Independent review and actual native20-cycle harness, screenshots/video/logs, additive existing CI coverage. |

Shared fresh workspace has exact locked Web/Desktop dependencies; Electron binary downloaded normally. Official Playwright Chromium provisioning failed; installed Chromium wrapper has no real binary. An authenticated local Xorg test display failed to open listening sockets. These are setup failures, not behavioral passes. Use approved Linux/Windows CI; do not bypass sandbox or TLS. First Root unit attempt lacked Cloud dependencies and is also a setup failure, not a code verdict.

## Required P0 acceptance / next steps

1. Finish and independently review minimal Host/client, keyboard and fullscreen patches. Preserve pairing protocol, consent/revoke/replay boundaries and selected tab/profile identity.
2. Integrate only in a new P0 branch/PR, with short qualification (no intermediate30/60). Run unchanged gates plus actual native tests.
3. Run actual Windows app20 fullscreen cycles with focused native game, Escape/F11 and reachable overlay. Verify toolbar/menu/bounds/split/tab/profile/document identity and all durable stores remain unchanged. Do not use DOM-only exit as acceptance.
4. Verify physical Thai/English keyboard/IME, no duplicate/wrong-target typing, Local and Cloud, Android/iPad unchanged.
5. Complete network outage/recovery, firewall/network changes, expired/revoked/lost/offline distinctions, real authorized Windows↔Android path. Existing gateway failover alone is insufficient. User versions and copied diagnostics are requested asynchronously; continue useful work meanwhile.
6. Keep screenshots/video/logs and source bindings in repository evidence. Do not merge/release until required actual behavior is accepted.

## Progress / preservation

Original rubric unchanged: 11/21 = **52%** after verified Preview. No Hotfix completion credit while urgent P0 acceptance is open. Earlier48% snapshot remains historical.

Continuation ref before this checkpoint: `76483c4bd19a15421f206068f0ddb622b46d2e5b`. PR31 merged; PR29/30 included by ancestry. Product main stayed frozen through publication. Optional transport benchmark proposal is preserved at `work/transport-benchmark-current-20261215` / `845124b6331b49f606ee53c0c506e12499edea95`, untested and paused for P0.

Executor returned with a fresh filesystem. Old unpublished local commits4126/bee50436/508f557d/fea3ae5c/5c8006f2 are absent; do not claim byte-for-byte recovery. Durable source/checkpoints survived on GitHub, and relevant original release/native proof was rehydrated and checked. No current CUA activity or manual takeover is pending.
