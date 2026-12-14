#!/usr/bin/env bash
# The Web app supplies both public arguments. No IP, key or account is needed.
set -Eeuo pipefail

install_wut_direct() {
  local revision=${1:-} player=${2:-https://wut-browser-web.pages.dev}
  [[ $revision =~ ^[a-f0-9]{40}$ ]] || { echo 'Use the complete command copied from Wut Browser.' >&2; return 1; }
  [[ $player =~ ^https://([a-z0-9-]+\.)?wut-browser-web\.pages\.dev$ ]] || {
    echo 'Use the exact Wut Browser production or Pages preview origin.' >&2; return 1;
  }
  command -v sha256sum >/dev/null || { echo 'Install coreutils before starting setup.' >&2; return 1; }
  [[ -t 1 && -t 2 ]] || { echo 'Run in a private interactive terminal to display the one-use QR.' >&2; return 1; }
  if (( EUID != 0 )); then
    command -v sudo >/dev/null || { echo 'Use a root terminal on the new host.' >&2; return 1; }
    sudo bash -c "set -Eeuo pipefail; $(declare -f install_wut_direct); install_wut_direct \"\$@\"" wut "$revision" "$player"
    return
  fi
  export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
  unset DOCKER_HOST DOCKER_CONTEXT COMPOSE_FILE COMPOSE_PROJECT_NAME WUT_DIRECT_ORIGIN
  cd /
  umask 022
  local ram swap cores disk arch dest root=/opt/wut-direct step='checking the Linux environment'
  trap 'echo "Wut setup stopped while $step. Correct the problem above and paste the same command again. No volume was removed." >&2' ERR
  [[ -r /proc/meminfo && -r /etc/os-release ]] || { echo 'Use an Ubuntu or Debian Linux VPS.' >&2; return 1; }
  arch=$(uname -m)
  cores=$(nproc)
  ram=$(awk '/^MemTotal:/ {print int($2/1024)}' /proc/meminfo)
  swap=$(awk '/^SwapTotal:/ {print int($2/1024)}' /proc/meminfo)
  disk=$(df -Pm /var/lib | awk 'NR==2 {print $4}')
  echo "CPU $cores ($arch) · RAM $ram MiB · swap $swap MiB · disk free $disk MiB" >&2
  [[ $arch == x86_64 ]] || { echo 'The verified image requires an x86-64 VPS. ARM images have not been qualified.' >&2; return 1; }
  (( cores >= 1 && ram >= 768 )) || { echo 'Use at least 1 vCPU and a nominal 1 GB of RAM.' >&2; return 1; }
  (( disk >= 4096 && $(df -Pm /opt | awk 'NR==2 {print $4}') >= 1024 )) ||
    { echo 'Free 4 GiB in /var/lib and 1 GiB in /opt for Docker and the verified download.' >&2; return 1; }
  exec 9>/run/wut-direct-install.lock
  flock -n 9 || { echo 'Another Wut setup is running. Wait for it to finish.' >&2; return 1; }
  step='installing dependencies (check APT repositories and DNS)'
  if ! command -v git >/dev/null || ! command -v ip >/dev/null ||
     ! command -v python3 >/dev/null || ! docker compose version >/dev/null 2>&1; then
    command -v apt-get >/dev/null || { echo 'Install git, iproute2, Python 3 and Docker Compose v2.' >&2; return 1; }
    export DEBIAN_FRONTEND=noninteractive
    apt-get update
    local packages=(ca-certificates curl git iproute2 python3 util-linux)
    if ! command -v docker >/dev/null; then packages+=(docker.io); fi
    if ! docker compose version >/dev/null 2>&1; then
      if apt-cache show docker-compose-v2 >/dev/null 2>&1; then packages+=(docker-compose-v2)
      elif apt-cache show docker-compose-plugin >/dev/null 2>&1; then packages+=(docker-compose-plugin)
      elif apt-cache show docker-compose 2>/dev/null | grep -E '^Version: ([0-9]+:)?[2-9]\.' >/dev/null; then packages+=(docker-compose)
      else echo 'Docker Compose v2 is missing. Use an Ubuntu 24.04 or Debian 13 image with standard repositories.' >&2; return 1
      fi
    fi
    apt-get install -y --no-install-recommends "${packages[@]}"
  fi
  step='starting Docker (check systemctl status docker)'
  docker compose version
  if ! docker info >/dev/null 2>&1; then systemctl enable --now docker; fi
  docker info >/dev/null
  local docker_dir
  docker_dir=$(docker info --format '{{.DockerRootDir}}')
  (( $(df -Pm "$docker_dir" | awk 'NR==2 {print $4}') >= 3072 )) ||
    { echo 'Docker needs at least 3 GiB free on its storage device.' >&2; return 1; }
  step='retrieving verified source files from GitHub'
  install -d -m 0755 "$root"
  if [[ -e /usr/local/bin/wut && ! -e "$root/current/cloud/deploy/wut" ]]; then
    echo 'An unrelated /usr/local/bin/wut already exists. Move it aside before installing Wut.' >&2
    return 1
  fi
  dest="$root/$revision"
  if [[ ! -d $dest ]]; then
    local checkout
    checkout=$(mktemp -d "$root/download.XXXXXXXX")
    git init -q "$checkout"
    cd "$checkout"
    git remote add origin https://github.com/thanawutmalirum29-creator/Wut-Browser.git
    git sparse-checkout init --cone
    git sparse-checkout set cloud desktop/host desktop/supervisor app/src/main/assets/cloud
    git fetch --quiet --filter=blob:none --depth=1 origin "$revision"
    git checkout --quiet --detach "$revision"
    mv -T "$checkout" "$dest"
  fi
  cd "$dest"
  [[ $(git rev-parse HEAD) == "$revision" ]] && git diff --quiet HEAD -- ||
    { echo 'The installed source was modified. Refusing to run it.' >&2; return 1; }
  step='detecting the public HTTPS endpoint'
  export WUT_PLAYER_ORIGINS="$player"
  python3 cloud/deploy/direct_endpoint.py >/dev/null
  source cloud/deploy/prepare-direct.sh
  step='checking optional swap'
  disk=$(df -Pm /var/lib | awk 'NR==2 {print $4}')
  wut_prepare_swap "$ram" "$swap" "$disk"
  step='verifying the prebuilt runtime'
  wut_prepare_images
  step='checking Chromium and securing the public endpoint'
  echo "Open $player/ → Scan QR. Never share a QR or WUT1 code. To refresh it, run wut qr." >&2
  export WUT_PREBUILT=1
  bash cloud/install-direct.sh
  step='installing the local wut command'
  local state
  state=$(mktemp -d "$root/link.XXXXXXXX")
  ln -s "$dest" "$state/current"
  printf '%s\n' "$player" >"$state/player"
  mv -Tf "$state/current" "$root/current"
  mv -Tf "$state/player" "$root/player"
  rmdir "$state"
  install -m 0755 cloud/deploy/wut /usr/local/bin/wut
  trap - ERR
}

install_wut_direct "$@"
