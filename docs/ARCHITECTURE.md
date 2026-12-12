# Architecture

Wut Browser v0.1.2 is an Android application. The Android System WebView installed on the device executes each website locally. Websites connect to their own servers through Android's assigned route or an explicitly selected administrator-approved HTTP proxy. Wut operates no proxy or application backend.

## Components and ownership

```mermaid
flowchart TB
    UI["Compose browser UI"] --> Engine["BrowserEngine"]
    Engine --> Policy["Core models and resource policy"]
    Engine --> Session["Encrypted session metadata"]
    Engine --> Views["Retained WebViews"]
    Session --> Keys["Android Keystore"]
    Views --> Profiles["WebView profile storage"]
    Views --> Sites["Website servers over HTTPS / WSS"]
```

| Component | Responsibility |
| --- | --- |
| `core/BrowserModels` | Stable tab/profile/favorite IDs, settings, snapshot and lifecycle states |
| `core/UrlPolicy` | HTTPS URL validation, origin calculation and rejection of executable/local-file/credential-bearing URLs |
| `core/TabOrder` | Stable reordering, pinned partitions and cyclic selection |
| `core/ResourcePolicy` | Pure decisions about eligible background tabs; no Android API calls |
| `engine/BrowserEngine` | Owns WebView instances, profile assignment, callbacks, lifecycle, persistence scheduling, popup routing and renderer recovery |
| `engine/BrowserHost` | Boundary for permission prompts, picker results, external navigation, native messages and full-screen custom views |
| `MainActivity` | Android activity/permission/window/keyboard integration |
| `ui/BrowserScreen` | Responsive Compose controls, split layout, settings, profiles, favorites and diagnostics presentation |
| `data/SessionStore` | Authenticated encryption and atomic storage of app-owned session/history metadata |
| `diagnostics/DiagnosticsSampler` | Actual main-process measurements, with explicit scope and unavailable values |
| `update/ReleaseUpdater` | Opt-in GitHub metadata fetch, download verification and installer handoff |
| `core/NetworkModels`, `core/NetworkPolicy` | Saved route model, strict proxy/origin validation and conservative diagnostic route resolution |
| `network/WebViewNetworkController` | Process-wide feature-gated proxy coordination, listener acknowledgment and startup navigation gate |
| `network/AndroidNetworkMonitor` | Foreground network callbacks; observed VPN, proxy and connectivity state without polling |
| `network/ManualNetworkDiagnostics` | One bounded manual DNS/TCP/CONNECT/TLS probe; cancellation, normal trust/hostname validation, no game content fetch |
| `ui/NetworkPanel` | Thai-first route settings, real probe timings and scoped errors |

The updater does not read profile cookies, browser storage or game credentials. It makes independent HTTPS requests to GitHub using the selected system/manual proxy route. Manual failure never triggers a direct retry. External apps such as an OAuth browser retain their own routing.

Proxy changes apply to all WebViews/profiles in the process. The engine waits for acknowledgment before starting app-initiated navigation, persists successful settings through the encrypted queue, and preserves resident WebViews. Existing sockets are engine/OS-owned and are not guaranteed to move immediately or stay connected across route changes. Main-frame errors and subresource errors have separate handling; SSL errors are always cancelled, with conservative frame attribution because that callback has no main-frame flag. See [NETWORK_MODE.md](NETWORK_MODE.md).

## WebView lifetime and view placement

`BrowserEngine` owns a map from stable tab ID to WebView. Compose owns only the `FrameLayout` containers that display them. Switching tabs, changing split layout, dragging dividers or moving a WebView between containers detaches and reattaches the same instance; removing a Compose host does not destroy the WebView.

All WebView operations run on Android's main thread. The Activity handles orientation, screen-size, keyboard and UI-mode changes without recreation for those declared configuration changes. A genuine Activity/process recreation constructs a new engine and uses persisted metadata/history; it cannot preserve the old JavaScript runtime.

A tab is loaded lazily when needed. Explicit close, unload, profile reassignment, profile clearing, Activity disposal or renderer loss can destroy its view. Assigning a different profile necessarily creates a new browsing context and reloads; the UI asks the user before doing so.

## Tab states

| State | Meaning and transitions |
| --- | --- |
| **Active** | A visible pane. All visible split panes are active; one is selected for browser controls. Automatic resource policy protects them. |
| **Background** | A retained, nonvisible WebView. It can continue working subject to WebView/OS behavior. |
| **Suspended** | The app called per-view `onPause()` and retained the instance. Selecting it resumes the instance. This is not a complete JavaScript/network freeze. |
| **Unloaded** | The view was destroyed or has not yet been created. Opening it constructs a view and attempts saved-history restoration, otherwise loading its stored URL. |
| **Disconnected** | A main-page connection/TLS/Safe Browsing error or renderer failure was observed. Recovery is explicit, rather than an automatic retry loop. |

The adaptive manager samples actual system memory, main-process CPU/PSS, thermal and battery APIs at bounded intervals while the app is foregrounded. A monotonic pressure tracker escalates promptly and requires sustained recovery before lowering pressure one level at a time. AUTO is the default; ECO, BALANCED, PERFORMANCE and CUSTOM remain user-selectable. Every mode responds to critical pressure. Visible, active and explicitly protected game tabs are never automatically suspended or destroyed. Ordinary background tabs are ranked by recency; critical pressure may reclaim even pinned/Keep-running ordinary tabs. Resident limits are soft when protected tabs exceed the budget, and new views can be deferred. See [adaptive policy](ADAPTIVE_PERFORMANCE.md).

The app never calls global `pauseTimers()`: that would affect unrelated WebViews. Android retains authority to throttle or terminate the whole app regardless of the keep-running choice.

## Profile isolation

The app checks `WebViewFeature.MULTI_PROFILE` before using `ProfileStore`. For a nondefault profile, `WebViewCompat.setProfile` is the first operation on the newly constructed WebView, before settings, navigation or script evaluation. Popups inherit the opener's profile. A missing/unsupported isolated profile fails closed; the app does not substitute the default profile.

Tab metadata refers to a stable internal profile ID. Renaming changes the display name only. Tabs in the same profile intentionally share engine-managed cookies and other website data. Different profiles rely on WebView's supported isolation API, including its profile-specific cookie manager, storage and service-worker controller.

Profile clearing requires `DELETE_BROWSING_DATA`. Related views/history are closed before clearing and are blocked from being reopened during the asynchronous operation. The API covers cookies, network cache and JavaScript-readable storage. A loaded profile may not be deletable during the current process lifetime; its exact internal ID is then queued in encrypted metadata for deletion before profiles are loaded in a future process. See the [ProfileStore](https://developer.android.com/reference/androidx/webkit/ProfileStore) and [WebStorageCompat](https://developer.android.com/reference/androidx/webkit/WebStorageCompat) contracts.

## Persistence and recovery

`SessionStore` saves the tab list, selected tab, profile definitions, favorites and settings. It also stores WebView navigation Bundles at lifecycle/history checkpoints. AES-GCM uses an Android Keystore key and authenticates the filename as associated data; atomic replacement preserves the previous complete file on write failure. Files are in `noBackupFilesDir`. Invalid ciphertext is preserved and prevents silent metadata overwrite, with a user-visible warning.

Restored tabs begin unloaded. Website-managed persistent sessions may survive through WebView's profile storage, but a website can expire them. The app does not serialize or replay a game's JavaScript heap, audio engine, in-memory session storage or WebSocket connection.

## Split layout and diagnostics

Two panes use a horizontal arrangement in landscape and vertical arrangement in portrait. Four panes use a two-by-two grid with linked column proportions and an adjustable row ratio. New split layouts use the adaptive maximum-pane guidance and require at least 600 dp smallest screen width for four panes. Existing visible views are retained when a budget falls. Admission checks are guidance, not a performance guarantee.

Detailed diagnostics run only while the performance panel is displayed and stop when the Activity stops; PSS/package lookups run on a worker. The separate adaptive sampler runs at low frequency while foregrounded and unregisters listeners when stopped. PSS and CPU describe the main application process; separate renderer processes are excluded. CPU is elapsed process CPU time divided by measured wall time, with one core equal to 100%. Choreographer callbacks measure the UI callback cadence, not the game's presented frames. Renderer events are kept for the current app session only.

## Future platforms

The reusable boundary is the model/policy contract, not the WebView object. Future iOS/iPadOS work would require a native web-engine, profile, permission, persistence and window adapter; Windows would need its own equivalents. The current `core` module targets Kotlin/JVM and contains some JVM APIs, so moving it to Kotlin Multiplatform still requires work. There are no placeholder platform builds presented as working applications.

Useful references: [WebView](https://developer.android.com/reference/android/webkit/WebView), [WebViewCompat](https://developer.android.com/reference/androidx/webkit/WebViewCompat), [WebViewFeature](https://developer.android.com/reference/androidx/webkit/WebViewFeature), [Android Keystore](https://developer.android.com/privacy-and-security/keystore), [Choreographer](https://developer.android.com/reference/android/view/Choreographer).
