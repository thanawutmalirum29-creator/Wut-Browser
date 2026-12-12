#!/usr/bin/env bash
set -uo pipefail
mkdir -p evidence
adb shell getprop ro.build.fingerprint > evidence/device-fingerprint.txt
adb shell dumpsys webviewupdate > evidence/webview-provider.txt
adb shell dumpsys meminfo > evidence/device-memory-before.txt
adb logcat -c
bash ./gradlew --no-daemon --console=plain :app:connectedDebugAndroidTest
test_status=$?
if [[ "$test_status" -eq 0 ]]; then
  bash scripts/upgrade-device-test.sh
  test_status=$?
fi
adb logcat -d -v threadtime > evidence/logcat.txt
adb shell dumpsys meminfo dev.wut.browser > evidence/app-memory-after.txt
adb shell dumpsys cpuinfo > evidence/cpu-after.txt
adb exec-out run-as dev.wut.browser cat files/device-test-evidence.json > evidence/device-test-evidence.json 2> evidence/evidence-copy-error.txt
adb shell am start -n dev.wut.browser/.MainActivity
adb exec-out screencap -p > evidence/controlled-test-screen.png
adb shell am force-stop dev.wut.browser
exit "$test_status"
