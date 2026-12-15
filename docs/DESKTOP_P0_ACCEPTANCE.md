# Desktop P0 acceptance

## Current boundary

The v0.2.1 Preview evidence for source `eefcbb041b2a285bc1145794867d6aa33c948ba8`
contains actual Windows Electron app, network and installer tests. Its existing
`desktop-smoke.cjs` entered floating fullscreen once, exited through the DOM API,
and inserted Thai text through the shell bridge. Its network smoke stopped one
gateway while the backup remained available. Those results do not establish the
owner's new twenty-cycle, physical keyboard/IME or total Internet outage cases.

The new native test is additive. Existing test inventories, release validators,
sandbox settings, deadlines and final-only endurance policy remain intact.

## Automated Windows fullscreen regression

Run after the ordinary pinned Web build and Desktop sync:

```sh
WUT_FULLSCREEN_EVIDENCE="<fresh-output-directory>" node desktop/test/fullscreen-native.cjs
```

The runner must be Windows with an interactive foreground owned Electron window.
An unavailable native session is a setup failure, never a skipped pass. Each run
uses a new output directory and temporary application profile. The original
failure and captures must remain available when the same test is run on repaired
source. All normal tests still run in CI.

The Windows CI step runs `fullscreen-comparison.cjs`. It creates an isolated
worktree of the exact original `eefcbb04` source and copies only the three new
harness files into it. Locked dependencies are shared only after byte equality;
the original Web shell is rebuilt from its own source. The same native harness
runs on that baseline and then on the candidate. Its original logs, captures,
source hashes and exact failure are retained. A negative control is accepted
only for an OS control key actually delivered to the foreground owned native
child while fullscreen remains active, or a missing native exit overlay after
the earlier native cases completed. Startup, build, observation and cleanup
errors, and an unexpectedly passing baseline, fail the comparison. These are
short native checks; they schedule no endurance run.

The test opens two real native Chromium views against an owned loopback fixture.
It seeds and verifies isolated cookie, localStorage, sessionStorage, IndexedDB,
Cache Storage and service-worker state. It records the actual document and saved
tab/profile/session identities, Electron/Chromium versions, source hashes and
native process/window identity.

It completes exactly twenty entries and exits, alternating normal and floating
fullscreen. Exit methods cover Escape, F11 and the visible native exit button.
The key and pointer events use Windows `SendInput`, with a process-ownership and
foreground-window check before every action. It refuses input when an external
modifier is already held. It does not call a fullscreen exit API to satisfy an
assertion or dispatch a DOM click to the exit button.
The owned game records and consumes Escape/F11 if either reaches its document;
the repaired native controller must intercept these keys before game handlers.

For the exit overlay, the test checks that it is a separate sandboxed native
view, has no game/shell bridge, is above the actual game in the native child
order, and overlaps that game's hit-test region. A Windows pointer click at that
position must reach the overlay as a trusted event, close fullscreen and leave
the game's click count unchanged. Sending an input directly to the overlay's
WebContents would bypass this native hit test and is deliberately insufficient.

After every exit the native/HTML/shell fullscreen states must be clear, the
native overlay hidden and normal window bounds, maximized/menu state and toolbar
layout restored. Focus restoration is observed without a test call that changes
focus. The twentieth cycle starts in split view and must restore both panes and
the prior split layout. A second actual Windows
pointer click must still reach the game. Both original documents and all seeded
profile/account state must remain unchanged. Any cleanup failure also fails the
report; it cannot leave a passing JSON behind a failing process.

`windows-native-input.ps1` captures the owned foreground window's actual client
pixels with `CopyFromScreen`, including native child views. Each entered/exited
PNG is hashed, and known fixture color samples prevent a shell-only or blank
capture from being accepted. JSON retains each transition and native key trace.
These screenshots and logs are required automated evidence. They are not a
substitute for continuous video or proof of a physical keyboard.

If FFmpeg is already installed, the disposable GitHub Actions Windows desktop is
recorded directly with Win32 `gdigrab`, bounded to ten minutes and 128 MiB. The
original recording, FFmpeg log/version, decoded video metadata, duration, frame
count and SHA256 are retained. The recorder runs before the first cycle through
the final exit; it does not assemble screenshots into a video. Missing FFmpeg or
a non-CI desktop remains an explicit pending recording requirement. No recorder
is automatically installed and no user's unrelated desktop is captured.

After the twenty fullscreen cycles, the same Windows process tests two owned
Local text fields. Windows `SendInput` sends English and Thai Unicode input,
Ctrl+A selection, Shift+ArrowLeft replacement and Backspace through the actual
foreground native window. The inactive tab, launcher fields, original documents
and profile/account identities must remain unchanged. The actual Cloud network
fixture invokes the same helper against its two original Host pages, through
the receiver's invisible hardware input target and normal ordered controls.
Both paths retain original screenshots, native input outcomes and field-event
records. OS Unicode synthesis does not exercise a physical keyboard layout or
an installed IME; browser composition tests and human-device acceptance remain
separate evidence.

## Remaining owner acceptance

| Case | Required evidence | Current scope |
| --- | --- | --- |
| Twenty native fullscreen cycles | Windows process, native input, forty original composite PNGs, transition trace, unchanged account/profile state | New harness; actual run pending |
| Local keyboard target isolation | Actual native field focus, English and Thai text, selection/replacement, backspace, tab switch; inactive tab and shell unchanged | Windows OS-input harness added; actual run pending |
| Cloud keyboard/composition isolation | Composition start/update/end and committed text delivered once to the active binding; late commit after tab/session/focus change rejected | New receiver work; pending |
| Physical Windows keyboard and installed IME | Actual device/layout/IME identity plus observed human typing, composition/cancel/commit and switch-between-target behavior | No physical access supplied; pending |
| Complete owned-route outage and return | Both routes unavailable while host/tab stay alive; reconnect the same host/tab/session, resume frames/input, retain fixture account data without reopening | Existing failover test does not cover this; pending |
| Real phone and real Internet loss/return | Actual phone/OS/network identity and original observations through disconnect/reconnect | No endpoint supplied; pending |
| Continuous video | Original native screen recording with timing/source identity | Bounded GDI recording when available; missing recorder remains pending |

Automated OS synthesis, Chromium composition injection and physical input must be
reported separately. An owned loopback outage must not be called an Internet or
phone acceptance. A unit result must not stand in for the running native app.

## API references used by the harness

- [Electron BrowserWindow](https://www.electronjs.org/docs/latest/api/browser-window): native fullscreen state/events and native window handle.
- [Electron webContents](https://www.electronjs.org/docs/latest/api/web-contents): native input observation and isolated renderers.
- [Microsoft SendInput](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput): synthesized OS input and return-count checks.
- [Microsoft ClientToScreen](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-clienttoscreen) and [GetClientRect](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getclientrect): coordinate conversion within the owned window.
- [Microsoft CopyFromScreen](https://learn.microsoft.com/en-us/dotnet/api/system.drawing.graphics.copyfromscreen): capture of actual native client pixels.
- [FFmpeg gdigrab](https://ffmpeg.org/ffmpeg-devices.html#gdigrab): direct Windows capture for a disposable CI desktop.
