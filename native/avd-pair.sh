#!/usr/bin/env bash
# Disposable test devices only. Never reuse an owner's AVD or install on a
# serial until the console has confirmed the unique AVD name for this run.
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_HOME:?Set ANDROID_HOME}"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
export ANDROID_AVD_HOME
mkdir -p private
ANDROID_AVD_HOME=$(mktemp -d "$PWD/private/pair.XXXXXXXX")
image="system-images;android-${API_LEVEL:-30};default;x86_64"
pids=()
targets=()
cleanup() {
  if (( $? != 0 )); then
    # Only gather diagnostics from the ephemeral AVDs that passed the name check.
    for target in "${targets[@]}"; do
      adb -s "${target%:*}" logcat -d -s InputDispatcher:W InputManager:W AndroidRuntime:E | tail -25 || true
    done
  fi
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  wait || true
}
trap cleanup EXIT
adb start-server
emulator -accel-check
export WUT_COUNTER_DIAGNOSTICS=1
count=${COUNT:-2}
[[ $count =~ ^[1-9][0-9]*$ ]] || exit 2
for ((n=0; n<count; ++n)); do
  port=$((5554+2*n))
  serial="emulator-$port"
  name="Counter_${ANDROID_AVD_HOME##*.}_$n"
  if adb devices | grep -q "^$serial[[:space:]]"; then
    echo "Emulator port already in use" >&2
    exit 1
  fi
  echo no | avdmanager create avd --name "$name" --package "$image"
  # Avoid reserving a phone-sized data partition for each empty test VM.
  echo 'disk.dataPartition.size=2048M' >> "$ANDROID_AVD_HOME/$name.avd/config.ini"
  emulator -accel-check
  emulator -avd "$name" -port "$port" -accel on -cores 2 -memory 2048 -skin 360x640 \
    -gpu swiftshader_indirect -no-window -no-boot-anim -no-audio -no-snapshot -no-metrics \
    >"$ANDROID_AVD_HOME/$name.log" 2>&1 &
  pids+=("$!")
  device=(adb -s "$serial")
  deadline=$((SECONDS+360))
  until [[ "$(timeout 10 "${device[@]}" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]]; do
    if ((SECONDS >= deadline)) || ! kill -0 "${pids[$n]}" 2>/dev/null; then
      echo "AVD $n failed to boot. Inspect the private emulator log." >&2
      grep -Ei 'ERROR|PANIC|FATAL|space|KVM|accel|permission' "$ANDROID_AVD_HOME/$name.log" | tail -12 || true
      exit 1
    fi
    sleep 2
  done
  [[ "$("${device[@]}" emu avd name | tr -d '\r' | head -1)" == "$name" ]]
  "${device[@]}" shell svc power stayon true
  "${device[@]}" shell wm dismiss-keyguard
  "${device[@]}" install --no-incremental build/fixture.apk
  targets+=("$serial:0")
  case "$((n+1))" in
    1|2|4|8|12|16)
      if ((n+1 < count)); then python -u qualify.py "${targets[@]}"; fi ;;
  esac
done
python -u qualify.py --minutes "${MINUTES:-0}" "${targets[@]}"
if [[ ${RECEIVER:-false} == true && $count -ge 2 ]]; then
  for engine in chromium webkit; do
    WUT_RECEIVER_ENGINE="$engine" node ../web/tests/native-android.mjs "${targets[@]:0:2}"
  done
fi
