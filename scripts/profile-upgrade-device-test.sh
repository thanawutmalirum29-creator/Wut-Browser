#!/usr/bin/env bash
# Settled same-source profile persistence: candidate -> fresh process -> install-r candidate + 1.
# Use a disposable emulator with no installed package newer than the candidate. This script never
# downgrades, uninstalls or clears app data; callers must order other version tests explicitly.
set -euo pipefail
repo_dir=$(cd -- "$(dirname -- "$0")/.." && pwd)
cd "$repo_dir"
read -r _ _ _ version code next_code < <(python3 scripts/android_versions.py)
out=evidence/profile-upgrade
mkdir -p "$out"
run_token=$(python3 -c 'import uuid; print(uuid.uuid4().hex)')
serial=$(adb get-serialno)
case "$serial" in
  emulator-*) ;;
  *) printf '%s\n' 'Profile upgrade requires a disposable emulator.' >&2; exit 1 ;;
esac
adb_device() { command adb -s "$serial" "$@"; }
test "$(adb_device shell getprop ro.kernel.qemu | tr -d '\r')" = 1 || test "$(adb_device shell getprop ro.boot.qemu | tr -d '\r')" = 1
stage=initialization
python3 - "$out" "$run_token" "$serial" <<'PY'
import json, sys, time
from pathlib import Path
from scripts.android_versions import CODE, NEXT_CODE
out, token, serial = sys.argv[1:]
Path(out, 'result.json').write_text(json.dumps({
    'status': 'running', 'runToken': token, 'serial': serial,
    'startedEpochMs': int(time.time() * 1000), 'beforeVersionCode': CODE, 'afterVersionCode': NEXT_CODE,
    'scope': 'Eight independent same-origin profiles, settled data, real process stop, same-source debug install-r',
    'uninstallOrDataClearBetweenPhases': False, 'downgradeUsed': False,
}, indent=2) + '\n')
Path(out, 'conditions.json').write_text(json.dumps({
    'ownedRetainedProfiles': 8, 'closedRetainedProfiles': 1,
    'persistentStores': ['cookie', 'local', 'indexed', 'cache', 'serviceWorker'],
    'seedRunnerInitialDelayMs': 30000, 'seedRunnerPostTestTeardownGraceMs': 30000,
    'basis': 'Chromium124 CacheStorage foreground index delay20050ms/background flush150ms; AndroidX Test1.7 DelayInjector',
    'nativeStorageFlushAcknowledgementAvailable': False, 'immediateCrashDurabilityClaimed': False,
    'freshProcessPreflightRequired': True, 'canonicalCapabilitiesRequiredWithoutSkips': True,
    'sessionStorageAndDocumentContinuityRequired': False,
    'readbacksRegisterSeedOrCreateMissingStores': False,
    'target': 'Disposable debug package; production signing/source-version migration are separate gates',
    'networkFixtureTrustEnabled': False,
}, indent=2) + '\n')
PY

collect_private_evidence() {
  for name in checkpoint seed preflight verify; do
    if adb_device shell run-as dev.wut.browser test -f "files/profile-upgrade-$name.json" >/dev/null 2>&1; then
      adb_device exec-out run-as dev.wut.browser cat "files/profile-upgrade-$name.json" \
        > "$out/$name.json" 2> "$out/$name-copy-error.txt" || true
    fi
  done
}
finish() {
  local status=$?
  set +e
  collect_private_evidence
  adb_device logcat -d -v threadtime > "$out/logcat.txt" 2> "$out/logcat-error.txt"
  python3 - "$out" "$run_token" "$status" "$stage" <<'PY'
import json, sys, time
from pathlib import Path
out, token, exit_code, stage = sys.argv[1:]
path = Path(out, 'result.json')
value = json.loads(path.read_text())
assert value['runToken'] == token
if int(exit_code) != 0 or value.get('status') != 'passed':
    value.update(status='failed', failedStage=stage, exitCode=int(exit_code))
value['finishedEpochMs'] = int(time.time() * 1000)
path.write_text(json.dumps(value, indent=2) + '\n')
PY
  return "$status"
}
trap finish EXIT

source_manifest() {
  python3 - "$1" <<'PY'
import hashlib, json, subprocess, sys
from pathlib import Path
paths = set()
for root in (Path('app/src'), Path('core/src'), Path('gradle')):
    paths.update(path for path in root.rglob('*') if path.is_file())
paths.update(Path(name) for name in (
    'build.gradle.kts', 'settings.gradle.kts', 'gradle.properties',
    'app/build.gradle.kts', 'core/build.gradle.kts',
    'scripts/profile-upgrade-device-test.sh', 'scripts/android_versions.py',
) if Path(name).is_file())
rows = [{'path': path.as_posix(), 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}
        for path in sorted(paths)]
canonical = json.dumps(rows, sort_keys=True, separators=(',', ':')).encode()
Path(sys.argv[1]).write_text(json.dumps({
    'gitHead': subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip(),
    'sourceSha256': hashlib.sha256(canonical).hexdigest(), 'files': rows,
}, indent=2) + '\n')
PY
}

stage=build-code${code}
source_manifest "$out/source-before-seed.json"
if [[ "${WUT_ANDROID_INPUTS:-}" == 1 ]]; then
  python3 scripts/android_inputs.py install plain
else
  bash ./gradlew --no-daemon --console=plain -PwutVersionCode="$code" -PwutVersionName="$version" \
  :app:assembleDebug :app:assembleDebugAndroidTest
fi
baseline_apk=app/build/outputs/apk/debug/app-debug.apk
test_apk=app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
cp app/build/outputs/apk/debug/output-metadata.json "$out/baseline-output-metadata.json"
baseline_sha=$(sha256sum "$baseline_apk" | awk '{print $1}')
test_sha=$(sha256sum "$test_apk" | awk '{print $1}')
python3 scripts/verify-network-fixture-packaging.py "$baseline_apk" --expect-fixtures no \
  --test-apk "$test_apk" > "$out/baseline-packaging.json"
stage=install-code${code}
adb_device install -r "$baseline_apk" > "$out/install-code${code}.txt"
adb_device install -r "$test_apk" > "$out/install-test.txt"
adb_device shell dumpsys package dev.wut.browser > "$out/package-code${code}.txt"
adb_device shell dumpsys webviewupdate > "$out/webview-provider.txt"

run_phase() {
  local phase=$1
  echo "Profile upgrade · starting $phase"
  local method=$2
  local expected_sha=$3
  local previous_pid=$4
  stage="phase-$phase"
  if [[ "$phase" == seed ]]; then
    # Native caches have no public durable flush API. The runner's bounded seed-only
    # post-test grace applies after Activity teardown; fresh-process readback is still mandatory.
    set -- -e delay_msec 30000
  else
    set --
  fi
  timeout 480s adb -s "$serial" shell am instrument -w -r "$@" \
    -e class "dev.wut.browser.ProfileUpgradeDeviceTest#$method" \
    -e profileUpgradeSeedCode "$code" -e profileUpgradePhase "$phase" -e profileUpgradeRun "$run_token" \
    -e profileUpgradeArtifactSha "$expected_sha" -e profileUpgradeStoppedPid "$previous_pid" \
    dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner > "$out/$phase-raw.txt" 2>&1
  python3 scripts/parse-instrumentation.py "$out/$phase-raw.txt" "$out/$phase-junit.xml"
  collect_private_evidence
  python3 - "$out" "$phase" "$run_token" "$expected_sha" <<'PY'
import json, sys
from pathlib import Path
out, phase, token, expected_sha = sys.argv[1:]
summary = json.loads(Path(out, phase + '-junit.json').read_text())
assert summary['passed'] == 1 and summary['failed'] == 0 and summary['skipped'] == 0, summary
value = json.loads(Path(out, phase + '.json').read_text())
assert value['status'] == 'passed' and value['phase'] == phase and value['runToken'] == token, value
assert value['multiProfileSupported'] and value['serviceWorkerSupported']
assert value['installedApkSha256'] == expected_sha
assert value['ownedProfileCount'] == 8 and len(value['profiles']) == 8
assert value['originalMetadataPreserved']
PY
}

stop_observed_process() {
  local label=$1
  stage="process-stop-$label"
  # This relaunch restores the tab list. It supplies a directly observed PID
  # even when AndroidJUnitRunner already terminated its instrumentation target process.
  adb_device shell am start -W -n dev.wut.browser/.MainActivity > "$out/$label-launch.txt"
  stopped_pid=
  for attempt in {1..50}; do
    stopped_pid=$(adb_device shell pidof dev.wut.browser | tr -d '\r' || true)
    if [[ "$stopped_pid" =~ ^[0-9]+$ ]]; then break; fi
    sleep 0.1
  done
  [[ "$stopped_pid" =~ ^[0-9]+$ ]]
  adb_device shell dumpsys activity processes > "$out/$label-processes-before.txt"
  adb_device shell am force-stop dev.wut.browser
  after_pid=$(adb_device shell pidof dev.wut.browser | tr -d '\r' || true)
  python3 - "$out" "$label" "$stopped_pid" "$after_pid" <<'PY'
import json, sys, time
from pathlib import Path
out, label, before, after = sys.argv[1:]
assert before.strip().isdigit(), before
assert not after.strip(), after
Path(out, label + '-process-stop.json').write_text(json.dumps({
    'operation': 'adb shell am force-stop dev.wut.browser',
    'beforePid': int(before), 'afterPid': None, 'timestampEpochMs': int(time.time() * 1000),
    'scope': 'Observed explicit process stop; no actual Android low-memory kill claimed',
}, indent=2) + '\n')
PY
}

run_phase seed seedIndependentProfiles "$baseline_sha" 0
stop_observed_process before-preflight
run_phase preflight verifyIndependentProfilesBeforeUpgrade "$baseline_sha" "$stopped_pid"

stage=build-code${next_code}
source_manifest "$out/source-before-update.json"
python3 - "$out" <<'PY'
import json, sys
from pathlib import Path
out = Path(sys.argv[1])
before = json.loads((out / 'source-before-seed.json').read_text())
after = json.loads((out / 'source-before-update.json').read_text())
assert before['sourceSha256'] == after['sourceSha256'], 'Source changed between seed and candidate builds'
PY
if [[ "${WUT_ANDROID_INPUTS:-}" == 1 ]]; then
  python3 scripts/android_inputs.py install plain-next
else
  bash ./gradlew --no-daemon --console=plain -PwutVersionCode="$next_code" -PwutVersionName="$version" :app:assembleDebug
fi
cp app/build/outputs/apk/debug/output-metadata.json "$out/candidate-output-metadata.json"
candidate_sha=$(sha256sum "$baseline_apk" | awk '{print $1}')
python3 scripts/verify-network-fixture-packaging.py "$baseline_apk" --expect-fixtures no \
  > "$out/candidate-packaging.json"
stop_observed_process before-install
stage=install-code${next_code}
adb_device install -r "$baseline_apk" > "$out/install-r-code${next_code}.txt"
adb_device shell dumpsys package dev.wut.browser > "$out/package-code${next_code}.txt"
run_phase verify verifyIndependentProfilesAfterUpgrade "$candidate_sha" "$stopped_pid"

stage=validate-complete-evidence
python3 - "$out" "$run_token" "$baseline_sha" "$candidate_sha" "$test_sha" <<'PY'
import hashlib, json, sys
from pathlib import Path
out, token, baseline_sha, candidate_sha, test_sha = sys.argv[1:]
root = Path(out)
phase = {name: json.loads((root / (name + '.json')).read_text()) for name in ('seed', 'preflight', 'verify')}
checkpoint_bytes = (root / 'checkpoint.json').read_bytes()
checkpoint_sha = hashlib.sha256(checkpoint_bytes).hexdigest()
checkpoint = json.loads(checkpoint_bytes)
assert checkpoint['runToken'] == token
assert len({value['pid'] for value in phase.values()}) == 3
from scripts.android_versions import CODE, NEXT_CODE
assert [phase[name]['installedVersionCode'] for name in phase] == [CODE, CODE, NEXT_CODE]
assert phase['seed']['installedApkSha256'] == phase['preflight']['installedApkSha256'] == baseline_sha
assert phase['verify']['installedApkSha256'] == candidate_sha
assert baseline_sha != candidate_sha
assert phase['seed']['seedCheckpointSha256'] == checkpoint_sha
expected = {row['profileId']: row for row in checkpoint['profiles']}
assert len(expected) == 8 and 'Default' not in expected
for name in ('preflight', 'verify'):
    value = phase[name]
    assert value['runToken'] == token and value['status'] == 'passed'
    assert value['freshProcessVerified'] and value['noStorageReseedDuringReadback']
    assert value['immutableCheckpointSha256'] == checkpoint_sha
    assert {row['profileId'] for row in value['profiles']} == set(expected)
    for row in value['profiles']:
        assert row['nativeProfileId'] == row['profileId'] and row['readOnlyStorageOperation']
        assert all(row['storage'][key] == expected[row['profileId']]['marker']
                   for key in ('cookie', 'local', 'indexed', 'cache', 'serviceWorker'))
        worker = row['storage']['worker']
        assert worker['fetchHandled'] and worker['challenge'] == worker['replyChallenge']
    retirement = value['retirement']
    assert retirement['profileId'] == checkpoint['retirement']['profileId']
    assert retirement['seedToken'] == checkpoint['retirement']['token']
    assert retirement['nativeAbsent'] and retirement['appRegistryAbsent'] and retirement['pendingIntentRemoved']
    unknown = value['unknownNativeProfile']
    assert unknown['profileId'] == checkpoint['unknownNativeProfile']['profileId']
    assert unknown['nativePresent'] and unknown['appRegistryAbsent'] and unknown['cookieRetained']
result = json.loads((root / 'result.json').read_text())
result.update(status='passed', baselineApkSha256=baseline_sha, candidateApkSha256=candidate_sha,
              testApkSha256=test_sha, sourceSha256=json.loads((root / 'source-before-seed.json').read_text())['sourceSha256'],
              checkpointSha256=checkpoint_sha, ownedProfileCount=8, retainedClosedProfiles=1,
              exactProfileIdsPreserved=True, allFivePersistentMarkersPreserved=True,
              pendingRetirementCompletedInFreshProcess=True, unknownNativeProfilePreserved=True,
              originalTabAndProfileMetadataPreserved=True, temporaryPageContinuityClaimed=False,
              phasePids={name: value['pid'] for name, value in phase.items()})
(root / 'result.json').write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps(result, indent=2))
PY

