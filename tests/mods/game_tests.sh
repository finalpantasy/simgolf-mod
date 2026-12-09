#!/usr/bin/env bash
# tests/mods/game_tests.sh: the mod platform inside the live game (task-11),
# every run on the hidden desktop and muted (tools/ghost_run.ps1).
#   1. Identity: the game's startup report for tests/mods/sets/complex
#      (dependencies, a cycle, missing and broken mods, a conflict) is the same,
#      line for line, as `modctl check` prints.
#   2. Saves: a save records the loaded mods next to it; loading it without
#      those mods warns clearly; without the record (a save made by the original
#      game or before task-11, the .sve format is unchanged) it loads as it is.
# Writes build/logs/mods-game-tests.txt (and the screenshots to build/shots/mods).
# Exit 0 pass, 1 fail.
set -uo pipefail
cd "$(dirname "$0")/../.."
root=$(pwd -W)
saves="build/native_run/game/Saved Games"
out=build/logs/mods-game-tests.txt
mkdir -p build/shots/mods build/logs
: > "$out"
say() { echo "$*" | tee -a "$out"; }
fail() { say "FAIL: $*"; exit 1; }
ghost() { powershell -NoProfile -File tools/ghost_run.ps1 -Shots build/shots/mods "$@" >> "$out" 2>&1; }
modctl() { "${PYTHON:-python}" tools/modctl/modctl.py "$@"; }
# The report block: from the "platform" line through the "N errors" summary.
report() { tr -d '\r' | sed 's/^mods: //' | awk '/^platform /{on=1} on{print} on && /^[0-9]+ errors/{exit}'; }
unset SIMGOLF_PROFILE SIMGOLF_MODS SIMGOLF_NO_MODS

# 1. Identity: game and CLI resolve the same files to the same lines.
export SIMGOLF_MODS_DIR="$root/tests/mods/sets/complex"
ghost -Script tests/mods/title_quit.txt -TimeoutSec 90 -Log build/logs/mods-identity.log || fail "identity run"
grep '^mods: ' build/logs/mods-identity.log | report > build/logs/mods-identity-game.txt
modctl --mods-dir "$SIMGOLF_MODS_DIR" check | report > build/logs/mods-identity-cli.txt
n=$(wc -l < build/logs/mods-identity-game.txt)
[ "$n" -gt 10 ] || fail "the game logged no mod report ($n lines)"
diff build/logs/mods-identity-game.txt build/logs/mods-identity-cli.txt >> "$out" || fail "game and modctl differ"
say "identity: game and modctl agree on $n report lines (complex fixture)"

# 2. Saves.
export SIMGOLF_MODS_DIR="$root/tests/mods/sets/samples"
rm -f "$saves"/*.sve "$saves"/*.mods.toml
ghost -Script tests/mods/save_new.txt -TimeoutSec 150 -KeepGame -Log build/logs/mods-save.log || fail "new game + save run"
save=$(ls "$saves"/*.sve 2>/dev/null | grep -v '/&' | head -1)
[ -n "$save" ] || fail "no save written"
name=$(basename "$save")
[ -f "$save.mods.toml" ] || fail "no mod record next to $name"
grep -q 'id = "pricier_greens"' "$save.mods.toml" && grep -q 'id = "members_discount"' "$save.mods.toml" ||
  fail "the record does not list the sample mods"
say "save: $name ($(wc -c < "$save") bytes) has a record of its mods:"
modctl --mods-dir "$SIMGOLF_MODS_DIR" save-info "$save" | tr -d '\r' | sed 's/^/  /' | tee -a "$out"
rm -f "$saves"/\&*   # autosaves come first in the load list

export SIMGOLF_PROFILE=vanilla
ghost -Script tests/mods/save_load.txt -TimeoutSec 150 -KeepGame -Log build/logs/mods-load-vanilla.log ||
  fail "load without the mods"
unset SIMGOLF_PROFILE
grep -q "^mods: WARNING save $name: this save was made with the mod pricier_greens 1.0.0, which is not loaded now" \
  build/logs/mods-load-vanilla.log || fail "no warning when the save's mods are missing"
say "load without its mods (profile vanilla): loads, golf.log warns:"
grep "^mods: .*save $name" build/logs/mods-load-vanilla.log | tail -3 | sed 's/^/  /' | tee -a "$out"

rm -f "$save.mods.toml" "$saves"/\&*
ghost -Script tests/mods/save_load.txt -TimeoutSec 150 -KeepGame -Log build/logs/mods-load-original.log ||
  fail "load a save without a record"
grep -q "^mods: save $name: no mod record" build/logs/mods-load-original.log || fail "no note for a save without a record"
say "load a save without a record (original format, as the original game or older builds write it): loads:"
grep "^mods: save $name" build/logs/mods-load-original.log | tail -1 | sed 's/^/  /' | tee -a "$out"
say "PASS"
