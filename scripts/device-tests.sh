#!/usr/bin/env bash
set -uo pipefail
mkdir -p evidence
adb shell getprop ro.build.fingerprint > evidence/device-fingerprint.txt
adb shell dumpsys webviewupdate > evidence/webview-provider.txt
adb shell dumpsys meminfo > evidence/device-memory-before.txt
adb logcat -c
# AGP's connected-test UTP runner uninstalls target/test packages after execution. Run the
# same AndroidJUnitRunner directly so evidence and storage survive for collection.
bash ./gradlew --no-daemon --console=plain -PwutNetworkFixtures=true :app:assembleDebug :app:assembleDebugAndroidTest || exit $?
python3 scripts/verify-network-fixture-packaging.py app/build/outputs/apk/debug/app-debug.apk --expect-fixtures yes --test-apk app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk > evidence/network-fixture-packaging.json || exit $?
cp app/build/generated/networkFixtures/testAssets/network-fixtures/provenance.json evidence/network-fixture-pki.json
adb install -r app/build/outputs/apk/debug/app-debug.apk || exit $?
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk || exit $?
# Clear only prior test evidence, never cookies, profile data or user metadata. The
# per-test recorder merges JSON, so stale passing keys must not survive a suite rerun.
adb shell run-as dev.wut.browser rm -f files/network-test-evidence.json files/device-test-evidence.json files/localization-evidence.json || exit $?
mkdir -p app/build/source-migration-input
cp app/build/outputs/apk/debug/app-debug.apk app/build/source-migration-input/app-debug.apk
cp app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk app/build/source-migration-input/app-debug-androidTest.apk
cp app/build/outputs/apk/debug/output-metadata.json app/build/source-migration-input/output-metadata.json
printf 'Wut Browser controlled upload fixture\nNo player data.\n' > evidence/wut-upload-fixture.txt
adb push evidence/wut-upload-fixture.txt /sdcard/Download/wut-upload-fixture.txt || exit $?
python3 scripts/collect-process-metrics.py --out evidence/process-metrics --interval-seconds 10 &
metrics_pid=$!
stop_metrics() {
  kill -TERM "$metrics_pid" 2>/dev/null || true
  wait "$metrics_pid" 2>/dev/null || true
}
trap stop_metrics EXIT
adb shell am instrument -w -r -e wutUploadFixture true dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner > evidence/instrumentation-raw.txt
python3 scripts/parse-instrumentation.py evidence/instrumentation-raw.txt evidence/android-tests.xml
test_status=$?
mkdir -p evidence/localization
adb exec-out run-as dev.wut.browser cat files/localization-evidence.json > evidence/localization/evidence.json 2> evidence/localization/copy-error.txt
for language in en th; do
  for suffix in '' -menu -failure; do
    for extension in png xml; do
      if adb shell run-as dev.wut.browser test -f "files/localization-${language}${suffix}.${extension}"; then
        adb exec-out run-as dev.wut.browser cat "files/localization-${language}${suffix}.${extension}" > "evidence/localization/${language}${suffix}.${extension}"
      fi
    done
  done
done
if [[ "$test_status" -eq 0 ]]; then
  python3 -c 'import json; r=json.load(open("evidence/localization/evidence.json")); rows=r.get("languages", []); assert r.get("status") == "passed" and r.get("originalSessionRestored") is True; assert len(rows) == 2 and {x.get("language") for x in rows} == {"en", "th"}; assert all(x.get("status") == "passed" and x.get("persistedLanguage") == x.get("language") and x.get("restoredLanguage") == x.get("language") for x in rows)' || test_status=1
fi
adb exec-out run-as dev.wut.browser cat files/network-test-evidence.json > evidence/network-test-evidence.json 2> evidence/network-evidence-copy-error.txt
if [[ "$test_status" -eq 0 ]]; then
  python3 -c 'import json; r=json.load(open("evidence/network-test-evidence.json")); required=("https_wss_route_changes", "profile_storage_route_changes", "subresource_failure", "untrusted_tls", "tls_subresource_failure", "manual_proxy_no_fallback", "native_tls_diagnostic", "native_untrusted_tls", "diagnostic_cancellation", "updater_proxy_route", "updater_cancellation", "saved_unavailable_route"); assert all(r.get(k, {}).get("status") == "passed" for k in required), {k:r.get(k, {}).get("status", "missing") for k in required}' || test_status=1
fi
mkdir -p evidence/network-tls-error
for extension in png xml; do
  if adb shell run-as dev.wut.browser test -f "files/network-untrusted-main-error.${extension}"; then
    adb exec-out run-as dev.wut.browser cat "files/network-untrusted-main-error.${extension}" > "evidence/network-tls-error/main-error.${extension}"
  fi
done
mkdir -p evidence/file-picker
for label in cancel-open cancel-final select-open select-final; do
  for extension in png xml; do
    if adb shell run-as dev.wut.browser test -f "files/picker-${label}.${extension}"; then
      adb exec-out run-as dev.wut.browser cat "files/picker-${label}.${extension}" > "evidence/file-picker/${label}.${extension}"
    fi
  done
done
adb exec-out run-as dev.wut.browser cat files/device-test-evidence.json > evidence/main-suite-metrics.json 2> evidence/main-suite-copy-error.txt
if [[ "$test_status" -eq 0 ]]; then
  python3 -c 'import json; data=json.load(open("evidence/main-suite-metrics.json")); assert "tabs_and_switches" in data' || test_status=1
fi
if [[ "$test_status" -eq 0 ]]; then
  bash scripts/upgrade-device-test.sh
  test_status=$?
fi
adb exec-out run-as dev.wut.browser cat files/device-test-evidence.json > evidence/device-test-evidence.json 2> evidence/evidence-copy-error.txt
for phase in seed preflight verify; do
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
if [[ "$test_status" -eq 0 ]]; then
  # Main-suite, same-source upgrade, screenshots and private data evidence are already copied.
  bash scripts/source-migration-device-test.sh
  test_status=$?
fi
if [[ "$test_status" -eq 0 && "${WUT_REAL_GAME_SMOKE:-0}" == 1 ]]; then
  # External availability is reported separately; it must not rewrite controlled-suite results.
  if ! bash scripts/official-game-smoke.sh; then
    echo 'Optional official-page smoke could not confirm the load. See its separate evidence; login/gameplay were not tested.' >&2
  fi
fi
exit "$test_status"
