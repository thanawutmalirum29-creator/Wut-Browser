# Owned Chromium crash recovery evidence

This compact proof preserves both real attempts, their original stdout/stderr,
the actual 256-byte file supplied through FileChooser, native process identity
receipts, original pre/post-crash data and source reviews. No disposable browser
profile is included. Files under `history/first/` are unchanged failed evidence.

- **First attempt: FAILED 62.** Actual browser SIGKILL and Library recovery were
  observed, but the VFS UI assertion stopped the run before native post-crash
  OPFS readback. Do not infer either file loss or preservation from that attempt.
- **Qualified local attempt: PASS 78.** Sandbox-enabled Chromium 151 on Linux,
  exact f1 Web 0.2.1 distribution. Native IDB, OPFS and installed package bytes
  survived the acknowledged-write crash; cold runtime rows stayed inactive and
  one explicit Run created a fresh actual Worker.
- **Remote CI: pending.** This local result does not replace isolated CI, other
  engine/device testing, long-duration gates, a Production deployment or a
  release decision.

`proof.json` binds the actual sources and scopes. `manifest.json` covers every
payload here, including log files omitted from the harness's narrower original
report manifests. The unchanged 54-file distribution is listed and hashed in
both raw reports; duplicate dist directories are excluded from this compact
repository record. Full original local attempt trees were retained separately.

The new native UI trace observes a selected folder while its fieldset is disabled
and its file list is empty, followed by the exact populated folder when the
fieldset is enabled. The original failed run did not record that native value.
The readiness patch corrects the predicate without changing product code,
expected data, process safeguards, security flags or write timing.

Run `python verify.py` in this directory to check the recorded files and raw
relationships only. It never starts a browser, opens a network connection or
sends a process signal. It is an evidence verifier, not another product test.

Physical Safari/iOS/iPadOS, OS reboot, power failure, uncommitted writes, external
game accounts and live heap/socket continuation are outside this result.
