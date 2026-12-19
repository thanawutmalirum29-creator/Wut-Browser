#!/usr/bin/env bash
# Archive tracked sources only. Preserve the Docker build context at the ZIP root.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
version=0.6.0
prefix="wut-cloud-$version"
out=${1:-distribution/$prefix.zip}
mkdir -p "$(dirname "$out")"
git archive --format=zip --prefix="$prefix/" -o "$out" HEAD \
  cloud app/src/main/assets/cloud app/src/main/assets/ad-domains.txt web/public/runtime web/runtime-source/LICENSE \
  desktop/package.json desktop/package-lock.json desktop/host desktop/supervisor docs/cloud-host-container.md
unzip -tq "$out"
for path in cloud/{auth.mjs,server.mjs,publisher.js,host.mjs,control.mjs,runtime.mjs,Dockerfile,Dockerfile.dockerignore,compose.host.yaml,compose.direct.yaml,compose.provider.yaml,install-direct.sh} \
  cloud/public/{server.mjs,protocol.mjs,registry.mjs,direct.mjs,direct-cli.mjs,package-lock.json} \
  cloud/deploy/{update_host.py,release.pub,wut-update.service,wut-update.timer,wut,direct_endpoint.py,direct-smoke.sh,container.cjs,container-smoke.mjs,container-seccomp.json,Direct.Caddyfile} \
  app/src/main/assets/ad-domains.txt desktop/host/ad-filter.cjs desktop/{package.json,package-lock.json,host/*.mjs,supervisor/*.cjs} \
  docs/cloud-host-container.md app/src/main/assets/cloud/{player.js,layout.js,unified.js,direct-client.js,direct-worker.js,network.json}; do
  unzip -p "$out" "$prefix/$path" | cmp - "$path"
done
sha256sum "$out"
