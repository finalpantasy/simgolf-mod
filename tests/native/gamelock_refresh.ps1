$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$helper=Join-Path $root 'tools/refresh_gamelock.ps1'
$dir=Join-Path $root ('build/lease-contract-'+[Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force $dir | Out-Null
$file=Join-Path $dir 'owner'
[IO.File]::WriteAllText($file,"codex 1`n")
$jobs=1..6 | ForEach-Object { Start-Job -ScriptBlock {
  param($helper,$file)
  $ErrorActionPreference='Stop'
  Remove-Item Env:GAMELOCK_SLOT -ErrorAction SilentlyContinue
  . $helper
  1..40 | ForEach-Object { Update-SimGolfGameLockOwner $file 'codex' }
  'PASS writer completed40 atomic renewals'
} -ArgumentList $helper,$file }
$reads=0
while ($jobs.State -contains 'Running' -or $jobs.State -contains 'NotStarted') {
  try {
    $record=[IO.File]::ReadAllText($file)
    if ($record -notmatch '^codex [0-9]+\n$') { throw "Torn owner record: $record" }
    $reads++
  } catch [IO.IOException] { }
  Start-Sleep -Milliseconds 5
}
$jobs | Receive-Job -ErrorAction Stop
if ($jobs.State -contains 'Failed') { throw 'Lease writer failed' }
$jobs | Remove-Job
. $helper
[IO.File]::WriteAllText($file,"different-owner 123`n")
Update-SimGolfGameLockOwner $file 'codex'
if ([IO.File]::ReadAllText($file) -ne "different-owner 123`n") { throw 'Changed another owner' }
"PASS 240 concurrent renewals; $reads complete reader snapshots; other owner preserved"
