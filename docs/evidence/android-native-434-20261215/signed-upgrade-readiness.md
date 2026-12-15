# Production signed upgrade and remaining device acceptance

Read-only review of candidate `434f871de9c3c6f54036ac0fe4221cbccac7a4a2`.
The public Stable release remains Android **v0.2.0 / code11**. Its published APK
asset `878142061`, `wut-browser-0.2.0.apk`, has SHA-256
`d87b736c618b6b1652d6395db251668ebe73468d29fdc29a8b4c0a6ac3094517`,
matching the baseline pinned by `scripts/android_versions.py`. Candidate Android
v0.2.1 is code12; code13 is a disposable debug upgrade fixture and must not be
mistaken for the production candidate. No release or signing action was performed
for this review.

## What the existing production gate requires

The existing `.github/workflows/release.yml` chain is
`validate/build/package → sign → upgrade → assemble → verify → publish`.
Signing and publication use the protected `release` environment. The release
build rejects packaged network test fixtures, and the signing stage checks APK
certificate continuity and the shipped Desktop updater before production inputs
reach the install-over gate. This review did not inspect or export signing keys,
and does not assert that protected environment credentials are available.

The `upgrade` job uses a fresh API35 Google APIs x86_64 Pixel2 emulator, 4096MB
RAM and 512MB heap, with the pinned emulator action. The existing
`scripts/signed-upgrade-smoke.py` refuses an already-installed package, installs
the actual published baseline, uses the bundled native fixture and typed marker,
then checks four stored values after the write and after a force-stop/restart.
It installs the actual production-signed candidate with `adb install -r` and
checks the same four values again. Original XML and PNG captures are required.
It does not clear app data, uninstall an existing app, add TLS trust exceptions,
or replace native input with injected page JavaScript. Successful upgrade
evidence is packaged with the release and checked before publication and again
against the public downloads.

## Current blockers and evidence boundaries

The current API35 native suite has an unresolved localization failure, preserved
under `api35/`; release qualification therefore remains blocked. The newly fixed
Gaming controls and rejected-save retirement method have real API35/API37
successes, but those individual results do not satisfy the complete candidate
gate. The three debug upgrade shadow jobs completed successfully in run
49418134247. Their original artifacts and all nine phase raw reports have now
passed the unchanged APK/provenance and native upgrade validators, recorded in
`all-shadows-review.json`. Those debug/source-migration tests do not replace the actual
production-certificate code11→code12 install-over test described above.

The user's latest instruction defers 30/60-minute endurance until final source
qualification. They remain final Preview release requirements, with the existing
120-minute requirement additionally applying to Stable. Do not start those long
runs on intermediate repairs or substitute repeated short smoke results.

The current roadmap also retains physical Android/tablet, Safari/iPad/PWA,
actual carrier/route transitions, OS restart/eviction, thermal/battery, authorized
external Host, and real account/gameplay acceptance gaps. Emulator snapshots,
owned HTTPS fixtures, loopback routes and browser launch stubs only support their
stated scopes. They do not establish successful third-party authentication,
game matches, physical iOS behavior, or survival of OS eviction. Keep those
claims explicitly untested until their original device and evidence criteria
are met. This report adds no feature promises or new release criteria.

Source references: `docs/RELEASE_PIPELINE.md`, `ROADMAP.md`,
`.github/workflows/release.yml`, `scripts/signed-upgrade-smoke.py`,
`scripts/android_versions.py`, and the original native artifacts in this folder.
