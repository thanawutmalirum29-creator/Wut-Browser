# Local owned Chromium crash recovery — observed78-assertion result

13 December 2026, Asia/Bangkok. Published-source CI is still pending; this is a local source-reviewed result.

The original attempt remains FAILED62 (`d3bb03c626b6b27b064f1554b557b500b8e1ff62d40d1ca8afa654134c82943c`). It stopped at the VFS UI readiness assertion before post-crash native OPFS readback. The corrected test waits for actual `HTMLFieldSetElement.disabled`, ready/busy state and exact selected folder within the existing deadline. No expected row count, data comparison, product code, signal safeguard or security setting was relaxed.

The one subsequent run passed78 assertions from05:36:11.066 to05:36:14.348. It observed four acknowledged native Library transactions, three strict VFS transactions and an OPFS sync-access-handle acknowledgement, sent one SIGKILL only to its freshly owned sandboxed Chromium process after checking PID/parent/UID/executable/arguments/profile/start ticks, then opened a new process on the same disposable profile. Both Library definitions/notes, installed package, all five VFS tables and the256-byte permitted fixture were read back exactly. No live Worker was claimed restored; one new Hello Worker ran only after explicit input.

Raw successful report SHA256 `90c4f7ad7bbe38a2847aa7860397d6e3bf4ae8ae2be16daa79440079e6b098c2`; complete105-entry evidence ZIP SHA256 `61a407cec226d118b0cd0108f34c0f84700fd53dcd90a68c51a88f49b5e156fc`. It includes the original failure and exact54-file f1 artifact. [Root review](ROOT_REVIEW.json) and [separate source/native-data review](source-peer-review.json) are read-only; neither reran the test.

The scoped isolated branch `feature/web-crash-recovery-ci` is staged for CI from exact main31b0/tree d204. Do not call its remote CI passed until it actually finishes. This result covers acknowledged writes and one owned Linux Chromium process exit. It does not establish power-loss durability, OS reboot, physical Safari/iOS, live heap/session restoration, memory pressure or external games.
