#!/usr/bin/env bash
# SimGolf Remastered setup for Linux and Steam Deck (desktop mode). The Windows
# route is Setup.cmd + setup.ps1; those need PowerShell, tar.exe and curl.exe,
# which Wine and Proton do not have. This does the same job with Linux tools and
# runs only the bundled sgsetup.exe (which works under Wine) for the game data.
#
#   bash setup.sh --game-dir ~/SimGolf --nocd ~/Downloads/golf.exe
#   bash setup.sh --disc ~/Downloads/SimGolf.iso --nocd ~/Downloads/nocd.zip --hd yes
#
# Options: --dir <install folder>   (default ~/Games/SimGolf-Remastered)
#          --game-dir <folder> | --disc <.iso/.bin/.img/.mdf or .7z/.zip>
#          --nocd <v1.02 no-CD golf.exe or its .zip>
#          --hd yes|no|<folder with parts.json and the part zips>   (default: ask)
#          --yes   no questions (needs the options above)
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP="$HERE/app"
NOCD_SHA1=6f05a3ae3b5050ed82dc0010c03842a2e0ab166b
HD_URL=${HD_URL:-https://github.com/finalpantasy/simgolf-hd-art/releases/latest/download}
DIR="$HOME/Games/SimGolf-Remastered"; DISC=""; GAMEDIR=""; NOCD=""; HD=""; YES=0

die() { printf '\nProblem: %s\n' "$*" >&2; exit 1; }
say() { printf '%s\n' "$*"; }
ask() { [ "$YES" = 1 ] && return 0; local a; read -r -p "$1 [y/N] " a || true; [[ "$a" =~ ^[Yy] ]]; }
need() { command -v "$1" >/dev/null 2>&1 || die "'$1' is not installed. $2"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --dir) DIR="$2"; shift 2;;
    --disc) DISC="$2"; shift 2;;
    --game-dir) GAMEDIR="$2"; shift 2;;
    --nocd) NOCD="$2"; shift 2;;
    --hd) HD="$2"; shift 2;;
    --yes|-y) YES=1; shift;;
    -h|--help) sed -n 2,16p "$0"; exit 0;;
    *) die "Unknown option $1 (see --help).";;
  esac
done

[ -f "$APP/golf.exe" ] || die "The 'app' folder is missing next to setup.sh. Unzip the whole download first."
[ -n "$DISC" ] && [ -n "$GAMEDIR" ] && die "Use either --disc or --game-dir, not both."
if [ -z "$DISC$GAMEDIR" ]; then
  [ "$YES" = 1 ] && die "With --yes, give --disc or --game-dir."
  read -r -p "Path to your SimGolf disc image, or to an installed SimGolf folder: " p
  p="${p/#\~/$HOME}"; if [ -d "$p" ]; then GAMEDIR="$p"; else DISC="$p"; fi
fi
if [ -z "$NOCD" ]; then
  [ "$YES" = 1 ] && die "With --yes, give --nocd."
  read -r -p "Path to the version 1.02 no-CD golf.exe (or its .zip): " NOCD; NOCD="${NOCD/#\~/$HOME}"
fi
[ -e "$NOCD" ] || die "Cannot find $NOCD"
[ -z "$DISC" ] || [ -e "$DISC" ] || die "Cannot find $DISC"
[ -z "$GAMEDIR" ] || [ -d "$GAMEDIR" ] || die "Cannot find the folder $GAMEDIR"

# ---- Wine: system wine, else the newest Proton's wine from Steam.
WINE="${WINE:-}"
if [ -z "$WINE" ]; then
  if command -v wine >/dev/null 2>&1; then WINE=wine
  else
    for r in "$HOME/.steam/steam" "$HOME/.local/share/Steam" "$HOME/.var/app/com.valvesoftware.Steam/.local/share/Steam"; do
      c=$(ls -d "$r"/steamapps/common/Proton*/files/bin/wine 2>/dev/null | sort -V | tail -n 1 || true)
      [ -n "$c" ] && { WINE="$c"; break; }
    done
  fi
fi
[ -n "$WINE" ] || die "No Wine or Proton found. Install Proton from Steam (Library > Tools > Proton Experimental) or install wine, or set WINE=/path/to/wine."
export WINEPREFIX="${WINEPREFIX:-$HOME/.local/share/simgolf-wine}"
export WINEDEBUG="${WINEDEBUG:--all}"
WINESERVER="$(dirname "$(command -v "$WINE" 2>/dev/null || echo "$WINE")")/wineserver"
say "Using $WINE (prefix $WINEPREFIX)"
winpath() { "$WINE" winepath -w "$1" 2>/dev/null | tr -d '\r'; }

DIR="$(mkdir -p "$DIR" && cd "$DIR" && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/simgolf-setup.XXXXXX")"
trap 'rm -rf "$TMP"; "$WINESERVER" -k >/dev/null 2>&1 || true' EXIT

# ---- the no-CD golf.exe (bare, or inside a zip)
EXE="$TMP/golf.exe"
case "${NOCD,,}" in
  *.zip)
    need unzip "Install it (sudo pacman -S unzip on SteamOS) or extract golf.exe yourself and pass it."
    ent=$(unzip -Z1 "$NOCD" | grep -i '\(^\|/\)golf\.exe$' | head -n 1 || true)
    [ -n "$ent" ] || die "There is no golf.exe inside $NOCD. Is it the right zip?"
    unzip -p "$NOCD" "$ent" > "$EXE";;
  *) cp "$NOCD" "$EXE";;
esac
sha=$(sha1sum "$EXE" | cut -d' ' -f1)
[ "$sha" = "$NOCD_SHA1" ] || die "That golf.exe is not the version 1.02 no-CD file this needs (fingerprint $sha, expected $NOCD_SHA1). A 1.03 golf.exe cannot replace it. See INSTALL.txt."
say "golf.exe checked: version 1.02 no-CD."

# ---- disc archive -> image
if [ -n "$DISC" ]; then
  case "${DISC,,}" in
    *.7z|*.zip|*.rar)
      say "Opening the archive (this can take a minute)..."
      mkdir "$TMP/disc"
      if command -v 7zz >/dev/null; then 7zz x -y -o"$TMP/disc" "$DISC" >/dev/null
      elif command -v 7z >/dev/null; then 7z x -y -o"$TMP/disc" "$DISC" >/dev/null
      elif command -v bsdtar >/dev/null; then bsdtar -xf "$DISC" -C "$TMP/disc"
      elif [[ "${DISC,,}" == *.zip ]] && command -v unzip >/dev/null; then unzip -q "$DISC" -d "$TMP/disc"
      else die "Cannot open $DISC. Install 7zip, or extract it yourself and pass the .iso/.bin inside."; fi
      img=$(find "$TMP/disc" -type f \( -iname '*.iso' -o -iname '*.bin' -o -iname '*.img' -o -iname '*.mdf' \) -printf '%s %p\n' | sort -rn | head -n 1 | cut -d' ' -f2-)
      [ -n "$img" ] || die "There is no disc image (.iso or .bin) inside $DISC."
      DISC="$img";;
  esac
fi

# ---- our program files (keeps the player's mods.ini and mods; adds missing defaults only)
say "Copying the game program to $DIR ..."
if [ -e "$DIR/mods.ini" ]; then had=1; else had=0; fi
for f in "$APP"/* "$APP"/.[!.]*; do
  [ -e "$f" ] || continue
  b=$(basename "$f")
  if [ "$b" = mods.ini ] && [ "$had" = 1 ]; then continue; fi
  if [ "$b" = mods ] && [ -d "$f" ]; then mkdir -p "$DIR/mods"; cp -rn "$f"/. "$DIR/mods/" 2>/dev/null || true; continue; fi
  cp -rf "$f" "$DIR/"
done
[ -e "$DIR/mods.ini" ] || { [ -e "$DIR/mods.ini.default" ] && cp "$DIR/mods.ini.default" "$DIR/mods.ini"; }
[ -f "$DIR/golf.exe" ] && cp -f "$DIR/golf.exe" "$DIR/Sim Golf Remastered.exe"

# ---- unpack the player's own game (sgsetup.exe runs under Wine)
say "${GAMEDIR:+Checking and copying}${GAMEDIR:-Unpacking} your SimGolf files (about a minute)..."
W_DIR=$(winpath "$DIR"); W_EXE=$(winpath "$EXE")
if [ -n "$GAMEDIR" ]; then
  case "$(realpath "$GAMEDIR")/" in "$DIR"/*) die "Choose an install folder outside the existing SimGolf folder.";; esac
  case "$DIR/" in "$(realpath "$GAMEDIR")"/*) die "Choose an install folder outside the existing SimGolf folder.";; esac
  ARGS=(install --game-dir "$(winpath "$GAMEDIR")" "$W_EXE" "$W_DIR")
else
  ARGS=(install "$(winpath "$DISC")" "$W_EXE" "$W_DIR")
fi
if ! "$WINE" "$DIR/sgsetup.exe" "${ARGS[@]}" >"$TMP/sg.log" 2>"$TMP/sg.err"; then
  grep -E '^error:' "$TMP/sg.err" || tail -n 5 "$TMP/sg.err"
  die "Installing the game data failed. See INSTALL.txt, 'If something goes wrong'."
fi
tail -n 1 "$TMP/sg.log"
rm -f "$DIR/sgsetup.exe" "$DIR/jgld-nops.json"

# ---- settings
[ -f "$DIR/golf.ini" ] || cp "$DIR/golf.ini.template" "$DIR/golf.ini"
rm -f "$DIR/golf.ini.template"

# ---- HD art pack (optional, separate download; Linux has curl and unzip)
if [ -z "$HD" ]; then ask "Download the HD art pack now (about 2.6 GB, needs 6 GB free)?" && HD=yes || HD=no; fi
if [ "$HD" != no ]; then
  need curl "Install it, or download the HD parts yourself and use --hd <folder>."; need unzip "Install unzip."
  PARTS="$TMP/hd"; mkdir -p "$PARTS"
  if [ "$HD" = yes ]; then SRC=""; curl -L --fail --retry 5 -o "$PARTS/parts.json" "$HD_URL/parts.json" || die "Could not download the HD art list."
  else SRC="$HD"; [ -f "$SRC/parts.json" ] || die "There is no parts.json in $SRC."; cp "$SRC/parts.json" "$PARTS/"; fi
  if command -v jq >/dev/null; then
    mapfile -t LIST < <(jq -r '.parts[] | "\(.file) \(.sha256)"' "$PARTS/parts.json")
  else
    need python3 "Install jq or python3 to read parts.json."
    mapfile -t LIST < <(python3 -I -c 'import json,sys;[print(p["file"],p["sha256"]) for p in json.load(open(sys.argv[1]))["parts"]]' "$PARTS/parts.json")
  fi
  ART="$DIR/art/upscaled"; mkdir -p "$ART"; n=0
  for line in "${LIST[@]}"; do
    n=$((n+1)); file=${line% *}; want=${line#* }
    if [ -n "$SRC" ]; then f="$SRC/$file"; [ -f "$f" ] || die "Missing $file in $SRC."
    else f="$PARTS/$file"; say "Downloading HD art part $n of ${#LIST[@]} ..."; curl -L --fail --retry 5 -C - -o "$f" "$HD_URL/$file" || die "Downloading $file failed. Run setup again to resume."; fi
    [ "$(sha256sum "$f" | cut -d' ' -f1)" = "$want" ] || die "$file is damaged (checksum mismatch). Delete it and run setup again."
    say "Unpacking HD art part $n of ${#LIST[@]} ..."
    unzip -q -o "$f" -d "$ART" || die "Unpacking $file failed."
    [ -z "$SRC" ] && rm -f "$f"
  done
  [ -f "$ART/index.tsv" ] || die "The HD art pack unpacked without an index.tsv; it may be the wrong pack."
  say "HD art installed."
fi

cat <<EOM

Done. Installed to: $DIR
To play on Steam Deck: Steam > Add a Game > Add a Non-Steam Game > Browse, pick
  $DIR/Sim Golf Remastered.exe
then open its Properties > Compatibility, tick "Force the use of a specific Steam Play
compatibility tool" and choose Proton Experimental (or Proton 9+).
EOM
