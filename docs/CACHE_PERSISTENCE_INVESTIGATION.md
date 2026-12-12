# CacheStorage persistence investigation — v0.1.2

Date: 2026-12-12 (Asia/Bangkok). Scope: owned fixture only. No user/game data is inspected.

## Reproduced failure from retained evidence

[Run 48975389358](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48975389358) tested source `7744c145aafc3a19c9b10705dba7b31fb188da5c`, Android API 35, `com.google.android.webview` 124.0.6367.219. Its ordinary suite passed 31 of 37 tests, with six explicit skips. Upgrade seed passed, but the same-version fresh-process preflight failed before any candidate APK was installed.

Preflight observation recorded installed versionCode 3 and the same isolated Profile ID and origin (`https://appassets.androidplatform.net/test/index.html`). Cookies, localStorage and IndexedDB matched the unique seed marker; CacheStorage returned null. The shared old assertion said “in-place package update” even when called with `requireUpgrade=false`; the wording did not establish that an update had occurred.

The retained artifact ZIP SHA256 is `039c5cfd77f29a0e7b73a2b23af5a01f02faf56a40ba18166b4af81cac909b76` (GitHub artifact ID 16616922878). Seed PID 6876 logged these UTC events:

| Event | Time |
| --- | --- |
| Activity stopped | 12:46:42.517 |
| Activity destroyed | 12:46:42.565 |
| Test finished | 12:46:42.584 |
| Target killed because instrumentation finished | 12:46:42.622 |

Only 57 ms elapsed after destruction, or 105 ms after stop. The app's inspected teardown does not clear CacheStorage; cookie flushing and encrypted metadata completion are separate operations.

## Provider and runner source evidence

The matching Chromium release source uses two asynchronous indexes:

- [SimpleIndex foreground/background delay](https://github.com/chromium/chromium/blob/124.0.6367.219/net/disk_cache/simple/simple_index.cc): 20,000 ms / 100 ms.
- [CacheStorage scheduled index delay and lifecycle flush](https://github.com/chromium/chromium/blob/124.0.6367.219/content/browser/cache_storage/cache_storage.cc): 20,050 ms foreground / 150 ms background. Activity-stop handling posts asynchronous writes. Protobuf index serialization, background file work and atomic rename occur independently from JavaScript Promise completion.
- [Response cache index file handling](https://github.com/chromium/chromium/blob/124.0.6367.219/net/disk_cache/simple/simple_index_file.cc) also notes index freshness races. Seeing a marker file or a quiet directory is therefore not a reliable completion signal.
- Chromium has an internal `CacheStorage::InitiateScheduledIndexWriteForTest` callback. It is not an Android public WebView API and is not used by Wut.
- [AndroidX Test DelayInjector at the 1.7.0 release tag](https://github.com/android/android-test/blob/axt_2025_07_30_stable/runner/android_junit_runner/java/androidx/test/internal/runner/listener/DelayInjector.java) waits at run start and after test completion. `-e delay_msec 30000` therefore preserves the target process after Activity teardown as well as delaying initial start.

The evidence supports an instrumentation/process-lifetime race with provider persistence as the leading explanation. It does **not** identify the exact failing native write or prove the provider violates its contract.

## Corrective experiment and retained gates

1. Assert all four values returned by the seed Promise before teardown. Capture rejection name/message/stack, pending state and operation stage instead of silently discarding readback.
2. Inspect named-cache existence through public APIs. Fixture reads use `caches.match(..., {cacheName})`, so a diagnostic read no longer creates a missing named cache.
3. Await the app's existing metadata/history/cookie checkpoint callback and explicitly observe Activity destruction. Record timings, provider, origin, profile and usable disk space. These are not mislabeled as a CacheStorage flush.
4. Retain the prior 10-second live-fixture condition and apply a seed-only 30-second post-test runner grace. The bound covers the observed provider's 20,050 ms foreground scheduling interval plus scheduling margin; it matches the already-established source-migration condition.
5. Require a separate fresh-process preflight before any APK replacement, followed by all four checks after install-r. A timing change alone never counts as success.
6. Preserve unmodified published v0.1.1 app/test sources for actual-source migration. The current fixture/test changes apply to the candidate, not retroactively to the baseline.

No assertion was deleted, converted to a skip, or relaxed. A missing cache remains a failure. No internal provider files are used as a shortcut for a successful preflight. The new seed observation is `upgrade-observations-seed.json`; preflight/update and source migration retain separate JSON/XML evidence.

## Guarantees and practical limits

A completed JavaScript `cache.put()` Promise establishes the API operation's completion. Wut has no public synchronous flush API for all WebView storage. CacheStorage may be evicted under browser/OS policy; space pressure, user clearing and abrupt process loss are outside an app-wide guarantee.

Passing the controlled settled-state preflight and update sequence establishes that the tested values survived that exact sequence/provider. It does not promise power-loss durability, immediate-kill durability, no eviction, every provider/version, retained SessionStorage, a JavaScript heap or a live game socket. Persistent cookies/localStorage/IndexedDB also depend on the site, storage policy and platform; app metadata is separately queued and atomically persisted.

New execution outcomes belong in `NETWORK_TEST_RESULTS.md` with their actual source SHA and run URL. The earlier failed run remains part of the record.
