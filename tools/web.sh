#!/bin/sh
# Builds the browser version into dist/: plain files for any static host.
# Needs wasm-ld (`apt install lld`, or the one inside a Rust toolchain) and npx, which fetches Binaryen.
set -eu
cd "$(dirname "$0")/.."

if [ -z "${BLOOD_WASM_LD:-}" ] && ! command -v wasm-ld >/dev/null; then
    BLOOD_WASM_LD=$(ls "$(rustc --print sysroot 2>/dev/null)"/lib/rustlib/*/bin/gcc-ld/wasm-ld 2>/dev/null | head -n 1)
    [ -n "$BLOOD_WASM_LD" ] || { echo "web.sh: no wasm-ld; install lld" >&2; exit 1; }
    export BLOOD_WASM_LD
fi

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT

# Undefined SDL and OpenGL calls become imports for the page to supply. Only a package of its own may ask for that.
cp -r core gfx audio game "$stage/"
cp web/place.web "$stage/game/place.blood"
cat > "$stage/package.blood" <<'END'
Package {
    name: "cubedrop"
    version: "0.1.0"
    entry: "game.main"
    ffi: Ffi {
        symbols: ["SDL_*", "gl*"]
        common: Link { ld_flags: ["--allow-undefined", "--export-memory"] }
    }
}
END
(cd "$stage" && blood build --target wasm32-wasi -o raw.wasm)

mkdir -p dist
# Lets the endless loop pause at SDL_GL_SwapWindow; only the functions around that call are changed.
npx --yes -p binaryen@134.0.0 wasm-opt "$stage/raw.wasm" -o dist/cubedrop.wasm -O2 \
    --mvp-features --enable-simd --enable-bulk-memory --enable-sign-ext --enable-nontrapping-float-to-int \
    --enable-mutable-globals --enable-multivalue --enable-reference-types \
    --asyncify --pass-arg=asyncify-imports@env.SDL_GL_SwapWindow --pass-arg=asyncify-ignore-indirect
cp web/index.html web/cubedrop.js dist/
ls -l dist
