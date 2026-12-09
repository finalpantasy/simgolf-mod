#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
. tools/env.sh
CC=${CC:-$TOOLS_EXT/llvm/bin/clang}
command -v "$CC" >/dev/null 2>&1 || CC=gcc
command -v "$CC" >/dev/null 2>&1 || exit 3
mkdir -p build/tmp
"$CC" -O1 -Wall -Iport/src tests/native/place_repeat_test.c -o build/tmp/place_repeat_test.exe
build/tmp/place_repeat_test.exe
