# Owned local files

`src/storage/index.ts` provides an origin-local file library for files supplied by the user or by an owned game. It stores bytes and metadata; it does not download, interpret, or execute a game. A caller must supply an expected SHA-256 digest for every file write. An import must contain a supported manifest, canonical paths, declared byte counts, and a matching digest for every file before any replacement is committed.

The module has no network requests, cookie access, `eval`, or external website integration. Its `profileId` is a namespace in this local library. It is not a browser cookie profile, Google account, Android WebView profile, or Firefox container. A file written here does not alter another website's cookies or login session.

## Public API

Import the public types and `createLocalLibrary` from `src/storage/index.ts`. The module installs no globals. This example uses already selected bytes:

```ts
import { createLocalLibrary, sha256 } from './storage';

const library = createLocalLibrary();
await library.ready;
if (library.status !== 'ready') throw new Error(library.error?.message);

const game = await library.createGame({ profileId: 'local-owner', title: 'My local game' });
const namespace = { profileId: game.profileId, gameId: game.gameId };
const bytes = new Uint8Array([1, 2, 3]);
const saved = await library.writeFile(namespace, {
  path: 'saves/slot-1.bin', bytes, expectedSha256: await sha256(bytes),
  expectedRevision: null,
});
const readback = await library.readFile(namespace, saved.path);
```

Computing the digest from a user-selected file checks that the stored bytes equal the supplied bytes. It does not certify the file's publisher or make executable content trustworthy. A caller that already has an independently trusted digest should pass that digest.

| Method or property | Contract |
| --- | --- |
| `ready`, `status`, `error` | Initialization resolves to `ready` or `blocked`. A blocked instance exposes a reason and preserves existing data. `close()` produces `closed`. |
| `createGame({profileId, gameId?, title})` | Creates one owned namespace; an omitted `gameId` receives a random UUID. Existing namespaces conflict. A newly created generation can never receive an older generation's pending write. |
| `listGames(profileId?)`, `listFiles(namespace)` | Return committed metadata only. Staging records are not files. |
| `renameGame(namespace, title)` | Updates the committed name and game revision. |
| `writeFile(namespace, input)` | Copies the supplied bytes, checks SHA-256, then commits one file. `expectedRevision: null` means create only; a string means replace that exact revision. When omitted, the method snapshots the current revision and still checks it at commit. |
| `readFile(namespace, path)` | Returns exact bytes and file metadata after checking byte count and SHA-256. A read never creates a missing file. |
| `removeFile(namespace, path, expectedRevision?)` | Removes the exact file metadata and schedules only its owned blob for deletion. |
| `deleteGame(namespace, expectedRevision?)` | Removes that game's metadata and schedules its exact owned blobs. Other games, profiles, libraries, and unknown OPFS entries are preserved. |
| `exportGame(namespace)` | Returns a versioned JSON `Blob` containing validated file bytes. Concurrent changes cause a conflict rather than a mixed revision export. |
| `importGame(namespace, archive, options?)` | Replaces an existing game's contents in one metadata commit after validating the entire archive. Nonempty games require `replace: true`. `expectedRevision` can require a particular game revision. |
| `inspectStorage()` | Reports the stored backend, actual worker method, origin quota estimate, persistence state, staging and cleanup counts, Web Locks availability, and the declared limits. Unavailable measurements are `null`. |
| `requestPersistence()` | Explicitly asks the browser for persistent storage. Returns the browser's Boolean result, or `null` when unavailable. It is never called automatically. |
| `recover()` | Retires abandoned staging only when ownership can safely be acquired, then cleans known garbage. It never promotes an uncommitted write. |
| `subscribe(listener)`, `refresh()` | Notify after local commits and refresh on same-origin messages or focus. Explicit refresh remains available when BroadcastChannel is unavailable. |
| `close()` | Closes this instance's database, worker, channel, and observers. It does not clear data. |

Callers should display conflicts and storage errors, retaining their input for an explicit retry. A resolved write means the authoritative metadata transaction completed. A rejected write must not be displayed as saved. A delete result distinguishes `committed: true` from `cleanupPending`; logical removal is not a claim that physical storage was immediately erased.

## Backend selection and namespace boundaries

The default database is `wut-web-local-files`. An explicitly separate library may use `wut-web-local-files-<ASCII identifier>`. Other database names are rejected. The first successful library creation stores its chosen backend and a random library identifier in its header.

In automatic mode, a dedicated module worker probes this origin's OPFS and its supported writing API. New libraries use OPFS when that worker can access it; otherwise they use IndexedDB for bytes as well as metadata. `backend: 'indexeddb'` explicitly selects the fallback for a new library.

An existing header is authoritative. Reopening an OPFS library when its worker is unavailable blocks with a visible error. It does not create an empty IndexedDB replacement. Reopening an IndexedDB library when OPFS becomes available continues using IndexedDB. A future schema, unrecognized record layout, malformed committed mapping, or missing committed blob blocks access and preserves the source records.

Logical paths are relative POSIX paths, normalized to Unicode NFC. Absolute paths, empty segments, `.` or `..`, backslashes, drive names, query or fragment characters, control characters, and encoded traversal or separators are rejected. A path is metadata; it is never joined to an arbitrary filesystem path. Actual OPFS storage uses only validated random identifiers:

```text
wut-local-files-v1/<library UUID>/<game-generation UUID>/<blob UUID>
```

The library never enumerates the origin's entire filesystem for deletion. In particular, the separate `wut-pwa-diagnostics/` OPFS directory and `wut-pwa-diagnostics-v1` database are outside its ownership.

## Commit and recovery protocol

IndexedDB contains the authoritative game, file, blob, and backend records. Read/write transactions request `durability: 'strict'`. With the IndexedDB byte backend, a new byte payload and its corresponding file metadata commit in the same transaction.

For OPFS, each write holds a distinct Web Lock where the API is available, records a staged immutable blob in IndexedDB, writes the actual bytes in the worker, closes or flushes the file handle, and reads the file back to verify size and digest. A final IndexedDB transaction checks the original game generation, expected revision, and staging owner before publishing the file. Previous file bytes remain authoritative until that commit completes. Imports stage their complete replacement and publish all files in one transaction.

The worker uses `createSyncAccessHandle()` when available. Otherwise it uses `createWritable()` and awaits `close()`. Every success receipt follows an actual byte readback. A failed or interrupted write leaves either the prior committed file or no new file; it never becomes visible solely because physical bytes exist.

An old writer cannot publish into a deleted and recreated game because the generation changes. A deletion retires only recorded blob identifiers. Cleanup and reads use the same blob lock, so cleanup does not steal an active writer or reader. Recovery checks lock ownership without waiting indefinitely. If Web Locks are unavailable, uncertain abandoned staged data is retained and reported rather than deleted based on a guessed timeout. Ordinary metadata commits and revision checks still use IndexedDB transactions.

Garbage collection is secondary to the metadata commit. A completed save remains saved if optional cleanup later fails. Unknown OPFS entries are left untouched. The module does not interpret elapsed time as proof that another context died.

These guarantees describe application-level commit ordering and the browser APIs' completion boundaries. They are not a promise against device loss, browser eviction, manual site-data clearing, OS failures, or every possible hardware power-loss scenario. Export important data separately. No test result here implies that external website session storage or login cookies survive a restart.

## Archive format and memory limits

Archives are UTF-8 JSON objects with exactly `format`, `version`, `title`, and `files`. The current format is `wut-local-files`, version `1`. Each file has exactly `path`, `mediaType`, `size`, `sha256`, and canonical `base64` bytes. Unsupported versions, unknown fields, duplicate paths, malformed UTF-8, wrong counts, and digest mismatches fail before staging or modifying the destination.

The in-memory implementation deliberately exposes these limits:

| Limit | Value |
| --- | ---: |
| One file | 32 MiB |
| Total decoded bytes in one game | 128 MiB |
| One encoded archive | 180 MiB |
| Files in one game | 1,024 |
| One UTF-8 logical path | 1,024 bytes |

These limits bound accepted input; they are not reservations or available-space guarantees. JSON text, base64, decoded arrays, structured-clone copies, and worker transfers can coexist, so peak memory may be several times the payload size. A low-memory device or quota policy can reject a smaller operation. Large streaming archives are a future format change, not an implicit capability of this format.

`navigator.storage.estimate()` describes the entire origin, including other application data. Its values can be unavailable or approximate. `persist()` is an explicit browser request; its promise can remain pending while the browser awaits a decision. The UI should display that pending state and must not infer permission from elapsed time. A granted request still does not prevent the user from deleting site data. The UI should use the returned values and retain an export option rather than promising permanent storage.

## Verification

`tests/local-files.mjs` imports the public module into a disposable owned-loopback harness and runs actual browser storage operations. Test-only globals and receipt interception live in that harness, never in production code. It exercises OPFS and explicitly selected IndexedDB, automatic first-use fallback, new-document and actual browser-process reopen, same-origin concurrent contexts, compare-and-swap conflicts, per-game deletion, archive validation, unavailable-OPFS reopening, future-schema preservation, and interrupted writes. Native persistence decisions are recorded as resolved or still pending after a bounded observation; the test never grants a browser permission to obtain a pass.

The interruption cases hold delivery of a real worker's completed-write receipt after the bytes were written and verified. They then close the writer document or delete and recreate its game. This checks the actual staging/commit boundary and safe recovery; it is not described as a physical-device power-cut test. The runner records the exact storage source hashes, browser versions, observed backends, worker methods, per-case assertions, errors, and blocked off-origin requests.

Use the repository's normal Playwright browser installation, or supply the executable paths for already qualified local browser installations:

```sh
node tests/local-files.mjs
# Optional additional Linux Playwright WebKit lane:
WUT_TEST_WEBKIT=1 node tests/local-files.mjs
```

`WUT_TEST_CHROMIUM_EXECUTABLE`, `WUT_TEST_FIREFOX_EXECUTABLE`, and `WUT_TEST_WEBKIT_EXECUTABLE` select explicit executables. `WUT_LOCAL_FILES_EVIDENCE` selects the report directory. Linux Playwright WebKit results must be labeled as such; they do not substitute for physical Safari or iOS testing.

### Recorded local verification

The final run on 2026-12-12, 17:56:50–17:57:23 UTC, completed 431 assertions with all five recorded source/test hashes unchanged. No page errors or off-origin requests occurred. TypeScript checking also passed.

| Actual runtime | Completed cases | Observed automatic backend | Qualification |
| --- | ---: | --- | --- |
| Chromium 151.0.7922.34, headless shell | 14 passed | OPFS, worker sync access handle | Also tested explicit IndexedDB and two actual browser-process relaunches. |
| Firefox 153.0, Playwright | 14 passed | OPFS, worker sync access handle | Also tested explicit IndexedDB and two actual browser-process relaunches. Its persistence decision remained pending during the bounded observation. |
| Linux Playwright WebKit WPE 26.5 | 10 passed; 4 unavailable | IndexedDB | This build exposes no OPFS in its window or worker. Its fallback writes, conflicts, invalid imports, schema preservation, deletion, and process relaunches passed. The four OPFS-specific interruption/availability cases did not run. |

Independent review found a startup race after the initial 413-assertion run: a late OPFS probe could publish readiness after an actual IndexedDB version change had already blocked the instance. A new regression reproduced that failure before the repair. Initialization now requires the same live connection and a still-loading state before publishing its header and readiness, and preserves the first blocking reason. The regression passed 18 focused assertions in Chromium and Firefox before the final full run above. It also verifies unchanged records and original physical OPFS bytes.

The final complete run report has SHA-256 `546e80d207b3898f5d7535b1152773ad1391383e7b9c7048aa603e8bd2420651`. This is module-level local evidence, not a published web application or an iPhone/iPad qualification. It does not exercise a future library UI or execution of game files.

## API references

- [Origin-private file system](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system)
- [Synchronous file access handles](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemSyncAccessHandle)
- [Writable file stream completion](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemFileHandle/createWritable)
- [IndexedDB transaction durability](https://developer.mozilla.org/en-US/docs/Web/API/IDBTransaction/durability)
- [IndexedDB specification](https://www.w3.org/TR/IndexedDB/)
- [Web Locks specification](https://www.w3.org/TR/web-locks/)
- [WebKit OPFS implementation](https://webkit.org/blog/12257/the-file-system-access-api-with-origin-private-file-system/)
