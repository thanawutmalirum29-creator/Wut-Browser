# Wut scan service

The dedicated Workers service serves the existing Web scanner, stores no frames and has no public host directory. Its only upstream is a live socket from the owner. Use the existing Web app on the separate origin. The legacy production Pages pin is unchanged.

The operator approves this separate deployment. A registration must prove ownership of the route ID. Only the owner socket can set the per-session allowlist of double-hashed WUT2 packet handles. The Worker requests it again after hibernation. Browser requests must be from the scanner origin. Native requests omit Origin. The host still verifies AES-GCM, freshness, ticket use, grants, revocation and replay protection. The relay sees routing metadata, packet sizes and times. An untrusted relay can deny service. Never send QR contents or credentials to support.

## Release

The GitHub workflow on the dedicated ops/wut-scan-qr branch creates only a new wut-scan-qr Worker with a SQLite Durable Object namespace and its own assets. It needs an account-scoped CLOUDFLARE_API_TOKEN for Workers scripts and read access to the account's workers.dev subdomain. Use CLOUDFLARE_ACCOUNT_ID to select the account when needed. The workflow stops if that Worker already exists. It does not deploy Pages, change DNS or use APK signing keys.

Bundle the exact HTTPS origin of the created service as relay in the Android assets cloud/network.json and the desktop distribution before signing the next Stable release. Do not ship a fixture value. A disabled or custom owner preference must take precedence. The old static relay retains its original separate host and origin lists.

## Local check

Use npm ci in web, cloud, cloud/public, desktop and cloud/scan. From web build with WUT_WEB_CHANNEL=stable and WUT_SCAN_ORIGIN=https://wut-scan-qr.fixture.workers.dev using npm run build:source. From repository root run WUT_CHROMIUM=/usr/bin/chromium node --test cloud/scan/local.test.mjs. That test intercepts all browser requests locally and runs the room in Miniflare. It exercises an actual QR through synthetic camera frames, persisted host selection and a local tab fixture, including a JPEG and a keyboard acknowledgement. It contacts no deployed host.
