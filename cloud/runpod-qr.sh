#!/usr/bin/env bash
# Run in a private RunPod Jupyter terminal. Temporary WUT2 owner, no Docker.
set -Eeuo pipefail
umask 022
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
fail() { echo "Wut: $*" >&2; exit 1; }
[[ -t 1 && -t 2 ]] || fail 'ใช้ Terminal ส่วนตัวใน JupyterLab'
action=${2:-start}
if [[ ${1:-} == stop ]]; then action=stop; fi
case "$action" in
  start|restart) [[ ${1:-} =~ ^[a-f0-9]{40}$ ]] || fail 'ต้องระบุ Git revision' ;;
  stop) ;;
  *) fail 'เลือก start, restart หรือ stop' ;;
esac
[[ $EUID == 0 && $(uname -m) == x86_64 && -n ${RUNPOD_POD_ID:-} ]] || fail 'ต้องใช้ RunPod Linux x86_64 และ root'
[[ -d /workspace && -w /workspace ]] || fail 'ตรวจ /workspace'
root=/opt/wut-runpod
account=wut-pod

# Older launches hold fd 9 in the root shell, with the Node child running
# under the dedicated account. Match both, never a process name or port alone.
stop_host() {
  local uid proc parent candidate='' argv
  uid=$(id -u "$account" 2>/dev/null) || return 1
  [[ $uid != 0 ]] || return 1
  for proc in /proc/[0-9]*; do
    [[ $(stat -c %u "$proc" 2>/dev/null) == "$uid" ]] || continue
    mapfile -d '' -t argv 2>/dev/null < "$proc/cmdline" || continue
    case "${argv[0]:-}" in node|"$root/node/bin/node") ;; *) continue ;; esac
    if [[ ${argv[1]:-} == --use-system-ca && ${argv[2]:-} == --use-env-proxy ]]; then
      argv=("${argv[@]:3}")
    else
      argv=("${argv[@]:1}")
    fi
    [[ ${#argv[@]} == 2 && ${argv[0]} == desktop/host/runpod-qr.mjs &&
       ${argv[1]} =~ ^/workspace/Wut-QR-[a-zA-Z0-9]{8}\.png$ ]] || continue
    parent=$(awk '/^PPid:/ {print $2}' "$proc/status" 2>/dev/null) || continue
    [[ $parent =~ ^[0-9]+$ && /proc/$parent/fd/9 -ef /run/wut-qr.lock ]] || continue
    [[ -z $candidate ]] || return 1
    candidate=${proc##*/}
  done
  [[ -n $candidate ]] || return 1
  echo 'กำลังปิดเฉพาะ Wut และเซสชันเดิม'
  # Send with the service UID so no root-owned process can be signalled.
  setpriv --reuid="$account" --regid="$(id -g "$account")" --clear-groups --no-new-privs \
    bash -c 'kill -TERM "$1"' wut "$candidate"
}

exec 9>>/run/wut-qr.lock
if ! flock -n 9; then
  [[ $action != start ]] || fail 'Wut ทำงานอยู่แล้ว หากต้องการ QR ใหม่ให้ใช้ restart ใน Terminal ใหม่'
  stop_host || fail 'ยังระบุ Wut เดิมไม่ได้ หากกำลังติดตั้งให้รอแล้วลองอีกครั้ง'
  flock -w 15 9 || fail 'Wut ยังปิดไม่เสร็จ ลองใหม่อีกครั้ง'
fi
if [[ $action == stop ]]; then
  echo 'Wut หยุดแล้ว'
  exit 0
fi
rev=$1
repo=$root/$rev
export DEBIAN_FRONTEND=noninteractive
echo '[1/4] ตรวจ Linux และบัญชีสำหรับ Wut'
if ! command -v git >/dev/null || ! command -v xz >/dev/null || ! command -v setpriv >/dev/null || ! command -v useradd >/dev/null; then
  apt-get update
  apt-get install -y --no-install-recommends ca-certificates git xz-utils util-linux passwd
fi
if ! id "$account" >/dev/null 2>&1; then
  useradd --system --home-dir /var/lib/wut-pod --shell /usr/sbin/nologin --create-home "$account"
fi
[[ $(id -u "$account") != 0 && $(getent passwd "$account" | cut -d: -f6) == /var/lib/wut-pod ]] || fail 'บัญชี wut-pod ถูกใช้อยู่'
as_host=(setpriv --reuid="$account" --regid="$(id -g "$account")" --clear-groups --no-new-privs)
# RunPod container policy can block Chromium user namespaces. Use a
# browser with its own content sandbox instead of changing Pod permissions.
engine=chromium
if ! "${as_host[@]}" unshare --user --map-root-user true 2>/dev/null; then
  engine=firefox
  echo 'Pod จำกัด user namespaces เลือก Firefox สำหรับ Wut'
fi
install -d -m 0755 "$root"
echo '[2/4] ตรวจ Node.js และ Wut Browser'
if [[ ! -x $root/node/bin/node ]]; then
  temp=$(mktemp -d "$root/node.XXXXXXXX")
  curl --retry 3 -fsSL https://nodejs.org/dist/v24.22.3/node-v24.22.3-linux-x64.tar.xz -o "$temp/archive"
  echo "4f2b175a6d53a5c617a80dba2676238a0688cef28c6da4eba35c7d844e66fcfb  $temp/archive" | sha256sum -c -
  tar -xJf "$temp/archive" -C "$temp"
  mv -T "$temp/node-v24.22.3-linux-x64" "$root/node"
  unlink "$temp/archive"
  rmdir "$temp"
fi
export PATH="$root/node/bin:$PATH" PLAYWRIGHT_BROWSERS_PATH="$root/browsers"
if [[ ! -d $repo ]]; then
  src=$(mktemp -d "$root/src.XXXXXXXX")
  git init -q "$src"
  git -C "$src" remote add origin https://github.com/thanawutmalirum29-creator/Wut-Browser.git
  git -C "$src" sparse-checkout init --cone
  git -C "$src" sparse-checkout set desktop/host desktop/supervisor app/src/main/assets/cloud cloud/public
  GIT_TERMINAL_PROMPT=0 git -C "$src" fetch --quiet --filter=blob:none --depth=1 origin "$rev"
  git -C "$src" checkout --quiet --detach "$rev"
  chmod 755 "$src"
  mv -T "$src" "$repo"
fi
cd "$repo"
[[ $(git rev-parse HEAD) == "$rev" ]] && git diff --quiet HEAD -- || fail 'ซอร์ส Wut ไม่ตรงกับรุ่นที่เลือก'
echo "[3/4] ตรวจ $engine และไลบรารี"
if [[ ! -f .pod-ready-$engine ]]; then
  for dir in desktop cloud/public; do
    npm --prefix "$dir" ci --omit=dev --ignore-scripts --no-audit --no-fund
  done
  cli=desktop/node_modules/playwright-core/cli.js
  if [[ $engine == firefox ]]; then
    node "$cli" install-deps firefox
    node "$cli" install firefox
  else
    node "$cli" install --no-shell chromium
    chrome=$(cd desktop && node -p 'require("playwright-core").chromium.executablePath()')
    if ldd "$chrome" | grep 'not found' >/dev/null; then
      node "$cli" install-deps chromium
    fi
  fi
  chmod -R a+rX "$PLAYWRIGHT_BROWSERS_PATH"
  touch ".pod-ready-$engine"
fi
install -m 0755 cloud/runpod-qr.sh "$root/manage.sh"
echo "[4/4] ทดสอบเปิด $engine จับภาพ และตรวจ Wut Relay"
png=$(mktemp /workspace/Wut-QR-XXXXXXXX.png)
trap 'unlink "$png" 2>/dev/null || true' EXIT
"${as_host[@]}" \
  env -i HTTPS_PROXY="${HTTPS_PROXY:-${https_proxy:-}}" NO_PROXY="${NO_PROXY:-${no_proxy:-}}" \
  WUT_POD_BROWSER="$engine" HOME=/var/lib/wut-pod PATH="$PATH" LANG=C.UTF-8 PLAYWRIGHT_BROWSERS_PATH="$PLAYWRIGHT_BROWSERS_PATH" \
  node --use-system-ca --use-env-proxy desktop/host/runpod-qr.mjs "$png" 3>"$png" 9>&- </dev/null
