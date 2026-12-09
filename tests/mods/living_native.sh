#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
export SIMGOLF_MUTE=1 GAMELOCK_SLOTS=3
# The current shared lock lives with the main checkout, including for worktrees.
source F:/dev/simgolf/tools/gamelock.sh
gamelock_take living-club
trap gamelock_free EXIT
node tests/mods/living_native.mjs
