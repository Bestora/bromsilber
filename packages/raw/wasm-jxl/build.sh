#!/usr/bin/env bash
# Rebuilds jxl.mjs, jxl.wasm and LICENSE.libjxl: the decoder of the pinned libjxl release, with WebAssembly SIMD.
# Uses emcc from PATH, otherwise the pinned emscripten from Nix. Work directory: $JXL_BUILD_DIR.
# Needs bash 4 or newer and the GNU tools of a Linux system.
set -euo pipefail

version=0.13.0
sha256=24d18c9af2d1f5a17730b3f8d3f70a5c16e5ac303f5d9d5fe9dc00cf7ca82af2
# The highway release that libjxl's deps.sh names for this version (1.2.0).
highway=457c891775a7397bdb0376bb1031e6e027af1c48
highway_sha256=5124b0501c98d9930dbb065bfa1a5bbbd59ce0f12facb7e1e33aaef01a5f1f1a
emscripten=6.0.9
nixpkgs=1e69be93f90631933f1b6cb823bc985c152d2575

here=$(cd "$(dirname "$0")" && pwd)
if ! command -v emcc >/dev/null; then
  exec nix shell "github:NixOS/nixpkgs/$nixpkgs#emscripten" -c bash "$here/$(basename "$0")" "$@"
fi
have=$(emcc -dumpversion)
[[ $have == "$emscripten"* ]] || echo "warning: built and tested with emscripten $emscripten, found $have" >&2

work=${JXL_BUILD_DIR:-${TMPDIR:-/tmp}/bromsilber-jxl}
jobs=${JOBS:-4}
export EM_CACHE=${EM_CACHE:-$work/emcache} EMCC_CORES=$jobs
mkdir -p "$work" "$EM_CACHE"
work=$(cd "$work" && pwd)

fetch() { # url sha256 file
  [[ -f $3 ]] || curl -fsSL -o "$3" "$1"
  echo "$2  $3" | sha256sum -c - >/dev/null
}
fetch "https://github.com/libjxl/libjxl/archive/refs/tags/v$version.tar.gz" "$sha256" "$work/libjxl-$version.tar.gz"
fetch "https://github.com/google/highway/archive/$highway.tar.gz" "$highway_sha256" "$work/highway-$highway.tar.gz"
src=$work/libjxl-$version
hwy=$work/highway-$highway
obj=$work/obj
rm -rf "$src" "$hwy" "$obj"
tar -xzf "$work/libjxl-$version.tar.gz" -C "$work"
tar -xzf "$work/highway-$highway.tar.gz" -C "$work"
mkdir -p "$obj/include/jxl"

# The two headers that libjxl's CMake build would generate. Compiling its source list directly needs neither
# CMake nor the encoder's dependencies.
IFS=. read -r major minor patch <<<"$version"
sed -e "s/@JPEGXL_MAJOR_VERSION@/$major/" -e "s/@JPEGXL_MINOR_VERSION@/$minor/" \
  -e "s/@JPEGXL_PATCH_VERSION@/$patch/" "$src/lib/jxl/version.h.in" >"$obj/include/jxl/version.h"
printf '#pragma once\n#define JXL_EXPORT\n#define JXL_DEPRECATED __attribute__((deprecated))\n' \
  >"$obj/include/jxl/jxl_export.h"

# The source list is libjxl's own, so a version bump needs no edit here. JPEG reconstruction and metadata boxes are
# left out (and with them Brotli); the box container around a codestream is still read.
mapfile -t sources < <(sed -n '/^set(JPEGXL_INTERNAL_DEC_SOURCES$/,/^)/p' "$src/lib/jxl_lists.cmake" | grep -o 'jxl/[^ ]*\.cc')
((${#sources[@]} > 50)) || { echo "could not read the source list from jxl_lists.cmake" >&2; exit 1; }
sources=("${sources[@]/#/$src/lib/}" "$hwy/hwy/abort.cc" "$hwy/hwy/aligned_allocator.cc" "$hwy/hwy/per_target.cc" "$hwy/hwy/targets.cc")

# One thread, no exceptions (a failed allocation inside libjxl traps, and jxl.ts then starts a fresh instance).
common=(-O3 -flto -msimd128 -fno-exceptions)
compile=("${common[@]}" -std=c++17 -fno-rtti -DNDEBUG -w
  -DJXL_INTERNAL_LIBRARY_BUILD -DJXL_STATIC_DEFINE -DHWY_COMPILE_ONLY_STATIC
  -DJPEGXL_ENABLE_BOXES=0 -DJPEGXL_ENABLE_TRANSCODE_JPEG=0
  -I"$obj/include" -I"$src" -I"$src/lib/include" -I"$hwy"
  "-ffile-prefix-map=$work=." "-ffile-prefix-map=$here=.")

printf '%s\n' "${sources[@]}" | xargs -P "$jobs" -I{} bash -c \
  'out=$1/$(basename "$2" .cc).o; emcc "${@:3}" -c "$2" -o "$out"' _ "$obj" {} "${compile[@]}"
emcc "${compile[@]}" -c "$here/wrapper.cpp" -o "$obj/wrapper.o"

em++ "${common[@]}" "$obj"/*.o -o "$obj/jxl.mjs" \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node \
  -sFILESYSTEM=0 -sDYNAMIC_EXECUTION=0 \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=16MB -sMAXIMUM_MEMORY=4GB -sABORTING_MALLOC=0 -sSTACK_SIZE=1MB \
  -sEXPORTED_FUNCTIONS=_malloc,_free -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAPU32
install -m 644 "$obj/jxl.mjs" "$obj/jxl.wasm" "$here/"

section() { printf '\n\n==== %s ====\n\n' "$1"; }
{
  echo "jxl.wasm contains the decoder of libjxl $version (BSD 3-clause) and parts of the libraries named below."
  echo "Source: https://github.com/libjxl/libjxl, built unchanged by build.sh."
  section "libjxl LICENSE"; cat "$src/LICENSE"
  section "libjxl PATENTS"; cat "$src/PATENTS"
  section "Highway (BSD 3-clause, at your choice instead of Apache 2.0)"; cat "$hwy/LICENSE-BSD3"
  section "Runtime"
  echo "Emscripten (MIT), musl (MIT), libc++ and compiler-rt (Apache 2.0 with LLVM exception)."
} >"$here/LICENSE.libjxl"

ls -l "$here/jxl.mjs" "$here/jxl.wasm"
