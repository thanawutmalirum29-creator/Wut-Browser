#!/usr/bin/env bash
# Install on a dedicated, owner-authorized Android/Termux device.
# Public mode requires a preconfigured named tunnel and a real HTTPS hostname.
set -euo pipefail
umask 077
mode=local
if [ "$#" -gt 1 ]; then echo "Usage: bash install.sh [--local|--public]"; exit 2; fi
if [ "$#" -eq 1 ]; then
  case "$1" in --local) mode=local;; --public) mode=public;; *) exit 2;; esac
fi
if ! command -v pkg >/dev/null || [ -z "${PREFIX:-}" ]; then
  echo "Run this installer inside Termux on your own authorized device." >&2
  exit 1
fi
root="$HOME/.wut-gateway"
if [ -e "$root" ] || [ -e "$PREFIX/bin/wut-gateway" ]; then
  echo "Existing Wut Gateway installation or partial setup. Not overwriting it."
  echo "Use wut-gateway status/start/stop if already installed."
  exit 1
fi
services="$PREFIX/var/service"
for name in wut-gateway wut-gateway-proxy wut-gateway-tunnel wut-gateway-watch; do
  if [ -e "$services/$name" ]; then echo "Existing service $name; not overwriting"; exit 1; fi
done
pkg install -y git nodejs-lts npm curl termux-services
if [ "$mode" = public ]; then pkg install -y caddy cloudflared; fi
node -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a<22||(a===22&&b<12))process.exit(1)'
stage=$(mktemp -d "$HOME/.wut-gateway-install.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
printf '%s\n' "$mode" > "$stage/mode"
origin=
if [ "$mode" = public ]; then
  echo "Set up a Cloudflare named tunnel first: your own HTTPS hostname -> http://127.0.0.1:8788"
  echo "Keep the original Host header; disable caching for Gateway API routes."
  read -r -p "Gateway hostname (no path): " origin </dev/tty
  case "$origin" in https://*) ;; *) origin="https://$origin";; esac
  origin="${origin%/}"
  host=$(node -e 'const u=new URL(process.argv[1]); if(u.protocol!=="https:"||u.origin!==process.argv[1]||u.port||u.username||u.password||!/^([a-z0-9-]+\.)+[a-z0-9-]+$/i.test(u.hostname))process.exit(1);console.log(u.hostname)' "$origin")
  # Reuse the connector credential from the earlier manual setup. Never echo it.
  if [ -f "$HOME/.wut-tunnel-token" ] && [ ! -L "$HOME/.wut-tunnel-token" ] && [ -O "$HOME/.wut-tunnel-token" ]; then
    chmod 600 "$HOME/.wut-tunnel-token"
    token=$(cat "$HOME/.wut-tunnel-token")
    echo "Found saved Cloudflare connector token."
  else
    read -r -s -p "Named tunnel token (hidden): " token </dev/tty
    printf '\n'
  fi
  if ! [[ "$token" =~ ^eyJ[A-Za-z0-9_+/=-]+$ ]]; then
    echo "Invalid saved or entered tunnel token. Replace it privately before retrying." >&2
    exit 1
  fi
  printf '%s' "$token" > "$stage/tunnel.token"
  unset token
  # This cleartext listener is local only, behind the authenticated connector.
  # Cloudflare must supply the original client IP. Never trust public XFF.
  cat > "$stage/Caddyfile" <<EOF
{
  admin off
  auto_https off
}
http://:8788 {
  bind 127.0.0.1
  @api {
    path /v1/hosts /v1/session /v1/agent /v1/media /healthz
    header Host $host
    header CF-Connecting-IP *
  }
  handle @api {
    reverse_proxy 127.0.0.1:8787 {
      header_up -Forwarded
      header_up X-Forwarded-For {http.request.header.CF-Connecting-IP}
      header_up X-Forwarded-Proto https
    }
  }
  respond 404
}
EOF
  caddy validate --config "$stage/Caddyfile" --adapter caddyfile
fi
printf '%s\n' "$origin" > "$stage/origin"
git init -q "$stage/source"
git -C "$stage/source" remote add origin https://github.com/thanawutmalirum29-creator/Wut-Browser.git
git -C "$stage/source" config remote.origin.promisor true
git -C "$stage/source" config remote.origin.partialclonefilter blob:none
git -C "$stage/source" sparse-checkout init --cone
git -C "$stage/source" sparse-checkout set cloud/public
git -C "$stage/source" fetch --depth=1 --filter=blob:none origin 9b25fbac0c6b162dc5623eb0a09ebd00774e8acb
git -C "$stage/source" checkout -q --detach 9b25fbac0c6b162dc5623eb0a09ebd00774e8acb
npm --prefix "$stage/source/cloud/public" ci --ignore-scripts
npm --prefix "$stage/source/cloud/public" test
mv "$stage" "$root"
trap - EXIT
mkdir -p "$services" "$HOME/.termux/boot"

make_service() {
  local name="$1" path="$services/$1"
  mkdir -p "$path/log"
  touch "$path/down"
  { printf '#!%s/bin/bash\n' "$PREFIX"; cat; } > "$path/run"
  printf '#!%s/bin/sh\nsleep 3\n' "$PREFIX" > "$path/finish"
  chmod 700 "$path/run" "$path/finish"
  ln -s "$PREFIX/share/termux-services/svlogger" "$path/log/run"
}
make_service wut-gateway <<'RUN'
set -eu
root="$HOME/.wut-gateway"
cd "$root/source/cloud/public"
unset WUT_PUBLIC_ORIGIN WUT_PLAYER_ORIGINS
export WUT_PUBLIC_PORT=8787
if [ "$(cat "$root/mode")" = public ]; then
  export WUT_PUBLIC_ORIGIN="$(cat "$root/origin")"
fi
exec node server.mjs
RUN
if [ "$mode" = public ]; then
  make_service wut-gateway-proxy <<'RUN'
exec caddy run --config "$HOME/.wut-gateway/Caddyfile" --adapter caddyfile
RUN
  make_service wut-gateway-tunnel <<'RUN'
exec cloudflared tunnel --no-autoupdate run --token-file "$HOME/.wut-gateway/tunnel.token"
RUN
fi
make_service wut-gateway-watch <<'RUN'
set -u
root="$HOME/.wut-gateway"
service="$PREFIX/var/service/wut-gateway"
origin=$(cat "$root/origin")
failures=0
while [ -f "$root/enabled" ]; do
  if [ -z "$origin" ]; then
    curl -fsS --max-time 5 --noproxy '*' http://127.0.0.1:8787/healthz >/dev/null 2>&1
  else
    curl -fsS --max-time 5 --noproxy '*' -H "Host: ${origin#https://}" -H 'X-Forwarded-Proto: https' -H 'X-Forwarded-For: 127.0.0.1' http://127.0.0.1:8787/healthz >/dev/null 2>&1
  fi
  if [ "$?" -eq 0 ]; then failures=0; else failures=$((failures+1)); fi
  if [ "$failures" -ge 3 ] && [ -f "$root/enabled" ] && [ ! -e "$service/down" ]; then
    sv -w 10 force-restart "$service" || :
    failures=0
  fi
  sleep 15
done
# Normal stop is persistent; wait for runit to stop this service.
sleep 5
RUN
{
  printf '#!%s/bin/bash\n' "$PREFIX"
  cat <<'CLI'
set -eu
root="$HOME/.wut-gateway"
services="$PREFIX/var/service"
export SVDIR="$services"
names=(wut-gateway)
if [ "$(cat "$root/mode")" = public ]; then
  names+=(wut-gateway-proxy wut-gateway-tunnel)
fi
names+=(wut-gateway-watch)
start_services() {
  termux-wake-lock || :
  bash -c 'source "$PREFIX/etc/profile.d/start-services.sh"'
  for name in "${names[@]}"; do
    rm -f "$services/$name/down"
    for ((attempt=0;attempt<20;attempt++)); do
      if sv up "$services/$name" >/dev/null 2>&1; then break; fi
      sleep 1
    done
    sv status "$services/$name" || :
  done
}
case "${1:-status}" in
  start) touch "$root/enabled"; start_services ;;
  resume) if [ -f "$root/enabled" ]; then start_services; fi ;;
  stop)
    rm -f "$root/enabled"
    # Stop the watchdog before stopping the services it can restart.
    for ((i=${#names[@]}-1;i>=0;i--)); do
      name="${names[i]}"
      touch "$services/$name/down"
      sv -w 10 force-stop "$services/$name" || :
    done
    echo "Stopped. Will not resume after reboot until you run start."
    ;;
  status)
    for name in "${names[@]}"; do sv status "$services/$name" || :; done
    if [ ! -f "$root/enabled" ]; then echo "Owner stopped"; exit 1; fi
    origin=$(cat "$root/origin")
    if [ -z "$origin" ]; then
      echo "LOCAL ONLY (not public):"
      url=http://127.0.0.1:8787/healthz
    else
      echo "Public HTTPS health (not proof of Host registration):"
      url="$origin/healthz"
    fi
    curl -fsS --max-time 10 "$url"
    printf '\n'
    ;;
  *) echo "Usage: wut-gateway start|stop|status"; exit 2 ;;
esac
CLI
} > "$PREFIX/bin/wut-gateway"
chmod 700 "$PREFIX/bin/wut-gateway"
printf '#!%s/bin/sh\nexec "%s/bin/wut-gateway" resume\n' "$PREFIX" "$PREFIX" > "$HOME/.termux/boot/wut-gateway"
chmod 700 "$HOME/.termux/boot/wut-gateway"
"$PREFIX/bin/wut-gateway" start
echo "Install and open matching Termux:Boot once for reboot recovery."
echo "Do not publish client builds until HTTPS, Host registration and real device tests pass."
for ((attempt=0;attempt<6;attempt++)); do
  if "$PREFIX/bin/wut-gateway" status; then
    echo "Gateway health check passed. Host registration still needs verification."
    exit 0
  fi
  sleep 5
done
echo "Installed but not reachable yet. Check the route, services and wut-gateway status." >&2
exit 1
