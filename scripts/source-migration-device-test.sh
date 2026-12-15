#!/usr/bin/env bash
set -euo pipefail

# Run only on a disposable test device. All existing evidence must be copied before this
# script resets these two application packages; no other device packages or files are reset.
read -r baseline_sha baseline_name baseline_code candidate_name candidate_code _ < <(python3 scripts/android_versions.py)
evidence_dir="$PWD/evidence/source-migration"
input_dir="$PWD/app/build/source-migration-input"
temp_dir=$(mktemp -d)
baseline_dir="$temp_dir/baseline"
mkdir -p "$evidence_dir"

cleanup() {
  adb exec-out run-as dev.wut.browser cat files/upgrade-checkpoint.json > "$evidence_dir/baseline-checkpoint.json" 2> "$evidence_dir/checkpoint-copy-error.txt" || true
  adb exec-out run-as dev.wut.browser cat files/upgrade-observations-preflight.json > "$evidence_dir/baseline-preflight-observations.json" 2> "$evidence_dir/preflight-copy-error.txt" || true
  adb exec-out run-as dev.wut.browser cat files/source-migration-observations.json > "$evidence_dir/observations.json" 2> "$evidence_dir/observations-copy-error.txt" || true
  adb shell df -h /data > "$evidence_dir/device-disk-after.txt" || true
  adb logcat -d -v threadtime > "$evidence_dir/logcat.txt" || true
  if [[ -d "$baseline_dir" ]]; then git worktree remove --force "$baseline_dir" || true; fi
  rmdir "$temp_dir" 2>/dev/null || true
}
trap cleanup EXIT

test -f "$input_dir/app-debug.apk"
test -f "$input_dir/app-debug-androidTest.apk"
if [[ "${WUT_ANDROID_INPUTS:-}" == 1 ]]; then
  published="$PWD/app/build/device-inputs/published"
  baseline_apk="$published/app-debug.apk"
  baseline_test_apk="$published/app-debug-androidTest.apk"
  baseline_meta="$published/output-metadata.json"
else
  git fetch --no-tags --depth=1 origin "$baseline_sha"
  git worktree add --detach "$baseline_dir" FETCH_HEAD
  observed_baseline=$(git -C "$baseline_dir" rev-parse HEAD)
  test "$observed_baseline" = "$baseline_sha"
  (
    cd "$baseline_dir"
    bash ./gradlew --no-daemon --console=plain :app:assembleDebug :app:assembleDebugAndroidTest
  ) > "$evidence_dir/baseline-build.log" 2>&1
  baseline_apk="$baseline_dir/app/build/outputs/apk/debug/app-debug.apk"
  baseline_test_apk="$baseline_dir/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk"
  baseline_meta="$baseline_dir/app/build/outputs/apk/debug/output-metadata.json"
fi
wut_sdk_root="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
wut_apksigner="$wut_sdk_root/build-tools/36.0.0/apksigner"
"$wut_apksigner" verify --verbose --print-certs "$baseline_apk" > "$evidence_dir/baseline-apk-signature.txt"
"$wut_apksigner" verify --verbose --print-certs "$input_dir/app-debug.apk" > "$evidence_dir/network-apk-signature.txt"
cp "$baseline_meta" "$evidence_dir/baseline-apk-metadata.json"
cp "$input_dir/output-metadata.json" "$evidence_dir/network-apk-metadata.json"
python3 - "$evidence_dir" "$baseline_sha" "$(git rev-parse HEAD)" "$baseline_apk" "$input_dir/app-debug.apk" <<'PY'
import hashlib,json,re,sys,time
from pathlib import Path
out=Path(sys.argv[1])
def signer(name):
    values=re.findall(r'^Signer #\d+ certificate SHA-256 digest: (\S+)$',(out/name).read_text(),re.M)
    assert values, f'Missing verified signing digest in {name}'
    return sorted(values)
before=signer('baseline-apk-signature.txt'); after=signer('network-apk-signature.txt')
assert before==after, 'Baseline and network APKs must use the same debug signing certificate'
old=json.loads((out/'baseline-apk-metadata.json').read_text())['elements'][0]
new=json.loads((out/'network-apk-metadata.json').read_text())['elements'][0]
from scripts.android_versions import BASELINE_CODE, BASELINE_VERSION, CODE, VERSION
assert old['versionCode']==BASELINE_CODE and old['versionName']==BASELINE_VERSION, old
assert new['versionCode']==CODE and new['versionName']==VERSION, new
record={'baselineSource':sys.argv[2], 'networkSource':sys.argv[3],
        'baselineApkSha256':hashlib.sha256(Path(sys.argv[4]).read_bytes()).hexdigest(),
        'networkApkSha256':hashlib.sha256(Path(sys.argv[5]).read_bytes()).hexdigest(),
        'matchingDebugSignerSha256':before, 'beforeVersionCode':old['versionCode'],
        'afterVersionCode':new['versionCode'], 'timestampEpochMs':int(time.time()*1000),
        'scope':f'Published v{BASELINE_VERSION} source to v{VERSION} install-r on a disposable emulator',
        'currentAppTestTrust':'Explicit loopback-only debug fixture configuration; released APK uses platform trust',
        'baselineProductionAndTestSourcesUnmodified':True,
        'seedDurabilityProbe':{'liveFixtureSettleMs':10000, 'runnerDelayArgumentMs':30000,
            'runnerInitialDelayMs':30000, 'postTestTeardownGraceMs':30000,
            'reason':'Chromium 124 index writes can be delayed20.05s and Activity-stop flushing is asynchronous; this is a test condition, not a cache durability guarantee'}}
(out/'provenance.json').write_text(json.dumps(record,indent=2))
PY

run_phase() {
  local phase="$1"
  echo "Published source migration · starting $phase"
  local method="$2"
  local name="$3"
  local output="$evidence_dir/${name}.txt"
  local extra=()
  # AndroidX Test 1.7.0 DelayInjector waits before the run and after testFinished. The
  # seed still has its original 10s live-fixture wait; 30s after teardown keeps native IO
  # alive before instrumentation kills the process. All four storage assertions remain.
  if [[ "$phase" == seed ]]; then extra=(-e delay_msec 30000); fi
  if [[ "$phase" == source-migration ]]; then
    extra=(-e baselineName "$baseline_name" -e baselineCode "$baseline_code" -e candidateName "$candidate_name" -e candidateCode "$candidate_code")
  fi
  adb shell am instrument -w -r "${extra[@]}" -e class "dev.wut.browser.UpgradeDeviceTest#${method}" -e upgradePhase "$phase" \
    dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner > "$output"
  python3 scripts/parse-instrumentation.py "$output" "$evidence_dir/${name}.xml"
  python3 -c 'import json,sys; r=json.load(open(sys.argv[1])); assert r["passed"]==1 and r["skipped"]==0, r' "$evidence_dir/${name}.json"
}

adb shell am force-stop dev.wut.browser
adb uninstall dev.wut.browser.test || true
adb uninstall dev.wut.browser || true
adb install "$baseline_apk"
adb install "$baseline_test_apk"
adb shell df -h /data > "$evidence_dir/device-disk-before-seed.txt"
run_phase seed seedUpgradeData baseline-seed
run_phase preflight verifySeedBeforeUpgrade baseline-preflight
adb exec-out run-as dev.wut.browser cat files/upgrade-checkpoint.json > "$evidence_dir/baseline-checkpoint.json"
adb exec-out run-as dev.wut.browser cat files/upgrade-observations-preflight.json > "$evidence_dir/baseline-preflight-observations.json"
# No uninstall, clear or reset is allowed between this seed and the network-version verification.
adb install -r "$input_dir/app-debug.apk"
adb install -r "$input_dir/app-debug-androidTest.apk"
run_phase source-migration verifyBaselineSourceMigration network-verify
