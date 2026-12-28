FROM node:24.24.0-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS patched-base
# Advance this value for scheduled security rebuilds; release builds also use --no-cache.
ARG DEBIAN_SECURITY_REFRESH=2026-12-27
COPY deploy/container-package-minimums.json scripts/check-container-packages.ts /usr/local/share/ag-finance-portal/
RUN test -n "$DEBIAN_SECURITY_REFRESH" \
    && apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --no-install-recommends \
    && apt-get install -y --no-install-recommends poppler-utils tesseract-ocr tesseract-ocr-deu tesseract-ocr-eng \
    && node /usr/local/share/ag-finance-portal/check-container-packages.ts /usr/local/share/ag-finance-portal/container-package-minimums.json \
    && rm -rf /var/lib/apt/lists/*

FROM patched-base AS build
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

ENV npm_config_jobs=2 MAKEFLAGS=-j2
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM build AS production-dependencies
RUN npm prune --omit=dev --ignore-scripts

FROM patched-base AS runtime
WORKDIR /app

COPY --from=production-dependencies --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/src ./src
COPY --from=build --chown=node:node /app/scripts ./scripts
COPY --chown=node:node package.json ./
COPY --chown=node:node positivliste.example.json ./
RUN mkdir /data && chmod 700 /data && chown node:node /data
USER node
ENV NODE_ENV=production
ENV PORTAL_HOST=0.0.0.0 PORTAL_PORT=5010 PORTAL_DB=/data/portal.sqlite PORTAL_CONFIG=/run/config/config.json ACTUAL_CACHE=/data/actual-cache
EXPOSE 5010
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:5010/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
