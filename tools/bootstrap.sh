#!/usr/bin/env bash
# tools/bootstrap.sh: the inputs a fresh `git clone` does not contain, and a check that
# the native build can start. Steps (docs/BUILDING.md):
#   tools/bootstrap.sh check                 what is missing, with the fix for each (default)
#   tools/bootstrap.sh gen <zip|dir>         import the translated C (build/gen) from an archive or folder
#   tools/bootstrap.sh pack-gen <out.zip>    make that archive from an existing build/gen
#   tools/bootstrap.sh art [release.zip]     bundled UI art (art_local/release-*) from a release zip
#                                            (default: the newest GitHub release, via gh)
# build/gen is the translator's output for the game's own code (plus image/golf.bin and
# jgld.bin), so it is never committed or published: keep the archive private.
set -euo pipefail
cd "$(dirname "$0")/.."
. tools/env.sh
cmd=${1:-check}
TAR=/c/Windows/System32/tar.exe
[ -x "$TAR" ] || TAR=tar

check() {
  local bad=0
  [ -x "$SIMGOLF_LLVM/bin/clang-cl.exe" ] || { echo "MISSING LLVM at $SIMGOLF_LLVM: set SIMGOLF_LLVM or TOOLS_EXT, or run tools/install_native_tools.sh"; bad=1; }
  [ -f "$SIMGOLF_SDL2/include/SDL.h" ] || { echo "MISSING SDL2 at $SIMGOLF_SDL2: set SIMGOLF_SDL2 or TOOLS_EXT, or run tools/install_native_tools.sh"; bad=1; }
  [ -f build/gen/golf/golf_protos.h ] && [ -f build/gen/images/golf.bin ] || { echo "MISSING build/gen: run tools/bootstrap.sh gen <archive>"; bad=1; }
  local f
  for f in release-portraits release-characters; do
    [ -d "art_local/$f" ] || { echo "MISSING art_local/$f (release packaging only): run tools/bootstrap.sh art"; bad=1; }
  done
  [ -f art_local/path-styles/pack/index.tsv ] || { echo "MISSING art_local/path-styles/pack (the release would lack path styles): run tools/bootstrap.sh art"; bad=1; }
  if [ -f data/approved-clubhouse.json ] && [ ! -f art_local/release-clubhouse/index.tsv ]; then
    echo "MISSING art_local/release-clubhouse (release packaging only): run tools/bootstrap.sh art"; bad=1
  fi
  command -v cmake >/dev/null && command -v ninja >/dev/null || { echo "MISSING cmake or ninja on PATH (tools/env.sh looks in the Visual Studio 2022 Build Tools copy and \$TOOLS_EXT/ninja)"; bad=1; }
  command -v cargo >/dev/null || { echo "MISSING cargo (Rust): needed by tools/gen_patches.sh"; bad=1; }
  [ $bad = 0 ] && echo "bootstrap check: ok (TOOLS_EXT=$TOOLS_EXT)"
  return $bad
}

case "$cmd" in
  check) check ;;
  gen)
    src=${2:?usage: tools/bootstrap.sh gen <zip|dir>}
    mkdir -p build
    if [ -d "$src" ]; then
      [ -f "$src/golf/golf_protos.h" ] || { echo "$src is not a gen folder (golf/golf_protos.h missing)"; exit 2; }
      rm -rf build/gen && cp -r "$src" build/gen
    else
      [ -f "$src" ] || { echo "$src not found"; exit 2; }
      [ ! -f "$src.sha256" ] || (cd "$(dirname "$src")" && sha256sum -c "$(basename "$src").sha256")
      rm -rf build/gen && mkdir -p build/gen && "$TAR" -xf "$src" -C build/gen
    fi
    [ -f build/gen/golf/golf_protos.h ] && [ -f build/gen/images/golf.bin ] || { echo "import failed: build/gen incomplete"; exit 2; }
    echo "build/gen ready ($(ls build/gen/golf/*.c | wc -l) golf C files)" ;;
  pack-gen)
    out=${2:?usage: tools/bootstrap.sh pack-gen <out.zip>}
    [ -f build/gen/golf/golf_protos.h ] || { echo "build/gen missing"; exit 2; }
    rm -f "$out"; "$TAR" -a -cf "$out" -C build/gen .
    (cd "$(dirname "$out")" && sha256sum "$(basename "$out")" > "$(basename "$out").sha256")
    ls -la "$out" ;;
  art)
    zip=${2:-}
    if [ -z "$zip" ]; then
      d=$(mktemp -d); command -v gh >/dev/null || { echo "gh not found: pass a release zip path"; exit 2; }
      gh release download -R finalpantasy/simgolf-mod -p 'SimGolf-Remastered-v*-windows.zip' -D "$d"
      zip=$(ls "$d"/*.zip | head -1)
    fi
    t=$(mktemp -d)
    "$TAR" -xf "$zip" -C "$t" '*/app/ui/portraits/*' '*/app/ui/characters/*' '*/app/ui/clubhouse/*' '*/app/ui/path-styles/*'
    r=$(ls -d "$t"/*/app/ui | head -1)
    mkdir -p art_local
    for f in portraits characters clubhouse; do
      [ -d "$r/$f" ] || { echo "release zip has no app/ui/$f"; exit 2; }
      rm -rf "art_local/release-$f" && cp -r "$r/$f" "art_local/release-$f"
    done
    [ -f "$r/path-styles/index.tsv" ] || { echo "release zip has no app/ui/path-styles"; exit 2; }
    mkdir -p art_local/path-styles && rm -rf art_local/path-styles/pack && cp -r "$r/path-styles" art_local/path-styles/pack
    rm -rf "$t"; echo "art_local/release-{portraits,characters,clubhouse} and art_local/path-styles/pack ready" ;;
  *) sed -n 2,11p "$0"; exit 2 ;;
esac
