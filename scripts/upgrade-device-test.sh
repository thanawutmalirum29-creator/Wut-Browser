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
  python3 - "$output" <<'PY'
import sys
from pathlib import Path
text = Path(sys.argv[1]).read_text()
assert 'OK (1 test)' in text and 'FAILURES' not in text and 'INSTRUMENTATION_FAILED' not in text, text
PY
}

run_phase seed seedUpgradeData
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
