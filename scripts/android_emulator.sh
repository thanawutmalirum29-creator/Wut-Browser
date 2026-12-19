#!/usr/bin/env bash
# Boot a fresh, name-checked emulator for the selected GitHub Actions suite.
# Do not send input until the same system_server and all required services
# have responded repeatedly. Never use an existing AVD or an attached phone.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true ]]
case "${GITHUB_JOB:-}/${1:-}" in
  strict-device/strict)
    [[ ${GITHUB_REF:-} == refs/heads/work/strict-profile-isolation ]]
    api=37.0; suite=scripts/strict-device.sh ;;
  manager-device/manager)
    [[ ${GITHUB_REF:-} == refs/heads/work/game-copies ]]
    api=${MANAGER_API:?}
    [[ $api =~ ^(26|28|29|30|31|33|34|35|36|37[.]0)$ ]]
    suite=native/tests/game-manager.sh ;;
  android-app/menu)
    [[ ${GITHUB_REF:-} == refs/heads/work/native-multi-instance ]]
    api=${NATIVE_UI_API:-37.0}
    suite=native/tests/receiver-ui.sh ;;
  device-tests/full) api=37.0; suite=scripts/device-tests.sh ;;
  device-tests/migration) api=37.0; suite=scripts/targeted-migration-smoke.sh ;;
  device-tests-api35-regression/regression) api=35; suite=scripts/api35-regression-tests.sh ;;
  *) echo "Unrecognized disposable emulator suite" >&2; exit 2 ;;
esac
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
[[ $1 == manager || $api == 37.0 || $api == 35 ]]
image="system-images;android-${api};google_apis;x86_64"
sdkmanager emulator "$image"
export ANDROID_AVD_HOME
ANDROID_AVD_HOME=$(mktemp -d "$RUNNER_TEMP/native-app.XXXXXXXX")
name="Native_${ANDROID_AVD_HOME##*.}"
adb start-server
[[ -z "$(adb devices | tail -n +2 | tr -d '[:space:]')" ]]
echo no | avdmanager create avd --name "$name" --package "$image" --device pixel_2
# The default data partition filled during the first Google APIs boot,
# crashing system_server before the test APK was installed. New lab AVD only.
config="$ANDROID_AVD_HOME/$name.avd/config.ini"
sed -i '/^disk.dataPartition.size[[:space:]]*=/d; /^vm.heapSize[[:space:]]*=/d' "$config"
echo 'vm.heapSize=512' >> "$config"
echo 'disk.dataPartition.size=6144M' >> "$config"
df -h "$ANDROID_AVD_HOME"
emulator -accel-check
graphics=(-gpu swiftshader_indirect -feature -Vulkan)
if [[ $api == 37.0 ]]; then graphics=(-gpu swangle); fi
ram=4096
# The API 37 Google image runs two users, system launchers and WebView.
# Reserve memory for both users during the manager check on its fresh guest.
if [[ $1 == manager && ( $api == 37.0 || ${MANAGER_MANY:-false} == true ) ]]; then ram=6144; fi
emulator -avd "$name" -accel on -port 5554 -cores 2 -memory "$ram" -no-window "${graphics[@]}" \
  -no-snapshot -no-audio -no-boot-anim -no-metrics -camera-back none > "$ANDROID_AVD_HOME/boot.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" || true' EXIT
device=(adb -s emulator-5554)
deadline=$((SECONDS+300))
ready=0
previous=
navigation_ready=0
while ((ready < 8)); do
  if ((SECONDS >= deadline)) || ! kill -0 "$pid" 2>/dev/null; then
    echo "API $api emulator failed to stabilize"
    "${device[@]}" shell df -h /data || true
    grep -Ei 'ERROR|PANIC|FATAL|space|accel' "$ANDROID_AVD_HOME/boot.log" | tail -10 || true
    "${device[@]}" logcat -d -b crash | grep -E 'Abort message|Fatal signal|#[0-4]+[[:space:]]+pc' | tail -16 || true
    "${device[@]}" logcat -d -b all | grep -Ei 'Fatal signal|system_server.*died|FATAL EXCEPTION IN SYSTEM PROCESS|SurfaceFlinger.*(fatal|died|failed)|SQLiteFullException|[Ee]rror during boot' | tail -18 || true
    "${device[@]}" logcat -d -b crash | grep -E 'FATAL|system_server|Exception|Caused by' | tail -15 || true
    exit 1
  fi
  sleep 3
  current=$(timeout 8 "${device[@]}" shell pidof system_server 2>/dev/null | tr -d '\r' || true)
  if [[ "$previous" != "$current" ]]; then
    ready=0
    echo "Waiting for a stable Android system_server"
    previous=$current
  fi
  # API 37 repeatedly aborted surfaceflinger in the
  # RegionSampling thread on this headless host. Select Android's stock
  # three-button navigation on this new, name-checked test AVD only.
  if [[ $api == 37.0 && $navigation_ready == 0 && $current =~ ^[0-9]+$ ]] &&
      [[ "$(timeout 5 "${device[@]}" emu avd name 2>/dev/null | tr -d '\r' | head -1)" == "$name" ]] &&
      timeout 6 "${device[@]}" shell cmd overlay list --user 0 2>/dev/null | grep -F 'com.android.internal.systemui.navbar.threebutton' >/dev/null; then
    if timeout 8 "${device[@]}" shell cmd overlay enable-exclusive --category --user 0 com.android.internal.systemui.navbar.threebutton &&
        "${device[@]}" shell cmd overlay list --user 0 | grep -F '[x] com.android.internal.systemui.navbar.threebutton'; then
      navigation_ready=1
      ready=0
      echo "Using Android three-button navigation for the empty API 37 test AVD"
    fi
  fi
  if [[ $current =~ ^[0-9]+$ ]] && timeout 10 "${device[@]}" shell 'test "$(getprop sys.boot_completed)" = 1 &&
       service check power | grep -q ": found" &&
       service check window | grep -q ": found" &&
       wm size | grep -q "Physical size" &&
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
[[ "$("${device[@]}" shell getprop ro.build.version.sdk | tr -d '\r')" == "${api%%.*}" ]]
echo "Stable system services on API $api"
"${device[@]}" shell df -h /data
free=$("${device[@]}" shell df -k /data | awk 'NR==2 {print $4}')
[[ $free =~ ^[0-9]+$ ]] && ((free > 524288)) || { echo "Insufficient guest data space"; exit 1; }
"${device[@]}" shell input keyevent KEYCODE_WAKEUP
"${device[@]}" shell wm dismiss-keyguard
if [[ $1 != menu ]]; then
  for setting in window_animation_scale transition_animation_scale animator_duration_scale; do
    "${device[@]}" shell settings put global "$setting" 0
  done
  "${device[@]}" shell svc power stayon true
fi
bash "$suite"
