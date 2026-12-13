# Wut Gateway for Termux — experimental bootstrap

This standalone installer pins the reviewed Wut 0.1.7 gateway source (9b25fbac). It does not modify the application, main branch, release signing or cloud provider resources. Use only a dedicated device you own or are authorized to administer. Local mode is the default and binds loopback only.

## First-time public prerequisites

- Install matching-source Termux and Termux:Boot, open both once. Allow necessary background execution on the dedicated device.
- In your own Cloudflare account, provision a named tunnel with a stable HTTPS hostname in a domain you control. Map it to http://127.0.0.1:8788, preserving the original public Host header. Do not expose either local port directly. Bypass caching for /v1/* and /healthz; do not add browser login challenges to the Wut protocol. This installer does not create the hostname or tunnel remotely. A temporary Quick Tunnel is not supported.
- Public mode asks for the hostname once and automatically reuses the owner-only credential file ~/.wut-tunnel-token if saved during earlier manual setup. Otherwise it asks for the token once. Stop the manually running connector with Ctrl+C before installing managed services. The token is stored only in the private Termux home (0600), passed by file, never stored in Git or typed as a command argument. Rotate it in Cloudflare if exposed. The local proxy trusts Cloudflare's client-IP header only through the local connector; other apps on the same device must be trusted.
- First review the install.sh source, then run it with bash install.sh --public (or --local for an offline loopback trial).

The script installs packages, fetches the pinned gateway source, runs the existing gateway tests, validates the proxy configuration, creates runit services, installs a Termux:Boot script and starts the services. It checks the health endpoint before reporting readiness; a failed endpoint check is not reported as online. Runit restarts exited processes; the local watchdog restarts an unhealthy Node gateway, without restarting it merely because the internet is unavailable. Cloudflared reconnects through its named tunnel. Use wut-gateway status, start, stop. Stop persists across restart. No unattended source updates are performed. It cannot recover a powered-off phone, force-stopped app or Android killing the entire supervisor; Termux:Boot and OS permissions must work on the actual device.

## Before using the cloud hosts

Check wut-gateway status and HTTPS /healthz from a separate authorized device; verify /v1/hosts is empty until real hosts register. Configure the same HTTPS origin in Wut's network.json and network policy for every client/Host, including Android and Web, and build a new reviewed release (0.1.7's origins are empty). Configure an independent backup only if actually deployed. Test WSS agent/media registration, input/frame exchange, owner stop, restart and reconnection, resource/rate limits and privacy before enabling outside users. Do not enter sensitive credentials into untrusted hosts. The public hostname is not automatically a trusted or production-ready Wut network.

This is an initial installer implementation, not a verified Android-device deployment. Linux loopback Gateway tests do not prove Termux boot, Cloudflare header handling or actual public connectivity. Keep deployment private/test-only until those checks pass. Existing installations are not overwritten; inspect partial installation directories before retrying. This does not resolve the separate 0.1.7 production upgrade failure.
