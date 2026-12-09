#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
CC=${CC:-$TOOLS_EXT/llvm/bin/clang}
command -v "$CC" >/dev/null 2>&1 || CC=gcc
command -v "$CC" >/dev/null 2>&1 || { echo "reports handoff policy test: no C compiler"; exit 3; }
mkdir -p build/tmp
"$CC" -O1 -Wall -Wextra -Werror -Iport/src port/tests/reports_handoff_policy_test.c -o build/tmp/reports_handoff_policy_test.exe
build/tmp/reports_handoff_policy_test.exe
