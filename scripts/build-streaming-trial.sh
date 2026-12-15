#!/usr/bin/env bash
# Standalone, disposable field trial. No release signing or access to Stable storage.
set -euo pipefail
cd "$(dirname "$0")/.."
tools="${ANDROID_HOME:?Set ANDROID_HOME}/build-tools/36.0.0"
version=0.3.9-test.5
bash gradlew --console=plain -PwutStreamingTrial=true -PwutVersionName="$version" \
  :core:test :app:testDebugUnitTest :app:assembleDebug
apk=app/build/outputs/apk/debug/app-debug.apk
python3 scripts/verify-network-fixture-packaging.py "$apk" --expect-fixtures no
"$tools/apksigner" verify --verbose "$apk"
"$tools/zipalign" -c -P 16 4 "$apk"
info=$("$tools/aapt" dump badging "$apk")
grep -F "package: name='dev.wut.browser.trial039'" <<<"$info"
grep -F "versionName='$version'" <<<"$info"
grep -F "application-label:'Wut Browser 0.3.9 Test'" <<<"$info"
if grep -q '^application-debuggable' <<<"$info"; then exit 1; fi
mkdir -p app/build/streaming-trial
name="Wut-Browser-$version.apk"
cp "$apk" "app/build/streaming-trial/$name"
cd app/build/streaming-trial
sha256sum "$name" > SHA256SUMS
sha256sum -c SHA256SUMS
