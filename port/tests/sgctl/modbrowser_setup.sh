#!/usr/bin/env bash
# Builds the work folder modbrowser.sg uses: <work>/mods (a private copy of the repo's mods) and
# <work>/server (mods/index.json with relative download URLs, plus the zips), so the browser installs
# from a local file URL and never touches the repo's mods folder.
#   port/tests/sgctl/modbrowser_setup.sh build/tmp/modbrowser
set -euo pipefail
work=${1:?usage: modbrowser_setup.sh <work folder>}
root=$(cd "$(dirname "$0")/../../.." && pwd)
mkdir -p "$work/mods" "$work/server"
cp -r "$root/mods/." "$work/mods/"
cp "$root"/mods/index-packages/*.zip "$work/server/"
sed -E 's#"download_url": "https://[^"]*/#"download_url": "#; s#"min_game_version": "[^"]*"#"min_game_version": "0.1.1"#' "$root/mods/index.json" > "$work/server/index.json"
echo "work folder ready: $work (mods/, server/index.json)"
