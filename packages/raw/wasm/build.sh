#!/usr/bin/env bash
# Rebuilds libraw.mjs, libraw.wasm and LICENSE.LibRaw from the pinned LibRaw release.
# Uses emcc from PATH, otherwise the pinned emscripten from Nix. Work directory: $LIBRAW_BUILD_DIR.
# Needs bash 4 or newer and the GNU tools of a Linux system.
set -euo pipefail

version=0.22.3
sha256=7edf96c5b70cff88980a02ab0fc8af125cb6a4a377985573c654439d9d02355c
emscripten=6.0.9
nixpkgs=1e69be93f90631933f1b6cb823bc985c152d2575

here=$(cd "$(dirname "$0")" && pwd)
if ! command -v emcc >/dev/null; then
  exec nix shell "github:NixOS/nixpkgs/$nixpkgs#emscripten" -c bash "$here/$(basename "$0")" "$@"
fi
have=$(emcc -dumpversion)
[[ $have == "$emscripten"* ]] || echo "warning: built and tested with emscripten $emscripten, found $have" >&2

work=${LIBRAW_BUILD_DIR:-${TMPDIR:-/tmp}/bromsilber-libraw}
jobs=${JOBS:-4}
export EM_CACHE=${EM_CACHE:-$work/emcache} EMCC_CORES=$jobs
mkdir -p "$work" "$EM_CACHE"
work=$(cd "$work" && pwd)

archive=$work/LibRaw-$version.tar.gz
[[ -f $archive ]] || curl -fsSL -o "$archive" "https://github.com/LibRaw/LibRaw/archive/refs/tags/$version.tar.gz"
echo "$sha256  $archive" | sha256sum -c - >/dev/null
src=$work/LibRaw-$version
obj=$work/obj
rm -rf "$src" "$obj"
tar -xzf "$archive" -C "$work"
mkdir -p "$obj"

# The one change to LibRaw: its X-Trans demosaic (new in 0.22.3) copies (h+6)·(w+6) pixels out of a buffer of h·w.
# WebAssembly traps if that buffer happens to end the memory.
xtrans=$src/src/demosaic/xtrans_demosaic.cpp
sed -i 's/memmove(destimage,image,allocate_sz);/memmove(destimage,image,size_t(iheight)*iwidth*sizeof(*image));/' "$xtrans"
grep -q 'memmove(destimage,image,size_t(iheight)' "$xtrans" || { echo "the X-Trans fix no longer applies" >&2; exit 1; }

# The source list is LibRaw's own, so a version bump needs no edit here.
mapfile -t sources < <(sed -n '/^lib_libraw_a_SOURCES/,/^$/p' "$src/Makefile.am" | grep -o 'src/[^ \\]*\.cpp')
((${#sources[@]} > 50)) || { echo "could not read the source list from Makefile.am" >&2; exit 1; }

# No threads (and thus no SharedArrayBuffer or special HTTP headers), no OpenMP, no LCMS, no GPL demosaic packs.
# zlib and libjpeg serve deflated and lossy DNGs, X3FTOOLS serves Foveon.
common=(-O3 -flto -msimd128 -fwasm-exceptions -sWASM_LEGACY_EXCEPTIONS=1 --use-port=zlib --use-port=libjpeg)
compile=("${common[@]}" -DNDEBUG -DLIBRAW_NOTHREADS -DUSE_X3FTOOLS -DUSE_ZLIB -DUSE_JPEG -I"$src" -w
  "-ffile-prefix-map=$work=." "-ffile-prefix-map=$here=.")

# Fetch and build the ports once before compiling in parallel. A fresh cache lacks the pkgconfig folder.
mkdir -p "$EM_CACHE/sysroot/lib/pkgconfig"
embuilder --lto build zlib libjpeg >/dev/null

printf '%s\n' "${sources[@]}" | xargs -P "$jobs" -I{} bash -c \
  'out=$1/$(basename "$3" .cpp).o; emcc "${@:4}" -c "$2/$3" -o "$out"' _ "$obj" "$src" {} "${compile[@]}"
emcc "${compile[@]}" -std=c++17 -c "$here/wrapper.cpp" -o "$obj/wrapper.o"

em++ "${common[@]}" "$obj"/*.o -lembind -o "$obj/libraw.mjs" \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node \
  -sFILESYSTEM=0 -sDYNAMIC_EXECUTION=0 \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB -sMAXIMUM_MEMORY=4GB -sABORTING_MALLOC=0 -sSTACK_SIZE=4MB \
  -sEXPORTED_FUNCTIONS=_malloc,_free -sEXPORTED_RUNTIME_METHODS=HEAPU8
install -m 644 "$obj/libraw.mjs" "$obj/libraw.wasm" "$here/"

section() { printf '\n\n==== %s ====\n\n' "$1"; }
{
  echo "libraw.wasm contains LibRaw $version (LGPL 2.1 or CDDL 1.0, at your choice) and the libraries named below."
  echo "Source: https://github.com/LibRaw/LibRaw, built by build.sh with the one bug fix written down there."
  section "LibRaw COPYRIGHT"; cat "$src/COPYRIGHT"
  section "GNU Lesser General Public License 2.1"; cat "$src/LICENSE.LGPL"
  section "Common Development and Distribution License 1.0"; cat "$src/LICENSE.CDDL"
  section "X3F tools (BSD), part of LibRaw"; sed -n '/BSD-style License/,/\*\//p' "$src/src/x3f/x3f_utils_patched.cpp"
  section "DCB demosaic (BSD), part of LibRaw"; sed -n '1,/\*\//p' "$src/src/demosaic/dcb_demosaic.cpp"
  section "libjpeg (Independent JPEG Group)"
  echo "This software is based in part on the work of the Independent JPEG Group."
  sed -n '/^LEGAL ISSUES$/,/^REFERENCES$/p' "$EM_CACHE"/ports/libjpeg/*/README | sed '$d'
  section "zlib"; cat "$EM_CACHE"/ports/zlib/*/LICENSE
  section "Runtime"
  echo "Emscripten (MIT), musl (MIT), libc++ and compiler-rt (Apache 2.0 with LLVM exception)."
} >"$here/LICENSE.LibRaw"

ls -l "$here/libraw.mjs" "$here/libraw.wasm"
