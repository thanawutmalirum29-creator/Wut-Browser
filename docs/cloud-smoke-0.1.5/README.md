# Cloud Play local development measurements · 2026-12-13 UTC

These short runs used the bundled Playwright Chromium 151.0.7922.34, Orbit Catch, one receiver page, and 1–4 independent HTTPS loopback hosts on one Linux machine. The machine had a four-core quota and 16 GiB of memory shared with builds and tests. This is a functional check under variable load. It does not establish hardware capacity, WAN latency, power savings, Android or Safari gameplay, or endurance.

The raw reports record the checkout HEAD at run time (ac7b264), with **uncommitted** product changes. The input hashes in all five match the source recorded in commit `bed71935f5576bba68e9eacc58653d259c1e713f`. They cannot qualify a release. Reproduce with `node cloud/test/multiscreen.mjs --streams N` using the test environment described in [the host guide](../../cloud/README.md).

| Games | Hosts | Wall time in sample (ms) | Decoded frame deltas by game | Measured FPS range | Raw |
| ---: | ---: | ---: | --- | ---: | --- |
| 1 | 1 | 5349 | 33 | 6.19–6.19 | [JSON](streams-1-0.json) |
| 2 | 2 | 5326 | 68, 39 | 7.34–12.80 | [JSON](streams-2-0.json) |
| 4 | 2 | 5354 | 45, 46, 61, 45 | 8.36–11.33 | [JSON](streams-4-0.json) |
| 6 | 3 | 5501 | 48, 59, 55, 42, 44, 12 | 2.17–10.68 | [JSON](streams-6-0.json) |
| 8 | 4 | 5376 | 47, 44, 45, 48, 47, 49, 45, 55 | 8.14–10.18 | [JSON](streams-8-0.json) |

FPS uses each inbound RTP report’s own timestamp delta. The harness checks input acknowledgements, orientation and live peer identity across layout changes. After sampling it closes a data channel and fails the first resume request. The same session must decode again without another game launch. It stops one game and checks the frame deltas of all survivors. All endpoint addresses and session IDs in these files are disposable loopback test values.
