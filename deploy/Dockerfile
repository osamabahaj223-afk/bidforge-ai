# syntax=docker/dockerfile:1
# BidForge AI container image. Build context is the repository root:
#   docker build -f deploy/Dockerfile --target runner -t bidforge-ai .
# Targets:
#   runner    the web application (non-root, read-only friendly, no build tools, no dev deps)
#   migrator  one-shot job that applies SQL migrations and (in demo mode) seeds synthetic data.
#             It runs as the schema-owner database role; the web app never does.
#   dwg-converter  optional: LibreDWG (GPL-3.0) converting uploaded DWG drawings to DXF, in its
#             own container with no network (docs/cad-uploads.md). Not built for the targets above.

ARG NODE_IMAGE=node:22-bookworm-slim
ARG DEBIAN_IMAGE=debian:bookworm-slim
# LibreDWG release from the GNU project. The checksum pins the exact source archive.
ARG LIBREDWG_VERSION=0.13.3
ARG LIBREDWG_SHA256=83f1f6e78a744777a481ff4520e4cef3f8ac4b2c1c25671077ca12fe81e8816e

# ---- dependencies (full set, needed to build) ----
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---- build ----
FROM deps AS build
ENV NEXT_TELEMETRY_DISABLED=1
COPY . .
# The English/Arabic switch shows unless this is false. Read at build time, so changing it needs a rebuild.
ARG NEXT_PUBLIC_ENABLE_ARABIC=true
ENV NEXT_PUBLIC_ENABLE_ARABIC=$NEXT_PUBLIC_ENABLE_ARABIC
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
 && mkdir -p /data/storage /data/dwg-spool && chown -R 1001:1001 /data
# Standalone output already contains only the production dependencies it needs.
COPY --from=build --chown=1001:1001 /app/.next/standalone ./
COPY --from=build --chown=1001:1001 /app/.next/static ./.next/static
# Installable app files: service worker, offline page and icons (not part of the standalone bundle).
COPY --from=build --chown=1001:1001 /app/public ./public
COPY --from=build --chown=1001:1001 /app/migrations ./migrations
COPY --from=build --chown=1001:1001 /app/assets ./assets
USER 1001:1001
VOLUME ["/data/storage"]
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]

# ---- LibreDWG build (only for the dwg-converter target) ----
FROM ${DEBIAN_IMAGE} AS libredwg-build
ARG LIBREDWG_VERSION
ARG LIBREDWG_SHA256
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential ca-certificates curl file pkg-config python3 xz-utils \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /build
RUN curl -fsSLo libredwg.tar.xz "https://ftp.gnu.org/gnu/libredwg/libredwg-${LIBREDWG_VERSION}.tar.xz" \
 && echo "LibreDWG ${LIBREDWG_VERSION} archive: $(sha256sum libredwg.tar.xz)" \
 && echo "${LIBREDWG_SHA256}  libredwg.tar.xz" | sha256sum -c -
RUN tar -xJf libredwg.tar.xz \
 && cd "libredwg-${LIBREDWG_VERSION}" \
 && ./configure --prefix=/opt/libredwg --disable-bindings --disable-shared --enable-static \
 && make -j"$(nproc)" \
 && make install-strip \
 && mkdir -p /opt/libredwg/samples /opt/libredwg/source \
 && cp COPYING /opt/libredwg/COPYING \
 && cp ../libredwg.tar.xz "/opt/libredwg/source/libredwg-${LIBREDWG_VERSION}.tar.xz" \
 && for v in 2000 2018; do cp "test/test-data/example_${v}.dwg" /opt/libredwg/samples/ ; done \
 && /opt/libredwg/bin/dwg2dxf --version

# ---- DWG converter (optional sidecar, LibreDWG under GPL-3.0) ----
FROM ${DEBIAN_IMAGE} AS dwg-converter
COPY --from=libredwg-build /opt/libredwg /opt/libredwg
COPY deploy/dwg-converter/convert-loop.sh /usr/local/bin/convert-loop
RUN chmod 0755 /usr/local/bin/convert-loop \
 && groupadd --gid 1001 bidforge && useradd --uid 1001 --gid 1001 --no-create-home bidforge \
 && mkdir -p /spool && chown 1001:1001 /spool
ENV PATH=/opt/libredwg/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    SPOOL_DIR=/spool
USER 1001:1001
VOLUME ["/spool"]
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD sh -c 'test -n "$(find /spool/heartbeat -mmin -1 2>/dev/null)"'
CMD ["/usr/local/bin/convert-loop"]
