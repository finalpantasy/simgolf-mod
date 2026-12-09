#!/usr/bin/env bash
# Pure controller mapping regression (stick to cursor, dead zones, triggers, names). No game or SDL needed.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
CC=${CC:-$TOOLS_EXT/llvm/bin/clang}
command -v "$CC" >/dev/null 2>&1 || CC=gcc
command -v "$CC" >/dev/null 2>&1 || { echo "controller map test: no C compiler"; exit 3; }
mkdir -p build/tmp
"$CC" -O1 -Wall -Wextra -Werror -Iport/src port/tests/controller_map_test.c -o build/tmp/controller_map_test.exe -lm 2>/dev/null ||
"$CC" -O1 -Wall -Wextra -Werror -Iport/src port/tests/controller_map_test.c -o build/tmp/controller_map_test.exe || {
  echo "controller map test: build failed"
  exit 3
}
build/tmp/controller_map_test.exe
