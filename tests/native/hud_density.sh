#!/usr/bin/env bash
# tests/native/hud_density.sh: the ui.hud_density layouts of the Frosted Mint
# HUD in the same scene (tests/native/hud_density.txt), hidden and muted, for
# the owner to compare: regular, compact (one bottom strip), minimal and the
# compact_column alternative and jwe (the default since task-26c), each at 1920x1080 and 3840x2160, dock closed,
# Course tray on Hazards, Buildings tray. Shots go to
# evidence/ui-kit/density-<density>-{closed,hazards,buildings}-game-<size>.png,
# the share of the screen the HUD covers (golf.log "ui: coverage" lines) to
# evidence/ui-density-<rev>.txt. Checks that the Buildings button of each
# layout opened the original Buildings tray (dock 1).
# Exit 0 pass, 1 fail.
set -uo pipefail
cd "$(dirname "$0")/../.."
mkdir -p build/logs build/tmp evidence/ui-kit
rev=$(git rev-parse --short HEAD)
out=evidence/ui-density-$rev.txt
: > "$out"
fails=0
# the Buildings dock button of each layout, window pixels at 1920x1080
declare -A bx=([regular]=818 [compact]=120 [minimal]=27 [compact_column]=120 [jwe]=94)
declare -A by=([regular]=1003 [compact]=1036 [minimal]=473 [compact_column]=1036 [jwe]=1036)
for size in 1920x1080 3840x2160; do
  disp="display=windowed;window=1920x1080"
  [ "$size" = 3840x2160 ] && disp="$disp;render=3840x2160"
  for d in regular compact minimal compact_column jwe; do
    printf '[ui]\nhud_density=%s\n' "$d" > "build/tmp/hud_density_$d.ini"
    ini="$(cd build/tmp && pwd -W 2>/dev/null || pwd)/hud_density_$d.ini"
    sed "s/BUILD_X/${bx[$d]}/; s/BUILD_Y/${by[$d]}/" tests/native/hud_density.txt > "build/tmp/hud_density_$d.txt"
    label=density-$d-$size
    rm -rf "build/shots/$label"
    SIMGOLF_MUTE=1 SIMGOLF_UI_COVERAGE=1 SIMGOLF_MODS="$ini" SIMGOLF_DISPLAY="$disp" \
      powershell -NoProfile -File tools/ghost_run.ps1 -Script "build/tmp/hud_density_$d.txt" -Shots "build/shots/$label" \
      -TimeoutSec 150 -Log "build/logs/$label.log" || { echo "FAIL $label: scripted run"; fails=1; continue; }
    for s in closed hazards buildings; do cp "build/shots/$label/$s.png" "evidence/ui-kit/density-$d-$s-game-$size.png"; done
    grep "^ui: coverage" "build/logs/$label.log" | sed "s/^/$size $d: /" >> "$out"
    if sed -n '/step buildings/,$p' "build/logs/$label.log" | grep -q "hud: state dock 1 "; then
      echo "ok   $label: the Buildings button opened the Buildings tray" | tee -a "$out"
    else
      echo "FAIL $label: the Buildings button did not open the Buildings tray" | tee -a "$out"; fails=1
    fi
  done
done
cat "$out"
exit $fails
