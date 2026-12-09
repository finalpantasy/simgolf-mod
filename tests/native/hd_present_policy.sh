#!/usr/bin/env bash
# Pure policy regression for native course-frame retention. No game launch.
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
CC=${CC:-$TOOLS_EXT/llvm/bin/clang}
command -v "$CC" >/dev/null 2>&1 || CC=gcc
command -v "$CC" >/dev/null 2>&1 || { echo "HD presenter policy test: no C compiler"; exit 3; }
mkdir -p build/tmp
"$CC" -O1 -Wall -Wextra -Werror -Iport/src tests/native/hd_present_policy_test.c -o build/tmp/hd_present_policy_test.exe || {
  echo "HD presenter policy test: build failed"
  exit 3
}
build/tmp/hd_present_policy_test.exe
