#!/usr/bin/env bash
set -uo pipefail
mkdir -p evidence/official-game-smoke
if [[ "${WUT_REAL_GAME_SMOKE:-0}" != 1 ]]; then
  echo 'Official-game smoke was not requested; no game URL opened.'
  exit 0
fi
smoke_started_ms=$(python3 -c 'import time; print(int(time.time()*1000))')
adb shell am instrument -w -r \
  -e class 'dev.wut.browser.OfficialGameSmokeDeviceTest#openOneOfficialWolvesvillePageForVisualReview' \
  -e wutRealGameSmoke true \
  dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner > evidence/official-game-smoke/instrumentation-raw.txt
python3 scripts/parse-instrumentation.py evidence/official-game-smoke/instrumentation-raw.txt evidence/official-game-smoke/tests.xml
smoke_status=$?
if [[ "$smoke_status" -eq 0 ]]; then
  python3 -c 'import json; r=json.load(open("evidence/official-game-smoke/tests.json")); assert r["passed"] == 1 and r["skipped"] == 0, r' || smoke_status=1
fi
for extension in json png xml; do
  adb exec-out run-as dev.wut.browser cat "files/official-game-smoke.${extension}" > "evidence/official-game-smoke/official-page.${extension}" 2> "evidence/official-game-smoke/copy-${extension}-error.txt"
done
adb logcat -d -v threadtime > evidence/official-game-smoke/logcat.txt
adb shell am force-stop dev.wut.browser
printf '%s\n' "$smoke_status" > evidence/official-game-smoke/exit-status.txt
python3 - "$smoke_started_ms" "$smoke_status" <<'PY'
import json,sys,time
from pathlib import Path
Path('evidence/official-game-smoke/interval.json').write_text(json.dumps({
    'phase':'one-official-navigation-and-observational-tls-probe', 'startedEpochMs':int(sys.argv[1]),
    'endedEpochMs':int(time.time()*1000), 'testExitStatus':int(sys.argv[2]),
    'scope':'Navigation, one observational native DNS/TCP/TLS probe and screenshot; overlapping process samples are not game-only memory or sustained-gameplay measurements',
},indent=2))
PY
exit "$smoke_status"
