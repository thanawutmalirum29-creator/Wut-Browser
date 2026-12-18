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
# Installing the universal debug APK on a cold emulator can outlast
# the initial screen timeout. This guest has no owner credentials.
"${device[@]}" shell input keyevent KEYCODE_WAKEUP
"${device[@]}" shell wm dismiss-keyguard
# Independent diagnostic for managed-user and private-display APIs.
# The main branch test workflow still exercises the full owner UI and upgrade.
if [[ ( ${MANAGER_MANY:-false} == true && "$MANAGER_API" == 34 ) || ( "$MANAGER_API" == 37.0 && "${OFFICIAL_HOST_SMOKE:-false}" == false ) ]]; then
  echo "Private display probe only. UI, install-over and SU are separate checks."
  WUT_COUNTER_DIAGNOSTICS=1 timeout 420 python native/tests/manager_copies.py
  [[ "$("${device[@]}" shell getenforce | tr -d '\r')" == Enforcing ]]
  exit 0
fi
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
# Wait for the owner launcher to finish its cold transition after instrumentation.
if [[ "$MANAGER_API" == 37.0 ]]; then
  "${device[@]}" shell input keyevent KEYCODE_HOME
  sleep 8
  "${device[@]}" shell pm path android | grep -q '^package:'
fi
# Finish both displays before replacing the APK from which the shell
# process loads its classes. A package update can tear down that process.
if (( ${MANAGER_API%%.*} < 30 )); then
  echo "System launch, owner UI and debug install-over only. Private display and SU not exercised."
elif ! WUT_COUNTER_DIAGNOSTICS=1 timeout 420 python native/tests/manager_copies.py; then
  # No game output or logcat text. Limit failure diagnostics to totals
  # from this freshly created Counter-only emulator.
  "${device[@]}" shell cat /proc/meminfo | grep -E '^(MemAvailable|SwapFree):' || true
  "${device[@]}" shell pm list users | grep -c 'UserInfo{' || true
  "${device[@]}" logcat -d -b crash | grep -oE 'Fatal signal [0-9]+|FATAL EXCEPTION IN SYSTEM PROCESS|RegionSampling|system_server|[A-Za-z.]+Exception|[A-Za-z.]+Error' | sort | uniq -c | tail -12 || true
  for tag in lmkd ActivityManager; do
    count=$("${device[@]}" logcat -d -t 1000 "$tag:I" '*:S' | grep -ciE 'kill|low memory' || true)
    echo "Guest process pressure ($tag): $count events"
  done
  exit 1
fi
# Verify install-over keeps the per-installation settings with the same debug key.
"${device[@]}" install --no-incremental -r app/build/outputs/apk/debug/app-debug.apk
"${device[@]}" shell run-as dev.wut.browser cat shared_prefs/android-game-settings.xml |
  grep 'height/.*dev.wut.fixture.*480'
# AOSP userdebug root is optional and used only by the separate monitor.
if (( ${MANAGER_API%%.*} >= 30 )) && [[ "$("${device[@]}" shell getprop ro.build.type | tr -d '\r')" == userdebug ]] &&
   "${device[@]}" shell test -x /system/xbin/su; then
  python native/tests/owner_service.py emulator-5554
else
  echo "AOSP root unavailable on this image"
fi
[[ "$("${device[@]}" shell getenforce | tr -d '\r')" == Enforcing ]]
