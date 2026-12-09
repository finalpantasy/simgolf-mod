#!/usr/bin/env bash
# tests/mods/data_game.sh: the mod data layer in the live game (task-19), every
# run on the hidden desktop and muted (tools/ghost_run.ps1).
#   1. Zero mods (--no-mods profile vanilla): the tables load, nothing changes,
#      nothing is written into the game's tables.
#   2. The sample mods (mods/examples, profile samples): the game logs the same
#      data lines as `modctl_core data check` (one code path), applies the
#      three mods with no problem, and the changed image fields hold the mods'
#      values in the running game (read back through the title screen run's
#      golf.log, which prints the written values).
#   3. Offline: the tables read from golf.bin match the game's known values
#      (names and prices), so the bindings point at the right bytes.
# Writes build/logs/data-game-tests.txt. Exit 0 pass, 1 fail.
set -uo pipefail
cd "$(dirname "$0")/../.."
root=$(pwd -W)
out=build/logs/data-game-tests.txt
mkdir -p build/logs build/shots/data build/data_base
: > "$out"
say() { echo "$*" | tee -a "$out"; }
fail() { say "FAIL: $*"; exit 1; }
ghost() { powershell -NoProfile -File tools/ghost_run.ps1 -Shots build/shots/data "$@" >> "$out" 2>&1; }
core=build/native/modctl_core.exe
img=build/native/image/golf.bin
unset SIMGOLF_PROFILE SIMGOLF_MODS SIMGOLF_NO_MODS SIMGOLF_MODS_DIR SIMGOLF_DATA SIMGOLF_DATA_DIR

# 3 first (no game run): the bindings read the game's own values.
"$core" data dump --tables data/tables --image "$img" --out build/data_base >> "$out" 2>&1 || fail "data dump"
"${PYTHON:-python}" - <<'EOF' >> "$out" 2>&1 || fail "base tables do not read as the game's values"
import json
def rows(t): return json.load(open(f"build/data_base/{t}.json"))["rows"]
b, t, e = rows("buildings"), rows("terrain"), rows("employees")
checks = [
  (b["snack_bar"]["name"], "Snack Bar"), (b["snack_bar"]["cost"], 150), (b["airstrip"]["cost"], 5000),
  (b["clubhouse"]["footprint"], 4), (b["scenic_bridge"]["name"], "Scenic Bridge"),
  (t["water"]["cost"], 50), (t["sand_trap"]["name"], "sand trap"), (t["out_of_bounds"]["name"], "out of bounds"),
  (e["club_pro"], {"wage": 3, "wage_skilled": 7}), (e["soda_vendor"]["wage_skilled"], 5),
  (rows("traits")["nice"]["label"], "Nice"), (rows("skills")["positive_attitude"]["label"], "Positive Attitude"),
]
bad = [(a, x) for a, x in checks if a != x]
print("base tables:", len(checks) - len(bad), "of", len(checks), "known values match", bad or "")
raise SystemExit(1 if bad else 0)
EOF
say "base tables read from golf.bin: names, prices and wages match the game"

# 1. Zero mods.
SIMGOLF_NO_MODS=1 ghost -Script tests/mods/title_quit.txt -TimeoutSec 90 -Log build/logs/data-zero.log || fail "zero-mods run"
grep -q '^data: 10 tables, 111 game rows' build/logs/data-zero.log || fail "tables not loaded (zero mods)"
grep -q '^data: 0 values changed by mods, 0 written to the game.s tables, 0 problems' build/logs/data-zero.log ||
  fail "zero mods changed something"
! grep -q '^data: .*WARNING' build/logs/data-zero.log || fail "warnings with zero mods"
say "zero mods: 10 tables loaded, 0 values changed, nothing written"

# 2. The sample mods: game and modctl agree, and the values land.
export SIMGOLF_MODS_DIR="$root/mods/examples" SIMGOLF_PROFILE=samples
ghost -Script tests/mods/title_quit.txt -TimeoutSec 90 -Log build/logs/data-samples.log || fail "sample mods run"
tr -d '\r' < build/logs/data-samples.log | grep '^data: ' | tail -n +2 | grep -v ' personalities, ' > build/logs/data-samples-game.txt
"$core" data check --tables data/tables --image "$img" --mods-dir "$SIMGOLF_MODS_DIR" --profile samples --text |
  tr -d '\r' | tail -n +2 | grep -v ': warning conflict\|: note merged' > build/logs/data-samples-cli.txt
n=$(wc -l < build/logs/data-samples-game.txt)
[ "$n" -ge 15 ] || fail "the game logged $n data lines"
diff build/logs/data-samples-game.txt build/logs/data-samples-cli.txt >> "$out" || fail "game and modctl differ"
for want in 'buildings.snack_bar.cost = 50 (was 150; game table at 0x4c274e)' 'buildings.snack_bar.income = 6 (was 5)' \
  'personalities.grump added by grumpy_golfers' 'difficulty.impossible.start_cash = 520 (was 1000)' \
  'economy.game.debt_interest_divisor = 25 (was 50)' '1 personalities, 100% of golfers have one' \
  '17 values changed by mods, 1 written to the game.s tables, 0 problems'; do
  grep -q "^data: $want" build/logs/data-samples.log || fail "missing: $want"
done
say "sample mods: game and modctl agree on $n data lines; snack bar 50, grump added, hard_times curve, 0 problems"
say "PASS"
