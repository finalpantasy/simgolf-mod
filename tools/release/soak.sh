#!/usr/bin/env bash
# Release soak: builds sgctl, runs `sgctl soak` on a hidden game, exits non-zero
# on a crash, hang or threshold breach. Extra args are passed to `sgctl soak`.
#   SOAK_EXE   game exe (default build/release/golf.exe; needs image/ next to it)
#   SOAK_GAME  folder with the original game's files (or SGCTL_GAME)
#   SOAK_SAVE  .sve to load (default: a new sandbox course)
set -euo pipefail
repo="$(cd "$(dirname "$0")/../.." && pwd)"
cargo build --release --manifest-path "$repo/tools/sgctl/Cargo.toml" >&2
args=(months="${SOAK_MONTHS:-6}")
[ -n "${SOAK_EXE:-}" ] && args+=(exe="$SOAK_EXE")
[ -n "${SOAK_GAME:-}" ] && args+=(game="$SOAK_GAME")
[ -n "${SOAK_SAVE:-}" ] && args+=(save="$SOAK_SAVE")
export SGCTL_REPO="$repo"
exec "$repo/tools/sgctl/target/release/sgctl.exe" soak "${args[@]}" out="${SOAK_OUT:-$repo/build/soak-report.json}" "$@"
