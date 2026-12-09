#!/usr/bin/env bash
# Live check of course sharing (hidden sgctl games): export a course, import it in a fresh instance, open it, compare, play a month.
#   port/tests/course_share_live.sh <golf.exe> <game folder> <course.sve> <sgctl.exe> [picture dir]
# Needs jq. Every game runs on sgctl's hidden desktop, muted, below normal priority, and is stopped at the end.
set -u
EXE=$1 GAME=$2 SAVE=$3 SG=$4 PICS=${5:-}
export SGCTL_HOME=${SGCTL_HOME:-$(pwd)/build/sgctl}
FAIL=0
ok() { echo "PASS $1"; }
bad() { echo "FAIL $1"; FAIL=1; }
chk() { if [ "$2" = "$3" ]; then ok "$1 ($2)"; else bad "$1 (got $2, want $3)"; fi; }
shot() { [ -n "$PICS" ] && { "$SG" -i "$1" bridge hdshot path="$PICS/$2.bmp" >/dev/null 2>&1; }; }
launch() {
  local id n
  for n in 1 2 3; do
    id=$("$SG" launch exe="$EXE" game="$GAME" "$@" minutes=9 "env=SIMGOLF_FRONTEND_LOG=1;SIMGOLF_SHARE_DESIGNER=Showcase" 2>/dev/null | jq -r '.id // empty' 2>/dev/null | head -1)
    [ -n "$id" ] && break
    sleep 3
  done
  echo "$id"
}
user() { cygpath -u "$(jq -r '.dir' "$SGCTL_HOME/$1/info.json")/user"; }
pos() { "$SG" -i "$1" log n=60 grep=shareui | grep -o "$2 [0-9]*,[0-9]*" | tail -1 | sed "s/$2 //; s/,/ /"; }

A=$(launch "save=$SAVE"); [ -n "$A" ] || { echo "no instance A"; exit 1; }
"$SG" -i $A call share_open_export >/dev/null; "$SG" -i $A sleep 2000
holes_a=$("$SG" -i $A holes | tail -n +3 | awk '{n++; p+=$2} END {print n" "p}')
read -r x y <<<"$(pos $A export)"
"$SG" -i $A key Tab >/dev/null; for k in s h o w c a s e; do "$SG" -i $A key $k >/dev/null; done
shot $A 01-export-dialog-typed
"$SG" -i $A bridge wclick x=$x y=$y >/dev/null; "$SG" -i $A sleep 3000
shot $A 01-export-dialog
OUT=$(ls "$(user $A)/Shared Courses/"*.sgcourse 2>/dev/null | head -1)
[ -f "$OUT" ] && ok "exported $(basename "$OUT") ($(stat -c %s "$OUT") bytes)" || bad "no .sgcourse written"
"$SG" -i $A stop >/dev/null 2>&1

B=$(launch newgame=sandbox)
mkdir -p "$(user $B)/Shared Courses"; cp "$OUT" "$(user $B)/Shared Courses/"
cp "$OUT" "$(user $B)/Shared Courses/Broken.sgcourse"; printf 'x' >> "$(user $B)/Shared Courses/Broken.sgcourse"   # a damaged copy must be refused
"$SG" -i $B call share_open_import >/dev/null; "$SG" -i $B sleep 2000
chk "list shows both files" "$("$SG" -i $B log n=60 grep=shareui | grep -o 'items [0-9]*' | tail -1)" "items 2"
shot $B 03-import-page
read -r x y <<<"$(pos $B import)"
"$SG" -i $B bridge wclick x=$x y=$y >/dev/null; "$SG" -i $B sleep 1500
shot $B 03b-import-done
SAVES="$(user $B)/Saved Games"
NAME=$(ls "$SAVES" | grep '\.sve$' | grep -v '^&' | head -1)
[ -n "$NAME" ] && ok "imported save $NAME" || bad "no imported save"
want=$(jq -r '.files[] | select(.path=="course/course.sve") | .sha256' "$SAVES/$NAME.shared.json")
chk "imported save sha256 matches the manifest" "$(sha256sum "$SAVES/$NAME" | cut -d' ' -f1)" "$want"
# a second import must not replace the first
"$SG" -i $B bridge wclick x=$x y=$y >/dev/null; "$SG" -i $B sleep 1500
chk "second import makes a copy, the first is untouched" "$(sha256sum "$SAVES/$NAME" | cut -d' ' -f1) $(ls "$SAVES" | grep -c "^${NAME%.sve} (2)\.sve$")" "$want 1"
"$SG" -i $B stop >/dev/null 2>&1

C=$(launch "save=$SAVES/$NAME")
read -r n p <<<"$holes_a"
read -r nc pc <<<"$("$SG" -i $C holes | tail -n +3 | awk '{n++; p+=$2} END {print n" "p}')"
chk "holes and par" "$nc $pc" "$n $p"
"$SG" -i $C pause >/dev/null
flags=$("$SG" -i $C state game_flags | jq -r .game_flags)
chk "sandbox flag set" "$(( (flags >> 24) & 1 ))" "1"
chk "cash is the sandbox grant" "$("$SG" -i $C state money | jq -r .money)" "1000000"
"$SG" -i $C resume >/dev/null; "$SG" -i $C bridge wmove x=400 y=20 >/dev/null; "$SG" -i $C sleep 1500
shot $C 04-imported-course-in-game
d0=$("$SG" -i $C state date | jq -r .date)
"$SG" -i $C advance months=1 >/dev/null 2>&1
d1=$("$SG" -i $C state date | jq -r .date)
[ "$d0" != "$d1" ] && ok "played a month: $d0 -> $d1" || bad "the month did not advance ($d0)"
errs=$("$SG" -i $C log n=2000 2>/dev/null | jq -r '.lines[]' | grep -i -E "crash|exception|assert|fatal" | head -3)
[ -z "$errs" ] && ok "no errors in the log" || bad "log: $errs"
"$SG" -i $C stop >/dev/null 2>&1
exit $FAIL
