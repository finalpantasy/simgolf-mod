#!/usr/bin/env bash
# Slot-specific course and holemark shadows: indexed colors and disabled-path rollback. No game run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
CC=${CC:-$TOOLS_EXT/llvm/bin/clang}
command -v "$CC" >/dev/null 2>&1 || CC=gcc
command -v "$CC" >/dev/null 2>&1 || { echo "holemark shadow test: no C compiler"; exit 3; }
mkdir -p build/tmp
"$CC" -O1 -Wall -Iport/src tests/native/hd_holemark_shadow_test.c -o build/tmp/hd_holemark_shadow_test.exe || { echo "holemark shadow test: build failed"; exit 3; }
build/tmp/hd_holemark_shadow_test.exe
