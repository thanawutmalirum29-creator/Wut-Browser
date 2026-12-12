#!/usr/bin/env bash
set -uo pipefail
mkdir -p evidence
adb shell getprop ro.build.fingerprint > evidence/device-fingerprint.txt
adb shell dumpsys webviewupdate > evidence/webview-provider.txt
adb shell dumpsys meminfo > evidence/device-memory-before.txt
adb logcat -c
# AGP's connected-test UTP runner uninstalls target/test packages after execution. Run the
# same AndroidJUnitRunner directly so evidence and storage survive for collection.
bash ./gradlew --no-daemon --console=plain :app:assembleDebug :app:assembleDebugAndroidTest || exit $?
adb install -r app/build/outputs/apk/debug/app-debug.apk || exit $?
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk || exit $?
adb shell am instrument -w -r dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner > evidence/instrumentation-raw.txt
python3 scripts/parse-instrumentation.py evidence/instrumentation-raw.txt evidence/android-tests.xml
test_status=$?
adb exec-out run-as dev.wut.browser cat files/device-test-evidence.json > evidence/main-suite-metrics.json 2> evidence/main-suite-copy-error.txt
if [[ "$test_status" -eq 0 ]]; then
  python3 -c 'import json; data=json.load(open("evidence/main-suite-metrics.json")); assert "tabs_and_switches" in data' || test_status=1
fi
if [[ "$test_status" -eq 0 ]]; then
  bash scripts/upgrade-device-test.sh
  test_status=$?
fi
adb exec-out run-as dev.wut.browser cat files/device-test-evidence.json > evidence/device-test-evidence.json 2> evidence/evidence-copy-error.txt
for phase in preflight verify; do
  adb exec-out run-as dev.wut.browser cat "files/upgrade-observations-${phase}.json" > "evidence/upgrade-observations-${phase}.json" 2> "evidence/upgrade-observations-${phase}-copy-error.txt"
done
adb shell am start -W -n dev.wut.browser/.MainActivity > evidence/launch-result.txt
# Observe a rendered fixture label, not merely an Activity launch or splash screen.
render_ready=0
for attempt in {1..15}; do
  adb shell uiautomator dump /sdcard/wut-window.xml > /dev/null 2>&1
  adb exec-out cat /sdcard/wut-window.xml > evidence/window.xml
  if python3 -c 'from pathlib import Path; s=Path("evidence/window.xml").read_text(); assert "Proof, on your device." in s or "Page lifetime" in s' 2>/dev/null; then
    render_ready=1
    break
  fi
  sleep 1
done
if [[ "$render_ready" -eq 1 ]]; then
  adb exec-out screencap -p > evidence/controlled-test-screen.png
  adb shell dumpsys meminfo dev.wut.browser > evidence/app-memory-after.txt
else
  echo 'Fixture rendering was not confirmed; no ready-state screenshot or memory sample claimed.' > evidence/screenshot-unavailable.txt
fi
adb logcat -d -v threadtime > evidence/logcat.txt
adb shell dumpsys cpuinfo > evidence/cpu-after.txt
adb shell am force-stop dev.wut.browser
exit "$test_status"
