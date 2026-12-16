#!/usr/bin/env bash
# Separate, permission-free package. Do not include it in the Lab artifact.
set -euo pipefail
cd "$(dirname "$0")"
sdk="${ANDROID_HOME:?}"
tools="$sdk/build-tools/36.0.0"
android="$sdk/platforms/android-36/android.jar"
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
javac --release 8 -classpath "$android" -d "$dir" Chart.java
"$tools/d8" --lib "$android" --min-api 26 --output "$dir" "$dir"/dev/wut/chartfixture/*.class
"$tools/aapt" package -f -M AndroidManifest.xml -I "$android" -F "$dir/fixture.apk"
(cd "$dir" && "$tools/aapt" add fixture.apk classes.dex)
"$tools/zipalign" -f 4 "$dir/fixture.apk" "$dir/aligned.apk"
# Use a fresh disposable test key, unrelated to any signing credentials.
keytool -genkeypair -keystore "$dir/key.p12" -storepass changeit -alias chart -keyalg RSA \
  -keysize 2048 -validity 2 -dname 'CN=Wut Temporary Emulator Chart'
"$tools/apksigner" sign --ks "$dir/key.p12" --ks-pass pass:changeit --out "$dir/signed.apk" "$dir/aligned.apk"
"$tools/apksigner" verify "$dir/signed.apk"
mkdir -p ../../app/build/clock-fixture
cp "$dir/signed.apk" ../../app/build/clock-fixture/chart.apk
