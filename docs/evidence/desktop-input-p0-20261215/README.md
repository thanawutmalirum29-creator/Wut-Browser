# Desktop input P0: source and scoped regression evidence

Source baseline is frozen released main `eefcbb041b2a285bc1145794867d6aa33c948ba8`.
The new owner requirement makes the packaged Desktop hardware keyboard the default; it supersedes the older automatic common-keyboard policy only for Desktop. Generated Wut Keyboard layouts, timing and standard bytes remain identical. Android/iPad/Web touch behavior is retained in source and requires the existing browser/native gates.

## Reviewable patches

- `cb5e239`: native Local fields keep their native input mode and focus. Only the explicit pane keyboard button opens the existing Wut deck. The packaged Cloud receiver uses a hidden, activation-bound native input for text/composition; normal navigation and semantic A/C/X/V use the existing ordered control path. Blur, visibility, receiver input epochs and replacement remove the old composition target.
- `e90664d`: unsupported Cloud Z/Y/Home/End/Delete and modified navigation cannot act on the hidden proxy or enqueue a fabricated remote edit. AltGr remains a native text path. This does not add a Host capability or claim advanced shortcut support.
- `b9fb120`: EN/TH connection descriptions distinguish authenticated restoration, connection refusal/busy and unconfirmed reachability. Unauthenticated 403/503 or silence does not prove revocation, Host shutdown, memory pressure or game loss. Existing session/token, retries, cleanup and replay predicates remain unchanged.

## Actual local checks

The shipped editor/preload model reproduces the old input-mode defect: original eef has 1 pass / 1 failure; fixed has 2 passes. The actual shipped keyboard event-handler model reproduces unsupported-chord default handling on cb5: 2 passes / 1 failure; guarded source has 3 passes. It also checks single composition commit, stale-proxy rejection, supported navigation and semantic clipboard actions, and AltGr.

The actual shipped reconnect handler model has 4 original wording failures and 4 corrected passes, with retained capability and retry invariants in every case. The combined current model run has 9 passes / 0 failures / 0 skips. Original and corrected TAP files are retained separately as deterministic gzip archives; decompression preserves their exact original bytes and whitespace. Source, raw-output and archive hashes are recorded. Receipt absolute paths identify the author originals; the checkpoint maps their packaged names. Syntax, diff validation and Web TypeScript checks passed.

These are model/unit checks, not native input or physical-device qualification. `cloud/test/desktop-keyboard.test.mjs` adds actual Chromium receiver + ordered native browser controls for text, browser composition, clipboard, target separation, optional deck and touch behavior. The existing Electron smoke now explicitly opens the deck after verifying native default focus/input mode. Native execution is pending the isolated CI run; no local display is available, and the one official Chromium CDN installation was blocked by Site Unavailable. No sandbox or timeout was changed.

## Remaining acceptance

Fresh integrated Windows Electron and browser execution must verify the exact combined fullscreen/input tree. Physical English/Thai Windows IME, keyboard, iPad and external-network acceptance remain separate and unproven here. Cloud advanced editing needs an explicitly advertised capability and native editable-target allowlist on updated Hosts; older Hosts must keep the current fail-closed behavior. No release, main or production pin is changed by this evidence checkpoint.
