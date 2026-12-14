#!/usr/bin/env bash
# One isolated diagnostic; its result never substitutes for a native qualification gate.
set -euo pipefail
cd "$(dirname -- "$0")/.."
out=diagnostic-profile-panel
test ! -e "$out"
mkdir -p "$out"
serial=$(adb get-serialno)
[[ "$serial" == emulator-* ]]
export ANDROID_SERIAL="$serial"
test "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1
test "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" = 35
test -z "$(adb shell pm path dev.wut.browser | tr -d '\r')"
test -z "$(adb shell pm path dev.wut.browser.test | tr -d '\r')"
adb shell getprop > "$out/device-properties.txt"
adb shell dumpsys webviewupdate > "$out/webview-provider.txt"
python3 scripts/verify-network-fixture-packaging.py app/build/outputs/apk/debug/app-debug.apk --expect-fixtures yes \
  --test-apk app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk > "$out/network-fixture-packaging.json"
cp app/build/generated/networkFixtures/testAssets/network-fixtures/provenance.json "$out/network-fixture-pki.json"

python3 - <<'PY'
import hashlib, json, os, pathlib, re, shutil, subprocess
out = pathlib.Path('diagnostic-profile-panel')
build_config = pathlib.Path('app/build/generated/source/buildConfig/debug/dev/wut/browser/BuildConfig.java')
assert 'WUT_NETWORK_FIXTURES = true;' in build_config.read_text(), 'Owned HTTPS fixtures must be enabled'
sdk = pathlib.Path(os.environ.get('ANDROID_SDK_ROOT') or os.environ['ANDROID_HOME'])
image = sdk / 'system-images/android-35/google_apis/x86_64/package.xml'
image_bytes = image.read_bytes()
image_sha = hashlib.sha256(image_bytes).hexdigest()
assert image_sha == '59248096a60c13aca907c4945f2aceec3264973ef3578b9e7b5a5d002d6f8b78', 'Different API35 image than original failed run'
(out / 'emulator-image-package.xml').write_bytes(image_bytes)
provider = re.search(r'Current WebView package \(name, version\): \(([^,]+), ([^)]+)\)',
                     (out / 'webview-provider.txt').read_text())
assert provider and provider.groups() == ('com.google.android.webview', '124.0.6367.219'), 'Different WebView provider than original failed run'
paths = [
    'app/src/androidTest/java/dev/wut/browser/ProfileLocalizationDeviceTest.kt',
    'app/src/androidTest/java/dev/wut/browser/fixtures/PanelSwipe.kt',
    'app/src/main/java/dev/wut/browser/ui/BrowserScreen.kt',
    'app/src/main/java/dev/wut/browser/engine/BrowserEngine.kt',
    'app/src/main/java/dev/wut/browser/data/SessionStore.kt',
    'app/build.gradle.kts', 'build.gradle.kts', 'gradle/wrapper/gradle-wrapper.properties',
    'app/build/outputs/apk/debug/app-debug.apk',
    'app/build/outputs/apk/debug/output-metadata.json',
    'app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk',
    '.github/workflows/diagnostic-api35-profile-panel.yml', 'scripts/diagnose-api35-profile-panel.sh',
    str(build_config),
]
for name in paths:
    if name.endswith('.apk'):
        continue
    destination = out / 'source-tree' / name
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(name, destination)
def git(*args):
    return subprocess.check_output(['git', *args], text=True).strip()
report = {
    'diagnosticOnly': True, 'qualification': False,
    'baseline': '434f871de9c3c6f54036ac0fe4221cbccac7a4a2',
    'originalFailedRun': 49418134247, 'originalFailedArtifact': 16824596069,
    'source': git('rev-parse', 'HEAD'), 'tree': git('rev-parse', 'HEAD^{tree}'),
    'run': os.environ['GITHUB_RUN_ID'], 'attempt': os.environ['GITHUB_RUN_ATTEMPT'],
    'imageVersion': os.environ.get('ImageVersion'), 'systemImageMetadataSha256': image_sha,
    'webViewProvider': list(provider.groups()),
    'selection': 'dev.wut.browser.ProfileLocalizationDeviceTest#englishAndThaiExplainProfilesAndCancelDestructiveActions',
    'gradleProperties': {'wutNetworkFixtures': True}, 'requireProfileOperations': False,
    'instrumentationTimeoutSeconds': 1200,
    'stateSetup': 'Original method unchanged, fresh emulator and absent app/test packages before install',
    'scopeLimits': [
        'Isolated method does not replay preceding tests from the failed 42-case suite or their retained profiles and journals',
        'Additional read-only PNG/XML retention and in-memory selector counts can affect timing',
        'No cache clear, extra gesture, selector fallback, longer deadline, assertion or validator change',
    ],
    'files': {name: hashlib.sha256(pathlib.Path(name).read_bytes()).hexdigest() for name in paths},
}
(out / 'source.json').write_text(json.dumps(report, indent=2) + '\n')
PY

adb install app/build/outputs/apk/debug/app-debug.apk > "$out/install-app.txt"
adb install app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk > "$out/install-test.txt"
adb logcat -c
set +e
timeout 1200s adb shell am instrument -w -r \
  -e class dev.wut.browser.ProfileLocalizationDeviceTest#englishAndThaiExplainProfilesAndCancelDestructiveActions \
  -e wutRequireProfileOperations false \
  dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner > "$out/instrumentation-raw.txt" 2>&1
runner_status=$?
python3 scripts/parse-instrumentation.py "$out/instrumentation-raw.txt" "$out/android-tests.xml"
parser_status=$?
set -e
printf '%s\n' "$runner_status" > "$out/instrumentation-exit.txt"
printf '%s\n' "$parser_status" > "$out/parser-exit.txt"
timeout 20s adb logcat -d -v threadtime > "$out/logcat.txt" 2>&1 || true
timeout 20s adb exec-out run-as dev.wut.browser cat files/profile-localization-evidence.json \
  > "$out/profile-localization-evidence.json" 2> "$out/evidence-copy-error.txt" || true
timeout 30s adb exec-out run-as dev.wut.browser tar -cf - files/profile-panel-diagnostic \
  > "$out/profile-panel-diagnostic.tar" 2> "$out/diagnostic-copy-error.txt" || true
for language in en th; do
  for label in new-tab profiles clear delete failure; do
    for extension in png xml; do
      name="profile-localization-$language-$label.$extension"
      if timeout 10s adb shell run-as dev.wut.browser test -f "files/$name" >/dev/null 2>&1; then
        timeout 20s adb exec-out run-as dev.wut.browser cat "files/$name" \
          > "$out/$name" 2> "$out/$name-copy-error.txt" || true
      fi
    done
  done
done
if [[ "$runner_status" != 0 ]]; then exit "$runner_status"; fi
exit "$parser_status"
