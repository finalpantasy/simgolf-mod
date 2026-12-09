#!/usr/bin/env bash
# tests/mods/ab_original.sh EXE_BEFORE: A/B of the game before the mod platform
# (a golf.exe built from master before task-11, with its SDL2.dll, image/ and
# fonts/ next to it) against this build with every mod switched off
# (tests/mods/all_off.ini). Everything on the hidden desktop, muted.
#   1. The old build starts a new Sandbox game and saves it (S_old); this
#      build does the same (S_new, with its mod record next to it).
#   2. The same scenario on both builds: title menu, load list, the course
#      right after loading S_old (tests/mods/ab_load.txt). The old build runs
#      it twice, so the run-to-run noise (golfers, water) is measured too.
#   3. The old build loads S_new (the record file next to it is ignored).
# A new game is a new random course on every run, so the screenshot A/B
# loads one save instead. Evidence: evidence/mods-ab-<rev>.txt and PNGs.
set -uo pipefail
cd "$(dirname "$0")/../.."
before=${1:?usage: tests/mods/ab_original.sh path/to/golf.exe}
rev=$(git rev-parse --short HEAD)
out=evidence/mods-ab-$rev.txt
saves="build/native_run/game/Saved Games"
all_off="$(pwd -W)/tests/mods/all_off.ini"
mkdir -p evidence build/tmp build/shots/ab
: > "$out"
say() { echo "$*" | tee -a "$out"; }
fail() { say "FAIL: $*"; exit 1; }
ghost() { powershell -NoProfile -File tools/ghost_run.ps1 "$@" >> build/logs/ab-runs.txt 2>&1; }
only_save() { rm -f "$saves"/*.sve "$saves"/*.mods.toml; cp "$1" "$saves/$2"; [ -f "$1.mods.toml" ] && cp "$1.mods.toml" "$saves/$2.mods.toml"; return 0; }
newest_save() { ls -t "$saves"/*.sve 2>/dev/null | grep -v '/&' | head -1; }
unset SIMGOLF_PROFILE SIMGOLF_MODS_DIR SIMGOLF_NO_MODS SIMGOLF_MODS
: > build/logs/ab-runs.txt
say "A/B: before the mod platform ($before) vs $rev with every mod off (tests/mods/all_off.ini), $(date -Iseconds)"

# 1. A save from each build.
ghost -Exe "$before" -Script tests/mods/save_new.txt -Shots build/shots/ab -TimeoutSec 150 -Log build/logs/ab-old-new.log ||
  fail "old build: new game + save"
s=$(newest_save); [ -n "$s" ] || fail "old build saved nothing"
cp "$s" build/tmp/S_old.sve; rm -f build/tmp/S_old.sve.mods.toml
[ -f "$s.mods.toml" ] && fail "the old build wrote a mod record?"
export SIMGOLF_MODS="$all_off"
rm -f "$saves"/*.sve "$saves"/*.mods.toml   # same suggested name: no overwrite question
ghost -Script tests/mods/save_new.txt -Shots build/shots/ab -TimeoutSec 150 -KeepGame -Log build/logs/ab-new-new.log ||
  fail "new build: new game + save"
s=$(newest_save); [ -n "$s" ] && [ -f "$s.mods.toml" ] || fail "new build: no save with a record"
cp "$s" build/tmp/S_new.sve; cp "$s.mods.toml" build/tmp/S_new.sve.mods.toml
say "saves: S_old $(wc -c < build/tmp/S_old.sve) bytes (no record), S_new $(wc -c < build/tmp/S_new.sve) bytes + record"
grep '^mods: ' build/logs/ab-new-new.log | sed 's/^/  new build log: /' | tee -a "$out"

# 2. The same scenario on S_old.
run() {   # name exe(empty: this build)
  only_save build/tmp/S_old.sve "AB.sve"
  rm -rf "build/shots/ab-$1"; mkdir -p "build/shots/ab-$1"
  if [ -n "$2" ]; then unset SIMGOLF_MODS; ghost -Exe "$2" -Script tests/mods/ab_load.txt -Shots "build/shots/ab-$1" -KeepGame -TimeoutSec 150 -Log "build/logs/ab-$1.log"
  else export SIMGOLF_MODS="$all_off"; ghost -Script tests/mods/ab_load.txt -Shots "build/shots/ab-$1" -KeepGame -TimeoutSec 150 -Log "build/logs/ab-$1.log"; fi
}
run old1 "$before" || fail "old build, run 1"
run old2 "$before" || fail "old build, run 2"
run new "" || fail "new build"
"${PYTHON:-python}" - <<'EOF' | tee -a "$out"
from PIL import Image, ImageChops
def diff(a, b, s):
    x = Image.open(f"build/shots/ab-{a}/{s}.png").convert("RGB")
    y = Image.open(f"build/shots/ab-{b}/{s}.png").convert("RGB")
    box = ImageChops.difference(x, y).getbbox()
    n = sum(1 for p in ImageChops.difference(x, y).get_flattened_data() if p != (0, 0, 0))
    return n, box
for s in ("title", "loadlist", "loaded"):
    n1, b1 = diff("old1", "old2", s)
    n2, b2 = diff("old1", "new", s)
    print(f"{s:9s} old vs old: {n1:6d} pixels differ{'' if not b1 else f' (box {b1})'}; "
          f"old vs new (mods off): {n2:6d}{'' if not b2 else f' (box {b2})'}")
EOF
for s in title loadlist loaded; do
  cp "build/shots/ab-old1/$s.png" "evidence/mods-ab-old-$s-$rev.png"
  cp "build/shots/ab-new/$s.png" "evidence/mods-ab-new-$s-$rev.png"
done
grep '^mods: save AB' build/logs/ab-new.log | tail -1 | sed 's/^/  new build: /' | tee -a "$out"

# 3. The old build loads the new build's save.
only_save build/tmp/S_new.sve "AB New.sve"
unset SIMGOLF_MODS
rm -rf build/shots/ab-cross; mkdir -p build/shots/ab-cross
ghost -Exe "$before" -Script tests/mods/ab_load.txt -Shots build/shots/ab-cross -KeepGame -TimeoutSec 150 \
  -Log build/logs/ab-cross.log || fail "the old build cannot load the new build's save"
cp build/shots/ab-cross/loaded.png "evidence/mods-ab-old-loads-new-save-$rev.png"
say "the old build loads the new build's save (its record file next to it is ignored): ok"
say "PASS"
