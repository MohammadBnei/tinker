# The page as an image: bun builds dist/ from the committed assets/tinker.wasm
# (no TinyGo here; ci.yml's tinygo job proves the wasm matches its source),
# unprivileged nginx serves it on 8080 and writes only to /tmp.
FROM oven/bun:1.4.4 AS build
WORKDIR /src
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM nginxinc/nginx-unprivileged:1.30.6-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist /usr/share/nginx/html
# The release version, from app.yml (ukubi-ci image.yml version-arg). Local: dev.
ARG VERSION=dev
LABEL org.opencontainers.image.version="${VERSION:-dev}" \
      org.opencontainers.image.title="tinker" \
      org.opencontainers.image.source="https://git.bnei.dev/MohammadBnei/tinker"
