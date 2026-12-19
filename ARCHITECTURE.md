# Wut Browser integration

## Profile boundaries in 0.6.2

New local tabs request an engine store before navigation. A new profile cannot silently turn into Default. An existing default-only pre-profile snapshot may migrate only when its ownership is unambiguous. Missing, conflicting and retired identities block unsafe operations. WebView back/forward bundles carry both identifiers inside authenticated storage. Legacy bundles require their original tab mapping. Gecko history and context IDs remain in their own checkpoint. Switching engines leaves the other store in place.

| Surface | Site data owner | Lifetime and limits |
| --- | --- | --- |
| Android System WebView | AndroidX profile, assigned before settings and checked with getProfile | Independent by default where MULTI_PROFILE is supported. A deliberate shared tab and its sign-in popup use the same profile. Close and keep retains the profile and location. Deleting the final profile discards its data. |
| GeckoView | GeckoSession with checked contextId | Independent by default. A deliberate same-profile tab has its own history. Parking stops the renderer while retaining the profile. |
| Cloud Chromium | Both capture paths use createSessionContext, with a new context per session and an initial deny route | Temporary. No downloads, service workers or arbitrary popups. Reopening a finished cloud session may require signing in. |
| Desktop Local and Native Host | Electron persistent partition per tab, or a Chromium process and data directory for each host session | Launcher bindings and host owners are validated before use. The host retains sessions for a bounded reconnect period. Closing or expiry can remove data. |
| Android Native Cloud Host | Full and Guest attach separate WebView profiles. Compat shares a guest store. Text has no site engine. | Guest is temporary. The host dashboard reports actual profile bindings. A receiver alone cannot verify the host. |
| Web and installed PWA | Browser policy controls external site storage | Launcher metadata is separate. Embedded sites can share browser data. No claim of an independent external cookie store. |
| Firefox Containers developer extension | Checked contextual identity and cookieStoreId | A blank tab must have the right store before navigating. Closing tabs retains the container. The extension remains separate from the PWA. |

The [security model](docs/SECURITY.md) and [observations](docs/TEST_RESULTS.md) distinguish engine assignments from measured behavior.

The Browser project owns dev.wut.browser, the Local engine, remote sessions, profiles and signed release artifacts. WutOS launches this package and checks stable GitHub release metadata, digest, signer, SDK, ABI and version before requesting an Android installation. Changes to app ID, certificate, version codes, name of the universal APK or release tag affect installed users and the AOSP import. Coordinate those changes with [Wut Update](https://github.com/thanawutmalirum29-creator/WutOS/blob/main/docs/update.md).

Android resolves general web links through MainActivity. UrlPolicy validates external input and upgrades supported HTTP links to HTTPS. BrowserScreen waits for session restoration and routes accepted links to the existing engine. Custom Tabs and the chooser avoid sending external sign-in back to Wut Browser. Android controls default app consent. Guard engine creation when Android has no active WebView provider.

[Wut Keyboard](docs/KEYBOARD_OVERLAY.md) uses versioned layouts and timing derived from this project's keyboard and maintained in [WutOS](https://github.com/thanawutmalirum29-creator/WutOS/tree/main/keyboard). Generated Java and JavaScript stay local. Compose and Web render input for their respective editors. Cloud and desktop receivers use the same web implementation and the existing selected-session protocol. The Android IME lives in WutOS. No consumer fetches its layout at typing time.
