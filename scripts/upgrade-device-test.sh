#!/usr/bin/env bash
set -euo pipefail
mkdir -p evidence
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk

run_phase() {
  local phase="$1"
  local method="$2"
  local output="evidence/upgrade-${phase}.txt"
  adb shell am instrument -w -r -e class "dev.wut.browser.UpgradeDeviceTest#${method}" -e upgradePhase "$phase" dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner > "$output"
  cat "$output"
  python3 scripts/parse-instrumentation.py "$output" "evidence/upgrade-${phase}.xml"
  python3 -c 'import json,sys; r=json.load(open(sys.argv[1])); assert r["passed"] == 1 and r["skipped"] == 0, r' "evidence/upgrade-${phase}.json"
}

run_phase seed seedUpgradeData
# A fresh app process must prove seed durability before an APK replacement is attempted.
run_phase preflight verifySeedBeforeUpgrade
next_version=$(python3 - <<'PY'
import json
from pathlib import Path
metadata = json.loads(Path('app/build/outputs/apk/debug/output-metadata.json').read_text())
print(int(metadata['elements'][0]['versionCode']) + 1)
PY
)
bash ./gradlew --no-daemon --console=plain :app:assembleDebug -PwutVersionCode="$next_version"
adb install -r app/build/outputs/apk/debug/app-debug.apk
run_phase verify verifyUpgradeData
