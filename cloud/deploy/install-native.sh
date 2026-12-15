#!/usr/bin/env bash
# Linux WUT2 native deployment and owner CLI. No root or Docker daemon.
set -Eeuo pipefail
umask 077
fail() { echo "$*" >&2; exit 1; }
[[ $(uname -s) == Linux && $EUID != 0 && $HOME == /* ]] || fail 'Run under a regular Linux account.'
base=$HOME/.local/share/wut-native
cli=$HOME/.local/bin/wut-native
unit=$HOME/.config/systemd/user/wut-native.service
source_file=$(realpath "$0")
action=${1:-help}
mkdir -p "$base"/{versions,receipts,state}
if [[ $action != serve ]]; then
  exec 9>"$base/operation.lock"
  flock -n 9 || fail 'Another native Host operation is in progress.'
fi
current=
if [[ -L "$base/current" ]]; then
  target=$(readlink "$base/current")
  [[ $target =~ ^versions/([a-f0-9]{40})$ ]] || fail 'Unexpected active release link.'
  current=${BASH_REMATCH[1]}
fi
tmp=$(mktemp -d "$base/operation.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
facts() {
  local memory available limit used disk
  memory=$(awk '/^MemTotal:/ {print int($2/1024)}' /proc/meminfo)
  available=$(awk '/^MemAvailable:/ {print int($2/1024)}' /proc/meminfo)
  if [[ -r /sys/fs/cgroup/memory.max && -r /sys/fs/cgroup/memory.current ]]; then
    read -r limit < /sys/fs/cgroup/memory.max
    read -r used < /sys/fs/cgroup/memory.current
    if [[ $limit =~ ^[0-9]+$ ]] && ((limit / 1048576 < memory)); then
      memory=$((limit / 1048576))
      if (( (limit - used) / 1048576 < available )); then available=$(((limit - used) / 1048576)); fi
    fi
  fi
  disk=$(df -Pm "$base" | awk 'NR==2 {print $4}')
  echo "$(nproc) CPU · $available/$memory MiB RAM available · $disk MiB free" >&2
  if ((memory < 1024 || available < 480)); then
    echo 'Low memory. Start with 144p snapshots and check free memory before opening more tabs.' >&2
  fi
}
inventory() {
  (cd "$1"
   [[ -z $(find . ! -type d ! -type f -print -quit) ]] || exit 1
   find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum)
}
verify() {
  local id=$1
  [[ $id =~ ^[a-f0-9]{40}$ && -d $base/versions/$id && ! -L $base/versions/$id ]] || fail 'Select an installed commit from wut-native versions.'
  inventory "$base/versions/$id" | cmp -s - "$base/receipts/$id" || fail 'Installed files differ from the verified release. Refusing to run.'
}
run() {
  local root=$base/versions/$current
  "$root/node" "$root/native.cjs" "$base/state" "$@"
}
stage() {
  local id=$1 repo=$2 arch sha node archive stage=$tmp/release
  [[ $id =~ ^[a-f0-9]{40}$ ]] || fail 'Supply the reviewed full Git commit ID.'
  if [[ -e "$base/versions/$id" ]]; then verify "$id"; return; fi
  facts
  if [[ -z $repo ]]; then
    repo=$tmp/source
    git init -q "$repo"
    git -C "$repo" fetch -q --depth=1 --filter=blob:none https://github.com/thanawutmalirum29-creator/Wut-Browser.git "$id"
  fi
  [[ $(git -C "$repo" rev-parse --verify "$id^{commit}") == "$id" ]] || fail 'Commit verification failed.'
  mkdir -p "$tmp/files" "$stage"/{host/vendor,supervisor}
  git -C "$repo" archive "$id" desktop/{package.json,package-lock.json,host,supervisor} \
    cloud/{control.mjs,runtime.mjs,public/protocol.mjs,public/terminal.mjs,deploy/native.cjs} | tar -x -C "$tmp/files"
  cp "$tmp/files"/desktop/package*.json "$tmp/files"/cloud/{public/terminal.mjs,deploy/native.cjs} "$stage/"
  cp "$tmp/files"/desktop/host/*.mjs "$stage/host/"
  cp "$tmp/files"/desktop/supervisor/*.cjs "$stage/supervisor/"
  cp "$tmp/files"/cloud/{control.mjs,runtime.mjs,public/protocol.mjs} "$stage/host/vendor/"
  echo '{}' > "$stage/network.json"
  case $(uname -m) in
    x86_64) arch=x64; sha=e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17 ;;
    aarch64) arch=arm64; sha=1d72b6c0f94bed300f455af7a57c373b1b899cf6768c51176b336a200db5de31 ;;
    *) fail 'The pinned native runtime supports Linux x86-64 and ARM64 only.' ;;
  esac
  node=node-v24.24.0-linux-$arch
  archive=$base/$node.tar.xz
  if ! printf '%s  %s\n' "$sha" "$archive" | sha256sum --check --status 2>/dev/null; then
    curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 -o "$tmp/node.tar.xz" "https://nodejs.org/dist/v24.24.0/$node.tar.xz"
    printf '%s  %s\n' "$sha" "$tmp/node.tar.xz" | sha256sum --check --status || fail 'Node SHA-256 mismatch.'
    mv -T "$tmp/node.tar.xz" "$archive"
  fi
  tar -xJf "$archive" -C "$tmp"
  PATH="$tmp/$node/bin:$PATH" "$tmp/$node/bin/npm" --prefix "$stage" ci --omit=dev --ignore-scripts --no-bin-links --no-audit --no-fund
  cp "$tmp/$node/bin/node" "$stage/node"
  inventory "$stage" > "$tmp/receipt"
  mv -T "$tmp/receipt" "$base/receipts/$id"
  mv -T "$stage" "$base/versions/$id"
  verify "$id"
}
activate() {
  ln -s "versions/$1" "$tmp/current"
  mv -Tf "$tmp/current" "$base/current"
  current=$1
}
start() {
  if [[ -f $unit ]] && systemctl --user is-enabled --quiet wut-native.service; then
    run start && systemctl --user start wut-native.service || return 1
  else
    run start background || return 1
  fi
  run ready
}
switch_to() {
  local next=$1 previous=$current live=0
  verify "$next"
  "$base/versions/$next/node" "$base/versions/$next/native.cjs" "$base/state" preflight
  if [[ -n "$previous" ]]; then
    verify "$previous"
    if run wanted; then live=1; run stop; fi
  fi
  activate "$next"
  if ((live)) && ! start; then
    run stop
    activate "$previous"
    start
    fail 'The candidate did not start. Restored the previous release.'
  fi
  echo "Active native Host source $current"
}
case "$action" in
  install)
    [[ ! -e $cli || -f $base/managed-cli ]] || fail "An unrelated $cli exists."
    if [[ ${2:-} =~ ^[a-f0-9]{40}$ ]]; then
      id=$2; shift
      stage "$id" ''
    else
      repo=$(git -C "$(dirname "$source_file")" rev-parse --show-toplevel)
      id=$(git -C "$repo" rev-parse HEAD)
      git -C "$repo" show "$id:cloud/deploy/install-native.sh" | cmp -s - "$source_file" || fail 'Run the reviewed setup script from its matching checkout.'
      stage "$id" "$repo"
    fi
    switch_to "$id"
    mkdir -p "$(dirname "$cli")"
    install -m 700 "$source_file" "$tmp/cli"
    mv -Tf "$tmp/cli" "$cli"
    touch "$base/managed-cli"
    echo "Run $cli start, then $cli qr from a private terminal."
    if [[ ${2:-} == --start ]]; then
      start
      if [[ -t 1 ]]; then run qr; fi
    fi ;;
  update) stage "${2:-}" ''; switch_to "$2" ;;
  rollback) switch_to "${2:-}" ;;
  versions) echo "Active $current"; ls -1 "$base/versions" ;;
  status|qr|stop|revoke|start|restart|autostart|serve|relay)
    verify "$current"
    case "$action" in
      serve)
        rmdir "$tmp"
        trap - EXIT
        exec "$base/current/node" "$base/current/native.cjs" "$base/state" serve ;;
      status) facts; echo "Active $current"; run status ;;
      stop|revoke|qr) run "$action" ;;
      start) start ;;
      restart) run stop; start ;;
      relay)
        run relay "${2:-}"
        if run wanted; then run stop; start; fi ;;
      autostart)
        case ${2:-} in
          on)
            mkdir -p "$(dirname "$unit")"
            [[ ! -e $unit ]] || grep -qxF '# Wut native managed unit' "$unit" || fail "An unrelated unit exists."
            cat > "$tmp/unit" <<'UNIT'
# Wut native managed unit
[Unit]
Description=Wut native private Host
[Service]
ExecStart="%h/.local/bin/wut-native" serve
Restart=on-failure
RestartSec=10
KillMode=mixed
TimeoutStopSec=20
UMask=0077
[Install]
WantedBy=default.target
UNIT
            mv -Tf "$tmp/unit" "$unit"
            systemctl --user daemon-reload
            systemctl --user enable wut-native.service ;;
          off) systemctl --user disable wut-native.service ;;
          *) fail 'Use autostart on or autostart off.' ;;
        esac ;;
    esac ;;
  *) echo 'wut-native install [COMMIT] [--start] | status | start | qr | restart | stop | revoke | autostart on/off | relay HTTPS_ORIGIN/off | versions | update COMMIT | rollback COMMIT' ;;
esac
