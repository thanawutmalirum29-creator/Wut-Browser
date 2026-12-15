# Completed Cloud samples on bc3960a

[Run 49393004573](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49393004573) **failed** at API 35 and canonical API 37. The Cloud jobs in this first attempt succeeded. These are historical results for PR #31 head `bc3960a2084a55c8ece19bce98538d1b87dd790c`. Any change to the player or Host requires its own qualification.

| Streams | Duration | Checkpoints | Advancing stream intervals | Decoded frames | Received video bytes |
| --- | --- | --- | --- | --- | --- |
| 8 | [1,800,254 ms](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49393004573/job/152022439213) | 61 | 480 | 178,167 | 221,297,112 |
| 8 | [3,600,278 ms](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49393004573/job/152022439334) | 121 | 960 | 356,522 | 443,230,257 |

Each timed sample kept eight independent Orbit sessions on four HTTPS loopback servers on one runner. Frame, byte and timestamp counters increased on every measured interval. After measurement, one interrupted resume recovered the same session. Seven sessions continued decoding after the selected session stopped. The counters cover WebRTC video. They do not measure external networking, total traffic, physical-device behavior or Snapshot input expiry.

## Independent review

- Confirmed the actual GitHub merge `5d59d7d09358bd045e29fcc65f8afcc21edab477`, both parents and tree against the source receipt, local Git objects and GitHub API. The receipt selected fresh Cloud tests.
- Checked the complete 25-job inventory and original producer attempts, all eight ZIPs against their GitHub IDs, sizes and SHA-256 digests, and each JSON member against its CRC and recorded SHA-256. The GitHub connector supplied the original bytes after the CLI artifact redirect was unavailable.
- Compared all 11 source receipt inputs and all 37 measured inputs with Git bytes. On the original checkout, ran the unchanged `scripts/cloud_evidence.py` validators `validate_report` and `validate_cloud` on the five smoke samples and both endurance reports. All seven passed.
- [Independent audit](independent-audit.json) records the original ZIPs by artifact ID, their member hashes, source bindings, browser and measured outcomes. To recheck the historical data, use a clean checkout of the recorded head and place the seven `streams-*.json` members from these archives in a fresh directory. Pass that directory, the recorded merge SHA, the checkout path and `preview` to `validate_cloud`. The release workflow must fetch and authenticate the original GitHub artifacts itself.
