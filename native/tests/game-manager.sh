#!/usr/bin/env bash
# Only called after android_emulator.sh verifies a newly created guest by name.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_JOB:-} == manager-device && ${GITHUB_REF:-} == refs/heads/work/game-diagnostics ]]
device=(adb -s emulator-5554)
[[ "$("${device[@]}" shell id -u | tr -d '\r')" == 2000 ]]
[[ "$("${device[@]}" shell getenforce | tr -d '\r')" == Enforcing ]]
for pkg in dev.wut.browser dev.wut.browser.test dev.wut.fixture; do
  [[ -z "$("${device[@]}" shell pm path "$pkg")" ]]
done
"${device[@]}" install --no-incremental native/build/fixture.apk
"${device[@]}" install --no-incremental app/build/outputs/apk/debug/app-debug.apk
"${device[@]}" install --no-incremental app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
if [[ ${OFFICIAL_HOST_SMOKE:-false} == true ]]; then
  # Dedicated, non-root run. No paired clients, test accounts or other tabs.
  timeout 180 "${device[@]}" shell am instrument -w -e wutHostSmoke two-official-pages \
    -e class dev.wut.browser.OfficialHostTabsTest dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner |
    tee "$RUNNER_TEMP/official-tabs"
  grep -F 'OK (1 test)' "$RUNNER_TEMP/official-tabs"
  "${device[@]}" shell run-as dev.wut.browser cat files/official-tabs.txt |
    grep -E '^tab=[12] official=(true|false) gameTitle=(true|false) frameChars=[0-9]+ http5xx=[0-9]+ active=[0-9]+ full=[0-9]+ failures=[0-9]+ dns=[0-9]+ rejected=[0-9]+ idle=[0-9]+[[:space:]]*$'
  exit 0
fi
timeout 180 "${device[@]}" shell am instrument -w -e class dev.wut.browser.GameManagerDeviceTest \
  dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner | tee "$RUNNER_TEMP/manager-test"
grep -F 'OK (1 test)' "$RUNNER_TEMP/manager-test"
# Verify install-over keeps the per-installation settings with the same debug key.
"${device[@]}" install --no-incremental -r app/build/outputs/apk/debug/app-debug.apk
"${device[@]}" shell run-as dev.wut.browser cat shared_prefs/android-game-settings.xml |
  grep 'height/.*dev.wut.fixture.*480'
if (( ${MANAGER_API%%.*} < 30 )); then
  echo "System launch, owner UI and debug install-over only. Private display and SU not exercised."
  [[ "$("${device[@]}" shell getenforce | tr -d '\r')" == Enforcing ]]
  exit 0
fi
WUT_COUNTER_DIAGNOSTICS=1 timeout 420 python native/tests/manager_copies.py
# AOSP userdebug root is optional and used only by the separate monitor.
if [[ "$("${device[@]}" shell getprop ro.build.type | tr -d '\r')" == userdebug ]] &&
   "${device[@]}" shell test -x /system/xbin/su; then
  python native/tests/owner_service.py emulator-5554
else
  echo "AOSP root unavailable on this image"
fi
[[ "$("${device[@]}" shell getenforce | tr -d '\r')" == Enforcing ]]
