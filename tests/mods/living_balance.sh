#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
. tools/env.sh
CC=${CC:-$TOOLS_EXT/llvm/bin/clang}
mkdir -p build/evidence/living-club/balance build/tmp
"$CC" -O2 -Wall -Wextra -Werror -D_CRT_SECURE_NO_WARNINGS -Iport/src \
  tests/mods/living_balance.c port/src/mods/living_club.c port/src/mods/json.c port/src/mods/semver.c -o build/tmp/living_balance.exe
build/tmp/living_balance.exe data/living_club.json "build/evidence/living-club/balance/${1:-candidate}.csv"
