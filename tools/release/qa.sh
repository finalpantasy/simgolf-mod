#!/usr/bin/env bash
# tools/release/qa.sh: the release gate (docs/RELEASING.md). Builds the QA tool and runs it.
#   tools/release/qa.sh [options]     (--help lists them); exit 1 when a required step fails.
set -euo pipefail
repo="$(cd "$(dirname "$0")/../.." && pwd)"
cargo build --release --quiet --manifest-path "$repo/tools/release/qa/Cargo.toml" >&2
exec "$repo/tools/release/qa/target/release/sgqa.exe" --repo "$repo" "$@"
