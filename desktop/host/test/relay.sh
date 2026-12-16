#!/usr/bin/env bash
set -euo pipefail
# TLS-only client fixture. The loopback exception is confined to this
# temporary coturn instance. All peers except the local fixture are denied.
umask 077
work=$(mktemp -d)
cleanup() {
  if [[ -n "${pid:-}" ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
export WUT_TURN_SECRET="$(openssl rand -hex 32)"
export WUT_TURN="turns:relay.owned.invalid:443?transport=tcp"
export WUT_TEST_HOME="$work"
# Trust a one-run CA in test browser homes only. Never alter machine trust,
# the owner's normal browser profile or Chromium verification settings.
certdir="$work/.pki/nssdb"
mkdir -p "$certdir"
openssl req -x509 -newkey rsa:2048 -nodes -subj '/CN=Test TURN CA' -days 1 -keyout "$work/root.key" -out "$work/root.crt" 2>/dev/null
openssl req -new -newkey rsa:2048 -nodes -subj '/CN=relay.owned.invalid' -keyout "$work/host.key" -out "$work/host.csr" 2>/dev/null
openssl x509 -req -days 1 -in "$work/host.csr" -CA "$work/root.crt" -CAkey "$work/root.key" -CAcreateserial -out "$work/host.crt" -extfile <(printf '%s\n' 'subjectAltName=DNS:relay.owned.invalid' 'extendedKeyUsage=serverAuth' 'basicConstraints=CA:FALSE')
certutil -N --empty-password -d "sql:$certdir"
certutil -A -d "sql:$certdir" -n 'Private TURN test certificate' -t 'C,,' -i "$work/root.crt"
mkdir -p "$work/.local/share/pki"
ln -s "$certdir" "$work/.local/share/pki/nssdb"
turnserver -n --listening-ip=127.0.0.1 --relay-ip=127.0.0.1 --listening-port=36483 --tls-listening-port=36482 \
  --min-port=49300 --max-port=49400 --realm=wut-test.invalid --no-udp --no-cli \
  --cert="$work/host.crt" --pkey="$work/host.key" --no-dtls --no-multicast-peers --allow-loopback-peers --fingerprint \
  --denied-peer-ip=0.0.0.0-255.255.255.255 --allowed-peer-ip=127.0.0.1 \
  --use-auth-secret --static-auth-secret="$WUT_TURN_SECRET" --no-tcp-relay \
  --no-software-attribute --userdb="$work/test.db" --pidfile="$work/test.pid" \
  --log-file="$work/turn.log" --no-stdout-log > "$work/stdout" 2>&1 &
pid=$!
ready=no
for attempt in {1..50}; do
  kill -0 "$pid"
  # The pid file may exist before the TLS listener is accepting connections.
  if [[ -s "$work/test.pid" ]] && timeout 2 openssl s_client -connect 127.0.0.1:36482 \
      -servername relay.owned.invalid -verify_hostname relay.owned.invalid -verify_return_error \
      -CAfile "$work/root.crt" </dev/null >"$work/handshake" 2>&1; then
    ready=yes
    break
  fi
  sleep .1
done
test "$ready" = yes || { echo "TURN TLS listener unavailable" >&2; exit 1; }
node "$(dirname "$0")/relay.mjs"
