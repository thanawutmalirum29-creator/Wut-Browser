# Local runtime library backup — qualification evidence

This is an isolated prototype on a separate branch. It is not part of the released f1 Web distribution. All data in these reports and downloaded JSON fixtures consists of explicitly generated owned test labels, notes and UUIDs; no browser profile, account data, token or credential is included.

## Actual results

| Scope | Actual result | Included source checks |
| --- | --- | --- |
| Backup codec trust boundaries | Host 67 PASS | 4 |
| Backup UI/native IDB/native Locks/process reopen | Chromium 86 + Firefox 86 + WebKit/WPE 86; total 282 PASS | 24 shared |
| Existing Runtime Library regression on the refactored store | 209 per engine; total 644 PASS | 17 shared |
| Original backup browser attempt | FAILED 254; WebKit retained a stale native file selection after actual back navigation | Original failed report retained |

These are assertion counts, not a count of unique games or independent product features. The unchanged host codec/store suite was not repeated after the UI-only pageshow repair. The existing Library regression was run once because the list snapshot code was shared with the new atomic restore path; it covers actual owned programs, CAS, clone/scoped deletion and 2/4/8 saved instances.

The browser backup suite used actual download and FileChooser APIs, actual native IDB and native Web Locks, a separate initially empty destination browser profile, and three real browser process launches per engine. All restored data remained exact at 128 records. No backup/import phase created a Worker or installed a package. Page errors, console errors and off-origin requests were empty in the final backup suite.

## Preserved failure and fix

The first candidate's main module was `b0912b20…`. WebKit emitted a trusted `pageshow` with `persisted=false`, but restored the previous file input selection on the fresh document. The application had no inspected pending file and correctly disabled restore; the stale visible selection still violated the intended UI contract. The failed raw report remains FAILED.

The narrow `dec9481b…` repair clears the native file selection and pending generation on every real pageshow. The fresh-document path keeps its initial refresh/lifecycle/busy behavior. The persisted-document path keeps the prior reopen behavior. The browser test, all assertions, timeouts, security headers and native API delegation remained unchanged. The affected suite was then run once in a fresh evidence directory and passed all three engines.

The original main source is preserved under `historical-first-product-source/`. Because root had applied the reviewed repair before the snapshot reached that file, that one original file was reconstructed by reversing only the exact reviewed pageshow block; its SHA-256 was required to equal the original failing-run hash. The manifest labels this explicitly. All other historical product files are unchanged exact copies. No raw report or old source manifest was rewritten.

## Atomicity and input integrity

The sole injected browser storage failure calls the original native transaction abort only after a trusted successful add request. Actual native abort/complete events and exact contents of both stores prove rollback, and an explicit retry commits the selected set. A separate test makes two real native IDB connections contend for the remaining slot at 127 records, requiring one commit, one capacity abort and exactly 128 final rows. Overlapping restore attempts cannot duplicate identities. A second actual page holds an exclusive profile lock and prevents restore until that lock is released.

The host suite independently recomputes valid SHA-256 values for malformed/unsupported row payloads to prove that a matching checksum cannot bypass schema validation. It also checks the exact one-MiB input boundary, 128/129 records, Unicode byte limits, malformed UTF-8, duplicate identities and unsupported runtime/package metadata. SHA-256 here is a checksum of canonical data, not a whole-file checksum, signature or encryption.

## Limits

Every actual away/back observation in this suite used a fresh document (`pageshow.persisted=false`). A positive BFCache restoration was not observed and is not claimed. Playwright WebKit/WPE is not physical Safari, iPhone, iPad or installed-PWA testing. These tests do not qualify OS reboot, arbitrary storage eviction, game sessions, external cookies, guest heaps, executable package backup, performance or long-duration play. Restore does not import any of those categories.

Read `QUALIFICATION.json` and `manifest.json` for exact source and raw report hashes. Original failed and current passed reports remain distinct. Remote CI and any future product integration are separate gates.
