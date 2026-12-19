# Security and data boundaries

## Strict Profile Isolation

Treat the local profile, host owner and tab identifiers as separate boundaries. Never recover a broken partition by copying a login or reusing the default store. Restore validates same-profile popup relationships and rejects cycles. Same-profile tabs normally share cookies, local and database storage, service workers and origin-scoped communication. Session storage and navigation belong to a browsing context. A popup can have an initial copy of the opener’s session storage under web rules. OAuth popups need an authorized same-profile opener. Verify both origin and source when handling messages. Never forward arbitrary cross-tab messages. Android website permissions require a visible matching site and are limited to the requested resources. Device-level permissions, launcher history, downloads and shared system services are separate concerns.

The privacy screen checks live engine bindings. The PWA diagnostic reads a random marker from another Wut document and removes it. A missing marker cannot prove isolation. No login data is read. Safari and installed WebKit apps can have different retention policies. Chromium storage partitioning and Firefox Total Cookie Protection generally depend on top-level site and browser context. Reusing a top-level Wut site with different launcher labels does not create per-tab stores. Embedded, sandboxed and credentialless frames may restrict access or lose login state. Firefox Containers require the separate extension. Cache eviction remains possible on all devices.

Websites can observe IP and network characteristics, language, time zone, screen and viewport dimensions, renderer capabilities, media support, permission-dependent signals, visibility, focus, timing and account activity. Sites can correlate this information or a reused login. No anti-cheat evasion, identity alteration or anonymity guarantee is provided. Blocking verification resources can prevent login. It cannot complete verification.

Wut Browser's security goal is to provide ordinary, local web browsing without collecting player credentials, weakening TLS checks, modifying games, or confusing separate browser profiles. This preview is not a security certification or a substitute for updating Android and Android System WebView.

## Data flow

Game pages send their normal network requests to the game's services through Android's assigned network or an explicitly selected administrator-approved HTTP proxy. The app has no Wut account, analytics endpoint, password database or backend. It does not extract passwords, cookies, OAuth tokens or private game state for a Wut service. Websites still receive the information a normal browser sends and any information the player submits to them.

The update feature contacts the public GitHub repository and its release delivery hosts. It does not attach browser cookies or game tokens. No GitHub access token is embedded in the app. Opening a link outside the app is a user-confirmed action.

## Storage

Network Mode never creates a VPN service, binds traffic to an alternative network, discovers public proxies, disables HTTPS verification or adds direct fallback after manual proxy failure. The configured proxy replaces the system HTTP proxy for all WebViews/profiles; the OS VPN and network policy still govern app traffic. Only use a proxy the network administrator permits. Native update downloads explicitly use the same selected proxy; external apps use their own route. In-memory network events retain sanitized origins, not paths/queries/tokens. Manual diagnostic sockets only perform DNS, TCP, optional CONNECT and verified TLS; they do not send page cookies or an HTTP game request. See [NETWORK_MODE.md](NETWORK_MODE.md).

| Data | Protection and boundary |
| --- | --- |
| Tab URLs/titles, favorites, settings, profile definitions | AES-256-GCM encrypted app-owned metadata; Android Keystore key; private `noBackupFilesDir` |
| Saved WebView navigation Bundles | Same encrypted storage; treated as sensitive because history may contain query parameters or form/navigation state |
| Cookies, local storage, IndexedDB, cache, service workers | Managed by Android System WebView in app-private profile storage; isolation only when the real profile API is supported |
| APK downloads | App-private cache, exact FileProvider subtree, temporary read grant only when handing a verified file to Android's installer |
| Signing private key | Developer-controlled secure storage / GitHub Secrets; never a repository file or build artifact |

The app does not implement its own plaintext password storage. **It does not add encryption to every WebView-managed database or promise that website data is unreadable on a compromised/rooted device.** Android/WebView control those file formats and the OS storage protections. Encrypted metadata alone is not evidence that all browser storage has additional app-layer encryption.

Backup is disabled in the manifest, with explicit cloud-backup and device-transfer exclusions. Loss of the Keystore key can make saved metadata unrecoverable; the app preserves unreadable ciphertext and stops overwriting it. There is no cloud sync or supported cross-device profile migration in this preview. See [Android backup behavior](https://developer.android.com/identity/data/autobackup) and [Keystore](https://developer.android.com/privacy-and-security/keystore).

## Website boundary

- HTTPS navigation only; typed addresses, redirects and popup navigation are validated. Credential-bearing URLs and executable/local-file schemes are rejected.
- SSL certificate errors are cancelled. There is no “proceed anyway” path.
- Cleartext traffic and mixed content are disabled. Safe Browsing is enabled where available.
- File/content access from page scripts is disabled. No `addJavascriptInterface` bridge is exposed to sites.
- JavaScript and DOM storage are enabled for games. No game script or resource is rewritten or instrumented by the application.
- Popups require a user gesture and inherit the originating profile. Third-party cookies are off by default and require an explicit settings change.
- File selection uses Android's document picker. Only user-selected content URIs are returned, and the tab/origin is checked again before delivery.
- Camera, microphone and location require a visible-page origin check, a site consent prompt and the relevant Android permission. Unsupported permission resources are denied. The app does not silently grant access to arbitrary origins.
- WebView debugging is enabled only in debug builds. Install a release-signed build for normal distribution.

The local test lab is served through `WebViewAssetLoader`. Its test scripts belong to the app's own fixture and are never injected into game pages. Its optional WebSocket control accepts only secure loopback URLs and sends one fixed test message.

## Profiles and clearing

The app calls `WebViewCompat.setProfile` before configuring a nondefault view. If `MULTI_PROFILE` is unavailable, additional isolated profiles cannot be created or loaded. The app does not simulate isolation using cookie deletion or a different UI label.

The default profile is retained. Deleting another profile closes its tabs and requests engine deletion; an already loaded profile may require a process restart before its remaining files can be deleted. Clearing requires the supported profile-specific `DELETE_BROWSING_DATA` API. The UI does not claim a complete clear succeeded when the provider cannot perform it.

Reference: [WebViewCompat](https://developer.android.com/reference/androidx/webkit/WebViewCompat), [ProfileStore](https://developer.android.com/reference/androidx/webkit/ProfileStore), [WebStorageCompat](https://developer.android.com/reference/androidx/webkit/WebStorageCompat).

## Authentication and game rules

For Google authorization from a game or a popup, Wut offers a fresh start on the original site in the system browser. It closes the child and restores the opener before the handoff. The user confirms the site, then starts sign-in again there. The start URL is the official Wolvesville play page or another site's HTTPS origin. The handoff excludes the authorization request, redirects, and private path, query and fragment data. Browser cookies stay in the external browser. Other supported popup flows retain their WebView opener and profile. This follows [Google's OAuth browser policy](https://developers.google.com/identity/protocols/oauth2/policies).

There is no bot, macro, automated gameplay, anti-cheat bypass or hidden-state reader. Tabs and profiles are ordinary browser tools, not permission to coordinate multiple accounts or gain an unfair competitive advantage. Respect the game's rules and permitted session limits.

## Update verification

The updater requires an APK asset from this repository, a matching GitHub SHA-256 digest and length, the exact app package, a higher version code, and the same installed signing-certificate set. It verifies again before installer handoff. Android performs its own final package/signature verification and obtains installation consent. Missing digest, unrelated key, old version or invalid package causes rejection. See [UPDATES.md](UPDATES.md).

When reporting a defect, include the app/WebView/Android versions and steps on the local fixture. Do not place passwords, cookies, tokens, private screenshots or signing keys in a public issue or CI log.
