#!/usr/bin/env bash
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${GITHUB_REF:-}" = refs/heads/ci/039-paired-emulators
cd "$RUNNER_TEMP/vp8"
adb -s emulator-5554 shell getprop ro.kernel.qemu | grep -q 1
adb -s emulator-5554 shell wm dismiss-keyguard
adb -s emulator-5554 install -t app/build/outputs/apk/debug/app-debug.apk
adb -s emulator-5554 install -t app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb -s emulator-5554 shell am instrument -w \
  -e class dev.wut.browser.AndroidHostDeviceTest#pairedTabVideoOrSameDocumentSnapshot \
  dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner | tee "$RUNNER_TEMP/loopback.txt"
adb -s emulator-5554 logcat -d -s WutTabVideo:I | tee "$RUNNER_TEMP/frames.txt"
grep -Fq 'OK (1 test)' "$RUNNER_TEMP/loopback.txt"
for rate in 15 30; do
  grep -Fq "Loopback target=$rate frames=" "$RUNNER_TEMP/frames.txt"
done
