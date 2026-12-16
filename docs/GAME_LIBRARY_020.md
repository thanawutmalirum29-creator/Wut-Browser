# Game Library and private hosts · 0.2.0

## Ownership and recovery

Use an official HTTP(S) launch URL that contains no login links or access tokens. Library entries are metadata. On Android the game ID is attached to the favorite, and each new instance gets its own instance ID and WebView profile. A saved profile can reopen the same account. Removing a favorite does not silently erase retained profile storage. Reuse the original app ID and signing key when upgrading. Older profiles and bookmarks without game fields remain readable.

In Web Edition and Desktop the card ID identifies an instance. The original card ID is the default game ID for the family. Clone allocates a new ID without exporting browser data. Desktop retains its Chromium partition when a saved instance is closed and reopened in the same launcher. Metadata export does not back up Chromium or Android site storage. External embeds can block frames or persistence. Cross-device account migration is outside this feature. Cloud profile lifetime follows the remote session.

The grid, library, native profiles, session registry and runtime have no product count quota. A current Host reports `unbounded: true` and `capacity: null`. Older hosts can still declare a finite capacity. Request size, concurrent unauthenticated handshakes, expiry, origin checks, replay checks and isolation still apply. OS limits, site limits, loss of a host and an explicit user stop can interrupt a session. Smart resource controls and manual quality choices are independent of granting access. Warnings use available measurements. Some platforms cannot measure GPU utilization or thermal state. CPU consumed by the GPU process is not GPU utilization.

## Android and Desktop direct connections

1. In 0.4.2, enable Cloud Host on Android 8+. Full or isolated single-tab hosting supports games. The text-only fallback can read public HTTPS pages without WebView. On Windows or Linux use the Desktop Host control with a sandboxed Chromium installation. Keep the foreground notification enabled. Android can still restrict background processing and screen-off networking.
2. The Host prepares a listener and a five-minute single-use WUT2 code. Share the QR or code privately with the intended device. A new code invalidates the old invitation. Each redeemed invitation creates a separate device grant. Stop the Host to invalidate the entire set. Android also supports pausing or revoking an individual device.
3. In the receiving app choose the connection code or QR option, check the name and select the Host for the new tab. Retest after changing networks. Generate a new invitation if addresses have changed. Both devices need a reasonably accurate clock.
4. The app tries concrete IPv4 and IPv6 candidates on TCP 49637. The receiver authenticates the response before showing a usable Host. Local addresses require an existing route. A global address can work across networks when inbound traffic is permitted. Listening alone cannot verify inbound routing. A firewall, carrier-grade NAT or two private networks can prevent the connection.

WUT2 uses a 256-bit invitation secret, distinct per-device secrets, AES-256-GCM with separate directional keys, a reply bound to the original packet, replay rejection and grant-scoped tab identities. The invitation exposes network addresses to its recipient. Do not post it in logs, screenshots or issues. Device grants never belong in exported library data. Web-only clients use the HTTPS/WSS WUT1 path in [the container guide](cloud-host-container.md).

## Network choice and optional fallback

Routed peer-to-peer TCP has no third-party dependency. For NAT traversal, ICE needs an exchange of candidates, STUN discovers an external mapping but cannot guarantee inbound access, and TURN relays media if peer-to-peer connectivity fails. The existing gateway supports WebRTC on compatible hosts. WUT2 currently uses authenticated request and response frames. It does not assume the existence of a public signaling, STUN or TURN service. A private-only phone behind a restrictive carrier generally needs a reachable intermediary. No hosted service is provisioned by the package.

To provide automatic fallback without asking each user to configure a gateway, an operator can use a single authorized machine with an existing DNS name, TLS and bandwidth. Review access, network costs, retention and request rate protection before exposing it. The relay accepts self-certifying route registrations. Restrict the service at the ingress to the intended deployment. Route IDs do not grant access to tabs.

1. Install Node 24 and Caddy on that machine. From this repository run `npm --prefix cloud/public ci --omit=dev --ignore-scripts` and `node cloud/public/relay.mjs` as a non-root service. It listens only on 127.0.0.1 port 49638.
2. Configure Caddy with `relay.example.org { reverse_proxy 127.0.0.1:49638 }` using a real authorized domain and multiline Caddyfile syntax. Preserve WebSocket upgrades and authorization headers. Disable logging of headers, codes, route paths and bodies.
3. Set the optional `relay` origin in `app/src/main/assets/cloud/network.json` to the approved HTTPS origin without a path. Rebuild both clients through the release gate. The packaged configuration is the authority. Invitations cannot supply a relay URL. No endpoint is set by default.
4. Verify across two networks with explicit consent. Check a direct session first, then a blocked inbound path, an expired code, revocation and an unavailable relay. Confirm there is no online status on failure. The relay only routes opaque encrypted packets to a registered live WebSocket. It can see endpoint IPs, timing and byte counts. Validate latency and egress cost on the chosen network.

## Qualification

Run the [channel-specific release process](RELEASE_PIPELINE.md). Keep historical evidence immutable. Controlled fixtures exercise 1, 2, 4 and 8 streams and persistent profile isolation. Protocol tests use synthetic sessions. Neither measures the maximum number of playable games on a consumer device. Carrier-network reachability and prolonged screen-off behavior require field verification.
