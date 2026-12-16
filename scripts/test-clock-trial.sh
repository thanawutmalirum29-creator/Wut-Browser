#!/usr/bin/env bash
# Only the disposable API 35 emulator with a local moving chart. No physical devices.
set -euo pipefail
cd "$(dirname "$0")/.."
test "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1
test "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" = 35
adb install -t app/build/clock-fixture/chart.apk
adb install -t app/build/streaming-trial/Wut-Browser-0.4.1-lab.2.apk
adb install -t app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
logs=app/build/clock-tests
mkdir -p "$logs"
adb shell am instrument -w -e class dev.wut.browser.lab.LabDeviceTest \
  dev.wut.browser.trial041.test/androidx.test.runner.AndroidJUnitRunner | tr -d '\r' | tee "$logs/launcher.log"
grep -Fxq 'OK (1 test)' "$logs/launcher.log"

# Only notification permission is pre-granted. Projection goes through the Android picker.
adb shell pm grant dev.wut.browser.trial041 android.permission.POST_NOTIFICATIONS
failed=()
for method in cancelAfterChoosingFileAndApp consentAndReceiveOnlyTheEmulatorChart \
  writeAndDecodePng writeAndDecodeSilentVideo stopFromNotificationWhileChartIsVisible; do
  echo "System single-app picker test $method"
  adb shell am force-stop dev.wut.chartfixture
  log="$logs/$method.log"
  if ! adb shell am instrument -w -e class "dev.wut.browser.lab.ProjectionDeviceTest#$method" -e wutFixture temporary-chart \
      dev.wut.browser.trial041.test/androidx.test.runner.AndroidJUnitRunner | tr -d '\r' | tee "$log" ||
      ! grep -Fxq 'OK (1 test)' "$log"; then
    failed+=("$method")
    # End a failed trial before starting the next independent case on this disposable emulator.
    adb shell am force-stop dev.wut.browser.trial041
  fi
done
if ((${#failed[@]})); then
  printf 'Failed single-app test: %s\n' "${failed[@]}" >&2
  exit 1
fi
