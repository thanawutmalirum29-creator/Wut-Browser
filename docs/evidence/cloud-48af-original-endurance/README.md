# Original 48af8cd Cloud endurance evidence

These are original results from [run 49409267785](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49409267785), attempt 1. They describe PR head `48af8cdf02594d14f102d06cc6fbf337635c1f7f`, actual tested merge `9c4943138fe23ad44732e45f5b5da7c77f3c5cf7`, tree `8b097947776609e5db86ff4c050826031d964758`. They do not qualify any subsequently repaired player or receiver bytes.

## Independent 30-minute run

- Job `152080292399`; original artifact `16820490121`, `cloud-streams-8-30-1`.
- ZIP size 18,263 bytes and SHA-256 `48fd01dce39f1e4ec367663c04d2cfc647b4cea70ba670eb4f30fef5f4be4047` match the live GitHub artifact metadata. The ZIP is retained without modification and contains the original `streams-8-30.json`.
- All **37** inputs were independently enumerated from the actual tested Git tree and hashed, including the measurement script, lockfile, owned Orbit runtime, Cloud modules, and shared player assets. The report's complete input map matches exactly.
- The exact tested revision of `scripts/cloud_evidence.py`, SHA-256 `397f0af0cfeb8fd77b2a2517ed10b7f8d156166e58ef27b860404d13d64d11c6`, accepted this original report without edits: **8 streams, 61 checkpoints, 1,800,277 ms**, 164,837 total decoded frames, one signaling interruption followed by recovery, and seven continuing sessions after one explicit stop.
- Browser: Chromium `158.0.8127.88`. Scope: owned Orbit game and independent HTTPS loopback servers on one machine. Input sequence, immutable session/host identities, monotonically increasing samples, duration, byte/frame arithmetic, recovery and stop invariants were all checked by the existing validator.

The 60-minute job was still running at the 15 December 2026 06:03 Asia/Bangkok checkpoint. No elapsed-clock estimate or partial checkpoint is counted as its result. Its completed original was subsequently retained and independently validated below.

The original eight-stream smoke and Android gates failed in this same run. Passing endurance lanes do not override those failures, establish complete candidate qualification, or authorize reuse against changed source. See [the original smoke failure and lease repair boundary](../cloud-input-qualification-20261215/README.md).

## Completed original 60-minute run

- Job `152080292554`; original artifact `16822667169`, `cloud-streams-8-60-1`. The job completed before cancellation was needed; no job was rerun.
- ZIP size 31,856 bytes and GitHub SHA-256 `c366d3e287adcdcd861b41b437c16da786d3f5fbc833e2dd11efbb76881d17f7` match the retained original.
- The same exact tested validator and complete 37-file Git inventory accepted **8 streams, 121 checkpoints, 3,600,259 ms**, with 356,863 decoded frames. Raw report SHA-256 is `51619fded840db333ac64726c780bafa94f09e744c06f1ab56b2cc06796c8584`.
- Strict input ordering, recovery, identity, monotonic sample and stop checks remain unchanged. Scope is still Chromium 158, owned Orbit and HTTPS loopback on one machine.

### Scheduling policy update

The user postponed further 30/60-minute endurance execution until final frozen-source qualification before release. These already-produced originals are retained as historical evidence only. They do not qualify the 434 receiver, its later test correction, or a release, and endurance is no longer an intermediate development milestone.
