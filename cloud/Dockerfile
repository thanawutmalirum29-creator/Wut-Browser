FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium chromium-sandbox ca-certificates fonts-noto-core tini \
    && rm -rf /var/lib/apt/lists/*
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
