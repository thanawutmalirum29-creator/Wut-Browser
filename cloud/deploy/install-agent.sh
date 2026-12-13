#!/usr/bin/env bash
# Install/update the agent as an unprivileged user. No login autostart or
# restart until the operator requests it. Keep enrollment outside the package.
set -euo pipefail
umask 077
[[ $# == 2 && $EUID -ne 0 && "$HOME" =~ ^/[a-zA-Z0-9_./-]+$ ]] || {
  echo 'Usage as a dedicated user: install-agent.sh FILE.wut TRUSTED_ED25519_PUBLIC_KEY' >&2
  exit 1
}
here=$(cd "$(dirname "$0")" && pwd)
base="$HOME/.local/share/wut-agent"
unit="$HOME/.config/systemd/user/wut-agent.service"
node=$(command -v node)
[[ "$node" =~ ^/[a-zA-Z0-9_./-]+$ ]] || exit 1
"$node" -e 'const [a,b] = process.versions.node.split(".").map(Number); process.exit(a>22||a===22&&b>=12?0:1)'
mkdir -p "$base" "$(dirname "$unit")"
exec 9>"$base/install.lock"
flock -n 9
"$node" "$here/agent-package.mjs" install "$1" "$2" "$base"
if [[ ! -f "$base/start-agent.mjs" ]]; then
  install -m 600 "$here/start-agent.mjs" "$base/start-agent.mjs"
fi
if [[ ! -e "$unit" ]]; then
  cat >"$unit" <<UNIT
[Unit]
Description=Wut outbound agent
After=network-online.target
[Service]
WorkingDirectory=$base
Environment=WUT_AGENT_ROOT=$base
Environment=WUT_AGENT_FILE=$HOME/.config/wut/agent.json
ExecStart=$node $base/start-agent.mjs
Restart=on-failure
RestartSec=10s
NoNewPrivileges=true
UMask=0077
[Install]
WantedBy=default.target
UNIT
fi
echo 'Staged. Check enrollment and drain live sessions before starting the next version.'
