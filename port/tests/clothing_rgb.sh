#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
CC=${CC:-${TOOLS_EXT:-F:/dev/tools_ext}/llvm/bin/clang}
command -v "$CC" >/dev/null 2>&1 || CC=gcc
mkdir -p build/tmp
"$CC" -std=c11 -O2 -Wall -Wextra -Werror -Wno-unused-parameter -D_CRT_SECURE_NO_WARNINGS -Iport/src port/tests/clothing_rgb_test.c port/src/port/golf/clothing_rgb.c -o build/tmp/clothing_rgb_test.exe
build/tmp/clothing_rgb_test.exe
