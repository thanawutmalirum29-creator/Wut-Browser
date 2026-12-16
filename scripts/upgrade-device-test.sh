#!/usr/bin/env bash
set -euo pipefail
mkdir -p evidence
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk

run_phase() {
  local phase="$1"
  echo "Same-source upgrade · starting $phase"
  local method="$2"
  local output="evidence/upgrade-${phase}.txt"
  local runner_args=()
  # AndroidJUnitRunner normally kills the target process immediately after testFinished.
  # The failed run killed it 57 ms after Activity destruction, before Chromium 124's
  # asynchronous background CacheStorage index flush (150 ms) could be assumed complete.
  # Keep the seed process alive across the provider's longest foreground index delay
  # (20,050 ms) plus scheduling margin. AndroidX DelayInjector applies this 30s grace
  # AFTER the test/Activity teardown, as well as before the run; it is not a flush API.
  # Seed readback, a separate process preflight and all four post-upgrade stores remain
  # mandatory. This tests settled data, not crash durability of a just-completed write.
  if [[ "$phase" == seed ]]; then runner_args=(-e delay_msec 30000); fi
  adb shell am instrument -w -r "${runner_args[@]}" -e class "dev.wut.browser.UpgradeDeviceTest#${method}" -e upgradePhase "$phase" dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner > "$output"
  python3 scripts/parse-instrumentation.py "$output" "evidence/upgrade-${phase}.xml"
  python3 -c 'import json,sys; r=json.load(open(sys.argv[1])); assert r["passed"] == 1 and r["skipped"] == 0, r' "evidence/upgrade-${phase}.json"
}

python3 - <<'PY'
import json
from pathlib import Path
Path('evidence/upgrade-test-conditions.json').write_text(json.dumps({
    'scope': 'Settled owned fixture, explicit process death, then install-r',
    'seedRunnerInitialDelayMs': 30000,
    'seedRunnerPostTestTeardownGraceMs': 30000,
    'basis': 'Chromium 124 CacheStorage foreground index delay 20050 ms; async background flush 150 ms; AndroidX Test 1.7.0 DelayInjector',
    'nativeFlushAcknowledgementAvailable': False,
    'seedReadbackRequired': True,
    'freshProcessPreflightRequired': True,
    'allFourStorageAssertionsRequired': True,
    'immediateCrashDurabilityClaimed': False,
}, indent=2) + '\n')
PY
run_phase seed seedUpgradeData
adb exec-out run-as dev.wut.browser cat files/upgrade-observations-seed.json > evidence/upgrade-observations-seed.json
# Relaunch the production Activity, observe the controlled fixture, then explicitly stop the
# entire app process from outside instrumentation. This is a process-death check, not a claim
# that the Android low-memory killer was exercised.
adb shell am start -W -n dev.wut.browser/.MainActivity > evidence/process-restart-launch.txt
python3 scripts/select-upgrade-tab.py
ready=0
for attempt in {1..20}; do
  adb shell uiautomator dump /sdcard/wut-process-window.xml > /dev/null 2>&1
  adb exec-out cat /sdcard/wut-process-window.xml > evidence/process-restart-window.xml
  if python3 -c 'from pathlib import Path; s=Path("evidence/process-restart-window.xml").read_text(); assert "Proof, on your device." in s or "Page lifetime" in s' 2>/dev/null; then
    ready=1
    break
  fi
  sleep 1
done
if [[ "$ready" -ne 1 ]]; then
  echo 'Process-restart test could not confirm a rendered controlled fixture.' >&2
  exit 1
fi
before_pid=$(adb shell pidof dev.wut.browser | tr -d '\r')
adb shell dumpsys activity processes > evidence/processes-before-stop.txt
adb exec-out screencap -p > evidence/process-restart-before.png
adb shell am force-stop dev.wut.browser
after_pid=$(adb shell pidof dev.wut.browser | tr -d '\r' || true)
python3 - "$before_pid" "$after_pid" <<'PY'
import json, sys, time
from pathlib import Path
before, after = sys.argv[1:]
assert before.strip().isdigit(), f'Expected one live main-process PID, got {before!r}'
assert not after.strip(), f'App process is still running after force-stop: {after!r}'
Path('evidence/process-restart.json').write_text(json.dumps({
    'operation': 'adb shell am force-stop dev.wut.browser',
    'beforePid': int(before), 'afterPid': None, 'fixtureRenderingConfirmed': True,
    'timestampEpochMs': int(time.time() * 1000),
    'scope': 'Explicit host-controlled process stop; not an actual OS low-memory kill',
}, indent=2))
PY
# A fresh app process must prove seed durability before an APK replacement is attempted.
run_phase preflight verifySeedBeforeUpgrade
next_version=$(python3 - <<'PY'
import json
from pathlib import Path
metadata = json.loads(Path('app/build/outputs/apk/debug/output-metadata.json').read_text())
print(int(metadata['elements'][0]['versionCode']) + 1)
PY
)
if [[ "${WUT_ANDROID_INPUTS:-}" == 1 ]]; then
  python3 scripts/android_inputs.py install fixture-next
else
  bash ./gradlew --no-daemon --console=plain :app:assembleDebug -PwutNetworkFixtures=true -PwutVersionCode="$next_version"
fi
adb install -r app/build/outputs/apk/debug/app-debug.apk
sha256sum app/build/outputs/apk/debug/app-debug.apk | cut -d" " -f1 > evidence/upgrade-candidate.sha256
run_phase verify verifyUpgradeData
