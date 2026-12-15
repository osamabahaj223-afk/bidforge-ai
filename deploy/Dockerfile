# syntax=docker/dockerfile:1
# BidForge AI container image. Build context is the repository root:
#   docker build -f deploy/Dockerfile --target runner -t bidforge-ai .
# Targets:
#   runner    the web application (non-root, read-only friendly, no build tools, no dev deps)
#   migrator  one-shot job that applies SQL migrations and (in demo mode) seeds synthetic data.
#             It runs as the schema-owner database role; the web app never does.

ARG NODE_IMAGE=node:22-bookworm-slim

# ---- dependencies (full set, needed to build) ----
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---- build ----
FROM deps AS build
ENV NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN npm run build

# ---- migration / seed job ----
FROM deps AS migrator
ENV NODE_ENV=production
COPY tsconfig.json ./
COPY migrations ./migrations
COPY scripts ./scripts
COPY src ./src
COPY assets ./assets
RUN groupadd --gid 1001 bidforge && useradd --uid 1001 --gid 1001 --no-create-home bidforge \
 && mkdir -p /data/storage && chown -R 1001:1001 /data
USER 1001:1001
ENV STORAGE_ROOT=/data/storage
# Seeding is a no-op unless ENABLE_DEMO_MODE=true (see scripts/migrate-and-seed.ts).
CMD ["npx", "tsx", "scripts/migrate-and-seed.ts"]

# ---- runtime ----
FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    STORAGE_ROOT=/data/storage
# OCR for scanned tender pages and images, on this server (Arabic + English). No other OCR
# service is used unless an operator switches one on (see docs/ocr.md).
RUN apt-get update \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-ara tesseract-ocr-eng poppler-utils \
 && rm -rf /var/lib/apt/lists/*
RUN groupadd --gid 1001 bidforge && useradd --uid 1001 --gid 1001 --no-create-home bidforge \
 && mkdir -p /data/storage && chown -R 1001:1001 /data
# Standalone output already contains only the production dependencies it needs.
COPY --from=build --chown=1001:1001 /app/.next/standalone ./
COPY --from=build --chown=1001:1001 /app/.next/static ./.next/static
COPY --from=build --chown=1001:1001 /app/migrations ./migrations
COPY --from=build --chown=1001:1001 /app/assets ./assets
USER 1001:1001
VOLUME ["/data/storage"]
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
