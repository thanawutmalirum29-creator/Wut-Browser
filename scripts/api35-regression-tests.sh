#!/usr/bin/env bash
# Focused older-provider regression. This lane does not replace the canonical full suite.
set -euo pipefail
repo_dir=$(cd -- "$(dirname -- "$0")/.." && pwd)
cd "$repo_dir"
out=evidence/api35-regression
mkdir -p "$out"
if [[ "${WUT_ANDROID_INPUTS:-}" == 1 ]]; then cp app/build/build-inputs.json "$out/"; fi
stage=initialization
# Run49003827047 exhausted720s after two passing locale cases took509.236s.
# This is the whole-suite execution budget; per-control waits and actions stay unchanged.
runner_timeout_seconds=1200
metrics_pid=
runner_started=0
evidence_collected=0

capture_resource_state() {
  local label=$1
  mkdir -p "$out/resource-provenance"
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

collect_evidence() {
  for name in device-test-evidence independent-session-evidence profile-operation-evidence network-test-evidence gaming-controls-evidence; do
    copy_private "files/$name.json" "$out/$name.json" || true
  done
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
  for label in before open warning back google-return; do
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
  evidence_collected=1
}

finish() {
  local status=$?
  set +e
  if [[ "$runner_started" == 1 && "$evidence_collected" == 0 ]]; then collect_evidence; fi
  if [[ -n "$metrics_pid" ]]; then
    kill -TERM "$metrics_pid" 2>/dev/null || true
    wait "$metrics_pid" 2>/dev/null || true
  fi
  capture_resource_state after
  timeout 20s adb logcat -d -v threadtime > "$out/logcat.txt" 2>&1
  timeout 15s adb shell dumpsys meminfo dev.wut.browser > "$out/app-memory-after.txt" 2>&1
  if [[ "$status" != 0 ]]; then
    timeout 15s adb exec-out screencap -p > "$out/failure.png" 2> "$out/failure-screen-error.txt"
  fi
  python3 - "$out" "$stage" "$status" <<'PY'
import json,sys,time
from pathlib import Path
out,stage,status=sys.argv[1:]
path=Path(out,'regression.json')
value=json.loads(path.read_text()) if path.is_file() else {}
value.update(status='passed' if int(status)==0 and stage=='complete' else 'failed',
             finishedStage=stage,exitCode=int(status),finishedEpochMs=int(time.time()*1000))
path.write_text(json.dumps(value,indent=2)+'\n')
PY
  return "$status"
}
trap finish EXIT

stage=device-provenance
adb shell getprop ro.build.fingerprint > "$out/device-fingerprint.txt"
adb shell dumpsys webviewupdate > "$out/webview-provider.txt"
adb logcat -c
capture_resource_state before
sdk_root=$(printenv ANDROID_SDK_ROOT || printenv ANDROID_HOME || true)
python3 - "$out" "$sdk_root" "$runner_timeout_seconds" <<'PY'
import hashlib,json,re,subprocess,sys,time,xml.etree.ElementTree as ET
from pathlib import Path
out,sdk,runner_timeout=sys.argv[1:]
root=Path(out)
def prop(name):
    return subprocess.check_output(['adb','shell','getprop',name],text=True,timeout=15).strip()
api=int(prop('ro.build.version.sdk'))
assert api==35, api
image=Path(sdk,'system-images','android-35','google_apis','x86_64','package.xml')
assert image.is_file(), image
image_bytes=image.read_bytes()
(root/'emulator-image-package.xml').write_bytes(image_bytes)
xml=ET.fromstring(image_bytes)
local=next(item for item in xml.iter() if item.tag.rsplit('}',1)[-1]=='localPackage')
revision=next(item for item in local if item.tag.rsplit('}',1)[-1]=='revision')
revision='.'.join((item.text or '0') for item in revision)
assert local.get('path')=='system-images;android-35;google_apis;x86_64'
emulator=subprocess.run([str(Path(sdk,'emulator','emulator')),'-version'],capture_output=True,text=True,timeout=20)
(root/'emulator-version.txt').write_text(emulator.stdout+emulator.stderr)
# Inventory selected methods from this exact checkout; newly added focused tests are not
# hidden by a fixed test count. Only the expensive matched-population matrix is excluded.
groups={
 'BrowserDeviceTest':{
  'sameProfileSharesStorageAndDifferentProfilesIsolateStorage',
  'splitVisibilityAndOrientationKeepTheSameDocuments',
  'backgroundResumeAndMemoryPressureDoNotUnloadVisibleOrProtectedTabs',
  'metadataRestoresAfterActivityRecreationWithSameProfileAndTabSettings',
  'rendererTerminationIsReportedAndRecoveryRequiresExplicitAction'},
 'AdaptiveDeviceTest':None,
 'SessionStoreDeviceTest':None,
 'NetworkDeviceTest':{'isolatedProfileStoresAndWebViewsSurviveBothRouteChanges'},
 'LocalizationDeviceTest':None,
 'ProfileLocalizationDeviceTest':None,
 'IndependentSessionDeviceTest':None,
 'ProfileOperationDeviceTest':None,
 'GamingControlsDeviceTest':None,
 'CloudPlayerDeviceTest':None, 'UnifiedCloudDeviceTest':None,
}
excluded={'matchedTwoFourEightMatricesRetainAllStoresWorkersAndDocuments'}
selected=[]
for klass,requested in groups.items():
    source=Path('app/src/androidTest/java/dev/wut/browser',klass+'.kt')
    methods=set(re.findall(r'@Test\s+fun\s+(\w+)\s*\(',source.read_text()))
    if requested is not None:
        assert requested.issubset(methods),(klass,requested-methods)
        methods=requested
    if klass=='IndependentSessionDeviceTest':
        assert excluded.issubset(methods)
        methods-=excluded
    selected.extend({'class':'dev.wut.browser.'+klass,'method':method} for method in sorted(methods))
assert selected
(root/'selected-cases.json').write_text(json.dumps(selected,indent=2)+'\n')
(root/'selectors.txt').write_text(','.join(row['class']+'#'+row['method'] for row in selected)+'\n')
value={'status':'running','lane':'api35-regression','fullControlledSuite':False,
       'source':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),
       'androidApi':api,'abi':prop('ro.product.cpu.abi'),'systemImagePackage':local.get('path'),
       'systemImageRevision':revision,'systemImageMetadataSha256':hashlib.sha256(image_bytes).hexdigest(),
       'profileOperationPolicy':'Actual support runs the native tests; unsupported capability remains an explicit skip',
       'externalGameNavigation':False,'instrumentationTimeoutSeconds':int(runner_timeout),'startedEpochMs':int(time.time()*1000)}
assert value['abi']=='x86_64', value['abi']
(root/'regression.json').write_text(json.dumps(value,indent=2)+'\n')
PY

stage=build-focused-fixtures
if [[ "${WUT_ANDROID_INPUTS:-}" == 1 ]]; then
  python3 scripts/android_inputs.py install fixture
else
  bash ./gradlew --no-daemon --console=plain -PwutNetworkFixtures=true :app:assembleDebug :app:assembleDebugAndroidTest
fi
python3 scripts/verify-network-fixture-packaging.py app/build/outputs/apk/debug/app-debug.apk --expect-fixtures yes \
  --test-apk app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk > "$out/network-fixture-packaging.json"
cp app/build/generated/networkFixtures/testAssets/network-fixtures/provenance.json "$out/network-fixture-pki.json"
cp app/build/outputs/apk/debug/output-metadata.json "$out/apk-output-metadata.json"
python3 - "$out" <<'PY'
import hashlib,json,sys
from pathlib import Path
out=Path(sys.argv[1])
elements=json.loads((out/'apk-output-metadata.json').read_text())['elements']
from scripts.android_versions import CODE, VERSION
assert len(elements)==1 and elements[0]['versionCode']==CODE and elements[0]['versionName']==VERSION, elements
value=json.loads((out/'regression.json').read_text())
value.update(appVersion=VERSION,versionCode=CODE,
 appApkSha256=hashlib.sha256(Path('app/build/outputs/apk/debug/app-debug.apk').read_bytes()).hexdigest(),
 testApkSha256=hashlib.sha256(Path('app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk').read_bytes()).hexdigest())
(out/'regression.json').write_text(json.dumps(value,indent=2)+'\n')
PY
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell run-as dev.wut.browser rm -f files/device-test-evidence.json files/independent-session-evidence.json \
  files/profile-operation-evidence.json files/network-test-evidence.json files/localization-evidence.json \
  files/profile-localization-evidence.json files/gaming-controls-evidence.json
adb shell run-as dev.wut.browser rm -rf files/gaming-controls files/system-fullscreen-notices
for label in with-tabs plain floating failure; do
  adb shell run-as dev.wut.browser rm -f "files/adaptive-fullscreen-$label.xml" "files/adaptive-fullscreen-$label.png"
done
# A cold Pixel 2 can show a Nexus Launcher ANR before instrumentation
# (run 49134156857). Recover only that known system dialog on a CI emulator.
# Never dismiss a Wut dialog or intervene after the first test starts.
if [[ ${GITHUB_ACTIONS:-} == true && $(adb shell getprop ro.kernel.qemu | tr -d '\r') == 1 ]]; then
  stage=launcher-preflight
  launcher=com.google.android.apps.nexuslauncher
  timeout 15s adb shell dumpsys window windows > "$out/launcher-before.txt"
  if grep -Fq "Application Not Responding: $launcher}" "$out/launcher-before.txt"; then
    echo 'Restarting the unresponsive Pixel Launcher before testing'
    timeout 15s adb shell am force-stop "$launcher"
    timeout 30s adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.HOME
    for attempt in {1..15}; do
      timeout 15s adb shell dumpsys window windows > "$out/launcher-after.txt"
      if grep -E 'mCurrentFocus=.*com[.]google[.]android[.]apps[.]nexuslauncher/' "$out/launcher-after.txt" &&
          ! grep -Fq "Application Not Responding: $launcher}" "$out/launcher-after.txt"; then
        break
      fi
      [[ $attempt -lt 15 ]] || { echo 'Pixel Launcher still unavailable' >&2; exit 1; }
      sleep 1
    done
  fi
fi
python3 scripts/collect-process-metrics.py --out "$out/process-metrics" --interval-seconds 10 &
metrics_pid=$!

stage=focused-instrumentation
selectors=$(cat "$out/selectors.txt")
runner_started=1
runner_status=0
timeout "$runner_timeout_seconds"s adb shell am instrument -w -r -e class "$selectors" -e wutRequireProfileOperations false \
  dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner 2>&1 |
  tee "$out/instrumentation-raw.txt" | python3 scripts/android_progress.py || runner_status=$?
parser_status=0
python3 scripts/parse-instrumentation.py "$out/instrumentation-raw.txt" "$out/android-tests.xml" || parser_status=$?
collect_evidence
if [[ "$runner_status" != 0 ]]; then exit "$runner_status"; fi
if [[ "$parser_status" != 0 ]]; then exit "$parser_status"; fi

stage=validate-focused-evidence
python3 - "$out" <<'PY'
import importlib.util,json,sys
from pathlib import Path
sys.path.insert(0,'scripts')
from profile_evidence import INDEPENDENT_CASES, OPERATION_CASES, validate_operations, validate_popup
from gaming_evidence import validate_gaming, validate_adaptive
spec=importlib.util.spec_from_file_location('release_evidence','scripts/verify-release-evidence.py')
gate=importlib.util.module_from_spec(spec); spec.loader.exec_module(gate)
out=Path(sys.argv[1])
summary=gate.summary(out/'android-tests.json')
actual=gate.cases(out/'android-tests.xml')
selected=gate.read_json(out/'selected-cases.json')
expected={(row['class'],row['method']) for row in selected}
assert set(actual)==expected and len(actual)==summary['tests'] and sum(actual.values())==summary['passed']
operations=validate_operations(out,actual,required=False)
allowed_skips={('dev.wut.browser.BrowserDeviceTest','rendererTerminationIsReportedAndRecoveryRequiresExplicitAction')}
if operations['status']=='unsupported':
    allowed_skips.update(('dev.wut.browser.ProfileOperationDeviceTest',method) for method in OPERATION_CASES)
skipped={case for case,passed in actual.items() if not passed}
assert skipped.issubset(allowed_skips), ('Unexpected focused-test skip',skipped-allowed_skips)
localization=gate.validate_localization(out,actual)
independent=gate.read_json(out/'independent-session-evidence.json')
focused={method:key for method,key in INDEPENDENT_CASES.items()
         if method!='matchedTwoFourEightMatricesRetainAllStoresWorkersAndDocuments'}
observed_methods={method for klass,method in expected if klass=='dev.wut.browser.IndependentSessionDeviceTest'}
assert observed_methods==set(focused), 'Every focused independent test needs an evidence contract'
for method,key in focused.items():
    row=independent.get(key,{})
    assert actual.get(('dev.wut.browser.IndependentSessionDeviceTest',method)) is True
    assert row.get('status')=='passed' and row.get('requiredMultiProfileObserved') is True, key
popup=validate_popup(out,independent['popup_profile_sharing'])
gaming=validate_gaming(out,actual,lane='api35-regression')
adaptive=validate_adaptive(out,actual,lane='api35-regression')
profile_localization=gate.read_json(out/'profile-localization/evidence.json')
assert profile_localization.get('status')=='passed'
for language in ('en','th'):
    for label in ('new-tab','profiles','clear','delete'):
        for extension in ('xml','png'):
            assert (out/'profile-localization'/f'{language}-{label}.{extension}').is_file()
network=gate.read_json(out/'network-test-evidence.json').get('profile_storage_route_changes',{})
assert network.get('status')=='passed' and network.get('appVersion')==gate.VERSION
result=gate.read_json(out/'regression.json')
result.update(summary=summary,profileOperations=operations,localization=localization,
              profileLocalizationStatus=profile_localization['status'],websitePopup=popup,
              gamingControls=gaming,adaptiveControls=adaptive,
              selectedCases=selected,skippedCases=[{'class':klass,'method':method} for klass,method in sorted(skipped)],
              supportedIndependentCases=sorted(focused.values()),profileNetworkRouteChanges='passed',
              unsupportedCapabilitiesReportedWithoutSimulatedSuccess=True)
(out/'regression.json').write_text(json.dumps(result,indent=2)+'\n')
PY
adb shell am force-stop dev.wut.browser
stage=complete
