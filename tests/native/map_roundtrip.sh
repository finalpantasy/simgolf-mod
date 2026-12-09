#!/usr/bin/env bash
# tests/native/map_roundtrip.sh: map size in saves (task-8), on the hidden
# desktop (tools/ghost_run.ps1, always muted):
#   1. a new game at map_scale 4 (100 x 100) saves with the size tag;
#   2. that save loads from a map_scale 1 start, opens at 100 x 100 and saves
#      again (same size, tag kept);
#   3. a new game at map_scale 1 saves in the original format (no tag);
#   4. that save loads from a map_scale 4 start at 50 x 50 and saves again
#      byte-size identical, still without a tag.
# Each pair runs in its own game folder with an empty "Saved Games" (the load
# list opens the first save). Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -d game ] || { echo "map roundtrip: game/ missing"; exit 3; }
PY=${PYTHON:-python}
mkdir -p build/logs
fails=0

folder() {   # fresh mirror of game/ without saves
  local dir=build/native_rt/$1
  powershell -NoProfile -Command "robocopy game '$dir' /MIR /XD Docs 'Saved Games' /XF *.exe /NFL /NDL /NJH /NJS /NP | Out-Null; if (\$LASTEXITCODE -ge 8) { exit 1 } else { exit 0 }" || return 1
  rm -rf "$dir/Saved Games"; mkdir -p "$dir/Saved Games"
}

run() {   # run <scale> <script> <folder> <label>
  SIMGOLF_MUTE=1 SIMGOLF_MAP_SCALE=$1 powershell -NoProfile -File tools/ghost_run.ps1 -Script "$2" \
    -Game "build/native_rt/$3" -Shots "build/shots/map-rt-$4" -TimeoutSec 150 -Log "build/logs/map-rt-$4.log"
}

check() {   # check <file> <expect: tag WxH or "none">  -> prints bytes
  "$PY" - "$1" "$2" <<'EOF'
import glob, struct, sys
pattern, want = sys.argv[1:3]
found = sorted(glob.glob(pattern))
if not found:
    print("FAIL missing %s" % pattern); sys.exit(1)
path = found[0]
data = open(path, "rb").read()
i = data.find(b"SGMP")
got = "none" if i < 0 else "%dx%d" % struct.unpack_from("<ii", data, i + 8)
ok = got == want
print("%s %s: %d bytes, tag %s (want %s)" % ("ok  " if ok else "FAIL", path.split("/")[-1], len(data), got, want))
sys.exit(0 if ok else 1)
EOF
}

# a key can drop while typing the name on a loaded machine ("Natve Roundtrip"):
# files are found by the end of their name
size() { local f IFS=; for f in $1; do stat -c %s "$f" 2>/dev/null && return; done; echo 0; }

# 1-2: big save, opened from an original-size start
folder big || { echo "map roundtrip: cannot mirror game/"; exit 3; }
node tests/native/map_load_resave.mjs 4 big big-save || { echo "FAIL new game save at 100x100"; fails=1; }
check "build/native_rt/big/Saved Games/*Roundtrip.sve" 100x100 || fails=1
node tests/native/map_load_resave.mjs 1 big big-load || { echo "FAIL load 100x100 at map_scale 1 and save again"; fails=1; }
check "build/native_rt/big/Saved Games/*Reload.sve" 100x100 || fails=1
grep -q "map: file is 100 x 100, map was 50 x 50: resizing" build/logs/map-rt-big-load.log \
  && echo "ok   load resized the map to 100 x 100" || { echo "FAIL no resize line in build/logs/map-rt-big-load.log"; fails=1; }
a=$(size "build/native_rt/big/Saved Games/*Roundtrip.sve"); b=$(size "build/native_rt/big/Saved Games/*Reload.sve")
[ "$a" = "$b" ] && echo "ok   100x100 re-save is the same size ($b bytes)" || { echo "FAIL 100x100 sizes differ: $a vs $b"; fails=1; }

# 3-4: original-size save, opened from a big-map start
folder orig || { echo "map roundtrip: cannot mirror game/"; exit 3; }
node tests/native/map_load_resave.mjs 1 orig orig-save || { echo "FAIL new game save at 50x50"; fails=1; }
check "build/native_rt/orig/Saved Games/*Roundtrip.sve" none || fails=1
node tests/native/map_load_resave.mjs 4 orig orig-load || { echo "FAIL load 50x50 at map_scale 4 and save again"; fails=1; }
check "build/native_rt/orig/Saved Games/*Reload.sve" none || fails=1
a=$(size "build/native_rt/orig/Saved Games/*Roundtrip.sve"); b=$(size "build/native_rt/orig/Saved Games/*Reload.sve")
[ "$a" = "$b" ] && echo "ok   50x50 re-save is the same size ($b bytes)" || { echo "FAIL 50x50 sizes differ: $a vs $b"; fails=1; }

[ $fails -eq 0 ] && echo "map roundtrip: PASS" || echo "map roundtrip: FAIL"
exit $fails
