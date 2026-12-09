#!/usr/bin/env bash
# Actual selected layout at 1080p/4K, then independent placement-card pixel checks.
set -euo pipefail
cd "$(dirname "$0")/../.."
[ -n "${GAMELOCK_SLOT:-}" ] || { echo "single layout: shared game lock required"; exit 3; }
SIMGOLF_MUTE=1 node tests/native/single_layout.mjs candidate-1080
SIMGOLF_MUTE=1 node tests/native/single_layout.mjs candidate-4k
${PYTHON:-python} tests/native/single_layout_pixels.py
