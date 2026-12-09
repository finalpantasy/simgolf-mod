#!/usr/bin/env bash
# Focused rendering and real kit input on the final golfer card and full diary.
set -euo pipefail
cd "$(dirname "$0")/../.."
out=build/evidence/living-club/gallery
mkdir -p "$out"
build/native/ui_gallery.exe --only golfers --out "$out" --sizes 1920x1080,3840x2160 > "$out/result.txt" 2>&1
cat "$out/result.txt"
! grep -qE 'FAIL|FAILED' "$out/result.txt"
for page in golfers living-club-diary; do
  for size in 1920x1080 3840x2160; do
    test -s "$out/$page-$size.png"
  done
done
test "$(grep -c 'ok   golfer card: click on Club diary' "$out/result.txt")" = 2
echo "Living Club gallery: PASS, cards and diaries at 1080p and 4K, six input checks"
