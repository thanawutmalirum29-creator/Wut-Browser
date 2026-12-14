#!/usr/bin/env bash
# Fresh, owner-operated Debian/Ubuntu server. Fetch one reviewed source commit.
set -euo pipefail

install_wut_direct() {
  local revision=${1:-} player=${2:-https://wut-browser-web.pages.dev}
  [[ $revision =~ ^[a-f0-9]{40}$ ]] || { echo 'Supply the full reviewed Git commit.' >&2; return 1; }
  [[ $player =~ ^https://([a-z0-9-]+\.)?wut-browser-web\.pages\.dev$ ]] || {
    echo 'Use the exact Wut Browser production or Pages preview origin.' >&2; return 1;
  }
  [[ -t 1 && -t 2 ]] || { echo 'Run in a private interactive terminal to display the one-use QR.' >&2; return 1; }
  if (( EUID != 0 )); then
    command -v sudo >/dev/null || { echo 'Use a root terminal on the new host.' >&2; return 1; }
    sudo bash -c "set -euo pipefail; $(declare -f install_wut_direct); install_wut_direct \"\$@\"" wut "$revision" "$player"
    return
  fi
  unset DOCKER_HOST DOCKER_CONTEXT COMPOSE_FILE COMPOSE_PROJECT_NAME
  cd /
  umask 022
  if ! command -v git >/dev/null || ! command -v ip >/dev/null ||
     ! command -v python3 >/dev/null || ! docker compose version >/dev/null 2>&1; then
    command -v apt-get >/dev/null || { echo 'Install git, iproute2, Python 3 and Docker Compose v2.' >&2; return 1; }
    export DEBIAN_FRONTEND=noninteractive
    apt-get update
    local packages=(ca-certificates git iproute2 python3)
    if ! command -v docker >/dev/null; then packages+=(docker.io); fi
    if ! docker compose version >/dev/null 2>&1; then
      if apt-cache show docker-compose-v2 >/dev/null 2>&1; then packages+=(docker-compose-v2)
      elif apt-cache show docker-compose-plugin >/dev/null 2>&1; then packages+=(docker-compose-plugin)
      elif apt-cache show docker-compose 2>/dev/null | grep -E '^Version: ([0-9]+:)?[2-9]\.' >/dev/null; then packages+=(docker-compose)
      else echo 'This distribution needs Docker Compose v2. Use Ubuntu 24.04 or Debian 13.' >&2; return 1
      fi
    fi
    apt-get install -y --no-install-recommends "${packages[@]}"
  fi
  docker compose version
  if ! docker info >/dev/null 2>&1; then systemctl enable --now docker; fi
  docker info >/dev/null
  # No reset or volume deletion. Use a new, root-owned checkout for each update.
  local dest
  install -d -m 0755 /opt/wut-direct
  dest=$(mktemp -d /opt/wut-direct/host.XXXXXXXX)
  git init -q "$dest"
  cd "$dest"
  git remote add origin https://github.com/thanawutmalirum29-creator/Wut-Browser.git
  git sparse-checkout init --cone
  git sparse-checkout set cloud desktop/host desktop/supervisor app/src/main/assets/cloud web/public/runtime
  git fetch --quiet --filter=blob:none --depth=1 origin "$revision"
  [[ $(git rev-parse FETCH_HEAD) == "$revision" ]] || return 1
  git checkout --quiet --detach "$revision"
  export WUT_PLAYER_ORIGINS="$player"
  echo "Open $player/ → Cloud Play. Keep the QR and connection code private." >&2
  echo "New QR later: sudo bash $dest/cloud/install-direct.sh code" >&2
  bash cloud/install-direct.sh
}

install_wut_direct "$@"
