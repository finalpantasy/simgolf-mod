#!/usr/bin/env bash
# Issue 112: address-space scan, art texture cap levels and GPU driver details
# (port/src/port/address_space.h, graphics_adapter.h). Built like the game:
# 32-bit and large-address aware, so the scan sees the same 4 GB (64-bit Windows).
# No game launch or assets required.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
LLVM=${SIMGOLF_LLVM:-${TOOLS_EXT:-C:/simgolf-tools}/llvm}
SDL=${SIMGOLF_SDL2:-${TOOLS_EXT:-C:/simgolf-tools}/SDL2-2.32.10}
CC="$LLVM/bin/clang-cl.exe"
[ -x "$CC" ] && [ -f "$SDL/include/SDL.h" ] || { echo "address space test: needs clang-cl ($CC) and SDL2 headers ($SDL)"; exit 3; }
mkdir -p build/tmp
MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*" "$CC" --target=i686-pc-windows-msvc /nologo /MT /W4 /WX /O2 /D_CRT_SECURE_NO_WARNINGS /Iport/src "/I$SDL/include" \
  port/tests/address_space_test.c /Febuild/tmp/address_space_test.exe /Fobuild/tmp/ /link /LARGEADDRESSAWARE || {
  echo "address space test: build failed"
  exit 3
}
build/tmp/address_space_test.exe
