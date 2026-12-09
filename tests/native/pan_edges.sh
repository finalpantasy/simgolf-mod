#!/usr/bin/env bash
# tests/native/pan_edges.sh (task-68): no scenery pops in or out at the screen
# edges while the view pans, and the pan's frame pacing. Hidden, muted 4K runs
# of tests/native/pan_edges.mjs on the showcase save (W/A/S/D holds and a
# middle drag, the presenter dumping the course part of every presented
# frame), checked by tests/native/pan_edges.py (edge strips against the middle
# of the picture) and tests/native/pan_smooth.py (frame-step log).
#   check:       one run with the art pack on and the defaults (edge_fix=1,
#                overscan=2): the edge bands change no more than the middle
#                (x1.5 + 0.0005) and the edge pops total under 10000 px
#   --evidence:  before (edge_fix=0, overscan=0) and after, art pack on and
#                off, dumped; then before and after without the dump for the
#                pacing; then the game state A/B (tests/native/pan_ab.mjs).
#                Results to evidence/task-68/.
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
PY=${PYTHON:-python}
ART=${SIMGOLF_ART_DIR:-F:/dev/simgolf/art_local/upscaled}
SAVE=${PAN_SAVE:-F:/dev/simgolf/game/Saved Games/Showcase Resort.sve}
[ -f "$SAVE" ] || { echo "pan edges: no save $SAVE"; exit 3; }
[ -f "$ART/index.tsv" ] || { echo "pan edges: no art pack at $ART"; exit 3; }
$PY -c "import numpy, scipy" 2>/dev/null || { echo "pan edges: python with numpy and scipy missing"; exit 3; }
export SIMGOLF_MUTE=1
D="render=3840x2160;ui_scale=auto;vsync=0;fps=60;smooth=1"
ARTON="art_dir=$ART;art=upscaled"
ARTOFF="art_pack=0"
BEFORE="edge_fix=0;overscan=0"
out=build/pan
mkdir -p "$out"

pan() {   # pan <label> <display> <dump 0|1>
  node tests/native/pan_edges.mjs --out "$out/$1" --save "$SAVE" --dump "$3" --display "$2" > "$out/$1.txt" 2>&1 \
    || { echo "FAIL $1: run (see $out/$1.txt)"; return 1; }
}
edges() { $PY tests/native/pan_edges.py "$out/$1/dump.raw" --png "$out/$1" --json "$out/$1/edges.json"; }
smooth() { $PY tests/native/pan_smooth.py "$out/$1/fps.csv" --json "$out/$1/smooth.json"; }

if [ "${1:-}" != --evidence ]; then
  pan check "$D;$ARTON" 1 || exit 1
  r=$(edges check | head -1)
  [ -n "$r" ] || { echo "FAIL edge analysis"; exit 1; }
  echo "after, art pack on: $r"
  rm -f "$out/check/dump.raw"
  $PY - "$r" <<'EOF'
import json, sys
r = json.loads(sys.argv[1])
ok = r["moving_pairs"] >= 200 and r["edge_changed_per_px"] <= 1.5 * r["mid_changed_per_px"] + 0.0005 and r["pop_px"] < 10000
print(("ok   " if ok else "FAIL ") + f"{r['moving_pairs']} moving frame pairs; edge bands {r['edge_changed_per_px']} changed per px vs middle {r['mid_changed_per_px']}; edge pops {r['pop_px']} px in {r['popping_pairs']} pairs")
sys.exit(0 if ok else 1)
EOF
  exit $?
fi

rev=$(git rev-parse --short HEAD)
ev=evidence/task-68
mkdir -p "$ev"
sum="$ev/pan-edges-$rev.txt"
{ echo "task-68 pan edges and pacing, git $rev, $(date -u +%FT%TZ)"
  echo "save $(basename "$SAVE"); 4K render (3840x2160, ui_scale auto: 1280x720 canvas), fps cap 60, vsync off, smooth=1"
  echo "pan: hold d 2.5 s, w 1.5 s, a 2.5 s, s 1.5 s, then a middle drag; before = edge_fix=0;overscan=0, after = the defaults"
  echo "machine load at start: $(powershell -NoProfile -Command "(Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average") percent CPU"
} > "$sum"
rc=0
for run in "before_art:$D;$ARTON;$BEFORE" "after_art:$D;$ARTON" "before_noart:$D;$ARTOFF;$BEFORE" "after_noart:$D;$ARTOFF"; do
  label=${run%%:*}; disp=${run#*:}
  pan "$label" "$disp" 1 || { rc=1; continue; }
  echo "edges $label: $(edges "$label" | head -1)" >> "$sum"
  echo "pacing (dump run) $label: $(smooth "$label")" >> "$sum"
  [ -f "$out/$label/worst_pair.png" ] && cp "$out/$label/worst_pair.png" "$ev/$label-worst_pair-$rev.png"
  cp "$out/$label/edges.json" "$ev/$label-edges-$rev.json"
  rm -f "$out/$label/dump.raw"
done
for run in "pace_before:$D;$ARTON;$BEFORE" "pace_after:$D;$ARTON" "pace_before2:$D;$ARTON;$BEFORE" "pace_after2:$D;$ARTON"; do
  label=${run%%:*}; disp=${run#*:}
  pan "$label" "$disp" 0 || { rc=1; continue; }
  echo "pacing $label: $(smooth "$label"), game $(grep -o '"fps": [0-9.]*' "$out/$label/result.json") frames/s" >> "$sum"
  cp "$out/$label/fps.csv" "$ev/$label-framestep-$rev.csv"
done
node tests/native/pan_ab.mjs "$SAVE" 1200 "$ev/pan-ab-$rev.txt" > "$out/ab_run.log" 2>&1 || rc=1
cat "$ev/pan-ab-$rev.txt" >> "$sum" 2>/dev/null
cat "$sum"
exit $rc
