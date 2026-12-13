#!/usr/bin/env bash
# Start under dbus-run-session with a disposable keyring for the Linux reopen test.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
export HOME="$scratch" XDG_DATA_HOME="$scratch/data" XDG_RUNTIME_DIR="$scratch/runtime"
export XDG_CONFIG_HOME="$scratch/config" XDG_CACHE_HOME="$scratch/cache"
mkdir -p "$XDG_RUNTIME_DIR"
openssl rand -hex 24 | gnome-keyring-daemon --unlock --components=secrets >/dev/null
WUT_TEST_KEYRING=1 node test/network-smoke.mjs
