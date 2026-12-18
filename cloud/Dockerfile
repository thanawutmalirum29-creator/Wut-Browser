FROM node:24-bookworm-slim AS chromium
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium chromium-sandbox ca-certificates fonts-noto-core tini \
    && rm -rf /var/lib/apt/lists/*
# Stage the reviewed source allowlist independently of Chromium and npm.
# This also avoids rebuilding large Chromium layers for a source-only update.
FROM scratch AS host-files
COPY --chmod=0444 cloud/control.mjs cloud/runtime.mjs cloud/public/protocol.mjs ./host/vendor/
COPY --chmod=0444 desktop/host/*.mjs desktop/host/ad-filter.cjs ./host/
COPY --chmod=0444 app/src/main/assets/ad-domains.txt ./host/vendor/
COPY --chmod=0444 desktop/supervisor/daemon.cjs desktop/supervisor/runtime.cjs desktop/supervisor/runtime-lock.cjs \
    desktop/supervisor/watch.cjs desktop/supervisor/state.cjs ./supervisor/
COPY --chmod=0444 cloud/deploy/container.cjs ./deploy/
COPY --chmod=0444 cloud/public/*.mjs ./public/
COPY --chmod=0444 app/src/main/assets/cloud/network.json ./

# Default outbound mode. Direct connections require explicit operator opt-in.
# No Electron shell, provider controller or agent credentials.
FROM chromium AS host
WORKDIR /opt/wut/desktop
COPY --chmod=0444 desktop/package.json desktop/package-lock.json ./
COPY --chmod=0444 cloud/public/package.json cloud/public/package-lock.json ./public/
RUN npm --prefix public ci --omit=dev --ignore-scripts --no-audit --no-fund \
    && npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
    && install -d -o node -g node -m 0700 /var/lib/wut \
    && install -d -o node -g node -m 0755 /run/wut
COPY --from=host-files / ./
# BuildKit also applies the staging mode to newly created directories.
# Keep source files read-only and let the unprivileged host traverse them.
RUN chmod 0555 deploy supervisor host host/vendor public
ENV HOME=/tmp NODE_ENV=production
USER node
VOLUME ["/var/lib/wut"]
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 CMD ["node","deploy/container.cjs","health"]
ENTRYPOINT ["/usr/bin/tini","--","node","deploy/container.cjs"]
CMD ["run"]

# Existing private runtime remains the default target for cloud/compose.yaml.
FROM chromium AS runtime
WORKDIR /opt/wut/cloud
COPY cloud/package.json cloud/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY cloud/*.mjs cloud/*.js ./
COPY cloud/deploy/check.mjs ./deploy/check.mjs
COPY app/src/main/assets/cloud/ /opt/wut/app/src/main/assets/cloud/
COPY web/public/runtime/orbit-core.wasm web/public/runtime/orbit-worker.js /opt/wut/web/public/runtime/
ENV WUT_CHROMIUM=/usr/bin/chromium HOME=/tmp
USER node
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD ["node","deploy/check.mjs","health"]
ENTRYPOINT ["/usr/bin/tini","--"]
CMD ["node","server.mjs"]
