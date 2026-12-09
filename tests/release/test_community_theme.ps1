# Community-theme importer: synthetic safety fixtures plus optional private archives.
# All generated and imported bytes stay under the ignored build/ tree; no content is printed.
param(
  [string]$StoriesZip = "",
  [string]$ProsAndCelebsZip = "",
  [string]$TestRoot = "build/integration/community-theme-import-tests"
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression

$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$importer = Join-Path $root 'tools/release/setup/Import-CommunityTheme.ps1'
$testRootFull = [IO.Path]::GetFullPath((Join-Path $root $TestRoot))
$rootPrefix = $root.TrimEnd('\') + '\'
if (-not $testRootFull.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase)) {
  throw 'TestRoot must be inside the project build/ tree.'
}
$relativeTestRoot = $testRootFull.Substring($rootPrefix.Length).Replace('\', '/')
if (-not $relativeTestRoot.StartsWith('build/', [StringComparison]::OrdinalIgnoreCase)) {
  throw 'TestRoot must be inside the ignored build/ tree.'
}
& git -C $root check-ignore -q -- $relativeTestRoot
if ($LASTEXITCODE -ne 0) { throw 'TestRoot is not ignored by git; refusing to write test or imported data there.' }
if (-not (Test-Path -LiteralPath $importer -PathType Leaf)) { throw 'Community-theme importer is missing.' }
if (($StoriesZip -and -not $ProsAndCelebsZip) -or ($ProsAndCelebsZip -and -not $StoriesZip)) {
  throw 'Supply both private ZIP paths, or neither.'
}

$script:checks = 0
function Assert([bool]$Condition, [string]$Message) {
  if (-not $Condition) { throw $Message }
  $script:checks++
}
function Get-Hash([string]$Path) {
  $sha = [Security.Cryptography.SHA256]::Create()
  $stream = [IO.File]::OpenRead($Path)
  try { return ([BitConverter]::ToString($sha.ComputeHash($stream))).Replace('-', '').ToLowerInvariant() }
  finally { $stream.Dispose(); $sha.Dispose() }
}
function New-GameFolder([string]$Path) {
  New-Item -ItemType Directory -Path (Join-Path $Path 'Data') -Force | Out-Null
  New-Item -ItemType Directory -Path (Join-Path $Path 'Themes/Standard') -Force | Out-Null
  New-Item -ItemType Directory -Path (Join-Path $Path 'Saved Games') -Force | Out-Null
  New-Item -ItemType Directory -Path (Join-Path $Path 'Interface') -Force | Out-Null
  New-Item -ItemType Directory -Path (Join-Path $Path 'Sounds') -Force | Out-Null
  [IO.File]::WriteAllText((Join-Path $Path 'golf.ini'), 'settings sentinel')
  [IO.File]::WriteAllText((Join-Path $Path 'mods.ini'), 'mods sentinel')
  [IO.File]::WriteAllText((Join-Path $Path 'Saved Games/keep.sve'), 'save sentinel')
  [IO.File]::WriteAllText((Join-Path $Path 'Themes/Standard/keep.txt'), 'standard theme sentinel')
}
function Get-Sentinels([string]$Path) {
  $checks = @('golf.ini', 'mods.ini', 'Saved Games/keep.sve', 'Themes/Standard/keep.txt')
  $hashes = [ordered]@{}
  foreach ($file in $checks) { $hashes[$file] = Get-Hash (Join-Path $Path $file) }
  return $hashes
}
function Assert-Sentinels([string]$Path, $Before) {
  foreach ($file in $Before.Keys) {
    Assert ((Get-Hash (Join-Path $Path $file)) -eq $Before[$file]) "Existing game data changed at $file."
  }
}
function Invoke-Importer([string]$Game, [string]$Stories, [string]$People, [string]$Name = 'Community') {
  return & $importer -GameDir $Game -StoriesZip $Stories -ProsAndCelebsZip $People -ThemeName $Name
}
function Invoke-ExpectedFailure([string]$Game, [string]$Stories, [string]$People, [string]$Name = 'Community') {
  $failed = $false
  try { $null = Invoke-Importer $Game $Stories $People $Name }
  catch { $failed = $true }
  Assert $failed 'Invalid or conflicting input unexpectedly imported.'
}
function New-Zip([string]$Path, [hashtable]$Files) {
  $stream = [IO.File]::Open($Path, [IO.FileMode]::CreateNew, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
  $zip = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Create, $false)
  try {
    foreach ($name in $Files.Keys) {
      $entry = $zip.CreateEntry($name, [IO.Compression.CompressionLevel]::Optimal)
      $output = $entry.Open()
      try {
        $bytes = [Text.Encoding]::ASCII.GetBytes([string]$Files[$name])
        $output.Write($bytes, 0, $bytes.Length)
      } finally { $output.Dispose() }
    }
  } finally { $zip.Dispose(); $stream.Dispose() }
}
function New-Stories([string]$BadStory = '') {
  $stories = @{}
  for ($i = 1; $i -le 24; $i++) {
    $lines = @(
      " Opening Day $i",
      ' - Synthetic author',
      'This is prompt one.', ' Reply one.', ' Reply two.',
      'This is prompt two.', ' Reply one.', ' Reply two.',
      'This is prompt three.', ' Reply one.', ' Reply two.',
      'This is prompt four.', ' Reply one.', ' Reply two.'
    )
    if ($i -eq 24 -and $BadStory -eq 'stages') { $lines = $lines[0..10] }
    $stories[("CxxxxxxxSynthetic{0:D2}.txt" -f $i)] = $lines -join "`r`n"
  }
  if ($BadStory -eq 'traversal') { $stories['..\escaped.txt'] = 'outside' }
  if ($BadStory -eq 'name') {
    $last = $stories.Keys | Sort-Object | Select-Object -Last 1
    $stories.Remove($last)
    $stories['bad-name.txt'] = 'unsafe'
  }
  return $stories
}
function New-People([string]$BadSchema = '') {
  $celebrities = New-Object Collections.Generic.List[string]
  $pros = New-Object Collections.Generic.List[string]
  for ($i = 1; $i -le 46; $i++) { $celebrities.Add(("Synthetic Celebrity {0:D3},A,1,2,3,4," -f $i)) }
  for ($i = 1; $i -le 96; $i++) { $pros.Add(("Synthetic Pro {0:D3},2,1,2,3,4,0123456789  30" -f $i)) }
  if ($BadSchema -eq 'celebrities') { $celebrities[0] = 'Synthetic Celebrity 001,A,9,2,3,4,' }
  if ($BadSchema -eq 'pros') { $pros[0] = 'Synthetic Pro 001,8,1,2,3,4,0123456789' }
  return @{
    'celebrities.dta' = $celebrities -join "`r`n"
    'progolfers.dta' = $pros -join "`r`n"
  }
}
function Get-TreeHash([string]$Path) {
  $parts = @(Get-ChildItem -LiteralPath $Path -Force -File -Recurse | Sort-Object FullName | ForEach-Object {
    $relative = $_.FullName.Substring($Path.TrimEnd('\').Length + 1)
    $relative + '=' + (Get-Hash $_.FullName)
  })
  return $parts -join "`n"
}
function New-TestArchives([string]$Directory, [string]$StoryCase = '', [string]$DtaCase = '') {
  New-Item -ItemType Directory -Path $Directory -Force | Out-Null
  $storyPath = Join-Path $Directory 'Stories.zip'
  $peoplePath = Join-Path $Directory 'Pros-and-Celebs.zip'
  New-Zip $storyPath (New-Stories $StoryCase)
  New-Zip $peoplePath (New-People $DtaCase)
  return [pscustomobject]@{ Stories = $storyPath; People = $peoplePath }
}

$runRoot = Join-Path $testRootFull ([guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $runRoot -Force | Out-Null
$synthetic = New-TestArchives (Join-Path $runRoot 'synthetic')

# Valid synthetic import, repeat import, user data preservation and tamper protection.
$syntheticGame = Join-Path $runRoot 'synthetic-game'
New-GameFolder $syntheticGame
$sentinels = Get-Sentinels $syntheticGame
$first = Invoke-Importer $syntheticGame $synthetic.Stories $synthetic.People
Assert ($first.Status -eq 'Imported' -and $first.Stories -eq 24 -and $first.Celebrities -eq 46 -and $first.ProGolfers -eq 96) 'Synthetic archives did not import with the expected counts.'
$themePath = Join-Path $syntheticGame 'Themes/Community'
Assert (@(Get-ChildItem -LiteralPath $themePath -Force -File).Count -eq 27) 'The imported theme file set is incomplete.'
Assert-Sentinels $syntheticGame $sentinels
$beforeRepeat = Get-TreeHash $themePath
$repeat = Invoke-Importer $syntheticGame $synthetic.Stories $synthetic.People
Assert ($repeat.Status -eq 'AlreadyImported') 'The same archives were not recognized as hash-idempotent.'
Assert ((Get-TreeHash $themePath) -eq $beforeRepeat) 'An idempotent repeat changed imported bytes.'
$userEdit = Get-ChildItem -LiteralPath $themePath -Filter '*.txt' -File | Select-Object -First 1
[IO.File]::WriteAllText($userEdit.FullName, 'user edit sentinel')
Invoke-ExpectedFailure $syntheticGame $synthetic.Stories $synthetic.People
Assert ([IO.File]::ReadAllText($userEdit.FullName) -eq 'user edit sentinel') 'A changed imported file was overwritten.'
Assert-Sentinels $syntheticGame $sentinels

# The loader-facing row and story schemas reject malformed input before creating a theme.
$badStory = New-TestArchives (Join-Path $runRoot 'bad-story') 'stages'
$badStoryGame = Join-Path $runRoot 'bad-story-game'
New-GameFolder $badStoryGame
Invoke-ExpectedFailure $badStoryGame $badStory.Stories $badStory.People
Assert (-not (Test-Path -LiteralPath (Join-Path $badStoryGame 'Themes/Community'))) 'A bad story left a partial theme behind.'
$badDta = New-TestArchives (Join-Path $runRoot 'bad-dta') '' 'celebrities'
$badDtaGame = Join-Path $runRoot 'bad-dta-game'
New-GameFolder $badDtaGame
Invoke-ExpectedFailure $badDtaGame $badDta.Stories $badDta.People
Assert (-not (Test-Path -LiteralPath (Join-Path $badDtaGame 'Themes/Community'))) 'Bad DTA rows left a partial theme behind.'
$badPath = New-TestArchives (Join-Path $runRoot 'bad-path') 'traversal'
$badPathGame = Join-Path $runRoot 'bad-path-game'
New-GameFolder $badPathGame
Invoke-ExpectedFailure $badPathGame $badPath.Stories $badPath.People
Assert (-not (Test-Path -LiteralPath (Join-Path $runRoot 'escaped.txt'))) 'A traversal entry wrote outside the theme.'
Assert (-not (Test-Path -LiteralPath (Join-Path $badPathGame 'Themes/Community'))) 'A traversal entry left a partial theme behind.'

# Existing themes are never overwritten, even if a matching filename is present.
$overwriteGame = Join-Path $runRoot 'overwrite-game'
New-GameFolder $overwriteGame
$existingTheme = Join-Path $overwriteGame 'Themes/Community'
New-Item -ItemType Directory -Path $existingTheme | Out-Null
$keepPath = Join-Path $existingTheme 'keep.txt'
[IO.File]::WriteAllText($keepPath, 'existing theme sentinel')
$beforeConflict = Get-TreeHash $existingTheme
Invoke-ExpectedFailure $overwriteGame $synthetic.Stories $synthetic.People
Assert ((Get-TreeHash $existingTheme) -eq $beforeConflict) 'An existing theme was changed by a conflict.'

# When both staged private archives are supplied, validate and import them without displaying content.
if (-not $StoriesZip -and -not $ProsAndCelebsZip) {
  $candidateBases = @(
    (Join-Path $root 'build/integration/issues016'),
    (Join-Path (Join-Path (Split-Path -Parent (Split-Path -Parent $root)) 'simgolf') 'build/integration/issues016')
  )
  foreach ($candidate in $candidateBases) {
    $candidateStories = Join-Path $candidate 'Stories.zip'
    $candidatePeople = Join-Path $candidate 'Pros-and-Celebs.zip'
    if ((Test-Path -LiteralPath $candidateStories) -and (Test-Path -LiteralPath $candidatePeople)) {
      $StoriesZip = $candidateStories
      $ProsAndCelebsZip = $candidatePeople
      break
    }
  }
}
if ($StoriesZip -and $ProsAndCelebsZip) {
  $privateGame = Join-Path $runRoot 'private-game'
  New-GameFolder $privateGame
  $privateSentinels = Get-Sentinels $privateGame
  $private = Invoke-Importer $privateGame $StoriesZip $ProsAndCelebsZip
  Assert ($private.Status -eq 'Imported' -and $private.Stories -eq 24 -and $private.Celebrities -eq 46 -and $private.ProGolfers -eq 96) 'Supplied archives did not match the expected theme counts.'
  Assert (@(Get-ChildItem -LiteralPath (Join-Path $privateGame 'Themes/Community') -Filter '*.txt' -File).Count -eq 24) 'Supplied story archive did not import 24 stories.'
  Assert-Sentinels $privateGame $privateSentinels
  $privateTree = Get-TreeHash (Join-Path $privateGame 'Themes/Community')
  $privateRepeat = Invoke-Importer $privateGame $StoriesZip $ProsAndCelebsZip
  Assert ($privateRepeat.Status -eq 'AlreadyImported') 'Supplied archives did not repeat idempotently.'
  Assert ((Get-TreeHash (Join-Path $privateGame 'Themes/Community')) -eq $privateTree) 'Repeating supplied archives changed imported bytes.'
} else {
  Write-Output 'Private archive check: NOT_RUN (no private ZIP paths supplied or staged).'
}

Write-Output "PASS community theme importer: $script:checks assertions; synthetic schemas, traversal, overwrite and idempotence verified."
