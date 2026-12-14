# Wut Browser integration handoff · 14 December 2026

[PR 25](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/25) merged at `73dca10` after [Android](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49231581418) and [Web](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49231581501) passed. See [tested revisions and counts](PROJECT_STATE.md) and [wider product status](PROJECT_STATUS.md). The API 35 scroll failure and copied-job aggregate failure belong to the earlier `8dff3b0` attempt. Use the merged verifier and [retry rules](docs/CI_REUSE.md). Do not retry that old workflow to qualify current code.

## Reproduce locally

Use adjacent WutOS and Wut-Browser checkouts. Run from Wut-Browser with the Android SDK and JDK available.

```bash
python3 ../WutOS/keyboard/generate.py --check --browser .
python3 -m unittest discover -s scripts -p 'test_*.py'
bash gradlew :core:test :app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest :app:lintDebug
```

Follow [keyboard checks](docs/KEYBOARD_OVERLAY.md) for Web, Compose, Cloud and Desktop. The [WutOS IME fixture](https://github.com/thanawutmalirum29-creator/WutOS/blob/main/docs/keyboard.md) checks Thai composition, password and PIN controls and multi-touch repeat cancellation across UIDs. Keep synthetic inputs private. Review screenshots and XML for both languages under localization in both Android artifacts.

## Remaining release checks

1. Check the existing [release workflow and recovery jobs](docs/RELEASE_PIPELINE.md). Keep published v0.2.0 code 11 and the production Web pin unchanged. The merged branch is still a development build with the old version number. Select a new version and a higher code before qualifying a signed release with the existing key.
2. Check default-app selection and reversal, cold and warm HTTP and HTTPS intents, a link received during a New tab draft, and independent local tabs on physical hardware with an active WebView. The API 26 fallback only establishes the unsupported-provider behavior and scoped intent resolution.
3. Run the channel-specific endurance and signed upgrade checks, retain profile data and retest cancellation and upgrade through [Wut Update Center](https://github.com/thanawutmalirum29-creator/WutOS/blob/main/docs/update.md). WutOS imports only verified public stable APKs. Do not copy a PR build into System Edition.
