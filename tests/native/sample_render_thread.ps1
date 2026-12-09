param([Parameter(Mandatory=$true)][string]$Receipt,[Parameter(Mandatory=$true)][string]$Out)
$ErrorActionPreference='Stop'
$record=Get-Content -LiteralPath $Receipt -Raw | ConvertFrom-Json
$instancePath=[string]$record.instance
$logPath=Join-Path $instancePath 'golf.log'
$logText=Get-Content -LiteralPath $logPath -Raw
$renderThreadMatch=[regex]::Match($logText,'render profile: thread (\d+)')
if(-not $renderThreadMatch.Success){throw 'Owned renderer thread ID missing'}
$renderThreadId=[int]$renderThreadMatch.Groups[1].Value
$owned=$null
foreach($candidate in Get-CimInstance Win32_Process -Filter "Name='golf.exe'"){
  if($candidate.CommandLine -and $candidate.CommandLine.Replace('\','/').Contains($instancePath.Replace('\','/'))){
    try{$candidateProcess=Get-Process -Id $candidate.ProcessId; if($candidateProcess.Threads.Id -contains $renderThreadId){$owned=$candidateProcess;break}}catch{}
  }
}
if(-not $owned){throw 'No owned game process matches the renderer thread'}
$writer=[IO.StreamWriter]::new([IO.Path]::GetFullPath($Out),$false)
try{
  $writer.WriteLine('process_ms,thread_state,wait_reason,cpu_ms')
  $watch=[Diagnostics.Stopwatch]::StartNew()
  while($watch.Elapsed.TotalSeconds -lt 90){
    try{
      $owned.Refresh();if($owned.HasExited){break}
      $thread=$owned.Threads | Where-Object Id -eq $renderThreadId
      if(-not $thread){break}
      $state=[string]$thread.ThreadState;$reason=''
      if($state -eq 'Wait'){$reason=[string]$thread.WaitReason}
      $elapsed=([DateTime]::Now-$owned.StartTime).TotalMilliseconds
      $writer.WriteLine(('{0:F3},{1},{2},{3:F3}' -f $elapsed,$state,$reason,$thread.TotalProcessorTime.TotalMilliseconds))
      $writer.Flush()
    }catch{break}
    Start-Sleep -Milliseconds 50
  }
}finally{$writer.Dispose()}
Write-Output 'PASS owned renderer thread sampling ended'
