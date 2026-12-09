param(
  [string]$Compiler = 'F:/dev/tools_ext/llvm/bin/clang-cl.exe',
  [string]$SDL = 'F:/dev/tools_ext/SDL2-2.32.10'
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$out = Join-Path $root 'build/environment-fx'
New-Item -ItemType Directory -Force -Path $out | Out-Null
$exe = Join-Path $out 'test_environment_fx.exe'
& $Compiler --target=i686-pc-windows-msvc /nologo /MT /EHsc /W4 /std:c++17 `
  /DSIMGOLF_ENVIRONMENT_FX_TESTING /I (Join-Path $root 'port/src') /I (Join-Path $SDL 'include') `
  (Join-Path $root 'tests/native/test_environment_fx.cpp') `
  (Join-Path $root 'port/src/port/environment_fx.cpp') `
  (Join-Path $root 'port/src/port/weather_state.c') `
  ("/Fe:" + $exe) ("/Fo:" + $out + '/') /link ("/LIBPATH:" + (Join-Path $SDL 'lib/x86')) SDL2.lib
if ($LASTEXITCODE -ne 0) { throw "environment FX test compile failed: $LASTEXITCODE" }
Copy-Item -LiteralPath (Join-Path $SDL 'lib/x86/SDL2.dll') -Destination $out -Force
$env:SIMGOLF_MUTE = '1'
& $exe
if ($LASTEXITCODE -ne 0) { throw "environment FX test failed: $LASTEXITCODE" }
