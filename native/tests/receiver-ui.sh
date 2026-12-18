#!/usr/bin/env bash
# Run only in the Native branch CI job with a fresh, dedicated UI emulator.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REF:-} == refs/heads/work/native-multi-instance ]]
[[ "$(adb devices | awk '$2=="device"{print $1}')" == emulator-5554 ]]
device=(adb -s emulator-5554)
[[ "$("${device[@]}" shell getprop ro.kernel.qemu | tr -d '\r')" == 1 ||
   "$("${device[@]}" shell getprop ro.boot.qemu | tr -d '\r')" == 1 ]]
deadline=$((SECONDS+90))
until [[ "$("${device[@]}" shell getprop sys.boot_completed | tr -d '\r')" == 1 ]] &&
      "${device[@]}" shell pm path android | grep -q '^package:' &&
      "${device[@]}" shell settings get global device_provisioned | grep -q '^1'; do
  if ((SECONDS>=deadline)); then echo 'System services unavailable'; exit 1; fi
  sleep 2
done
echo "System services ready on the empty UI emulator"
for pkg in dev.wut.browser dev.wut.browser.test; do
  [[ -z "$("${device[@]}" shell pm path "$pkg")" ]]
done
"${device[@]}" install --no-incremental app/build/outputs/apk/debug/app-debug.apk
"${device[@]}" install --no-incremental app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
umask 077
certs=app/build/generated/networkFixtures/testAssets/network-fixtures
tmp=$(mktemp -d "$RUNNER_TEMP/native-ui.XXXXXXXX")
openssl pkey -inform DER -in "$certs/trusted-key.der" -out "$tmp/leaf.pem"
native/private/venv/bin/python native/host.py --db "$tmp/empty.db" serve --port 18435 \
  --cert "$certs/trusted-chain.pem" --key "$tmp/leaf.pem" &
server=$!
trap 'kill "$server" || true' EXIT
curl --retry-connrefused --retry 5 --cacert app/build/generated/networkFixtures/debugRes/raw/wut_network_fixture_ca.pem \
  --fail https://127.0.0.1:18435/native/status
"${device[@]}" reverse tcp:18435 tcp:18435
timeout 180 "${device[@]}" shell am instrument -w -e class dev.wut.browser.NativeReceiverTest \
  dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner | tee "$tmp/result"
if ! grep -F 'OK (1 test)' "$tmp/result"; then
  "${device[@]}" logcat -d -s NativeTest:I | tail -12
  exit 1
fi
