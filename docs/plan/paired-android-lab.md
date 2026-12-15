# Paired Android 0.3.9 trial

The lab runs only on `ci/039-paired-emulators`. It uses two disposable Android 37 Google APIs instances on the same runner. Application code matches PR #37 at 085cff1a. The separately signed test package and the instrumented build have distinct roles.

1. Both devices verify, install and start the signed [0.3.9-test.5 package](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49629520945) from CI. The workflow checks its SHA-256 before installation. The download is available until the artifact expires.
2. The normal debug app and instrumentation APK exercise the private Android Host and the packaged CloudTabReceiver. The sender hosts one changing, in-memory HTTPS document using the existing owned test fixture. A single-use invitation travels through private test files. The receiver redeems it through DirectHosts with Android-backed storage.
3. A TCP bridge on runner loopback passes encrypted WUT2 packets between emulators. It can add 170 ms to each response or drop the connection. Samples include the receiver canvas count, latest telemetry and sender display count. They contain no tokens, page data or screenshots.
4. Checks include display off and on, a power saver request, connection loss and restoration, one continuous document, stable tab credentials and profile, and final revocation. Use the reported screen and power flags to interpret each phase.

Results cover a virtual route with controlled latency. Real cellular connectivity, physical lock behavior, hardware encoders, battery drain and heat still need physical measurements. Never run the driver against existing personal devices.

## Short JPEG runs

Both runs opened the same private document once and successfully reconnected to its original tab. Each experiment finished with the sender revoking access. The receiver used JPEG because neither emulator could confirm a hardware encoder.

| Auto mode, frames drawn per second | [test.3](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49619041467) | [test.4](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49622311972) |
| --- | ---: | ---: |
| Local bridge | 1.06 | 0.78 |
| Additional 170 ms per response | 0.86 | 0.87 |
| Sender display off | 0.94 | 1.23 |
| Sender display on again | 1.06 | 1.16 |
| Power saver enabled | 0.90 | 0.97 |

The median gap between requests while the sender display was off fell from 988 to 478 ms. The median round trip in the same phase also changed from 511 to 65 ms. Different runners and short samples limit this comparison. These measurements do not establish a general speed increase.

## Native video fixture

The separate `[vp8-lab]` job exercises the native publisher and WebView inside one disposable emulator. A temporary debug build supplies a software VP8 encoder to the existing device test. The fixture requires both rate choices, counts video presentation callbacks, suspends the sender and resumes JPEG with the same tab and document. No fixture APK is distributed. This check cannot confirm hardware encoding or performance on two phones.


A [diagnostic run](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49626991915) produced a send-only answer with zero routes. After waiting for the first local ICE route within the existing eight-second deadline, [the native test](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49628475330) found four routes at each setting. WebView presented 14 frames in 2.323 s at the 15 FPS setting and 17 frames in 2.292 s at the 30 FPS setting. This device used the software VP8 fixture. The numbers measure local presentation during short windows.
