param([string]$Compiler='F:/dev/tools_ext/llvm/bin/clang-cl.exe',[string]$SDL='F:/dev/tools_ext/SDL2-2.32.10')
$ErrorActionPreference='Stop'
Push-Location (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent)
try {
  New-Item -ItemType Directory -Force build/course-lights/render | Out-Null
  & $Compiler --target=i686-pc-windows-msvc /nologo /MT /D_CRT_SECURE_NO_WARNINGS /clang:-std=gnu11 /Iport/src "/I$SDL/include" tests/native/test_course_lamps_render.c port/src/port/course_lamps.c port/src/port/course_lamps_render.c port/src/port/course_lamps_art.c /Febuild/course-lights/render/tests.exe /Fobuild/course-lights/render/ /link "/LIBPATH:$SDL/lib/x86" SDL2.lib
  if($LASTEXITCODE -ne 0){exit $LASTEXITCODE}
  Copy-Item -LiteralPath "$SDL/lib/x86/SDL2.dll" -Destination build/course-lights/render/SDL2.dll
  $env:SIMGOLF_MUTE='1'
  & build/course-lights/render/tests.exe
  exit $LASTEXITCODE
} finally {Pop-Location}
