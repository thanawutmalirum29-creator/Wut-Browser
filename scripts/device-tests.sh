#!/usr/bin/env bash
# Canonical API37.0 suite. Preserve every phase before the explicit disposable reset.
set -euo pipefail
repo_dir=$(cd -- "$(dirname -- "$0")/.." && pwd)
cd "$repo_dir"
read -r _ _ baseline_code _ code next_code < <(python3 scripts/android_versions.py)
lane=${WUT_API37_LANE:-canonical}
selectors=$(python3 scripts/android_shards.py selectors "$lane")
serial=$(adb get-serialno)
[[ "$serial" == emulator-* ]]
export ANDROID_SERIAL="$serial"
test "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1 || test "$(adb shell getprop ro.boot.qemu | tr -d '\r')" = 1
if [[ "$lane" != canonical ]]; then
  # Each shadow lane gets its own fresh emulator and evidence directory.
  # Do not uninstall a pre-existing package to make the check pass.
  test ! -e evidence
  test -z "$(adb shell pm path dev.wut.browser | tr -d '\r')"
  test -z "$(adb shell pm path dev.wut.browser.test | tr -d '\r')"
fi
out=evidence
mkdir -p "$out"
if [[ "${WUT_ANDROID_INPUTS:-}" == 1 ]]; then cp app/build/build-inputs.json "$out/"; fi
stage=initialization
metrics_pid=
suite_started=0
suite_collected=0
legacy_started=0

capture_resource_state() {
  local label=$1
  mkdir -p "$out/resource-provenance"
  # Host capacity/pressure is distinct from the Android guest measurements below.
  # Observation failures remain visible and never alter the test result or deadline.
  timeout 5s python3 scripts/android_runner_resources.py "$out/resource-provenance/runner-$label.json" \
    2> "$out/resource-provenance/runner-$label-error.txt" || true
  timeout 15s adb shell dumpsys -t 10 thermalservice > "$out/resource-provenance/thermal-$label.txt" 2>&1 || true
  timeout 5s adb shell cat /proc/meminfo > "$out/resource-provenance/kernel-memory-$label.txt" 2>&1 || true
  timeout 15s adb shell dumpsys -t 10 meminfo > "$out/resource-provenance/system-memory-$label.txt" 2>&1 || true
}

copy_private() {
  local source=$1
  local destination=$2
  mkdir -p "$(dirname -- "$destination")"
  if timeout 10s adb shell run-as dev.wut.browser test -f "$source" >/dev/null 2>&1; then
    if timeout 20s adb exec-out run-as dev.wut.browser cat "$source" > "$destination.part" 2> "$destination-copy-error.txt"; then
      mv "$destination.part" "$destination"
      return 0
    fi
  fi
  return 1
}

collect_suite() {
  for name in host-frames network-test-evidence device-test-evidence independent-session-evidence profile-operation-evidence gaming-controls-evidence; do
    copy_private "files/$name.json" "$out/$name.json" || true
  done
  if [[ -f "$out/device-test-evidence.json" ]]; then
    cp "$out/device-test-evidence.json" "$out/main-suite-metrics.json"
  fi
  copy_private files/localization-evidence.json "$out/localization/evidence.json" || true
  copy_private files/profile-localization-evidence.json "$out/profile-localization/evidence.json" || true
  for language in en th; do
    for suffix in '' -menu -failure; do
      for extension in png xml; do
        copy_private "files/localization-$language$suffix.$extension" "$out/localization/$language$suffix.$extension" || true
      done
    done
    for label in new-tab profiles clear delete failure; do
      for extension in png xml; do
        copy_private "files/profile-localization-$language-$label.$extension" "$out/profile-localization/$language-$label.$extension" || true
      done
    done
  done
  for label in before open selected back google-return; do
    for extension in png xml; do
      copy_private "files/independent-popup-$label.$extension" "$out/independent-popup/$label.$extension" || true
    done
  done
  for label in with-tabs plain floating failure; do
    for extension in png xml; do
      copy_private "files/adaptive-fullscreen-$label.$extension" "$out/adaptive-fullscreen/$label.$extension" || true
    done
  done
  if timeout 10s adb shell run-as dev.wut.browser test -d files/system-fullscreen-notices >/dev/null 2>&1; then
    if timeout 30s adb exec-out run-as dev.wut.browser tar -cf - files/system-fullscreen-notices \
      > "$out/system-fullscreen-notices.tar" 2> "$out/system-fullscreen-notices-copy-error.txt"; then
      mkdir -p "$out/system-fullscreen-notices"
      tar -xf "$out/system-fullscreen-notices.tar" -C "$out/system-fullscreen-notices" --strip-components=2
    fi
  fi
  if timeout 10s adb shell run-as dev.wut.browser test -d files/gaming-controls >/dev/null 2>&1; then
    if timeout 30s adb exec-out run-as dev.wut.browser tar -cf - files/gaming-controls \
      > "$out/gaming-controls.tar" 2> "$out/gaming-controls-copy-error.txt"; then
      mkdir -p "$out/gaming-controls"
      tar -xf "$out/gaming-controls.tar" -C "$out/gaming-controls" --strip-components=2
    fi
  fi
  for extension in png xml; do
    copy_private "files/network-untrusted-main-error.$extension" "$out/network-tls-error/main-error.$extension" || true
    for label in cancel-open cancel-final select-open select-final; do
      copy_private "files/picker-$label.$extension" "$out/file-picker/$label.$extension" || true
    done
  done
  if timeout 10s adb shell run-as dev.wut.browser test -d files/independent-session-metrics >/dev/null 2>&1; then
    if timeout 30s adb exec-out run-as dev.wut.browser tar -cf - files/independent-session-metrics \
      > "$out/independent-session-metrics.tar" 2> "$out/independent-session-metrics-copy-error.txt"; then
      mkdir -p "$out/independent-session-metrics"
      tar -xf "$out/independent-session-metrics.tar" -C "$out/independent-session-metrics" --strip-components=2
    fi
  fi
  timeout 20s adb logcat -d -v threadtime > "$out/main-suite-logcat.txt" 2>&1 || true
  suite_collected=1
}

collect_legacy() {
  for phase in seed preflight verify; do
    copy_private "files/upgrade-observations-$phase.json" "$out/upgrade-observations-$phase.json" || true
  done
  copy_private files/device-test-evidence.json "$out/legacy-upgrade-metrics.json" || true
}

finish() {
  local status=$?
  set +e
  if [[ "$suite_started" == 1 && "$suite_collected" == 0 ]]; then collect_suite; fi
  if [[ "$legacy_started" == 1 ]]; then collect_legacy; fi
  if [[ -n "$metrics_pid" ]]; then
    kill -TERM "$metrics_pid" 2>/dev/null || true
    wait "$metrics_pid" 2>/dev/null || true
  fi
  capture_resource_state after
  timeout 20s adb logcat -d -v threadtime > "$out/logcat.txt" 2>&1
  timeout 15s adb shell dumpsys cpuinfo > "$out/cpu-after.txt" 2>&1
  if [[ "$status" != 0 ]]; then
    timeout 15s adb exec-out screencap -p > "$out/failure-final.png" 2> "$out/failure-screen-error.txt"
  fi
  python3 - "$out" "$stage" "$status" <<'PY'
import json, sys, time
from pathlib import Path
out, stage, status = sys.argv[1:]
path = Path(out, 'device-run.json')
value = json.loads(path.read_text()) if path.is_file() else {}
value.update(status='passed' if int(status) == 0 and stage == 'complete' else 'failed',
             finishedStage=stage, exitCode=int(status), finishedEpochMs=int(time.time()*1000))
path.write_text(json.dumps(value, indent=2)+'\n')
PY
  return "$status"
}
trap finish EXIT

stage=device-provenance
adb shell getprop ro.build.fingerprint > "$out/device-fingerprint.txt"
adb shell dumpsys webviewupdate > "$out/webview-provider.txt"
adb shell dumpsys meminfo > "$out/device-memory-before.txt"
adb logcat -c
capture_resource_state before
image_api=$(printenv WUT_SYSTEM_IMAGE_API || printf '37.0')
sdk_root=$(printenv ANDROID_SDK_ROOT || printenv ANDROID_HOME || true)
python3 - "$out" "$image_api" "$sdk_root" "$lane" "$serial" <<'PY'
import hashlib, json, subprocess, sys, time, xml.etree.ElementTree as ET
from pathlib import Path
out, image_api, sdk, lane, serial = sys.argv[1:]
root = Path(out)
def prop(name):
    return subprocess.check_output(['adb','shell','getprop',name],text=True,timeout=15).strip()
api = int(prop('ro.build.version.sdk'))
assert image_api == '37.0' and api == 37, (image_api, api)
image = Path(sdk, 'system-images', 'android-'+image_api, 'google_apis', 'x86_64', 'package.xml')
assert image.is_file(), image
image_bytes = image.read_bytes()
(root/'emulator-image-package.xml').write_bytes(image_bytes)
xml = ET.fromstring(image_bytes)
local = next(item for item in xml.iter() if item.tag.rsplit('}',1)[-1] == 'localPackage')
revision = next(item for item in local if item.tag.rsplit('}',1)[-1] == 'revision')
revision = '.'.join((item.text or '0') for item in revision)
emulator = subprocess.run([str(Path(sdk,'emulator','emulator')),'-version'],capture_output=True,text=True,timeout=20)
(root/'emulator-version.txt').write_text(emulator.stdout+emulator.stderr)
from scripts.android_versions import SEQUENCE, SHARDS
value = {'status':'running','lane':lane,'serial':serial,
         'source':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),
         'androidApi':api,'sdkFull':prop('ro.build.version.sdk_full'),'abi':prop('ro.product.cpu.abi'),
         'systemImagePackage':local.get('path'),'systemImageRevision':revision,
         'systemImageMetadataSha256':hashlib.sha256(image_bytes).hexdigest(),
         'requiredProfileOperations':True,'profileCapabilitiesMustActuallyPass':True,
         'sequence':SEQUENCE if lane == 'canonical' else [SHARDS[lane]],
         'startedEpochMs':int(time.time()*1000)}
assert value['systemImagePackage'] == 'system-images;android-37.0;google_apis;x86_64'
assert value['abi'] == 'x86_64', value['abi']
(root/'device-run.json').write_text(json.dumps(value,indent=2)+'\n')
PY

if [[ "$lane" == profile-upgrade ]]; then
  stage=profile-upgrade
  bash scripts/profile-upgrade-device-test.sh
  stage=complete
  exit 0
fi
stage=build-code${code}-with-fixtures
if [[ "${WUT_ANDROID_INPUTS:-}" == 1 ]]; then
  python3 scripts/android_inputs.py install fixture
else
  bash ./gradlew --no-daemon --console=plain -PwutNetworkFixtures=true :app:assembleDebug :app:assembleDebugAndroidTest
fi
python3 scripts/verify-network-fixture-packaging.py app/build/outputs/apk/debug/app-debug.apk --expect-fixtures yes \
  --test-apk app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk > "$out/network-fixture-packaging.json"
cp app/build/generated/networkFixtures/testAssets/network-fixtures/provenance.json "$out/network-fixture-pki.json"
mkdir -p app/build/source-migration-input
cp app/build/outputs/apk/debug/app-debug.apk app/build/source-migration-input/app-debug.apk
cp app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk app/build/source-migration-input/app-debug-androidTest.apk
cp app/build/outputs/apk/debug/output-metadata.json app/build/source-migration-input/output-metadata.json
python3 - "$out" <<'PY'
import hashlib, json, sys
from pathlib import Path
saved=Path('app/build/source-migration-input')
metadata=json.loads((saved/'output-metadata.json').read_text())['elements']
from scripts.android_versions import CODE, VERSION
assert len(metadata)==1 and metadata[0]['versionCode']==CODE and metadata[0]['versionName']==VERSION, metadata
rows={name:hashlib.sha256((saved/name).read_bytes()).hexdigest()
      for name in ('app-debug.apk','app-debug-androidTest.apk','output-metadata.json')}
Path(sys.argv[1],'preserved-candidate-inputs.json').write_text(json.dumps(rows,indent=2)+'\n')
PY
if [[ "$lane" == published-source-migration ]]; then
  stage=published-source-migration
  bash scripts/source-migration-device-test.sh
  stage=complete
  exit 0
fi
if [[ "$lane" == same-source-upgrade ]]; then
  stage=same-source-upgrade
  legacy_started=1
  bash scripts/upgrade-device-test.sh
  stage=complete
  exit 0
fi
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
# These are test evidence only. Browser data, profiles and saved sessions remain intact.
adb shell run-as dev.wut.browser rm -f files/host-frames.json files/network-test-evidence.json files/device-test-evidence.json \
  files/localization-evidence.json files/profile-localization-evidence.json \
  files/independent-session-evidence.json files/profile-operation-evidence.json files/gaming-controls-evidence.json
adb shell run-as dev.wut.browser rm -rf files/independent-session-metrics files/gaming-controls files/system-fullscreen-notices
for label in with-tabs plain floating failure; do
  adb shell run-as dev.wut.browser rm -f "files/adaptive-fullscreen-$label.xml" "files/adaptive-fullscreen-$label.png"
done
printf 'Wut Browser controlled upload fixture\nNo player data.\n' > "$out/wut-upload-fixture.txt"
adb push "$out/wut-upload-fixture.txt" /sdcard/Download/wut-upload-fixture.txt
python3 scripts/collect-process-metrics.py --out "$out/process-metrics" --interval-seconds 10 &
metrics_pid=$!

stage=full-suite
suite_started=1
runner_status=0
selection=()
if [[ -n "$selectors" ]]; then selection=(-e class "$selectors"); fi
# Run 50052582006 reached only 33/76 passing tests at the old 20-minute
# deadline. Keep each assertion and the existing per-control waits intact.
runner_timeout_seconds=1200
if [[ "$lane" == canonical || "$lane" == full-suite ]]; then runner_timeout_seconds=3600; fi
timeout "${runner_timeout_seconds}s" adb shell am instrument -w -r "${selection[@]}" -e wutUploadFixture true -e wutRequireProfileOperations true \
  dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner 2>&1 |
  tee "$out/instrumentation-raw.txt" | python3 scripts/android_progress.py || runner_status=$?
parser_status=0
python3 scripts/parse-instrumentation.py "$out/instrumentation-raw.txt" "$out/android-tests.xml" || parser_status=$?
collect_suite
if [[ "$runner_status" != 0 ]]; then exit "$runner_status"; fi
if [[ "$parser_status" != 0 ]]; then exit "$parser_status"; fi

if [[ -n "$selectors" ]]; then
  stage=validate-selected-inventory
  python3 scripts/android_shards.py check "$lane"
  stage=complete
  exit 0
fi
stage=validate-full-suite
python3 - "$out" "$lane" <<'PY'
import importlib.util, json, re, sys
from pathlib import Path
sys.path.insert(0,'scripts')
from profile_evidence import INDEPENDENT_CASES, validate_operations, validate_popup
from gaming_evidence import validate_gaming, validate_adaptive
spec=importlib.util.spec_from_file_location('release_evidence','scripts/verify-release-evidence.py')
gate=importlib.util.module_from_spec(spec); spec.loader.exec_module(gate)
out=Path(sys.argv[1])
summary=gate.summary(out/'android-tests.json')
actual=gate.cases(out/'android-tests.xml')
expected=set()
for source in Path('app/src/androidTest/java').rglob('*Test.kt'):
    text=source.read_text()
    package=re.search(r'^package\s+([\w.]+)',text,re.M)
    klass=re.search(r'\bclass\s+(\w+)',text)
    assert package and klass, source
    expected.update((package[1]+'.'+klass[1],name) for name in re.findall(r'@Test\s+fun\s+(\w+)\s*\(',text))
assert set(actual)==expected and len(actual)==summary['tests'] and sum(actual.values())==summary['passed']
gate.validate_required_cases(actual)
gate.validate_localization(out,actual)
network=gate.read_json(out/'network-test-evidence.json')
for method,key in gate.NETWORK_CASES.items():
    assert actual.get(('dev.wut.browser.NetworkDeviceTest',method)) is True, method
    assert network.get(key,{}).get('status')=='passed' and network[key].get('appVersion')==gate.VERSION, key
independent=gate.read_json(out/'independent-session-evidence.json')
for method,key in INDEPENDENT_CASES.items():
    assert actual.get(('dev.wut.browser.IndependentSessionDeviceTest',method)) is True, method
    assert independent.get(key,{}).get('status')=='passed', key
validate_popup(out,independent['popup_profile_sharing'])
gaming=validate_gaming(out,actual,lane=sys.argv[2])
adaptive=validate_adaptive(out,actual,lane=sys.argv[2])
(out/'gaming-validation.json').write_text(json.dumps({'gamingControls':gaming,'adaptiveControls':adaptive},indent=2)+'\n')
assert gate.read_json(out/'profile-localization/evidence.json').get('status')=='passed'
for language in ('en','th'):
    for label in ('new-tab','profiles','clear','delete'):
        for extension in ('xml','png'):
            assert (out/'profile-localization'/f'{language}-{label}.{extension}').is_file()
validate_operations(out,actual,required=True)
assert 'tabs_and_switches' in gate.read_json(out/'main-suite-metrics.json')
for mode in ('shareddefault','independent'):
    for count in (2,4,8):
        folder=out/'independent-session-metrics'/f'{mode}-{count}'
        for filename in ('sample.json','process-list.txt','service-bindings.txt'):
            assert (folder/filename).is_file(), folder/filename
PY

if [[ "$lane" == full-suite ]]; then
  stage=complete
  exit 0
fi
stage=profile-upgrade-${code}-to-${next_code}
bash scripts/profile-upgrade-device-test.sh
stage=validate-profile-upgrade
python3 - "$out" <<'PY'
import importlib.util, json, subprocess, sys
from pathlib import Path
sys.path.insert(0,'scripts')
from profile_evidence import validate_profiles
spec=importlib.util.spec_from_file_location('release_evidence','scripts/verify-release-evidence.py')
gate=importlib.util.module_from_spec(spec); spec.loader.exec_module(gate)
root=Path.cwd(); out=Path(sys.argv[1])
result=validate_profiles(out,gate.cases(out/'android-tests.xml'),
    subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),root)
(out/'profile-validation.json').write_text(json.dumps(result,indent=2)+'\n')
PY

# All suite, localization, profile operations, population metrics and profile-upgrade
# evidence are now on the host. This is the only intentional package reset boundary.
stage=published-source-${baseline_code}-to-${code}
bash scripts/source-migration-device-test.sh

# The independent upgrade left Gradle output files at candidate + 1. Restore all three immutable
# original inputs, so the existing same-source harness actually starts at the reviewed candidate.
stage=restore-candidate-for-original-upgrade
cp app/build/source-migration-input/app-debug.apk app/build/outputs/apk/debug/app-debug.apk
cp app/build/source-migration-input/app-debug-androidTest.apk app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
cp app/build/source-migration-input/output-metadata.json app/build/outputs/apk/debug/output-metadata.json
python3 - "$out" <<'PY'
import hashlib,json,sys
from pathlib import Path
expected=json.loads(Path(sys.argv[1],'preserved-candidate-inputs.json').read_text())
paths={'app-debug.apk':Path('app/build/outputs/apk/debug/app-debug.apk'),
       'app-debug-androidTest.apk':Path('app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk'),
       'output-metadata.json':Path('app/build/outputs/apk/debug/output-metadata.json')}
actual={name:hashlib.sha256(path.read_bytes()).hexdigest() for name,path in paths.items()}
assert actual==expected, 'Original candidate app, test APK and metadata must all be restored'
Path(sys.argv[1],'restored-candidate-inputs.json').write_text(json.dumps(actual,indent=2)+'\n')
PY
adb shell run-as dev.wut.browser rm -f files/upgrade-observations-seed.json \
  files/upgrade-observations-preflight.json files/upgrade-observations-verify.json
stage=original-same-source-${code}-to-${next_code}
legacy_started=1
bash scripts/upgrade-device-test.sh
collect_legacy
python3 - "$out" <<'PY'
import json,sys
from pathlib import Path
out=Path(sys.argv[1])
before=json.loads((out/'upgrade-observations-preflight.json').read_text())
after=json.loads((out/'upgrade-observations-verify.json').read_text())
from scripts.android_versions import CODE, NEXT_CODE
assert before['installedVersionCode']==CODE and after['installedVersionCode']==NEXT_CODE, (before,after)
PY

stage=rendered-fixture-summary
adb shell am start -W -n dev.wut.browser/.MainActivity > "$out/launch-result.txt"
python3 scripts/select-upgrade-tab.py
render_ready=0
render_deadline=$((SECONDS + 45))
render_adb() {
  local limit=$1
  shift
  local remaining=$((render_deadline - SECONDS))
  if ((remaining <= 0)); then return 124; fi
  if ((limit > remaining)); then limit=$remaining; fi
  timeout "$limit"s adb "$@"
}
for attempt in {1..3}; do
  if ((SECONDS >= render_deadline)); then break; fi
  if render_adb 3 shell rm -f /sdcard/wut-window.xml \
    && render_adb 12 shell uiautomator dump /sdcard/wut-window.xml >/dev/null 2>&1 \
    && render_adb 3 exec-out cat /sdcard/wut-window.xml > "$out/window.xml"; then
    if python3 -c 'from pathlib import Path; s=Path("evidence/window.xml").read_text(); assert "Proof, on your device." in s or "Page lifetime" in s' 2>/dev/null; then
      render_ready=1
      break
    fi
  fi
done
if [[ "$render_ready" == 1 ]]; then
  adb exec-out screencap -p > "$out/controlled-test-screen.png"
  adb shell dumpsys meminfo dev.wut.browser > "$out/app-memory-after.txt"
else
  printf '%s\n' 'Fixture rendering was not confirmed; no ready-state screenshot or memory sample claimed.' > "$out/screenshot-unavailable.txt"
fi
adb shell am force-stop dev.wut.browser
game_smoke=$(printenv WUT_REAL_GAME_SMOKE || printf '0')
if [[ "$game_smoke" == 1 ]]; then
  stage=optional-official-page-smoke
  if ! bash scripts/official-game-smoke.sh; then
    printf '%s\n' 'Optional official-page smoke could not confirm the load. No login/gameplay result is claimed.' >&2
  fi
fi
stage=complete
