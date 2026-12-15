#!/usr/bin/env bash
set -euo pipefail
adb -s emulator-5554 shell getprop sys.boot_completed | grep -q 1
echo no | avdmanager create avd --name receiver --package 'system-images;android-37.0;google_apis;x86_64' --device pixel_2
config="${ANDROID_AVD_HOME:-$HOME/.android/avd}/receiver.avd/config.ini"
test -f "$config"
printf '\nhw.cpu.ncore=2\nhw.ramSize=3072M\nvm.heapSize=512M\ndisk.dataPartition.size=3072M\n' >> "$config"
df -h "$RUNNER_TEMP"
"$ANDROID_HOME/emulator/emulator" -port 5556 -avd receiver -no-window -gpu software -no-snapshot -noaudio -no-boot-anim -camera-back none > "$RUNNER_TEMP/receiver.log" 2>&1 &
pid=$!
trap 'adb -s emulator-5556 emu kill >/dev/null 2>&1 || true' EXIT
for attempt in {1..150}; do
  if adb -s emulator-5556 shell getprop sys.boot_completed 2>/dev/null | grep -q 1; then break; fi
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  sleep 2
done
adb devices
adb -s emulator-5556 shell getprop sys.boot_completed | grep -q 1 || { tail -n 35 "$RUNNER_TEMP/receiver.log"; exit 1; }
for device in emulator-5554 emulator-5556; do
  adb -s "$device" shell input keyevent KEYCODE_WAKEUP
  adb -s "$device" shell wm dismiss-keyguard
  adb -s "$device" shell settings put system screen_off_timeout 600000
  adb -s "$device" shell settings put global animator_duration_scale 0
done
python3 -u scripts/paired-trial.py
