# Paired Android 0.3.9 trial

The lab runs only on `ci/039-paired-emulators`. It uses two disposable Android 37 Google APIs instances on the same runner. Application code matches PR #37 at d790d38. The separately signed test package and the instrumented build have distinct roles.

1. Both devices verify, install and start the signed [0.3.9-test.4 package](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49621308269) from CI. The workflow checks its SHA-256 before installation. The download is available until the artifact expires.
2. The normal debug app and instrumentation APK exercise the private Android Host and the packaged CloudTabReceiver. The sender hosts one changing, in-memory HTTPS document using the existing owned test fixture. A single-use invitation travels through private test files. The receiver redeems it through DirectHosts with Android-backed storage.
3. A TCP bridge on runner loopback passes encrypted WUT2 packets between emulators. It can add 170 ms to each response or drop the connection. Samples include the receiver canvas count, latest telemetry and sender display count. They contain no tokens, page data or screenshots.
4. Checks include display off and on, a power saver request, connection loss and restoration, one continuous document, stable tab credentials and profile, and final revocation. Use the reported screen and power flags to interpret each phase.

Results cover a virtual route with controlled latency. Real cellular connectivity, physical lock behavior, hardware encoders, battery drain and heat still need physical measurements. Never run the driver against existing personal devices.
