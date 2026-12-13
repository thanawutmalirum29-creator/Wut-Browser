#!/usr/bin/env bash
# Run directly after the normal debug build. Retain the same runner's debug
# identity through every version change. The keystore never enters the archive.
set -euo pipefail
read -r baseline _ _ _ _ next < <(python3 scripts/android_versions.py)
python3 scripts/android_inputs.py capture plain
stage=$(mktemp -d)
git worktree add --detach "$stage/published" "$baseline"
trap 'git worktree remove --force "$stage/published"' EXIT
test "$(git -C "$stage/published" rev-parse HEAD)" = "$baseline"
(cd "$stage/published" && bash gradlew --console=plain :app:assembleDebug :app:assembleDebugAndroidTest)
git -C "$stage/published" diff --exit-code HEAD
python3 scripts/android_inputs.py capture published "$stage/published"
bash gradlew --console=plain :app:assembleDebug -PwutVersionCode="$next"
python3 scripts/android_inputs.py capture plain-next
bash gradlew --console=plain :app:assembleDebug :app:assembleDebugAndroidTest -PwutNetworkFixtures=true
python3 scripts/android_inputs.py capture fixture
bash gradlew --console=plain :app:assembleDebug -PwutNetworkFixtures=true -PwutVersionCode="$next"
python3 scripts/android_inputs.py capture fixture-next
python3 scripts/android_inputs.py seal
python3 scripts/android_inputs.py install plain
