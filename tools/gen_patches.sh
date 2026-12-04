#!/usr/bin/env bash
# tools/gen_patches.sh: applies the translator patches listed in
# port/tools/translate/gen_patches.txt straight to build/gen, so fixes reach a
# build whose generated code was made before the patch (the Ghidra exports that
# tools/translate_gen.sh needs are not always on hand). Idempotent: a patch whose
# new text is already present is skipped. Tool: tools/genpatch (Rust).
set -euo pipefail
cd "$(dirname "$0")/.."
cargo build --release --quiet --manifest-path tools/genpatch/Cargo.toml
tools/genpatch/target/release/genpatch build/gen port/tools/translate/gen_patches.txt
