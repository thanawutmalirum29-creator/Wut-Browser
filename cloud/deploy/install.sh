#!/usr/bin/env bash
# Install a reviewed source tree as a Linux user service. No remote shell or root.
set -euo pipefail
umask 077
operation=${1:-install}
root=$(cd "$(dirname "$0")/../.." && pwd)
base="$HOME/.local/share/wut-runtime"
cfg="$HOME/.config/wut-runtime/runtime.env"
unit="$HOME/.config/systemd/user/wut-runtime.service"
node=$(command -v node)
[[ $EUID -ne 0 && -s $cfg && $HOME =~ ^/[a-zA-Z0-9_./-]+$ && $node =~ ^/[a-zA-Z0-9_./-]+$ ]] ||
  { echo "Use a dedicated non-root user with an absolute Node path and private $cfg" >&2; exit 1; }
[[ $(stat -c %a "$cfg") == 600 || $(stat -c %a "$cfg") == 400 ]] || exit 1
mkdir -p "$base" "$(dirname "$unit")"
exec 9>"$base/install.lock"
flock -n 9
old=$(readlink "$base/current" || true)
case "$operation" in
  install) [[ -z $old && ! -e $unit ]] || { echo 'Already installed'; exit 1; } ;;
  update|rollback) [[ -d "$old" && -f $unit ]] || exit 1 ;;
  *) echo 'Use install, update or rollback' >&2; exit 1 ;;
esac
if [[ $operation == rollback ]]; then
  next=$(readlink "$base/previous")
  [[ -d $next && $next == "$base"/release.* ]] || exit 1
else
  next=$(mktemp -d "$base/release.XXXXXXXX")
  cd "$root"
  mkdir -p "$next/cloud/deploy" "$next/app/src/main/assets" "$next/web/public/runtime"
  cp cloud/{*.js,*.mjs,package.json,package-lock.json} "$next/cloud/"
  cp cloud/deploy/check.mjs "$next/cloud/deploy/"
  cp -R app/src/main/assets/cloud "$next/app/src/main/assets/"
  cp web/public/runtime/{orbit-core.wasm,orbit-worker.js} "$next/web/public/runtime/"
  (cd "$next/cloud" && npm ci --ignore-scripts --omit=dev --no-fund --no-audit)
fi
check_runtime() {
  "$node" --env-file="$cfg" "$1/cloud/deploy/check.mjs" "$2"
}
point_release() {
  ln -s "$1" "$base/link.$$"
  mv -Tf "$base/link.$$" "$base/$2"
}
check_runtime "$next" preflight
if [[ $operation == install ]]; then
  cat > "$unit" <<UNIT
[Unit]
Description=Wut Cloud Runtime
After=network-online.target
[Service]
WorkingDirectory=$base/current/cloud
ExecStart=$node --env-file=$cfg server.mjs
Restart=on-failure
RestartSec=5s
TimeoutStopSec=75s
UMask=0077
NoNewPrivileges=true
[Install]
WantedBy=default.target
UNIT
  systemctl --user daemon-reload
  systemctl --user enable wut-runtime.service
else
  if systemctl --user is-active --quiet wut-runtime.service; then check_runtime "$old" drain; fi
  point_release "$old" previous
fi
point_release "$next" current
if systemctl --user restart wut-runtime.service; then
  for attempt in 1 2 3 4 5; do
    sleep 2
    if check_runtime "$next" health; then echo "Runtime ready: $next"; exit 0; fi
  done
fi
if [[ -n $old ]]; then
  point_release "$old" current
  systemctl --user restart wut-runtime.service
  echo 'Previous release restored. Verify its health.' >&2
else
  echo 'Initial install failed. Check the user service and the private configuration.' >&2
fi
exit 1
