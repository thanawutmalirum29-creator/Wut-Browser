#!/usr/bin/env bash
# Sourced by the immutable bootstrap checkout. No network or system changes
# when sourced by tests. Reserve room for Docker extraction before swap.
set -euo pipefail

wut_swap_plan() {
  local ram=$1 swap=$2 disk=$3 fs=$4
  if (( ram < 768 || ram > 2048 || swap >= 2048 )); then echo keep
  elif (( disk < 6144 )); then echo low-disk
  elif [[ $fs != ext4 && $fs != xfs ]]; then echo unsupported
  else echo add; fi
}

wut_prepare_swap() {
  local path=/var/lib/wut-direct/swapfile fs plan
  fs=$(findmnt -n -o FSTYPE -T /var/lib)
  plan=$(wut_swap_plan "$1" "$2" "$3" "$fs")
  case $plan in
    keep) return 0 ;;
    low-disk|unsupported)
      echo "Skipping optional swap ($plan). Keep at least 6 GiB free on ext4 or XFS for automatic setup." >&2
      return 0 ;;
  esac
  if [[ -e $path || -L $path || -L /var/lib/wut-direct ]] || grep -qsF "$path " /etc/fstab; then
    echo 'Keeping the existing swap path and configuration.' >&2
    return 0
  fi
  install -d -m 0700 /var/lib/wut-direct
  # Allocate real blocks. Do not disable or format an existing swap device.
  local file
  file=$(mktemp /var/lib/wut-direct/setup.XXXXXXXX)
  if ! dd if=/dev/zero of="$file" bs=1M count=2048 conv=fsync status=none ||
     ! mkswap "$file" >/dev/null || ! ln "$file" "$path"; then
    unlink "$file"
    echo 'Swap allocation unavailable. Continuing with existing memory.' >&2
    return 0
  fi
  unlink "$file"
  if ! swapon "$path"; then
    unlink "$path"
    echo 'The kernel or VPS policy denied swap. Existing swap is unchanged.' >&2
    return 0
  fi
  if [[ -f /etc/fstab && ! -L /etc/fstab && -w /etc/fstab ]] &&
     printf '\n%s none swap sw,nofail 0 0\n' "$path" >>/etc/fstab; then
    echo 'Added 2 GiB of private swap. Existing entries were preserved.' >&2
  else
    echo 'Swap is active for this boot. The system did not allow automatic persistence.' >&2
  fi
}

# All three SHA-256s are from the pinned v0.2.0 archive. Classic Docker
# identifies the config. Containerd can identify the OCI index or its
# platform manifest instead. Never trust the tag or an arbitrary RepoDigest.
wut_runtime_id() {
  local ref=$1 facts id platform
  facts=$(docker image inspect --format '{{.Id}} {{.Os}}/{{.Architecture}}' "$ref" 2>/dev/null) || return 1
  read -r id platform <<<"$facts"
  [[ $platform == linux/amd64 ]] || return 1
  case "$id" in
    sha256:80297ec79df3aabe2cd52bc39fd66135ab84af099ab5c38ee58bdb0b10a2c5d2|\
    sha256:56a2e1c3d30ea0f8cdf6b948b551d8f69ce22ea4006f4585d4cc72903de2731c|\
    sha256:e20d32e5f6e476e600960611af2a47d4198abd4fe281648cf9915e9b10952e35)
      printf '%s\n' "$id" ;;
    *) return 1 ;;
  esac
}

wut_prepare_images() {
  local image=sha256:80297ec79df3aabe2cd52bc39fd66135ab84af099ab5c38ee58bdb0b10a2c5d2
  local caddy=caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
  local sha=259662fe295c0b75f64c7cdf12003ac019824d64d2822430e097982ade489483
  local source=https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.2.0/wut-cloud-host-0.2.0.docker.tar.gz
  local archive previous selected runtime=wut-direct-runtime:80297ec79df3 release=wut-cloud-host:0.2.0
  if ! selected=$(wut_runtime_id "$runtime" || wut_runtime_id "$release" || wut_runtime_id "$image"); then
    archive=$(mktemp /opt/wut-direct/image.XXXXXXXX)
    if ! curl --proto '=https' --proto-redir '=https' --connect-timeout 15 -fsSL --retry 3 -o "$archive" "$source" ||
       ! printf '%s  %s\n' "$sha" "$archive" | sha256sum --check --status; then
      unlink "$archive"
      echo 'Host image download or SHA-256 check failed. Check disk, clock and access to GitHub Releases.' >&2
      return 1
    fi
    previous=$(docker image inspect --format '{{.Id}}' wut-cloud-host:0.2.0 2>/dev/null || true)
    if ! docker load -i "$archive" >&2; then
      unlink "$archive"
      echo 'Docker could not load the verified archive. Check Docker storage space.' >&2
      return 1
    fi
    unlink "$archive"
    selected=$(wut_runtime_id "$release") || selected=
    if [[ -n $previous && $previous != "$selected" ]]; then docker tag "$previous" "$release"; fi
  fi
  [[ -n $selected && $(wut_runtime_id "$selected") == "$selected" ]] ||
    { echo 'Unexpected Host image digest or platform. Expected pinned Linux amd64 runtime.' >&2; return 1; }
  docker tag "$selected" "$runtime"
  [[ $(wut_runtime_id "$runtime") == "$selected" ]] || return 1
  docker image inspect "$caddy" >/dev/null 2>&1 || docker pull "$caddy" >&2 ||
    { echo 'Caddy download failed. Check access to Docker Hub and retry.' >&2; return 1; }
}
