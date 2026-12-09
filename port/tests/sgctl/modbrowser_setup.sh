#!/usr/bin/env bash
# Builds the work folder modbrowser.sg uses: <work>/mods (a private copy of the repo's mods) and
# <work>/server (mods/index.json with relative URLs, plus the zips and screenshots), so the browser
# installs from a local file URL and never touches the repo's mods folder.
# The server copy also gets a fifth, test-only entry, "Tampered download (test)": its sha256 does not
# match its zip, so the browser must refuse it. It is never in the public mods/index.json.
#   port/tests/sgctl/modbrowser_setup.sh build/tmp/modbrowser
set -euo pipefail
work=${1:?usage: modbrowser_setup.sh <work folder>}
root=$(cd "$(dirname "$0")/../../.." && pwd)
mkdir -p "$work/mods" "$work/server"
cp -r "$root/mods/." "$work/mods/"
cp "$root"/mods/index-packages/*.zip "$work/server/"
cp "$root"/mods/index-screenshots/*.png "$work/server/"
sed -E 's#"(download|screenshot)_url": "https://[^"]*/#"\1_url": "#; s#"min_game_version": "[^"]*"#"min_game_version": "0.1.1"#' "$root/mods/index.json" > "$work/server/index.json.tmp"
jq '.mods += [{id:"tampered_test",name:"Tampered download (test)",author:"finalpantasy",version:"1.0.0",
  description:"Test fixture: the sha256 does not match the zip, so installing must be refused.",
  download_url:"hard_times-1.0.0.zip",sha256:"0000000000000000000000000000000000000000000000000000000000000000",
  size:1160,min_game_version:"0.1.1",screenshot_url:""}]' "$work/server/index.json.tmp" > "$work/server/index.json"
rm "$work/server/index.json.tmp"
echo "work folder ready: $work (mods/, server/index.json)"
