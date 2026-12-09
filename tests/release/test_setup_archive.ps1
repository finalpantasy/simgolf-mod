# Execute the installer's actual archive branch under Windows PowerShell 5.1.
# No game, downloaded program, shortcut or visible window is used.
param([string]$SetupScript = '')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$tokens = $null
$parseErrors = $null
if (-not $SetupScript) { $SetupScript = Join-Path $root 'tools/release/setup/setup.ps1' }
$ast = [Management.Automation.Language.Parser]::ParseFile($SetupScript, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count) { throw ($parseErrors | Out-String) }
$node = $ast.Find({ param($n)
  $n -is [Management.Automation.Language.IfStatementAst] -and
  $n.Clauses[0].Item1.Extent.Text.Contains('(7z|zip|rar)')
}, $true)
if (-not $node) { throw 'Installer archive branch not found.' }
$branch = [scriptblock]::Create($node.Extent.Text)
$fixtureRoot = Join-Path $root ('build/setup-archive-tests/' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $fixtureRoot -Force | Out-Null
$checks = 0
function Assert($condition, $message) {
  if (-not $condition) { throw $message }
  $script:checks++
}
function Run-Archive($archive, $case, [switch]$FailCodec, [switch]$FailLaunch) {
  $tmp = Join-Path $fixtureRoot $case
  New-Item -ItemType Directory -Path $tmp | Out-Null
  $Disc = $archive
  function Say($message) { }
  # Convert the normal installer exit into a test observation.
  function Die($message) { throw "Problem: $message" }
  function Start-Process {
    param($FilePath, $ArgumentList, $WindowStyle, [switch]$Wait, [switch]$PassThru,
          $RedirectStandardOutput, $RedirectStandardError)
    $start = @{
      FilePath=$FilePath; ArgumentList=$ArgumentList; WindowStyle=$WindowStyle
      Wait=$Wait; PassThru=$PassThru; RedirectStandardOutput=$RedirectStandardOutput
      RedirectStandardError=$RedirectStandardError
    }
    if ($FailCodec) {
      # A real native child writes exactly the reporter's diagnostic to stderr.
      # This models a Windows 10 codec failure even on newer Windows tar builds.
      $fixture = Join-Path $tmp 'unsupported-codec.cmd'
      [IO.File]::WriteAllText($fixture, "@echo off`r`necho tar.exe: LZMA codec is unsupported 1>&2`r`nexit /b 2`r`n")
      $start.FilePath = Join-Path $env:SystemRoot 'System32/cmd.exe'
      $start.ArgumentList = @('/d', '/c', "`"$fixture`"")
    } elseif ($FailLaunch) {
      $start.FilePath = Join-Path $tmp 'missing-tar.exe'
    }
    Microsoft.PowerShell.Management\Start-Process @start
  }
  try {
    . $branch
    return @{Disc=$Disc; Error=''; Tmp=$tmp}
  } catch {
    return @{Disc=$Disc; Error=$_.Exception.Message; Tmp=$tmp}
  }
}

# Actual corrupt archive: native stderr must reach the friendly recovery path.
# Run first so the original implementation reproduces the reported error class.
$bad = Join-Path $fixtureRoot 'corrupt.zip'
[IO.File]::WriteAllText($bad, 'not an archive')
$corrupt = Run-Archive $bad 'corrupt'
Assert ($corrupt.Error.StartsWith('Problem: Windows could not open')) "Corrupt ZIP bypassed recovery: $($corrupt.Error)"

# Real tar extraction, including spaces, brackets and non-ASCII paths.
$sourceDir = Join-Path $fixtureRoot ('source [disc] caf' + [char]0xE9)
New-Item -ItemType Directory -Path $sourceDir | Out-Null
$data = [Text.Encoding]::UTF8.GetBytes('synthetic disc bytes')
[IO.File]::WriteAllBytes((Join-Path $sourceDir 'Sim Golf [disc].iso'), $data)
[IO.File]::WriteAllBytes((Join-Path $sourceDir 'small.bin'), [byte[]]@(1))
$zip = Join-Path $fixtureRoot ('game [archive] caf' + [char]0xE9 + '.zip')
[IO.Compression.ZipFile]::CreateFromDirectory($sourceDir, $zip)
$ok = Run-Archive $zip 'success'
Assert (-not $ok.Error) "Real ZIP extraction failed: $($ok.Error)"
Assert ($ok.Disc.EndsWith('Sim Golf [disc].iso')) 'Largest extracted disc image was not selected.'
Assert ([Convert]::ToBase64String([IO.File]::ReadAllBytes($ok.Disc)) -eq [Convert]::ToBase64String($data)) 'Extracted bytes changed.'
Assert (Test-Path -LiteralPath (Join-Path $ok.Tmp 'archive.log')) 'Native output was not captured.'

$codec = Run-Archive $zip 'codec-failure' -FailCodec
Assert ($codec.Error.StartsWith('Problem: Windows could not open')) "Codec failure bypassed recovery: $($codec.Error)"
Assert ($codec.Error.Contains('7-Zip')) 'Codec recovery lacks extraction instructions.'
Assert ($codec.Error.Contains('.iso or .bin')) 'Codec recovery lacks the expected disc selection.'
Assert ($codec.Error.Contains('no-CD file separately')) 'Codec recovery confuses game and no-CD archives.'
Assert ((Get-Content -LiteralPath (Join-Path $codec.Tmp 'archive.err') -Raw).Contains('LZMA codec is unsupported')) 'Native stderr diagnostic was not retained.'
Assert ($codec.Disc -eq $zip) 'Failed extraction advanced to a partial disc image.'

$launch = Run-Archive $zip 'launch-failure' -FailLaunch
Assert ($launch.Error.StartsWith('Problem: Windows could not start')) "Launch failure bypassed recovery: $($launch.Error)"
Assert ($launch.Error.Contains('7-Zip')) 'Launch failure lacks recovery instructions.'

# An archive without a disc still fails with the existing specific message.
$empty = Join-Path $fixtureRoot 'without-disc'
New-Item -ItemType Directory -Path $empty | Out-Null
[IO.File]::WriteAllText((Join-Path $empty 'readme.txt'), 'fixture')
$noDisc = Join-Path $fixtureRoot 'without-disc.zip'
[IO.Compression.ZipFile]::CreateFromDirectory($empty, $noDisc)
$missing = Run-Archive $noDisc 'no-disc'
Assert ($missing.Error.StartsWith('Problem: There is no disc image')) "Missing disc check changed: $($missing.Error)"

# A manually extracted ISO bypasses the archive extractor, as instructed.
$iso = Join-Path $sourceDir 'Sim Golf [disc].iso'
$direct = Run-Archive $iso 'direct-iso' -FailLaunch
Assert (-not $direct.Error -and $direct.Disc -eq $iso) 'The direct ISO workaround invoked the extractor.'
Assert (-not (Test-Path -LiteralPath (Join-Path $direct.Tmp 'disc'))) 'Direct ISO created an archive extraction directory.'
Write-Output "PASS installer archive recovery: $checks assertions (Windows PowerShell $($PSVersionTable.PSVersion))"
