#!/usr/bin/env bash
# Run only on the disposable API 35 trial emulator. No projection consent or external game is required.
set -euo pipefail
cd "$(dirname "$0")/.."
adb install -t app/build/streaming-trial/Wut-Browser-0.4.1-lab.2.apk
adb install -t app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell am instrument -w -e class dev.wut.browser.lab.LabDeviceTest \
  dev.wut.browser.trial041.test/androidx.test.runner.AndroidJUnitRunner | tr -d '\r' | tee /tmp/clock-lab-suite.log
grep -Fx 'OK (1 test)' /tmp/clock-lab-suite.log
