#!/usr/bin/env bash
# tests/native/dialogs.sh (card task-27): the Frosted Mint dialogs of the original, hidden desktop, muted.
#   dialogs_menu.txt   the Menu (gear) list, Esc closes it, the exit confirmation (Wait, I don't want to quit)
#   dialogs_entry.txt  Rename Your Course (type, OK, Cancel), Save the Current Game (Esc)
#   dialogs_hire.txt   People > Staff > Hire: Esc closes it, a click on a job reaches the original
#   dialogs_hint.txt   golf's message panels with a speaker (undo hint): OK click, any key
#   dialogs_native.txt the native front end in a running game: Menu > Load a Previous Game, F6 world map (Esc closes both),
#                      a save loaded from the in-game list; Delete a save asks natively over the native list
#   original           SIMGOLF_DIALOGS=original: the original dialogs (no native layer)
# Every run is 1920x1080 on the window (dialogs-menu-4k renders 3840x2160). --evidence copies the shots to evidence/task-27/.
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
mkdir -p build/logs build/tmp
evidence=${1:-}
here=$(pwd -W 2>/dev/null || pwd)
ini=$here/tests/native/hud_frontend_original.ini
fails=0
check() {   # check <log> <pattern> <min count> <what>
  local n
  n=$(grep -c -E "$2" "$1" || true)
  if [ "$n" -ge "$3" ]; then echo "ok   $4"; else echo "FAIL $4 (wanted $3, saw $n of '$2' in $1)"; fails=$((fails + 1)); fi
}
absent() {
  local n
  n=$(grep -c -E "$2" "$1" || true)
  if [ "$n" -eq 0 ]; then echo "ok   $3"; else echo "FAIL $3 (saw $n of '$2' in $1)"; fails=$((fails + 1)); fi
}
run() {   # run <label> <script> [extra env...]
  local label=$1 script=$2
  shift 2
  rm -rf "build/shots/$label"; mkdir -p "build/shots/$label"
  local mods=$ini
  case " $* " in *SIMGOLF_FRONTEND=frosted_mint*) mods=$here/tests/native/dialogs_default.ini;; esac   # the native front end
  local game_args=() extra_env=()
  if [ "$label" = dialogs-native ]; then
    local fixture
    fixture=$("${PYTHON:-python}" tests/native/prepare_dialogs_fixture.py) || { echo "FAIL $label: preparing the controlled save fixture"; fails=$((fails + 1)); return 1; }
    game_args=(-Game "$fixture")
    extra_env=("SIMGOLF_USER_DIR=$fixture" "SIMGOLF_OPTIONS_FILE=$fixture/options.ini")
  fi
  env SIMGOLF_MUTE=1 SIMGOLF_DIALOGS=frosted_mint SIMGOLF_DIALOGS_LOG=1 "$@" "${extra_env[@]}" SIMGOLF_MODS="$mods" SIMGOLF_DISPLAY="${DISP:-display=windowed;window=1920x1080}" \
    powershell -NoProfile -File tools/ghost_run.ps1 -Script "$script" -Shots "build/shots/$label" -TimeoutSec 300 "${game_args[@]}" \
    -Log "build/logs/$label.log" || { echo "FAIL $label: scripted run (build/logs/$label.log)"; fails=$((fails + 1)); return 1; }
}
sec() {   # sec <log> <step>: the lines of one step
  awk -v s="$2" '/harness: [0-9.]+ s: step /{cur=$NF} cur==s{print}' "$1"
}

run dialogs-menu tests/native/dialogs_menu.txt
L=build/logs/dialogs-menu.log
check "$L" "dialogs: open menu" 3 "the Menu list and the exit confirmation open natively"
check "$L" "dialogs: native action 1 arg 7" 1 "a click on Exit the Game reaches the original"
check "$L" "dialogs: native action 1 arg 0" 1 "a click on the first choice of the exit confirmation reaches the original"
check "$L" "dialogs: closed with" 3 "every dialog closed (Esc, the choices)"
sec "$L" menu_esc | grep -q "dialogs: closed with -1" && echo "ok   Esc closes the Menu list (-1)" || { echo "FAIL Esc closes the Menu list"; fails=$((fails + 1)); }

run dialogs-entry tests/native/dialogs_entry.txt
L=build/logs/dialogs-entry.log
check "$L" "dialogs: open entry" 3 "text entry strips open natively (rename, rename, save name)"
sec "$L" entry_ok | grep -q "dialogs: native action 2" && echo "ok   OK on the rename strip reaches the original" || { echo "FAIL OK on the rename strip"; fails=$((fails + 1)); }
sec "$L" entry_cancel | grep -q "dialogs: native action 3" && echo "ok   Cancel reaches the original" || { echo "FAIL Cancel on the rename strip"; fails=$((fails + 1)); }
check "$L" "dialogs: closed with" 5 "every entry strip and menu closed"

DISP="display=windowed;window=1920x1080;render=3840x2160" run dialogs-menu-4k tests/native/dialogs_menu.txt
L=build/logs/dialogs-menu-4k.log
check "$L" "dialogs: open menu" 3 "4K render: menus open natively"
sec "$L" menu_esc | grep -q "dialogs: closed with -1" && echo "ok   4K render: Esc closes the Menu list" || { echo "FAIL 4K render: Esc closes the Menu list"; fails=$((fails + 1)); }

run dialogs-hire tests/native/dialogs_hire.txt
L=build/logs/dialogs-hire.log
check "$L" "dialogs: open menu" 2 "the hire panel opens natively"
sec "$L" hire_esc | grep -q "dialogs: closed with -1" && echo "ok   Esc closes the hire panel" || { echo "FAIL Esc closes the hire panel"; fails=$((fails + 1)); }
sec "$L" hire_job | grep -q "dialogs: closed with 7" && echo "ok   a click on Groundskeeper reaches the original (choice 7)" || { echo "FAIL a click on Groundskeeper"; fails=$((fails + 1)); }

run dialogs-hint tests/native/dialogs_hint.txt
L=build/logs/dialogs-hint.log
check "$L" "dialogs: open hint" 2 "message panels with a speaker open natively (the undo hint twice)"
sec "$L" hint_ok | grep -q "dialogs: native action 2" && echo "ok   OK on a hint reaches the original" || { echo "FAIL OK on a hint"; fails=$((fails + 1)); }
check "$L" "dialogs: closed with" 2 "both hints closed (OK click, any key)"

run dialogs-native tests/native/dialogs_native.txt SIMGOLF_FRONTEND=frosted_mint SIMGOLF_FRONTEND_LOG=1
L=build/logs/dialogs-native.log
sec "$L" title_delete | grep -q "dialogs: open menu" && echo "ok   Delete a save asks natively, over the native list" || { echo "FAIL Delete confirmation"; fails=$((fails + 1)); }
sec "$L" title_delete_esc | grep -q "dialogs: closed with -1" && echo "ok   Esc closes the delete confirmation" || { echo "FAIL Esc on the delete confirmation"; fails=$((fails + 1)); }
sec "$L" game_load | grep -Eq "frontend: state list championship 0 rows [1-9][0-9]*" && echo "ok   in game, Load a Previous Game is the native list" || { echo "FAIL in-game native load list"; fails=$((fails + 1)); }
sec "$L" game_map | grep -q "frontend: screen 3" && echo "ok   in game, the world map is the native screen" || { echo "FAIL in-game native world map"; fails=$((fails + 1)); }
sec "$L" game_map_esc | grep -q "frontend: click at the original's 768,557" && echo "ok   Esc closes the in-game world map" || { echo "FAIL Esc on the in-game world map"; fails=$((fails + 1)); }
sec "$L" game_load_game | grep -q "frontend: click at the original's 336" && echo "ok   in game, a save picked in the native list loads" || { echo "FAIL in-game load of a save"; fails=$((fails + 1)); }

run dialogs-original tests/native/dialogs_menu.txt SIMGOLF_DIALOGS=original
L=build/logs/dialogs-original.log
absent "$L" "dialogs: open|dialogs: native action" "SIMGOLF_DIALOGS=original: no native dialog"

if [ "$evidence" = "--evidence" ]; then
  mkdir -p evidence/task-27
  for d in dialogs-menu dialogs-menu-4k dialogs-entry dialogs-hire dialogs-hint dialogs-native; do
    for f in build/shots/$d/*.png; do [ -f "$f" ] && cp "$f" "evidence/task-27/$(basename "$f")"; done
  done
fi
[ $fails = 0 ] && echo "dialogs test: all checks passed" || echo "dialogs test: FAILED ($fails)"
[ $fails = 0 ]
