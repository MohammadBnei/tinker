#!/bin/sh
# Builds assets/tinker.wasm the one way it is ever built (committed; CI rebuilds it and fails if it differs): cmd/tinkerwasm
# by TinyGo 0.44.0 with binaryen 133, on Go 1.27.4 (TinyGo compiles Go's own standard library in, so the patch is part of
# the bytes). The pins are ukubi-game's dev/wasm: the image by digest, both tarballs by sha256. Prints raw and gzip size
# and fails when gzip is over BUDGET (what phones download; raw is only reported).
#   sh dev/wasm.sh              in the pinned linux/amd64 image (docker)
#   DOCKER=host sh dev/wasm.sh  on this host (CI's tinygo job: Go 1.27.4, tinygo and wasm-opt on PATH or TINYGO, WASMOPT)
set -e
cd "$(dirname "$0")/.."
BUDGET=200000
OUT=assets/tinker.wasm
if [ "${DOCKER:-docker}" = host ]; then
	TINYGO=${TINYGO:-tinygo}
	export WASMOPT=${WASMOPT:-wasm-opt}
	case "$("$TINYGO" version)" in *" 0.44.0 "*) ;; *) echo "wasm.sh wants TinyGo 0.44.0" >&2; exit 1 ;; esac
	case "$(go version)" in *" go1.27.4 "*) ;; *) echo "wasm.sh wants Go 1.27.4" >&2; exit 1 ;; esac
	case "$("$WASMOPT" --version)" in *"version 133"*) ;; *) echo "wasm.sh wants binaryen 133" >&2; exit 1 ;; esac
	"$TINYGO" build -target=wasm-unknown -opt=s -gc=precise -panic-unwind=explicit -no-debug -trimpath -o "$OUT" ./cmd/tinkerwasm
	raw=$(wc -c <"$OUT")
	gz=$(gzip -9 -c "$OUT" | wc -c)
	echo "tinker.wasm: $raw bytes raw, $gz bytes gzip (budget $BUDGET)"
	[ "$gz" -le "$BUDGET" ] || { echo "tinker.wasm is over its gzip budget" >&2; exit 1; }
	exit 0
fi
IMAGE=docker.io/library/golang:1.27.4@sha256:5e8afd493a7124a8586e134d9b532731161d4b9becf9dee5a5956b107426f93d
TINYGO_TGZ=tinygo0.44.0.linux-amd64.tar.gz
TINYGO_SHA=ed0f45543a49ff2a99120a5a1b8814a0750e1fda1a66f8e2a0a172576134aaf9
BINARYEN_TGZ=binaryen-version_133-x86_64-linux.tar.gz
BINARYEN_SHA=2dc9c7813f5375db93d96ead4b78222fcc3e2677bbb832297af4797782a37489
sha() { if command -v shasum >/dev/null; then shasum -a 256 "$@"; else sha256sum "$@"; fi; }
cache=${TINKER_WASM_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/tinker-wasm}
mkdir -p "$cache" assets
fetch() { # file sha url
	if [ ! -f "$cache/$1" ] || ! echo "$2  $cache/$1" | sha -c - >/dev/null 2>&1; then curl -sSfL -o "$cache/$1" "$3"; fi
	echo "$2  $cache/$1" | sha -c - >/dev/null || { echo "wasm.sh: $1 is not its pinned sha256" >&2; exit 1; }
}
fetch "$TINYGO_TGZ" "$TINYGO_SHA" "https://github.com/tinygo-org/tinygo/releases/download/v0.44.0/$TINYGO_TGZ"
fetch "$BINARYEN_TGZ" "$BINARYEN_SHA" "https://github.com/WebAssembly/binaryen/releases/download/version_133/$BINARYEN_TGZ"
docker run --rm --platform linux/amd64 -v "$PWD:/src:ro" -v "$cache:/dl:ro" -v "$PWD/assets:/out" \
	-e GOPROXY=off -e GOFLAGS=-buildvcs=false -e GOTOOLCHAIN=local "$IMAGE" sh -c "set -e; cd /tmp &&
	tar xzf /dl/$TINYGO_TGZ && tar xzf /dl/$BINARYEN_TGZ && cp -r /src /tmp/w && cd /tmp/w &&
	DOCKER=host TINYGO=/tmp/tinygo/bin/tinygo WASMOPT=/tmp/binaryen-version_133/bin/wasm-opt sh dev/wasm.sh &&
	cp assets/tinker.wasm /out/tinker.wasm"
