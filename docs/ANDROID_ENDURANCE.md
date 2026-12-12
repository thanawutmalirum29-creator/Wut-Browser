# Android v0.1.3 owned profile endurance

Status: **source in development; no Build, emulator run or duration qualification yet**.

This isolated QA lane implements the additional duration work in Issue #3. It
does not modify the released APK or label v0.1.3 Stable. The workflow verifies
Android product inputs against published source
`f878fd6e770963c336ff9739f97ca1493b086d7b`, builds one ordinary debug APK/test pair,
and installs those same bytes in fresh API37 emulators. It adds no network trust
fixture, production source, dependency or signing configuration.

The one-minute prerequisite tests the protocol only. Separate emulator jobs then
run 30, 60 and 120 actual minutes; one result cannot stand in for another. A failed
job does not cancel its siblings. There is no existing owner installation on
these emulators. The host requires GitHub Actions, exactly one online emulator,
pins every device command to its verified serial, and refuses either existing
app/test installation before installing or collecting app logs/data. The
instrumentation independently requires an emulator, no previous session
directory, a readable store and the exact default snapshot before writing its
fixture. It does not clear app data or uninstall an existing app.

Each job exercises real 1/2/4/8 independent WebView profiles, 100 engine-driven
selection requests at each population, explicit 1/2/4-pane changes where applicable, and
native WebView/Document identity. The timed phase begins only after all eight
profiles are ready. Every minute it checks each previous generation, writes the
next generation and waits for the owned fixture's actual completion. Cookies,
LocalStorage, IndexedDB, CacheStorage, Service Worker fresh challenges and
tab-local SessionStorage must all retain the correct value. Foreground package,
screen state and Android monotonic elapsed time are recorded without modifying
the clocks or visibility APIs.

Each selection records its before/after tab IDs. Re-selecting the sole tab in
the one-profile case produces zero actual transitions; requests and actual
transitions are verified and reported separately. For this foreground-only
laboratory run, the host configures native stay-awake-while-plugged-in only after
it owns the fresh installation, records the before/during values, and restores
the previous value on exit. This is test setup, not a claim that the product
prevents Android suspension or keeps every game awake.

Checkpoints preserve exact readings and native app/instrumentation PSS and CPU.
Additional process samples use the existing verified WebView service-binding
attribution. Missing renderer metrics remain unavailable. The owned heartbeat
is a timer diagnostic, not game FPS. These checks do not constitute Wolvesville
gameplay, authenticated Google login, physical-device testing, simulated OS
thermal pressure, an OS reboot, a signed-release-binary run, or a guarantee that
Android will never kill a game.

Evidence is written in a fresh run-ID directory after the ownership guards and before fixture writes,
after each population and every minute. The host retains failures, parses real
AndroidJUnitRunner results, rejects skipped tests, and independently checks
every generation, Document/session identity, native SW challenge and checkpoint
duration before declaring a lane passed. No success is inferred from `adb`'s
exit status alone. Instrumentation-generated fixtures and the test app are
confined to disposable CI emulators; there are no external game requests.
