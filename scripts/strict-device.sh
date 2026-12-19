#!/usr/bin/env bash
# Only called on a newly created emulator in the isolated branch job.
set -euo pipefail
[[ ${GITHUB_JOB:-} == strict-device && ${GITHUB_REF:-} == refs/heads/work/strict-profile-isolation ]]
ANDROID_SERIAL=$(adb get-serialno)
export ANDROID_SERIAL
[[ $ANDROID_SERIAL == emulator-* && $(adb shell getprop ro.boot.qemu | tr -d '\r') == 1 ]]
if [[ $STRICT_SUITE == upgrade ]]; then
  exec bash scripts/profile-upgrade-device-test.sh
fi
out=evidence/strict
mkdir -p "$out"
adb shell dumpsys webviewupdate > "$out/provider.txt"
head -8 "$out/provider.txt"
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
run_class() {
  local label=$1 selector=$2
  timeout 1200s adb shell am instrument -w -r -e class "dev.wut.browser.$selector" -e strict16 1 \
    dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner | tee "$out/$label.txt" || return 1
  python3 scripts/parse-instrumentation.py "$out/$label.txt" "$out/$label.xml" || return 1
  python3 -c 'import sys,xml.etree.ElementTree as E; s=E.parse(sys.argv[1]); assert len(s.findall(".//testcase"))>0 and not s.findall(".//skipped")' "$out/$label.xml"
}
status=0
run_class host 'AndroidHostDeviceTest#guestTabsKeepSeparateStorageImagesAndTapsAfterReopening' || status=1
run_class history 'SessionStoreDeviceTest#encryptedMetadataAndNavigationStateRoundTrip' || status=1
run_class session 'SessionStoreDeviceTest#malformedRetirementReferencesCannotHideBehindDiscardedTabUrls' || status=1
run_class gecko GeckoIsolationDeviceTest || status=1
run_class profiles IndependentSessionDeviceTest || status=1
adb exec-out run-as dev.wut.browser cat files/independent-session-evidence.json > "$out/profiles.json"
exit "$status"
