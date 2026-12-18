#!/usr/bin/env bash
# Build independently of the browser, its version, and its production signer.
set -euo pipefail
cd "$(dirname "$0")"
sdk=${ANDROID_HOME:?Set ANDROID_HOME}
tools="$sdk/build-tools/${BUILD_TOOLS:-35.0.0}"
platform="$sdk/platforms/android-${API:-35}/android.jar"
for part in android fixture; do
  dst=build/$part
  rm -rf "$dst"
  mkdir -p "$dst/classes"
  javac -encoding UTF-8 --release 11 -classpath "$platform" -d "$dst/classes" "$part"/*.java
  "$tools/d8" --min-api 30 --lib "$platform" --output "$dst" "$dst"/classes/dev/wut/*/*.class
done
# Digests bind both the shell command and the Android 11 Counter exception.
# A rebuild with identical tools, classes and local test key should keep them.
epoch=2000-01-01T00:00:00Z
(cd build/android && jar --create --file ../bridge.jar --date="$epoch" classes.dex)
"$tools/aapt2" link -I "$platform" --manifest fixture/AndroidManifest.xml -o build/unsigned.apk
(cd build/fixture && jar --update --file ../unsigned.apk --date="$epoch" classes.dex)
"$tools/zipalign" -f 4 build/unsigned.apk build/aligned.apk
if [ ! -e build/fixture.jks ]; then
  keytool -genkeypair -keystore build/fixture.jks -alias fixture -keyalg RSA -validity 3650 \
    -dname CN=LocalWutFixture -storepass android -keypass android
fi
"$tools/apksigner" sign --ks build/fixture.jks --ks-pass pass:android --out build/fixture.apk build/aligned.apk
"$tools/apksigner" verify build/fixture.apk
