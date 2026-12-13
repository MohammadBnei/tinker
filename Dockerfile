# The page as an image: bun builds dist/ from the committed assets/tinker.wasm
# (no TinyGo here; ci.yml's tinygo job proves the wasm matches its source),
# a static Go binary embeds it (cmd/site) and serves it on 8080.
FROM oven/bun:1.4.4@sha256:1d22548f177f4ff38e0c15baa3c2c46c6c2060ba2d1bc573bb4720b407548f1d AS page
WORKDIR /src
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM golang:1.27.4@sha256:5e8afd493a7124a8586e134d9b532731161d4b9becf9dee5a5956b107426f93d AS build
WORKDIR /src
COPY go.mod ./
COPY cmd/site ./cmd/site
COPY --from=page /src/dist ./cmd/site/dist
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /site ./cmd/site

# distroless static:nonroot runs as 65532 and writes nothing.
FROM gcr.io/distroless/static-debian12:nonroot@sha256:afa5c872c891853ca7fcf1f12c3edb23f7eeef36189728842dd51042ff57f7ab
COPY --from=build /site /site
USER 65532:65532
EXPOSE 8080
# The release version, from app.yml (ukubi-ci image.yml version-arg). Local: dev.
ARG VERSION=dev
LABEL org.opencontainers.image.version="${VERSION:-dev}" \
      org.opencontainers.image.title="tinker" \
      org.opencontainers.image.source="https://git.bnei.dev/MohammadBnei/tinker"
ENTRYPOINT ["/site"]
