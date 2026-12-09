# Actual Windows dialogs on a unique private desktop, owned processes only.
# The package must be disposable. Never launches the game, downloads HD art or writes a shortcut.
param(
  [ValidateSet('cancel','folder','disc','nocd')][string]$Scenario = 'cancel',
  [Parameter(Mandatory=$true)][string]$Package,
  [Parameter(Mandatory=$true)][string]$Source,
  [Parameter(Mandatory=$true)][string]$Output,
  [string]$NoCd = '',
  [switch]$Child
)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
if ($Child) {
  Start-Transcript -Path (Join-Path $Output 'child.log') -Force | Out-Null
  $env:SIMGOLF_MUTE = '1'
  Add-Type -AssemblyName System.Drawing
  Add-Type -Path (Join-Path $PSScriptRoot 'setup_dialog_driver.cs') -ReferencedAssemblies System.Drawing,System
  [SetupDialogDriver]::Start($Scenario, $Output, $Source)
  $install = Join-Path $root "build/setup-dialog-installs/$Scenario-$PID"
  $argsForSetup = @{Dir=$install; Hd='no'; NoShortcut=$true}
  if ($Scenario -eq 'folder') { $argsForSetup.NoCd = $NoCd }
  & (Join-Path $Package 'setup.ps1') @argsForSetup
  if ($Scenario -eq 'folder' -and -not (Test-Path -LiteralPath (Join-Path $install 'image/golf.bin'))) { throw 'No install was created.' }
  exit $LASTEXITCODE
}
$Package = [IO.Path]::GetFullPath($Package)
$Source = [IO.Path]::GetFullPath($Source)
$Output = [IO.Path]::GetFullPath($Output)
foreach ($fixturePath in @($Package, $Source)) {
  if (-not $fixturePath.StartsWith((Join-Path $root 'build/'), [StringComparison]::OrdinalIgnoreCase)) { throw 'QA package and source must be disposable fixtures inside this worktree build folder.' }
}
if (-not $Output.StartsWith((Join-Path $root 'build/'), [StringComparison]::OrdinalIgnoreCase) -and
    -not $Output.StartsWith((Join-Path $root 'evidence/'), [StringComparison]::OrdinalIgnoreCase)) {
  throw 'QA output must be inside this worktree build or evidence folder.'
}
New-Item -ItemType Directory -Force $Output | Out-Null
$launcher = Get-Content -LiteralPath (Join-Path $root 'tools/ghost_run.ps1') -Raw
$sourceCode = [regex]::Match($launcher, '(?s)Add-Type -TypeDefinition @"\r?\n(.*?)\r?\n"@').Groups[1].Value
if (-not $sourceCode) { throw 'Existing private-desktop launcher code was not found.' }
Add-Type -TypeDefinition $sourceCode
$privateDesktop = 'SimGolfSetupQA-' + [guid]::NewGuid().ToString('N').Substring(0,8)
$powerShell = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
$env:PSModulePath = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/Modules'
$command = "`"$powerShell`" -NoProfile -STA -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Child -Scenario $Scenario -Package `"$Package`" -Source `"$Source`" -Output `"$Output`""
if ($NoCd) { $command += " -NoCd `"$([IO.Path]::GetFullPath($NoCd))`"" }
$code = [Ghost]::Run($privateDesktop, $command, $root, 90000)
Write-Output "Private installer dialog scenario $Scenario exited $code"
$log = Join-Path $Output 'dialogs.txt'
if (-not (Test-Path -LiteralPath $log)) { throw 'No owned-dialog evidence was produced.' }
Get-Content -LiteralPath $log
$expected = if ($Scenario -eq 'folder') { 0 } else { 1 }
if ($code -ne $expected -or (Select-String -LiteralPath $log -Pattern '^FAIL:')) { exit 1 }
$stages = @('intro','source-choice')
switch ($Scenario) {
  'cancel' { $stages += 'cancel-message' }
  'folder' { $stages += 'installed-folder-picker','complete-no-launch' }
  'disc'   { $stages += 'disc-file-picker','cancel-message' }
  'nocd'   { $stages += 'installed-folder-picker','nocd-file-picker','cancel-message' }
}
foreach ($stage in $stages) {
  if (-not (Select-String -LiteralPath $log -SimpleMatch "stage=$stage;")) { throw "Missing dialog stage: $stage" }
}
Write-Output "PASS: $($stages.Count) actual dialog stages for $Scenario"
exit 0
