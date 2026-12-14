# Owned loopback transport matrix observations

Measured source `2e888eaf790e4cf5f1718e22f1abe3fd8860897d`; tree `d9d25950564475bcdb63c423f9cbf66e0001294e`.

Raw measurement status: **completed-with-fixture-failures**. Evidence arithmetic/provenance: **verified**.

Each cell is `panes with a decoded paint / panes with a complete control ACK`, out of the column's screen count, during its own 30-second window.

| Shared bidirectional kbps | 1 screens | 2 screens | 4 screens | 6 screens | 8 screens |
| --- | --- | --- | --- | --- | --- |
| 4 | 1 / 1 | 1 / 2 | 0 / 4 | 0 / 5 | 0 / 5 |
| 8 | 1 / 1 | not measured (setup failed) | 2 / 4 | 1 / 6 | 0 / 8 |
| 16 | 1 / 1 | 2 / 2 | 4 / 4 | 6 / 6 | 8 / 8 |
| 32 | 1 / 1 | 2 / 2 | 4 / 4 | not measured (setup failed) | 8 / 8 |
| 64 | 1 / 1 | 2 / 2 | 4 / 4 | 6 / 6 | 8 / 8 |
| 128 | 1 / 1 | 2 / 2 | 4 / 4 | 6 / 6 | 8 / 8 |
| 256 | 1 / 1 | 2 / 2 | 4 / 4 | 6 / 6 | 8 / 8 |
| 512 | 1 / 1 | 2 / 2 | not measured (setup failed) | 6 / 6 | 8 / 8 |
| 1000 | 1 / 1 | 2 / 2 | 4 / 4 | 6 / 6 | 8 / 8 |

These are observations from one trial per setting, with no minimum FPS or ACK requirement.

## Detailed fixed-window results

| kbps | Screens | Paints per pane | ACK bodies per pane | ACK request-to-body median / max ms | Pending HTTP | Queued TCP bytes | HTTP failures | Later ACK bodies |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 4 | 1 | 2 | 2 | 5032.8 / 5035.7 | 1 | 1905 | 0 | 0 |
| 4 | 2 | 1, 0 | 2, 2 | 7393.4 / 7501.1 | 1 | 1883 | 0 | 0 |
| 4 | 4 | 0, 0, 0, 0 | 2, 2, 2, 2 | 11455.0 / 12477.6 | 4 | 1278 | 1 | 0 |
| 4 | 6 | 0, 0, 0, 0, 0, 0 | 1, 1, 1, 1, 1, 0 | 14802.7 / 15134.6 | 6 | 1635 | 2 | 1 |
| 4 | 8 | 0, 0, 0, 0, 0, 0, 0, 0 | 1, 1, 1, 1, 1, 0, 0, 0 | 14841.0 / 15055.2 | 8 | 2315 | 4 | 0 |
| 8 | 1 | 4 | 2 | 2016.4 / 2507.8 | 1 | 45 | 0 | 0 |
| 8 | 2 | not measured | not measured | not measured | — | — | — | — |
| 8 | 4 | 2, 1, 0, 0 | 2, 2, 2, 2 | 5286.7 / 6104.6 | 1 | 197 | 0 | 0 |
| 8 | 6 | 1, 0, 0, 0, 0, 0 | 2, 2, 2, 2, 2, 2 | 7344.7 / 11839.2 | 1 | 1593 | 0 | 0 |
| 8 | 8 | 0, 0, 0, 0, 0, 0, 0, 0 | 2, 2, 2, 2, 2, 2, 2, 2 | 8662.4 / 13295.5 | 8 | 2303 | 0 | 0 |
| 16 | 1 | 6 | 2 | 836.5 / 1035.6 | 0 | 0 | 0 | 0 |
| 16 | 2 | 6, 5 | 2, 2 | 1783.1 / 1907.2 | 0 | 0 | 0 | 0 |
| 16 | 4 | 4, 2, 3, 3 | 2, 2, 2, 2 | 2841.9 / 3167.6 | 1 | 1613 | 0 | 0 |
| 16 | 6 | 3, 1, 2, 2, 2, 1 | 2, 2, 2, 2, 2, 2 | 3869.9 / 4885.3 | 1 | 2397 | 0 | 0 |
| 16 | 8 | 2, 1, 1, 1, 1, 1, 1, 1 | 2, 2, 2, 2, 2, 2, 2, 2 | 4879.8 / 6326.9 | 1 | 554 | 0 | 0 |
| 32 | 1 | 6 | 2 | 321.8 / 326.2 | 0 | 0 | 0 | 0 |
| 32 | 2 | 6, 6 | 2, 2 | 766.2 / 902.7 | 0 | 0 | 0 | 0 |
| 32 | 4 | 6, 6, 5, 5 | 2, 2, 2, 2 | 1331.4 / 1542.3 | 1 | 194 | 0 | 0 |
| 32 | 6 | not measured | not measured | not measured | — | — | — | — |
| 32 | 8 | 4, 4, 2, 3, 3, 3, 3, 3 | 2, 2, 2, 2, 2, 2, 2, 2 | 1839.3 / 2430.0 | 1 | 737 | 0 | 0 |
| 64 | 1 | 6 | 2 | 168.3 / 174.6 | 0 | 0 | 0 | 0 |
| 64 | 2 | 6, 6 | 2, 2 | 169.0 / 321.3 | 0 | 0 | 0 | 0 |
| 64 | 4 | 6, 6, 6, 6 | 2, 2, 2, 2 | 533.2 / 618.2 | 0 | 0 | 0 | 0 |
| 64 | 6 | 6, 6, 6, 6, 6, 5 | 2, 2, 2, 2, 2, 2 | 530.6 / 712.1 | 0 | 0 | 0 | 0 |
| 64 | 8 | 6, 6, 6, 6, 6, 6, 5, 5 | 2, 2, 2, 2, 2, 2, 2, 2 | 537.8 / 736.1 | 1 | 594 | 0 | 0 |
| 128 | 1 | 7 | 2 | 83.5 / 83.7 | 0 | 0 | 0 | 0 |
| 128 | 2 | 6, 6 | 2, 2 | 86.5 / 88.5 | 0 | 0 | 0 | 0 |
| 128 | 4 | 6, 6, 6, 6 | 2, 2, 2, 2 | 83.5 / 140.9 | 0 | 0 | 0 | 0 |
| 128 | 6 | 6, 6, 6, 6, 6, 6 | 2, 2, 2, 2, 2, 2 | 140.2 / 185.0 | 0 | 0 | 0 | 0 |
| 128 | 8 | 6, 6, 6, 6, 6, 6, 6, 6 | 2, 2, 2, 2, 2, 2, 2, 2 | 152.8 / 184.3 | 0 | 0 | 0 | 0 |
| 256 | 1 | 6 | 2 | 44.9 / 46.0 | 0 | 0 | 0 | 0 |
| 256 | 2 | 6, 6 | 2, 2 | 48.1 / 50.8 | 0 | 0 | 0 | 0 |
| 256 | 4 | 6, 6, 6, 6 | 2, 2, 2, 2 | 45.7 / 72.6 | 0 | 0 | 0 | 0 |
| 256 | 6 | 6, 6, 6, 6, 6, 6 | 2, 2, 2, 2, 2, 2 | 59.0 / 112.9 | 0 | 0 | 0 | 0 |
| 256 | 8 | 6, 6, 6, 6, 6, 6, 6, 6 | 2, 2, 2, 2, 2, 2, 2, 2 | 67.6 / 84.0 | 1 | 0 | 0 | 0 |
| 512 | 1 | 6 | 2 | 25.3 / 25.6 | 0 | 0 | 0 | 0 |
| 512 | 2 | 6, 6 | 2, 2 | 38.5 / 57.5 | 0 | 0 | 0 | 0 |
| 512 | 4 | not measured | not measured | not measured | — | — | — | — |
| 512 | 6 | 6, 6, 6, 6, 6, 6 | 2, 2, 2, 2, 2, 2 | 28.8 / 39.5 | 0 | 0 | 0 | 0 |
| 512 | 8 | 6, 6, 6, 6, 6, 6, 6, 6 | 2, 2, 2, 2, 2, 2, 2, 2 | 26.9 / 40.7 | 1 | 402 | 0 | 0 |
| 1000 | 1 | 6 | 2 | 16.8 / 17.6 | 0 | 0 | 0 | 0 |
| 1000 | 2 | 6, 6 | 2, 2 | 17.7 / 23.2 | 0 | 0 | 0 | 0 |
| 1000 | 4 | 6, 6, 6, 6 | 2, 2, 2, 2 | 17.5 / 19.3 | 0 | 0 | 0 | 0 |
| 1000 | 6 | 6, 6, 6, 6, 6, 6 | 2, 2, 2, 2, 2, 2 | 17.6 / 23.3 | 0 | 0 | 0 | 0 |
| 1000 | 8 | 6, 6, 6, 6, 6, 6, 6, 6 | 2, 2, 2, 2, 2, 2, 2, 2 | 18.2 / 26.8 | 0 | 0 | 0 | 0 |

## Measurement scope

- measured means the fixture workload completed, not a usability or throughput pass.
- one 30-second observation per rate/screen setting; no repeated-trial confidence interval.
- shared bidirectional TCP payload budget; local write callbacks are not endpoint acknowledgments.
- JPEG generation is preencoded fixture work, not production Host capture cost.
- the owned board changes on a five-second schedule; decoded-canvas FPS is not a high-motion game or video FPS benchmark.
- adaptive receiver policy may change capture height and JPEG quality between settings; the matrix does not hold image payload size constant.
- the test key changes fixture command effects, not board pixels; ACK and periodic image observations are distinct.
- each window begins after an unpaced bootstrap and a rate change; it is a finite transition observation, not a demonstrated long-running steady state.
- the local host was shared with concurrent Android Gradle/JVM work; contention was not isolated and is not a proven cause of the observed setup failures.
- fixed-window and later drain/abort bytes and acknowledgments stay separate.
- generic browser aborts retain their observed text and are not automatically called timeouts.
- exact server read errors labelled abort/aborted after the drain boundary are retained as explicit teardown events, separate from fixed-window request failures.
- plain HTTP loopback only; no TLS, real WAN/mobile, packet loss, power or maximum-tab claim.
