#!/usr/bin/env bash
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REF:-} == refs/heads/work/native-multi-instance ]]
exec bash scripts/android_emulator.sh menu
