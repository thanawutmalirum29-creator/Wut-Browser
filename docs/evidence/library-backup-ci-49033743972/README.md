# Isolated Runtime Library Backup CI — original evidence

[Download the complete immutable evidence archive](wut-library-backup-ci-0a2f41f-evidence.zip) (SHA-256 `0d2e40f8273069f8ea84ed558ea090bc8bf608ea6f11b287beea1ede4dfadfaa`). Extract it to recover the full paths listed below.

This bundle records the completed first CI run [49033743972](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49033743972) on `feature/web-library-backup-prototype`, source `0a2f41feec2b2c0e19888fad28f146ae516df385`, full tree `1e37fdfb51ab00c9a0424703f2908fe129f6f292`.

All four jobs passed. The four actual downloaded GitHub artifact archives match their API SHA-256 digests and sizes, pass ZIP CRC checks, and contain 66 byte-preserved entries. Ten current raw reports passed:

| Suite | Actual lanes | Assertions per lane | Behavior per lane | Source hash checks per lane |
| --- | --- | --- | --- | --- |
| Backup format / untrusted input host | Node 24.24.0 | 67 | 63 | 4 |
| Native backup and restore | Chromium, Firefox, WebKit | 110 | 86 | 24 |
| Existing retained Library regression | Chromium, Firefox, WebKit | 226 | 209 | 17 |
| Thai / English responsive layouts | Chromium, Firefox, WebKit | 315 | 290 | 25 |

Total: **2,020 assertions = 1,818 behavior assertions + 202 source hash assertions**. Separate provenance files contain 123 tracked source hashes in each of four lanes (492 comparisons). These provenance comparisons are not added to the test assertion count. Fresh remote metadata verified the 126 source/dependency/workflow blobs against the reviewed local commit and published tree.

## What the original reports demonstrate

Each browser backup lane performed three actual browser process launches. It downloaded a real bounded JSON export, restored exact Wut-owned definitions and notes into a fresh profile, verified identical imports, rejected corrupt/conflicting inputs without partial writes, observed an actual exclusive profile lock in another page, and explicitly aborted a native IndexedDB transaction after a trusted successful add. Both stores rolled back; an explicit retry succeeded. Two native database connections racing for the final capacity slot produced one trusted completion and one trusted abort. All 128 records and notes survived the later process reopen. The backup operation created no Worker and did not restore executable packages.

The existing Library regression independently exercised real owned WASM Workers, 2/4/8 definitions, profile locks, scoped deletion, revision conflicts and browser process recovery. Each engine recorded 19 native Workers, 17 completed results and 18 explicit terminations; one remaining Worker ended with its browser process. Seven exact saved definitions reopened inactive before an explicit new run.

The viewport lane tested eight Thai/English and size combinations per engine, 24 total, retaining each actual Document, chosen File and blob download URL. It checked controls at least 44 × 44 CSS pixels wide/high, horizontal bounds and long content wrapping. The two included Chromium viewport PNGs were visually reviewed; they show readable scope notices, real selected filenames, checksums and two owned records. A screenshot does not establish physical device or touch support.

## Files and reproducibility

- `archives/` contains all four original GitHub artifact ZIPs, unchanged.
- `raw/` contains every original entry, unchanged. `independent-ci-verification.json` binds them to API metadata and records native witnesses.
- `source-binding.json` and `source-publication-verification.json` record the exact branch, parent chain and reviewed source identity. `source/` contains the union of 26 inputs hashed by the current raw reports plus workflow and dependency manifests.
- `history/` contains the original earlier failed local 254-assertion report, its source freeze and narrow pageshow repair, and prior review receipts. These are historical inputs, not current CI passes. The complete older source and evidence remain on the published branch.
- `initial-*-api.json` are preserved earlier observations while only two jobs had finished. `run-api.json`, `jobs-api.json` and `artifacts-api.json` are the completed four-job snapshots.
- `MANIFEST.json` is the explicit allowlist of payload files and their byte counts/hashes; the archive additionally includes that manifest itself. It excludes browser profiles, credentials, dependency directories and temporary download URLs.

The independent verifier reads existing bytes and Git objects; it does not execute browser tests or product code. With a checkout containing the published source:

```sh
python verify_evidence.py --repo /path/to/Wut-Browser --source-ref 0a2f41feec2b2c0e19888fad28f146ae516df385
```

This overwrites only the derived independent receipt with a new verification time. Run it in an extracted copy if preserving this frozen bundle. Node is used only to independently calculate the canonical JSON.stringify checksum of existing test files.

## Limits

This is an isolated prototype. It has not been merged into main or the deployed PWA. Linux Chromium/Firefox/WebKit and viewport automation do not qualify physical Safari, iOS, iPadOS, touch hardware, OS reboot, eviction, arbitrary crash or online game behavior. All navigation-back cases observed a fresh document; positive BFCache operation was not observed.

Backups contain bounded plaintext Wut-owned Library definitions and notes. SHA-256 detects corruption but is neither encryption nor authentication. No external game cookies, login credentials, APKs, third-party game data, executable packages or live game heap are backed up. No unrelated duration gate or Web release result follows from this CI.

## Root review and storage of this checkpoint

[Independent root review](root-review/ROOT_REVIEW.json) binds all four successful CI jobs, four original ZIPs with 66 entries, 10 raw reports and 122 compact payload files. The archive above is the immutable original compact evidence bundle; extract it to recover its original paths and rerun its source/native-witness verifiers. The files beside it are selected unchanged receipts, not an alternate full manifest.

The result is an isolated prototype, not integration qualification or a change to Production. Main/Library integration, exact compiled closure and migration remain separate gates. No physical Safari/iOS, external cookie/account backup, OS reboot or positive BFCache result is claimed.
