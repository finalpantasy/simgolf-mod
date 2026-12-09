#!/usr/bin/env bash
# tests/native/ball.sh: the round HD golf ball (cards task-41 and task-43a) on
# hidden desktops, muted: frame-step log between game frames, game state A/B over
# 2400 frames, the switch (docs/ui/BALL.md). Runs tests/native/ball_test.mjs, then ball_look.mjs (task-61).
#   bash tests/native/ball.sh [--evidence] [--only=123]
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
command -v node >/dev/null 2>&1 || { echo "node missing"; exit 3; }
[ -f build/native/golf.exe ] || { echo "build/native/golf.exe missing"; exit 3; }
if [ ! -d tools/mcp/simgolf/node_modules ]; then
  (cd tools/mcp/simgolf && npm ci --no-audit --no-fund) || exit 3
fi
mkdir -p build/logs
SIMGOLF_MUTE=1 node tests/native/ball_test.mjs "$@"
rc=$?
# task-61: personal colours, the trail ribbon and the extra settings (tests/native/ball_look.mjs); skipped with --only=
case " $* " in *" --only="*) exit $rc ;; esac
[ $rc -eq 0 ] || exit $rc
SIMGOLF_MUTE=1 node tests/native/ball_look.mjs || exit 1
# task-89: no old ball/shadow blob under the round ball with the art pack, a faint shadow
SIMGOLF_MUTE=1 node tests/native/ball_shadow.mjs
