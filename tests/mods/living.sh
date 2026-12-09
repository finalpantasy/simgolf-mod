#!/usr/bin/env bash
# Portable production engine: meaningful continuity and malformed-history tests.
set -euo pipefail
cd "$(dirname "$0")/../.."
. tools/env.sh
CC=${CC:-$TOOLS_EXT/llvm/bin/clang}
mkdir -p build/tmp
"$CC" -O1 -Wall -Wextra -Werror -D_CRT_SECURE_NO_WARNINGS -Iport/src \
  tests/mods/test_living.c port/src/mods/living_club.c port/src/mods/json.c port/src/mods/semver.c -o build/tmp/living_tests.exe
build/tmp/living_tests.exe data/living_club.json build/tmp
python tests/mods/test_living_content.py
