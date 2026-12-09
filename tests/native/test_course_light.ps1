param([string]$Compiler='F:/dev/tools_ext/llvm/bin/clang-cl.exe',[string]$SDL='F:/dev/tools_ext/SDL2-2.32.10')
$ErrorActionPreference='Stop'
$root=Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
Push-Location $root
try {
  New-Item -ItemType Directory -Force build/lighting-fidelity | Out-Null
  & $Compiler --target=i686-pc-windows-msvc /nologo /MT /D_CRT_SECURE_NO_WARNINGS /W4 /WX /clang:-std=gnu11 /Iport/src "/I$SDL/include" tests/native/test_course_light.c port/src/port/course_light.c /Febuild/lighting-fidelity/test_course_light.exe /Fobuild/lighting-fidelity/ /link "/LIBPATH:$SDL/lib/x86" SDL2.lib
  if($LASTEXITCODE -ne 0){exit $LASTEXITCODE}
  Copy-Item -LiteralPath "$SDL/lib/x86/SDL2.dll" -Destination build/lighting-fidelity/SDL2.dll
  $env:SIMGOLF_MUTE='1'
  & build/lighting-fidelity/test_course_light.exe
  exit $LASTEXITCODE
} finally {Pop-Location}
