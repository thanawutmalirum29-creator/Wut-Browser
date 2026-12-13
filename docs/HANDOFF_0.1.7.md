# Wut 0.1.7 · Development handoff

Continue on `feature/unified-browser-0.1.7` from `a8b6068`, which already includes `d391da7` from PR #16. The published baseline is Android 0.1.6 (7) and Web 0.3.1. Targets are Android 0.1.7 (8), Cloud and Desktop 0.1.7 and Web 0.3.2. No public Gateway is running. Keep distribution endpoints empty until the operator has verified both HTTPS origins.

## Checkpoint 1

- Checked PR #16 on GitHub. Pipeline checks succeeded on d391da7. Product evidence and post-merge reuse remain unverified.
- Added a registration-bound WebSocket for snapshots with independent control acknowledgments. The gateway accepts metadata requests without image transfer and restricts input fields and sequence acknowledgments. Updated the reverse proxy routes and Cloudflare deployment notes.
- Local Node 24.22.3 on Linux passed 12 gateway tests and 2 controller recovery tests. Run `npm --prefix cloud/public ci --ignore-scripts && npm --prefix cloud/public test` for the gateway checks.
- Continue with Android host, desktop runtime + recovery, receiver, container, verified parallel CI, release gates and low-speed multi-profile integration. Verify owner stop, stale registrations, unavailable endpoints, TURN and real Wolvesville separately. Device runs, installers, production signing and actual post-merge reuse require independent evidence.
