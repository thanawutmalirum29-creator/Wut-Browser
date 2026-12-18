#!/usr/bin/env bash
# The generic runner sends KEYCODE_MENU immediately after sys.boot_completed.
# API 37 can restart system services at that point. Own the disposable AVD
# through teardown so receiver-ui.sh runs only after services are responsive.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REF:-} == refs/heads/work/native-multi-instance ]]
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
image='system-images;android-37.0;google_apis;x86_64'
sdkmanager emulator "$image"
export ANDROID_AVD_HOME
ANDROID_AVD_HOME=$(mktemp -d "$RUNNER_TEMP/native-app.XXXXXXXX")
name="Native_${ANDROID_AVD_HOME##*.}"
adb start-server
[[ -z "$(adb devices | tail -n +2 | tr -d '[:space:]')" ]]
echo no | avdmanager create avd --name "$name" --package "$image" --device pixel_2
emulator -accel-check
emulator -avd "$name" -accel on -port 5554 -cores 2 -memory 4096 -no-window -gpu software \
  -no-snapshot -no-audio -no-boot-anim -no-metrics -camera-back none > "$ANDROID_AVD_HOME/boot.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" || true' EXIT
device=(adb -s emulator-5554)
deadline=$((SECONDS+360))
ready=0
while ((ready < 3)); do
  if ((SECONDS >= deadline)) || ! kill -0 "$pid" 2>/dev/null; then
    echo "API 37 emulator failed to stabilize"
    grep -Ei 'ERROR|PANIC|FATAL|space|accel' "$ANDROID_AVD_HOME/boot.log" | tail -10 || true
    exit 1
  fi
  sleep 3
  if timeout 10 "${device[@]}" shell 'test "$(getprop sys.boot_completed)" = 1 &&
       service check input | grep -q ": found" &&
       service check settings | grep -q ": found" &&
       pm path android | grep -q "^package:" &&
       settings get global device_provisioned | grep -q "^1"' 2>/dev/null; then
    ready=$((ready+1))
  else
    ready=0
  fi
done
[[ "$("${device[@]}" emu avd name | tr -d '\r' | head -1)" == "$name" ]]
"${device[@]}" shell svc power stayon true
"${device[@]}" shell wm dismiss-keyguard
bash native/tests/receiver-ui.sh
