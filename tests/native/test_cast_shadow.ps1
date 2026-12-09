param([string]$Compiler = 'F:/dev/tools_ext/llvm/bin/clang-cl.exe', [string]$SDL = 'F:/dev/tools_ext/SDL2-2.32.10')
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
Push-Location $root
try {
  New-Item -ItemType Directory -Force build/cast-shadow | Out-Null
  & $Compiler --target=i686-pc-windows-msvc /nologo /MT /W4 /clang:-std=gnu11 /Iport/src "/I$SDL/include" tests/native/test_cast_shadow.c port/src/port/cast_shadow.c port/src/port/course_relief.c /Febuild/cast-shadow/test_cast_shadow.exe /Fobuild/cast-shadow/ /link "/LIBPATH:$SDL/lib/x86" SDL2.lib
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  Copy-Item -LiteralPath "$SDL/lib/x86/SDL2.dll" -Destination build/cast-shadow/SDL2.dll
  $env:SIMGOLF_MUTE = '1'
  & build/cast-shadow/test_cast_shadow.exe
  exit $LASTEXITCODE
} finally { Pop-Location }
