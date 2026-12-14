# Owned loopback byte pacer evidence

This is a separate development branch based on e7a59af. It adds a test-only TCP pacer and six real-socket regressions; no Android, Web receiver, Host protocol, release predicate or CI timeout is changed. The multi-screen receiver benchmark is being implemented separately on this branch and has no measured result at this checkpoint.

The author and independent reviewer each passed all six cases with the exact three source hashes in `independent/review.json`. Tests check received SHA-256 values and half-close draining, the shared bidirectional byte rate, disconnection cleanup, counter conservation, invalid configuration, three-connection fairness and recovery after a native RST. Source bytes stayed unchanged during the final runs. The approved helper SHA-256 is `b32a71f0544e129944b66eb0fe071df2bde8c64191bab65a8c798d46bba61cbf`.

## Preserved failures and corrections

- The initial helper truncated actual endpoint replies. An independent no-proxy experiment on Node24.24.0 showed the default async iterator destroyed the socket at readable EOF before its writable half sent the reply. Explicit `iterator({destroyOnReturn:false})` preserves that half. The endpoint digest and EOF assertions were retained.
- Independent real-TCP probes then exposed starvation of the middle of three ready connections and a one-second timer surviving a native RST into a new epoch. The helper now rotates stable job identities and cancels the selected job's timer on abandonment or an idle epoch reset. The same250ms fairness and350ms fresh-epoch assertions pass after the change; no test deadline was enlarged.
- The first reset probe used normal FIN and failed its own abort precondition. That result remains in `fairness-before/`. The corrected original negative uses explicit native RST and fails the intended new-epoch assertion. Both originals remain available.

## Measurement contract

The rate is one aggregate, bidirectional TCP payload budget shared by all fixture connections. Both listeners and the fixed upstream use127.0.0.1. A rate of0 means unpaced warmup; positive fixture rates start at one byte per second. This minimum only protects test-timer arithmetic and is not a product bandwidth limit.

Counters distinguish bytes read, submitted to a socket, completed by a successful local write callback, delivery-uncertain errored writes, pending writes, queued unsent bytes and discarded unsent bytes. Per direction, `read = submitted + queued + discarded` and `submitted = callbackCompleted + erroredWriteBytes + pendingWriteBytes`. Snapshots are copied so later cleanup cannot rewrite a measured window. A successful callback is not an endpoint or application ACK. The bounded `errors` list is diagnostic only; it is not an exhaustive socket error inventory.

The counters exclude IP/TCP headers, ACK packets, retransmissions and native/kernel queued buffers. These tests establish neither packet-loss behavior nor physical mobile, TLS, game FPS, production Host capture cost or release readiness. Original logs and JSON are copied without edits; `files.json` records their sizes and hashes. Absolute scratch paths inside original receipts describe the original run environment.
