# Snapshot transport fixture review and original controls

These are exact original local control records and source copies. `manifest.json`
binds every copied file; the source program is in `web/tests/transport-benchmark.mjs`.
The independent review approves the final driver SHA ba19e2bb61c9de692c3059c1ad066344e389f5863b1c7de372f8bb843d57c0dc,
document SHA e3b3a18fc938b73e6af791fb3f3d6dfd3d9a2e2de4ab25170b111e6fc0a4e530,
and previously reviewed TCP pacer SHA b32a71f0544e129944b66eb0fe071df2bde8c64191bab65a8c798d46bba61cbf.

- The final positive control uses actual sandboxed Chromium151, owned HTTP TCP,
  two original receiver iframes, the real shared scheduler and a bidirectional
  aggregate128kbps budget for20,001.33ms. Each pane paints four decoded board
  states, receives two valid control ACK bodies and applies one trusted keydown.
  Root and the independent Host reviewer recomputed the original measurements.
- The independently executed final4kbps one-pane five-second control records zero
  paints/ACKs in its fixed window,2,255queued bytes, one later ACK during the
  separate drain and1,892discarded bytes at abort. Missing network delivery is
  retained as a result, not converted to a performance pass or hidden by teardown.
- Both controls retain all directional accounting fields, pending operations,
  byte submission versus endpoint completion, actual trusted input and pixel
  observations. A missing trusted workload or observer error fails the fixture.
- Prior controls and exact source versions are retained. The first version only
  observed egress; the final version actively aborts non-owned origins without
  fulfilling or redirecting measured requests. The distinction between applied
  origin commands and complete browser ACKs was corrected before final review.

This milestone does not contain the45-case matrix: it had not started at this
checkpoint. It changes no production behavior, versions, CI gates or release
qualification. Plain loopback HTTP does not establish physical WAN/TLS/mobile
performance, game FPS, production Host capture cost or whole-device CPU/RAM.
