# Wut scan service

The primary Wut Web launcher and the dedicated scanner reach the same live owner socket. Neither service stores frames or publishes a host directory. For the bundled relay, the primary launcher posts sealed packets to its own Pages function at `/route/<id>`. That function accepts only the production origin and forwards binary packets to the pinned Worker without forwarding credentials. Custom relays keep their own origin and access rules.

The operator approves this separate deployment. A registration must prove ownership of the route ID. Only the owner socket can set the per-session allowlist of double-hashed WUT2 packet handles. The Worker requests it again after hibernation. The Worker accepts binary POST requests from the scanner origin and the exact https://wut-browser-web.pages.dev origin. The Pages origin can preflight Content-Type and read X-Wut-Length. Host registration still rejects browser origins. Native requests omit Origin. The host still verifies AES-GCM, freshness, ticket use, grants, revocation and replay protection. The relay sees routing metadata, packet sizes and times. An untrusted relay can deny service. Never send QR contents or credentials to support.

## Release

Publish Stable from `main` as described in [the release procedure](../../docs/RELEASE_PIPELINE.md). The release workflow promotes the verified Web archive in `web/production-web.json`. Pages follows that pin. The scanner serves the same static files from Pages on its existing origin, preserving grants and installed PWA data. Routine updates require no Cloudflare credentials or additional Worker deployment.

The [Verify Wut QR service workflow](../../.github/workflows/scan-service.yml) checks both sites against the pinned archive and signed update receipt after a successful release. It also checks pairing access with an OPTIONS request. After adding a new top-level asset or folder, check the scanner allowlist in `worker.mjs` and run the local tests before release. The scanner forwards only static GET and HEAD requests. The relay handles `/host/` and `/route/` itself.

For backend changes only, the repository owner can run the workflow on `main` with `deploy_relay` enabled. This requires an account-scoped `CLOUDFLARE_API_TOKEN` for Workers scripts and read access to the account's workers.dev subdomain. Use `CLOUDFLARE_ACCOUNT_ID` to select the account when needed. The deployment checks the existing Worker against the signed release and account before updating it.

Bundle the exact HTTPS origin of the created service as relay in the Android assets cloud/network.json and the desktop distribution before signing the next Stable release. Do not ship a fixture value. A disabled or custom owner preference must take precedence. The old static relay retains its original separate host and origin lists.

## Local check

Use npm ci in web, cloud, cloud/public, desktop and cloud/scan. From web build with WUT_WEB_CHANNEL=stable using npm run build:source. Keep the bundled relay address for testing the production route. From repository root run WUT_CHROMIUM=/usr/bin/chromium node --test cloud/scan/local.test.mjs. That test intercepts all browser requests locally and runs the Pages handler and room in Miniflare. It exercises QR input from synthetic camera frames and image files, a delayed socket, a lost reply, persisted host selection, a JPEG and a keyboard acknowledgement. It contacts no deployed host.


Run `bash gradlew :app:sharedAppsBrowserTest` after building the primary Pages bundle with its pinned Stable archive. Chromium scans a simulated camera image and WebKit imports a PNG. Both use the local Worker, Android JVM pairing code and simulated app windows. The test checks that sharing still requires a separate device grant while the host has twelve open tabs and can accept more. See [the handoff](../../docs/HANDOFF_047.md).
