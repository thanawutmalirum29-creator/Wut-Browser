#!/usr/bin/env bash
# Standalone, disposable field trial. No release signing or access to Stable storage.
set -euo pipefail
cd "$(dirname "$0")/.."
tools="${ANDROID_HOME:?Set ANDROID_HOME}/build-tools/36.0.0"
args=()
case "${1:-streaming}" in
  clock)
    version=0.4.1-lab.2
    args+=(-PwutVersionCode=18)
    variant=wutClockTrial
    package=dev.wut.browser.trial041
    label="Wut Browser 0.4.1 Lab"
    ;;
  streaming)
    version=0.3.9-test.5
    variant=wutStreamingTrial
    package=dev.wut.browser.trial039
    label="Wut Browser 0.3.9 Test"
    ;;
  *) echo "Unknown trial" >&2; exit 1 ;;
esac
bash gradlew --console=plain "${args[@]}" "-P$variant=true" -PwutVersionName="$version" \
  :core:test :app:testDebugUnitTest :app:assembleDebug
apk=app/build/outputs/apk/debug/app-debug.apk
python3 scripts/verify-network-fixture-packaging.py "$apk" --expect-fixtures no
"$tools/apksigner" verify --verbose "$apk"
"$tools/zipalign" -c -P 16 4 "$apk"
info=$("$tools/aapt" dump badging "$apk")
grep -F "package: name='$package'" <<<"$info"
grep -F "versionName='$version'" <<<"$info"
grep -F "application-label:'$label'" <<<"$info"
if grep -q '^application-debuggable' <<<"$info"; then exit 1; fi
if [[ "$variant" == wutClockTrial ]]; then
  grep -F "versionCode='18'" <<<"$info"
  grep -Fq 'android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION' <<<"$info"
  grep -Fq 'android.permission.DETECT_SCREEN_RECORDING' <<<"$info"
  if grep -q 'android.permission.QUERY_ALL_PACKAGES' <<<"$info"; then exit 1; fi
  for asset in source.html source.js viewer.html viewer.js style.css; do
    unzip -p "$apk" "assets/clock/$asset" | cmp - "app/src/main/assets/clock/$asset"
  done
fi
mkdir -p app/build/streaming-trial
name="Wut-Browser-$version.apk"
cp "$apk" "app/build/streaming-trial/$name"
cd app/build/streaming-trial
sha256sum "$name" > SHA256SUMS
sha256sum -c SHA256SUMS
