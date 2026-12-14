# Wut Keyboard and WutOS handoff · 14 December 2026

[PR 25](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/25) adds Wut Keyboard 1.0.0, external web intents, default browser choice and an unavailable WebView message. The companion [WutOS change](https://github.com/thanawutmalirum29-creator/WutOS/pull/1) provides the shared generator, Android IME and installer. See [project status](PROJECT_STATUS.md) for the wider browser roadmap.

- Use adjacent checkouts. Run `python3 ../WutOS/keyboard/generate.py --check --browser .` and follow [keyboard tests](docs/KEYBOARD_OVERLAY.md). Check Shift selection, long-press alternatives, repeat cancellation, protected fields, Thai composition, local input, reconnects and tab switches.
- Run `bash gradlew :core:test :app:testDebugUnitTest :app:assembleDebug :app:lintDebug`. Check the PR merge tree against current main. Verify both warm and cold URL handling, default-role selection, external sign-in and a device without an active WebView provider.
- Watch the existing [release workflow](docs/RELEASE_PIPELINE.md) and recovery jobs before merge. Keep public releases separate from this PR. An already published APK does not acquire its features until a subsequent signed version ships. Validate upgrade data and WutOS package inspection on that exact APK.
