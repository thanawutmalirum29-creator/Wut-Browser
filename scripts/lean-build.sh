#!/usr/bin/env bash
# Disposable, private output only. No production signing, upload or Android publishing.
set -euo pipefail
test -z "${WUT_KEYSTORE_PATH:-}"
umask 077
dir=${1:?new trial directory required}
mkdir "$dir"
dir=$(realpath "$dir")
mkdir "$dir/keys"
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj '/CN=Wut emulator only' \
  -addext 'subjectAltName=IP:127.0.0.1' -addext 'basicConstraints=critical,CA:FALSE' \
  -keyout "$dir/keys/trial.key" -out "$dir/keys/trial.crt" 2>/dev/null
openssl pkcs8 -topk8 -nocrypt -in "$dir/keys/trial.key" -outform DER -out "$dir/keys/trial.pk8"

build() {
  local name=$1 prop=$2 code=$3
  bash gradlew --console=plain "-P$prop=true" "-PwutVersionCode=$code" -PwutReleaseSlices=true :app:assembleRelease
  mkdir "$dir/$name"
  cp app/build/outputs/apk/release/app-*-release-unsigned.apk "$dir/$name/"
  PYTHONPATH=scripts python3 - "$dir" "$name" <<'PY'
from pathlib import Path
import sys
from lean_pack import sign
root, name = Path(sys.argv[1]), sys.argv[2]
for arch in ("universal", "arm64-v8a", "armeabi-v7a", "x86", "x86_64"):
    target = root/name/(arch+".apk")
    sign(root/name/("app-"+arch+"-release-unsigned.apk"),target,root/"keys")
    print(name, arch, target.stat().st_size, flush=True)
PY
}
build control wutLeanControl 16
build core wutCoreOnly 17
build full wutLeanTrial 18
python3 scripts/lean_pack.py "$dir/full/universal.apk" "$dir/core/universal.apk" "$dir/keys" "$dir/origin"
