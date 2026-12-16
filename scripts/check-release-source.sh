#!/usr/bin/env bash
# Fail closed on stale main, a branch/tag dispatch, tag collision or a failed remote lookup.
set -euo pipefail
test "$GITHUB_REPOSITORY" = thanawutmalirum29-creator/Wut-Browser
test "$GITHUB_REF" = refs/heads/main
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
read -r _ _ _ version _ _ < <(python3 scripts/android_versions.py)
test "$version" = 0.3.9
if [[ "$RELEASE_CHANNEL" == preview ]]; then version="$version-preview"; fi
test "$RELEASE_TAG" = "v$version"
refs=$(git ls-remote --refs origin refs/heads/main "refs/tags/v$version")
test "$refs" = "$GITHUB_SHA"$'\trefs/heads/main' || {
  echo "Expected exact main and no existing v$version tag" >&2
  exit 1
}
