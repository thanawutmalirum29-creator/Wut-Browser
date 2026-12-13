#!/usr/bin/env bash
set -uo pipefail
mkdir -p evidence app/build/source-migration-input
adb shell getprop ro.build.fingerprint > evidence/device-fingerprint.txt
adb shell dumpsys webviewupdate > evidence/webview-provider.txt
adb shell dumpsys meminfo > evidence/device-memory-before.txt
adb logcat -c
if [[ "${WUT_ANDROID_INPUTS:-}" == 1 ]]; then
  python3 scripts/android_inputs.py install fixture || exit $?
else
  bash ./gradlew --no-daemon --console=plain -PwutNetworkFixtures=true :app:assembleDebug :app:assembleDebugAndroidTest || exit $?
fi
cp app/build/outputs/apk/debug/app-debug.apk app/build/source-migration-input/app-debug.apk
cp app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk app/build/source-migration-input/app-debug-androidTest.apk
cp app/build/outputs/apk/debug/output-metadata.json app/build/source-migration-input/output-metadata.json
python3 scripts/collect-process-metrics.py --out evidence/process-metrics --interval-seconds 10 &
metrics_pid=$!
stop_metrics() {
  kill -TERM "$metrics_pid" 2>/dev/null || true
  wait "$metrics_pid" 2>/dev/null || true
}
trap stop_metrics EXIT

bash scripts/source-migration-device-test.sh
migration_status=$?
smoke_status=not_run
if [[ "$migration_status" -eq 0 && "${WUT_REAL_GAME_SMOKE:-0}" == 1 ]]; then
  bash scripts/official-game-smoke.sh
  smoke_status=$?
fi
python3 - "$migration_status" "$smoke_status" <<'PY'
import json,sys,time
from pathlib import Path
Path('evidence/targeted-run.json').write_text(json.dumps({
    'scope':'pinned-source-migration-and-optional-official-navigation',
    'fullControlledSuite':'not rerun by this targeted path; consult version-specific full-suite evidence separately',
    'migrationScriptExitStatus':int(sys.argv[1]), 'officialSmokeScriptExitStatus':sys.argv[2],
    'timestampEpochMs':int(time.time()*1000),
    'note':'External-page failure is reported separately and does not turn into a login/gameplay pass',
},indent=2))
PY
adb shell am force-stop dev.wut.browser
exit "$migration_status"
