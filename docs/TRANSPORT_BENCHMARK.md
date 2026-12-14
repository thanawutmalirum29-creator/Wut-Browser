# Owned loopback Snapshot transport benchmark

This opt-in benchmark measures the shipped Wut receiver over actual byte-paced
loopback TCP. It is a measurement fixture, with no production behavior changes
and no new CI performance thresholds. The current Preview candidate remains
separate from this follow-up branch.

Run from `web/` with the repository's pinned dependencies and an installed
Chromium. The sandbox stays enabled. `WUT_CHROMIUM` may select an existing
supported executable; it does not change browser flags or system protections.

```sh
WUT_CHROMIUM=/path/to/chromium node tests/transport-benchmark.mjs \
  --rates 128 --screens 2 --seconds 20 --output /absolute/new/evidence-directory
```

The default matrix is 4, 8, 16, 32, 64, 128, 256, 512 and 1000 decimal kbps,
with 1, 2, 4, 6 and 8 visible receivers, for 30 seconds per case. These are test
matrix sizes. They place no limit on application tabs. Use a new output directory
for each run. The program refuses an existing directory, even one missing its
aggregate report, to keep earlier observations intact. Each case is
persisted separately, including setup or measurement failures, and `report.json`
records the matrix progress, original Git HEAD/tree and source hashes. New or
modified harness files are explicitly identified as working-tree input; a Git
commit alone is not presented as their source identity.

### Comparing Snapshot profiles

Use `--rates` to request shared TCP payload rates between 4 and 10000 kbps.
Leave the other options below unset to repeat the original adaptive workload.

| Option | Effect |
| --- | --- |
| `--height` | Uses the receiver's Custom mode with JPEG quality 67 and a per-pane image height of 144, 240, 360, 480 or 720 pixels. The website layout stays at the original 720 setting. The harness checks both the Host requests and the actual painted heights. |
| `--interval` | Chooses the receiver's interval delivery setting, from 0.1 to 60 seconds. The existing interaction priority and budget still apply. |
| `--scene-ms` | Changes how often the synthetic board advances, from 100 to 5000 milliseconds, default 5000. This does not change the receiver's polling schedule. |

For example, compare a fast-changing scene at a target of 10 FPS with a
one-image-per-two-seconds workload. Run each invocation in a new directory.

```sh
export WUT_CHROMIUM=/path/to/chromium
node tests/transport-benchmark.mjs --rates 10000 --screens 1,4 \
  --height 360 --interval 0.1 --scene-ms 100 --output test-results/fast-360
node tests/transport-benchmark.mjs --rates 64 --screens 1,4 \
  --height 144 --interval 2 --scene-ms 1000 --output test-results/slow-144
```

The four scenes cycle. Two requests can sample the same scene after several
changes, and a matching hash can suppress an image. Read decoded FPS and ACKs
from the raw windows. A target or a source scene change alone proves neither
an additional decoded frame nor an input acknowledgment.

Before checking the initial decoded images, each case atomically saves a
`<rate>kbps-<screens>screens.warmup.json` record. It contains the exact observed
rows, canvas dimensions and `data-frame` counters, observer faults, each original
assertion conjunct, source identity and the still-unpaced transport snapshot.
The same record is retained in the per-case result as `warmupBaseline`. This
diagnostic write occurs before the original assertion and outside the measured
window; it changes no predicate or deadline. A failure here remains an unpaced
setup failure and provides no delivery measurement at the requested rate.

Warmup checks that each iframe has parsed its requested receiver document before
reading receiver globals. The baseline also records the observed and current
document URL scheme/path, readiness and canvas presence. A stale `about:blank`
observer therefore remains an explicit setup failure; it is never rebound to a
later document or replaced with a synthetic paint. The original observer,
decoded-pixel assertion and 15-second warmup timeout remain unchanged.

## What the fixture exercises

The parent page creates same-origin receiver iframes using the original
`app/src/main/assets/cloud` HTML, scripts and styles. Those receivers share the
real `WutStreamGroup` scheduler. A test-only `network.json` selects the owned
same-origin HTTP gateway. The fixture advertises Snapshot V2 up to 720p, with
Auto Fit and WebRTC disabled. No connection code, account, public relay or
external game is used.

A browser route guard continues owned-origin requests without changing their
URL, body or response and aborts other destinations. It never supplies a mocked
response. The guard's automation overhead is part of the observation; any
unexpected external attempt is recorded and fails the fixture even if blocked.

Before measurement, native Chromium encodes deterministic 16:9 JPEG boards at
the capture heights and quality levels the adaptive policy can request. The
owned gateway returns those preencoded images and enforces actual per-session
control sequence deduplication. This exercises receiver capture selection,
transport, decoding, painting and input acknowledgement. It does not measure
production Host capture cost, Host viewport management or Host CPU usage.

The browser initially loads all assets, opens its synthetic sessions and paints
an image without pacing. The fixture calls the existing `visible(false)` API,
configures the shared image budget to the requested rate, and drains bootstrap
traffic. It then starts the TCP pacing epoch and calls `visible(true)` for every
pane. By default the receiver uses Smart Auto and adaptive delivery. All
subsequent forwarded TCP payload shares one budget, in both directions across
all connections. This is named **aggregateTcpKbps**, not an independent uplink
and downlink rate. A trusted `ArrowRight` press is sent once to each pane during
the measurement window.

## Reading the measurements

| Field | Meaning |
| --- | --- |
| `window.transport.read` | Bytes the proxy has read from its two socket sides. |
| `submitted` | TCP payload handed to socket writes, including HTTP framing. |
| `callbackCompleted` | Bytes in writes whose local callback completed successfully. This alone does not prove browser receipt. |
| `erroredWriteBytes` | Submitted chunks with failed callbacks; partial delivery is unknown. |
| `pendingWriteBytes` | Submitted bytes whose write callbacks had not settled at the snapshot. |
| `queuedByDirection` / `discardedQueuedBytes` | Read bytes still awaiting their pacing turn, or discarded before submission. Native socket and kernel buffers are outside this queue counter. |
| `window.json` | Separately counted JSON request bodies at browser dispatch and origin receipt, plus response bodies at origin creation and actual browser completion. |
| `window.perPane.paints` | Actual receiver canvas updates, their dimensions and sampled JPEG pixels. One green cell identifies a decoded board state. |
| `decodedCanvasFps` | Painted canvas updates during the observed window divided by its actual duration. Server-generated images are not substituted for decoded frames. |
| `acknowledgements` | Actual control request-to-complete-JSON-ACK latency, plus trusted-gesture-to-ACK latency. |
| `displayedInputAck` | The receiver's own displayed Input ACK values, retained as corroborating observations. |
| `pendingAtBoundary` | HTTP operations that had neither a complete observed body nor an observed failure at the fixed boundary. |
| `sessionEffects` | Distinct command sequences applied at the owned fixture and exact test-key effects. Complete valid browser ACK bodies are counted separately; origin acceptance does not prove ACK delivery. |

Every snapshot checks `read = submitted + queued + discarded` and
`submitted = callbackCompleted + erroredWriteBytes + pendingWriteBytes` for
each direction. Endpoint body completion and canvas pixels are independent
observations of successful delivery. Socket callback completion is not an
application acknowledgement.

The pacer's `errors` list is a bounded pump diagnostic, not an exhaustive count
of socket failures. Endpoint body completion, actual paintings and valid ACKs,
plus discarded, uncertain and pending byte counters remain the delivery evidence.

The fixed-window TCP counters and network rows are copied before later DOM reads
or teardown. Browser pixel/input timestamps use a measured browser-to-driver
clock offset, with its round-trip uncertainty recorded. A separate bounded drain
and final context abort record later traffic; they do not replace pending work at
the original window boundary. New requests or aborted operations remain visible
in the raw per-case traces. The source hashes must remain identical before and
after every case and at the end of the run.

## Limits and failures

At very low rates, metadata and control traffic compete with image bodies, and
an operation may still be pending or fail under the receiver's existing 20-second
deadline. The benchmark does not extend that deadline, retry the case until it
looks successful, or require every board state to paint. A network abort is
recorded with its actual error and elapsed timeline; it is not automatically
called a timeout when the browser exposes only a generic abort. `measured` means
that a case produced its measurement record, not that it met a minimum FPS,
latency or usability target.

Every pane has one recorded planned gesture. A native automation dispatch error,
a planned gesture that never starts, or a missing trusted keydown/keyup pair
inside the window makes the case `measurement-failed`, with its window and
teardown evidence retained. This is an incomplete fixture workload, distinct
from a successfully dispatched trusted gesture whose network ACK is still
pending or failed. Pixel-observer failures also fail the measurement fixture.

The current transport is plain HTTP on owned `127.0.0.1` sockets. Counts include
HTTP payload/framing but exclude IP/TCP headers, TCP ACK packets and
retransmissions. There is no TLS, packet-loss, physical mobile, WAN, power or
production-host-capacity claim. Bootstrap is explicitly excluded. Optional
process statistics refer only to the Node fixture and Playwright driver, not a
renderer, the whole browser, the operating system or a real Host. The program
does not alter production versions, distribution pins, workflow gates or user
data.
