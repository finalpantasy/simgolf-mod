#!/usr/bin/env bash
# tools/build_native.sh: the native Windows build, build/native/golf.exe
# (port/CMakePresets.json "native": clang-cl x86, SDL2, see port/cmake/native.cmake).
# Needs the translated game in build/gen (tools/bootstrap.sh gen) and the toolchain
# from tools/install_native_tools.sh. A clean build takes about 30 s.
set -euo pipefail
cd "$(dirname "$0")/.."
. tools/env.sh
[ -f build/gen/golf/golf_protos.h ] || { echo "build/gen missing: run tools/bootstrap.sh gen <archive> (docs/BUILDING.md)"; exit 3; }
tools/gen_patches.sh
[ -f build/native/CMakeCache.txt ] || (cd port && cmake --preset native)
cmake --build build/native
