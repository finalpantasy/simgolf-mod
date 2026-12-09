#!/usr/bin/env bash
# tests/native/shadow_rect.sh (task-112): the attached-shadow geometry of the art pack (hd_art_geom.h). No game run.
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
CC=${CC:-$TOOLS_EXT/llvm/bin/clang}
command -v "$CC" >/dev/null 2>&1 || CC=gcc
command -v "$CC" >/dev/null 2>&1 || { echo "shadow rect test: no C compiler"; exit 3; }
mkdir -p build/tmp
"$CC" -O1 -Wall -Iport/src tests/native/shadow_rect_test.c -o build/tmp/shadow_rect_test.exe || { echo "shadow rect test: build failed"; exit 3; }
build/tmp/shadow_rect_test.exe
