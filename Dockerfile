# v1 image; replaced in v2 Plan 7
# syntax=docker/dockerfile:1.10
# Build: full install, then build the web client into packages/web/dist.
FROM oven/bun:1.4.5 AS build
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile
RUN bun run --cwd packages/web build

# Production dependencies only. Workspace links (node_modules and packages/*/node_modules) are kept as symlinks.
FROM oven/bun:1.4.5 AS deps
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile --production

FROM oven/bun:1.4.5-slim AS runtime
ARG VCS_REF
LABEL org.opencontainers.image.source="https://github.com/JianyueLab/bgp-tycoon" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.licenses="MIT"
WORKDIR /app
# The root filesystem is read-only in the cluster; disable Bun's on-disk transpiler cache.
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data STATIC_DIR=/app/packages/web/dist TRUST_PROXY=1 \
    BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
COPY --from=deps /app/package.json /app/bun.lock ./
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/sim ./packages/sim
COPY --from=deps /app/packages/server ./packages/server
COPY --from=build /app/packages/web/dist ./packages/web/dist
RUN mkdir -p /data && chown bun:bun /data
USER bun
EXPOSE 8080
CMD ["bun", "packages/server/src/main.ts"]
