#!/usr/bin/env bash
# Only a fresh CI emulator; never target an owner's installed app or data.
set -euo pipefail
repo_dir=$(cd -- "$(dirname -- "$0")/.." && pwd)
cd "$repo_dir"
minutes=${WUT_ENDURANCE_MINUTES:?explicit duration required}
case "$minutes" in 1|30|60|120) ;; *) exit 2 ;; esac
out="evidence/android-endurance-$minutes"
test ! -e "$out"
mkdir -p "$out"
run_id=$(python3 -c 'import uuid; print(uuid.uuid4())')
stage=provenance
device_serial=''
owned_install=false
evidence_collected=false
original_stay_awake=''
device_adb() { command adb -s "$device_serial" "$@"; }
capture_owned_evidence() {
  if [[ "$owned_install" != true || "$evidence_collected" == true ]]; then return; fi
  (
  set +e
  mkdir -p "$out/native"
  timeout 30s adb -s "$device_serial" exec-out run-as dev.wut.browser tar -cf - "files/android-endurance/$run_id" > "$out/native-evidence.tar" 2> "$out/native-copy-error.txt"
  if [[ $? == 0 ]]; then tar -xf "$out/native-evidence.tar" -C "$out/native" --strip-components=3; fi
  timeout 30s adb -s "$device_serial" exec-out run-as dev.wut.browser tar -cf - files/independent-session-metrics > "$out/process-samples.tar" 2> "$out/process-copy-error.txt"
  timeout 20s adb -s "$device_serial" logcat -d -v threadtime > "$out/logcat.txt" 2>&1
  timeout 15s adb -s "$device_serial" shell dumpsys -t 10 thermalservice > "$out/thermal-after.txt" 2>&1
  timeout 15s adb -s "$device_serial" shell dumpsys battery > "$out/battery-after.txt" 2>&1
  exit 0
  )
  evidence_collected=true
}
finish() {
  local result=$?
  local test_result=$result
  local restore_status=not-attempted
  local restore_put_status=not-run
  local restore_get_status=not-run
  local restored_value=''
  capture_owned_evidence
  if [[ "$owned_install" == true && "$original_stay_awake" =~ ^[0-9]+$ ]]; then
    restore_status=failed
    restore_put_status=0
    timeout 15s adb -s "$device_serial" shell settings put global stay_on_while_plugged_in "$original_stay_awake" > "$out/stay-awake-restore-put.txt" 2>&1 || restore_put_status=$?
    restore_get_status=0
    timeout 15s adb -s "$device_serial" shell settings get global stay_on_while_plugged_in > "$out/stay-awake-restore-get.txt" 2>&1 || restore_get_status=$?
    if [[ "$restore_get_status" == 0 ]]; then
      restored_value=$(tr -d '\r\n' < "$out/stay-awake-restore-get.txt")
    fi
    if [[ "$restore_put_status" == 0 && "$restore_get_status" == 0 && "$restored_value" == "$original_stay_awake" ]]; then
      restore_status=passed
    elif [[ "$result" == 0 ]]; then
      result=1
    fi
  fi
  printf 'status=%s\nowned_install=%s\noriginal=%s\nreadback=%s\nput_exit=%s\nget_exit=%s\n' "$restore_status" "$owned_install" "$original_stay_awake" "$restored_value" "$restore_put_status" "$restore_get_status" > "$out/stay-awake-restore-status.txt"
  printf 'stage=%s\nexit=%s\ntest_exit=%s\nrun=%s\nowned_install=%s\nrestore_status=%s\n' "$stage" "$result" "$test_result" "$run_id" "$owned_install" "$restore_status" > "$out/host-result.txt"
  # An EXIT trap's return status does not override the original shell exit.
  # Explicitly exit so a failed required cleanup cannot leave a passing lane.
  trap - EXIT
  exit "$result"
}
trap finish EXIT
# Resolve once. No app data, logs, settings or dumpsys are read after a failed
# ownership guard. Every subsequent device command targets this exact serial.
test "${GITHUB_ACTIONS:-}" = true
stage=resolve-disposable-emulator
adb devices > "$out/adb-devices.txt"
mapfile -t candidates < <(awk 'NR>1 && NF {print $1 " " $2}' "$out/adb-devices.txt")
test "${#candidates[@]}" = 1
[[ "${candidates[0]}" =~ ^(emulator-[0-9]+)\ device$ ]]
device_serial=${BASH_REMATCH[1]}
printf '%s\n' "$device_serial" > "$out/device-serial.txt"
test "$(device_adb shell getprop ro.kernel.qemu | tr -d '\r')" = '1'
test "$(device_adb shell getprop ro.build.version.sdk | tr -d '\r')" = '37'
# A fresh emulator must not contain an existing installation. No uninstall,
# package clear, profile deletion or user-data wipe is used by this script.
device_adb shell pm list packages dev.wut.browser > "$out/preinstall-package-query.txt"
test -z "$(tr -d '\r\n' < "$out/preinstall-package-query.txt")"
sha256sum endurance-apks/*.apk > "$out/apk-sha256.txt"
git rev-parse HEAD > "$out/source-head.txt"
git rev-parse 'HEAD^{tree}' > "$out/source-tree.txt"
git ls-files -z -- app/src/main core/src/main app/build.gradle.kts core/build.gradle.kts gradle build.gradle.kts settings.gradle.kts gradle.properties > "$out/product-paths.nul"
python3 - "$out" <<'PY'
import hashlib,json,subprocess,sys
from pathlib import Path
out=Path(sys.argv[1]);paths=out.joinpath('product-paths.nul').read_bytes().decode().split('\0')
rows=[]
for name in filter(None,paths):
 data=Path(name).read_bytes()
 baseline=subprocess.check_output(['git','show','f878fd6e770963c336ff9739f97ca1493b086d7b:'+name])
 assert data==baseline,name
 rows.append(dict(path=name,bytes=len(data),sha256=hashlib.sha256(data).hexdigest()))
out.joinpath('unchanged-v013-product.json').write_text(json.dumps(rows,indent=2)+'\n')
PY
stage=install-owned-test-pair
device_adb install endurance-apks/app-debug.apk
owned_install=true
device_adb install endurance-apks/app-debug-androidTest.apk
device_adb shell getprop ro.build.fingerprint > "$out/device-fingerprint.txt"
device_adb shell dumpsys webviewupdate > "$out/webview-provider.txt"
device_adb shell cat /proc/meminfo > "$out/device-memory.txt"
timeout 15s adb -s "$device_serial" shell dumpsys -t 10 thermalservice > "$out/thermal-before.txt" 2>&1 || true
timeout 15s adb -s "$device_serial" shell dumpsys battery > "$out/battery-before.txt" 2>&1 || true
# Explicit foreground-lab power configuration on the now-owned disposable AVD.
# Record and restore the native setting; clocks and visibility APIs are untouched.
original_stay_awake=$(device_adb shell settings get global stay_on_while_plugged_in | tr -d '\r')
[[ "$original_stay_awake" =~ ^[0-9]+$ ]]
printf '%s\n' "$original_stay_awake" > "$out/stay-awake-before.txt"
device_adb shell svc power stayon true > "$out/stay-awake-command.txt"
device_adb shell settings get global stay_on_while_plugged_in > "$out/stay-awake-during.txt"
test "$(tr -d '\r\n' < "$out/stay-awake-during.txt")" = 7
stage=actual-duration
runner_status=0
timeout "$((minutes * 60 + 900))s" adb -s "$device_serial" shell am instrument -w -r \
  -e class dev.wut.browser.OwnedEnduranceDeviceTest \
  -e wutOwnedEndurance true -e wutDurationMinutes "$minutes" -e wutEnduranceRun "$run_id" \
  dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner 2>&1 | tee "$out/instrumentation-raw.txt" || runner_status=$?
parser_status=0
python3 scripts/parse-instrumentation.py "$out/instrumentation-raw.txt" "$out/android-tests.xml" || parser_status=$?
# Collect native evidence before checking a failing exit or an assertion result.
capture_owned_evidence
if [[ "$runner_status" != 0 ]]; then exit "$runner_status"; fi
if [[ "$parser_status" != 0 ]]; then exit "$parser_status"; fi
stage=verify-native-evidence
python3 scripts/verify-android-endurance.py "$out/native" "$minutes" "$run_id"
stage=complete
