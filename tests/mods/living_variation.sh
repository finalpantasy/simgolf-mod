#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
export SIMGOLF_MUTE=1 GAMELOCK_SLOTS=3
source F:/dev/simgolf/tools/gamelock.sh
gamelock_take living-club-returns
trap gamelock_free EXIT
node tests/mods/living_variation.mjs
