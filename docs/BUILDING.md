# Building and packaging the Windows release

This is the tested path from a fresh `git clone` to `dist/release/SimGolf-Remastered-v<version>-windows.zip`.
(`port/docs/building.md` covers the older browser build.) Run everything from Git Bash at the repo root.

## What git does not hold

| Input | Why not in git | Where it comes from |
|---|---|---|
| `build/gen` (translated C of the game's own code, plus `images/golf.bin` and `jgld.bin`) | derived from the original game; the Ghidra exports it came from no longer exist, so it cannot be regenerated | a private archive: `tools/bootstrap.sh gen <archive.zip or folder>`. Make one from any working checkout with `tools/bootstrap.sh pack-gen <out.zip>`. Never publish it. |
| `art_local/release-portraits`, `release-characters`, `release-clubhouse` (about 620 MB of approved UI art) and `art_local/path-styles/pack` (path-style pack, built into the release) | large, generated | `tools/bootstrap.sh art` downloads the newest GitHub release zip (needs `gh`) and extracts them; or pass a release zip path. `tools/build_native.sh` works without them (a dev build then has no path styles). |
| `art_local/weather` | optional local pack | the build skips it when absent |
| Toolchain: LLVM 23.1.3 and SDL2 2.32.10 | third-party | `tools/install_native_tools.sh` (needs `gh`) into `$TOOLS_EXT` |

`tests/` is in git (the CMake build compiles `tests/native`, `tests/mods`, `tests/ui` and `tests/release`).

## Steps

1. Install Visual Studio 2022 Build Tools (MSVC x86 libraries, Windows SDK, CMake), Rust (cargo), Git for Windows, `gh`.
2. Pick a toolchain folder and export it (default `C:/simgolf-tools`):
   `export TOOLS_EXT=D:/dev/tools_ext`. `tools/env.sh` derives `SIMGOLF_LLVM=$TOOLS_EXT/llvm` and
   `SIMGOLF_SDL2=$TOOLS_EXT/SDL2-2.32.10`; set either to override. If the folder is empty run
   `tools/install_native_tools.sh`.
3. `tools/bootstrap.sh gen <archive>` imports `build/gen`.
4. `tools/bootstrap.sh check` lists anything still missing, with the fix for each.
5. `tools/build_native.sh` applies `port/tools/translate/gen_patches.txt` to `build/gen` (`tools/genpatch`, Rust,
   idempotent), configures the `native` preset (the CMake files take SDL2 and LLVM from the variables above and stop
   with a message naming the fix) and builds `build/native/golf.exe` (about 30 s once warm).
6. For a release: `tools/bootstrap.sh art`, then `bash tools/release/package.sh [version]`
   (preset `release`, no build-machine paths in the exes).
7. Smoke test: put the player's `game/` folder in place, then `tools/sgctl/target/release/sgctl.exe soak months=1`
   (runs the game on sgctl's hidden desktop; build sgctl with `cargo build --release` in `tools/sgctl`).

## Screenshots

`sgctl shot [path.png]` and the bridge `screenshot`/`hdshot` commands write real PNG when the name ends in
`.png` (the bridge used to write a BMP under that name). `sgctl fixpng <file|dir>...` rewrites any old
BMP-named-`.png` files in place.
