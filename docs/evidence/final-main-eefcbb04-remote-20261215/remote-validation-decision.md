# Unchanged remote evidence validation during executor outage

Frozen source `eefcbb041b2a285bc1145794867d6aa33c948ba8`, tree26aef40623b7afb5bad8d280fa76d1f26ba35428; mainCI49436365369. Reviewed by Root, QA and Host on15December2026. No source/test/workflow mutation.

The offline shared executor prevents additional local artifact replay. It does not change required acceptance: the existing hosted complete-evidence job downloads original ZIPs, checks digests/producer identity, reparses records and runs unchanged validators; the existing release validate job independently repeats the original checks and matches aggregate identities before protected signing. A successful original-job status or decoded log alone is not a raw artifact pass.

Exact frozen-source review:
- scripts/verify-ci.py:29–72 resolves producers, validates Cloud workloads and immutable Android inputs/JUnit/canonical/API35/all8 isolated lanes;209–213 performs negative controls and records artifact identities.
- scripts/merge_evidence.py:138–222 refuses failed/skipped/newer/conflicting producers, keeps true attempts and verifies downloaded ZIP SHA256, origin and safe paths under unchanged300s limit.
- scripts/verify-release-evidence.py:449–525 downloads originals again, repeats validators, compares raw all8 evidence, all7 Preview Cloud workloads and exact aggregate/artifact identities.
- .github/workflows/release.yml:92–109 runs the actual unchanged release evidence validator. sign needs validate/build/package; sign and publish retain environment:release. Production-signed install-over and public post verification remain required.

QA approves one unchanged specific localization-job retry only after attempt1 is terminal and fresh checks show exact source, sole known setup failure and no conflicting newer producer. This authorizes obtaining missing native evidence, not accepting pending canonical/30/60 bytes. The original failure is retained; no whole workflow or endurance rerun and no deadline extension. Any new failure requires investigation.

Acceptance labels must distinguish: (1) original job/log observation, (2) previously independently validated original bytes before outage, (3) actual unchanged remote aggregate validation, (4) independent remote release validation, (5) supplementary local replay unavailable. Final release remains unaccepted until all required gates actually complete.
