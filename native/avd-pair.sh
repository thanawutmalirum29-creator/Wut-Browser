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
profiles=()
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
check=(python -u qualify.py)
if (( ${API_LEVEL:-30} >= 35 )); then check+=(--require-targeted); fi
[[ $count =~ ^[1-9][0-9]*$ ]] || exit 2
ram=${AVD_MEMORY_MIB:-2048}
[[ $ram =~ ^[1-9][0-9]*$ ]] || exit 2
options=()
if ((ram < 2048)); then options+=(-lowram); fi
for ((n=0; n<count; ++n)); do
  if [[ -r /proc/meminfo ]]; then
    available=$(awk '/^MemAvailable:/ {print int($2/1024)}' /proc/meminfo)
    echo "Before AVD $((n+1)): ${available} MiB available, ${ram} MiB guest"
    if ((available < ram+1024)); then
      echo "Insufficient memory for the next AVD and host overhead" >&2
      exit 1
    fi
  fi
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
  emulator -avd "$name" -port "$port" -accel on -cores 2 -memory "$ram" "${options[@]}" -skin 360x640 \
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
  # New emulator versions may clamp -memory. Budget the following VM
  # from observed RAM instead of assuming the requested size was honored.
  actual=$("${device[@]}" shell cat /proc/meminfo | awk '/^MemTotal:/ {print int(($2+131071)/131072)*128}')
  [[ $actual =~ ^[1-9][0-9]*$ ]] || exit 1
  echo "Guest RAM rounded up to 128 MiB: $actual MiB"
  if ((actual > ram)); then ram=$actual; fi
  "${device[@]}" shell svc power stayon true
  "${device[@]}" shell wm dismiss-keyguard
  "${device[@]}" install --no-incremental build/fixture.apk
  targets+=("$serial:0")
  if [[ ${PRIVACY:-false} == true && $n == 0 ]]; then
    "${device[@]}" install --no-incremental build/cover.apk
    python -u tests/private_display.py "$serial" "$name"
  fi
  if [[ ${PROFILES:-false} == true ]]; then
    # Only on this fresh test AVD, after confirming its random console name.
    mode=shell
    if [[ ${ROOT_CHECK:-false} == true && $n == 0 ]]; then
      mode=aosp
      python -u tests/owner_service.py "$serial"
    fi
    profile=$(python profiles.py --create-managed-profile --serial "$serial" --mode "$mode" --package dev.wut.fixture)
    [[ $profile =~ ^[1-9][0-9]*$ ]]
    echo "Verified new $mode managed profile on AVD $((n+1))"
    profiles+=("$serial:$profile")
    if [[ ${PRIVACY:-false} == true && $n == 0 ]]; then
      python -u tests/profile_pause.py "$serial" "$name" "$profile"
    fi
  fi
  if [[ ${FINAL_ONLY:-false} == true ]]; then continue; fi
  if ((n+1 == 6 && count > 6 && ${#profiles[@]} == 6)); then
    "${check[@]}" "${targets[@]}" "${profiles[@]}"
  fi
  case "$((n+1))" in
    1|2|4|8|12|16)
      if ((n+1 < count)); then "${check[@]}" "${targets[@]}"; fi ;;
  esac
done
if [[ ${FINAL_ONLY:-false} != true ]] && ((${#profiles[@]})); then
  "${check[@]}" "${targets[@]}"
fi
"${check[@]}" "${targets[@]}" "${profiles[@]}"
if [[ ${DESKTOP:-false} == true && $count -ge 2 ]]; then
  xvfb-run -a node ../desktop/test/native-android.cjs "${targets[@]:0:2}"
fi
if [[ ${RECEIVER:-false} == true && $count -ge 2 ]]; then
  for engine in chromium webkit; do
    reboot=0
    if [[ ${REBOOT_CHECK:-false} == true && $engine == chromium ]]; then reboot=1; fi
    WUT_TEST_REBOOT="$reboot" WUT_TEST_RECONNECT=1 WUT_RECEIVER_ENGINE="$engine" node ../web/tests/native-android.mjs "${targets[@]:0:2}"
  done
  for engine in chromium webkit; do
    WUT_RECEIVER_ENGINE="$engine" node ../web/tests/native-multihost.mjs "${targets[@]:0:2}"
    WUT_RECEIVER_ENGINE="$engine" node ../web/tests/native-peer-grid.mjs "${targets[@]:0:2}"
  done
fi
if [[ ${GRID:-false} == true ]]; then
  for engine in chromium webkit; do
    WUT_RECEIVER_ENGINE="$engine" node ../web/tests/native-grid.mjs "${targets[@]}" "${profiles[@]}"
  done
fi
