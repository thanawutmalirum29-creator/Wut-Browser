# Download idle-network test repair — 13 December 2026

## Current scope / สถานะ

Local qualification is **PASS469** on the unchanged Download candidate
`shell15b86338429cde467b7b5721` (61 files) and exact f1 baseline (54 files).
Chromium136, Firefox136 and Linux WebKit135 checks plus62 shared/source checks
are reported. The actual complete raw output is `qualified469-report.json`.
This is an isolated test-only repair: new exact-source remote CI is still pending.
It is not a Production update or a physical Safari/iOS test.

Original CI [49036994367](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49036994367)
remains **FAILED, three of four jobs successful**. Firefox's overall host request
counter changed84→85 during reopen. The extra original record is GET `/sw.js`200,
but it lacks native request headers/initiator metadata. **Its exact initiator was
not proved and the count race was not reproduced locally.** The original failed
report, API artifact metadata, four archive hashes/CRC verification and both
subsequent diagnostic reports are retained byte-for-byte here.

## Why the observation changes

The old assertion equated all origin HTTP traffic with Download Manager work.
The root PWA separately registers its service worker; browsers can also perform
native worker-script update checks. The replacement keeps the entire request
ledger and its unadjusted counts. It requires zero additional actual Fetch calls
from the exact owned Download Document, including cache hits, and no queued or
active manager work. Durable bytes, four native Documents, sibling input drafts,
Worker identities and explicit later execution remain required.

Any additional server request must have the exact root-script URL/method,
`Service-Worker: script`, native `Sec-Fetch-Dest: serviceworker`, same-origin
mode/site, success status, frozen shell identity and exact served bytes/hash.
Unknown, incomplete or other requests fail. A URL match alone is insufficient.
The transparent observer returns the original native Fetch Promise with the
same receiver/arguments. Its installation is checked against the actual native
Frame and three existing real package calls provide positive coverage.

The qualifying local intervals have no additional server requests. Actual native
script records from outside those intervals validate the strict classifier;
eight clearly labelled modified-input rejection controls per engine do not
represent extra browser/game cases. No artificial timing delay or timeout
increase was introduced.

## Preserved progression

| Evidence | Result and qualification |
|---|---|
| original-firefox-failed107-report.json | Original CI107/engine46 FAILED; no initiator attribution |
| passive-incomplete194-report.json | Original unchanged suite194 PASS; frame observer null, attribution INCOMPLETE |
| corrective197-report.json | Original unchanged suite197 PASS; direct native Frame observer works; race not reproduced |
| qualified469-report.json | Revised ownership boundary plus original full browser gates PASS on all3 engines |

Actual cold offline/process restart, manual f1 update, initial HTTP503 and explicit
Retry tests remain in the qualified raw report. All three native contexts were
closed. No page errors or off-origin requests were recorded. Native advisory
warnings remain in the logs (Chromium8, Firefox22, WebKit0); no empty-console
claim is made. Full source inputs and historical observation deltas are in
`source-history.zip`, and current three-file changes in `source-repair.patch`.

## Platform references

- [Service Workers: Soft Update](https://w3c.github.io/ServiceWorker/#soft-update)
- [Service worker script request](https://w3c.github.io/ServiceWorker/#service-worker-script-request)
- [Fetch Metadata: destination](https://w3c.github.io/webappsec-fetch-metadata/#sec-fetch-dest-header)
- [Fetch: forbidden request headers](https://fetch.spec.whatwg.org/#forbidden-request-header)

These explain the contract. They do not retrospectively supply missing fields
for original request85. No product files, CSP, dependencies or security settings
were changed to pass this gate.
