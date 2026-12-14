# Qualification checkpoint for 8620e2b

This is a partial evidence checkpoint, **not approval to merge or publish**. It records candidate `8620e2b2ab386df03d783b14994a0452175f39b3`, tested merge `cd47e3cb5d0c227f368e7b36bba1d9f356266f31`, tree `8d924b5507a4cb36861de7840aad7fd6e129c813` and base `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e`. The checkpoint branch is separate from the frozen source candidate.

## Completed evidence

- Web [49366700881](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49366700881) and Runtime [49366700783](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49366700783) succeeded. `web-runtime-aggregate.json` records the unchanged verifier's acceptance of all 8 + 4 required groups, both source receipts and 14 original artifact ZIP digests. `web-runtime-scenarios.json` and `web-static-distribution.json` bind actual scenarios and all 74 distribution files.
- Android source, JVM 101/101, build APKs and immutable input verification belong to [49366700829](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49366700829). The APKs use a disposable CI debug signer. They do not establish production-signed installation or completion of device/upgrade qualification.
- Cloud Play 112/112 and all five short smoke workloads passed independent source, inventory and original ZIP validation. The new candidate's 30/60-minute measurements were still running at this checkpoint.
- `historical-34632-cloud-60min.json` is explicitly historical: it records a completed 3,600,288 ms workload on the previous source, not the changed receiver in this candidate.

## Open failures

Windows job [151928236331](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49366700829/job/151928236331) passed 60 unit tests and native app/lazy restore, then failed the network smoke's Forward navigation because the original Host page closed. Original artifact `16797517155` and the job log remain authoritative. The independent review records the original log digest and exact source hashes.

The original finite diagnostic here runs the actual unchanged Host with real Chromium and one owned website fixture. A screenshot started at 445 ms remained pending after Navigate, Back, Forward and Reload finished at 529 ms. Renderer health probes succeeded around 10 seconds, but the frame reached the existing 18-second failure bound. The script is preserved byte-for-byte, including its original absolute workspace imports/output path. Reproduction elsewhere requires rebinding those paths to the exact source and installed browser, without changing its operations or time bounds. It is a Linux local diagnostic, not a Windows rerun. The longer original CDP trace referenced by the independent reviewer also observed page closure before teardown. No screenshot repair is included in this evidence checkpoint.

API35 job [151931728726](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49366700829/job/151931728726) failed during SDK image ZIP preparation, before emulator boot. It ran zero device methods. `api35-original-setup-failure.json` retains the exact scope and original log digest; the platform's refusal to rerun this lane while its workflow is active is preserved separately. No failed assertion, timeout or system-image version was changed.

The branch Preview still served old shell `078b2da0a4186bd3494bc3c0` when checked through ordinary HTTPS. The new distribution shell `73c64f71aba5e421fce75e13` was not yet verified as deployed. Production Web remains pinned to the existing Stable release.

## Integrity and limitations

`files.json` lists the byte counts and SHA256 values of the exact copied receipts and diagnostic. Original large ZIPs, APKs and complete job logs stay in the linked Actions runs and local evidence workspace; no signing keys or session secrets are included. The API35 retry response and this explanatory index are authored checkpoint records, not test output.

Host author is repairing the capture-specific lifetime separately, while Web reviewer checks cancellation, late attachment/results and preservation of input/media CDP. Existing 8/18-second recovery bounds and genuine hung-renderer controls remain required. Fresh source-bound Windows/overall qualification is necessary after the reviewed patch. Emulator/loopback evidence does not establish physical Android/iPad, real WAN, reboot or gameplay acceptance, or eligibility for a Stable release.
