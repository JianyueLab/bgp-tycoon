# syntax=docker/dockerfile:1
# Static build of packages/desktop served by unprivileged nginx on :8080.
FROM oven/bun:1.4.5 AS build
WORKDIR /src
COPY package.json bun.lock bunfig.toml tsconfig.base.json tsconfig.json ./
COPY packages ./packages
RUN bun install --frozen-lockfile
RUN bun run build

FROM nginxinc/nginx-unprivileged:1.29-alpine
ARG VCS_REF=unknown
LABEL org.opencontainers.image.source="https://github.com/JianyueLab/bgp-tycoon" \
      org.opencontainers.image.revision="${VCS_REF}"
COPY deploy/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /src/packages/desktop/dist /usr/share/nginx/html
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
