#!/usr/bin/env bash
# One diagnostic execution. It never substitutes for a canonical or release gate.
set -euo pipefail
cd "$(dirname -- "$0")/.."
out=diagnostic-controls
test ! -e "$out"
mkdir -p "$out"
serial=$(adb get-serialno)
[[ "$serial" == emulator-* ]]
export ANDROID_SERIAL="$serial"
test "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1
test -z "$(adb shell pm path dev.wut.browser | tr -d '\r')"
test -z "$(adb shell pm path dev.wut.browser.test | tr -d '\r')"

python3 - <<'PY'
import hashlib, json, os, pathlib, subprocess
build_config = pathlib.Path('app/build/generated/source/buildConfig/debug/dev/wut/browser/BuildConfig.java')
assert 'WUT_NETWORK_FIXTURES = true;' in build_config.read_text(), 'Owned HTTPS fixture variant is required for the controls class'
paths = [
    'app/src/androidTest/java/dev/wut/browser/GamingControlsDeviceTest.kt',
    'app/src/main/java/dev/wut/browser/ui/BrowserScreen.kt',
    'app/src/main/java/dev/wut/browser/engine/BrowserEngine.kt',
    'app/src/main/java/dev/wut/browser/data/SessionStore.kt',
    'app/build.gradle.kts', 'build.gradle.kts', 'gradle/wrapper/gradle-wrapper.properties',
    'app/build/outputs/apk/debug/app-debug.apk',
    'app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk',
    '.github/workflows/diagnostic-android-controls.yml', 'scripts/diagnose-android-controls.sh',
    str(build_config),
]
def git(*args):
    return subprocess.check_output(['git', *args], text=True).strip()
report = {'diagnosticOnly': True, 'qualification': False,
          'baseline': '48af8cdf02594d14f102d06cc6fbf337635c1f7f',
          'source': git('rev-parse', 'HEAD'), 'tree': git('rev-parse', 'HEAD^{tree}'),
          'run': os.environ['GITHUB_RUN_ID'], 'attempt': os.environ['GITHUB_RUN_ATTEMPT'],
          'imageVersion': os.environ.get('ImageVersion'),
          'selection': 'dev.wut.browser.GamingControlsDeviceTest',
          'observedMethod': 'resourceWarningCancellationAndAcceptanceUseTheVisibleControls',
          'gradleProperties': {'wutNetworkFixtures': True},
          'files': {p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest() for p in paths}}
pathlib.Path('diagnostic-controls/source.json').write_text(json.dumps(report, indent=2) + '\n')
PY
adb shell getprop > "$out/device-properties.txt"
adb shell dumpsys webviewupdate > "$out/webview-provider.txt"
adb install app/build/outputs/apk/debug/app-debug.apk > "$out/install-app.txt"
adb install app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk > "$out/install-test.txt"
adb logcat -c
set +e
timeout 1200s adb shell am instrument -w -r \
  -e class dev.wut.browser.GamingControlsDeviceTest \
  dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner > "$out/instrumentation-raw.txt" 2>&1
instrument_status=$?
set -e
printf '%s\n' "$instrument_status" > "$out/instrumentation-exit.txt"
timeout 20s adb logcat -d -v threadtime > "$out/logcat.txt" 2>&1 || true
timeout 20s adb exec-out run-as dev.wut.browser cat files/gaming-controls-evidence.json \
  > "$out/gaming-controls-evidence.json" 2> "$out/evidence-copy-error.txt" || true
timeout 30s adb exec-out run-as dev.wut.browser tar -cf - files/gaming-controls \
  > "$out/gaming-controls.tar" 2> "$out/capture-copy-error.txt" || true
if [[ "$instrument_status" != 0 ]]; then exit "$instrument_status"; fi
# The test's original assertion remains a failure even if the cache probe finds its node.
python3 scripts/parse-instrumentation.py "$out/instrumentation-raw.txt" "$out/android-tests.xml"
