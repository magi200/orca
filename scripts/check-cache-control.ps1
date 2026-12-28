# Run after the real proof. Only a newly created file in the throwaway runner is changed.
param([ValidateSet('official','vip')][string]$First)
$ErrorActionPreference = 'Stop'
if ($env:PROOF_RUNNER -ne 'github-hosted') { throw 'Hosted runner only' }
. "$PSScriptRoot/windows-app.ps1"
. "$PSScriptRoot/belongings.ps1"
$app = if ($First -eq 'official') { $OfficialOrca } else { $OrcaVip }
$folder = (Get-AppExe $app).DirectoryName
$entry = @(Get-ChildItem -LiteralPath "$folder\resources\node-compile-cache" -Recurse -File -Filter '9a4049c2')
if ($entry.Count -ne 1) { throw 'Expected a single warmed module' }
$target = Join-Path $entry[0].DirectoryName 'f0e19aa7'
function Get-ControlInventory {
  @{ 'install folder' = Get-FileList $folder }
}
function Assert-Rejected($Before, $After, [string]$Kind) {
  $previous = $problems.Count
  Compare-Belongings $app $Before $After -When "Negative control $Kind"
  if ($problems.Count -ne $previous + 1) { throw "Comparator missed $Kind" }
  Write-Host "PASS control: detected $Kind"
}
$clean = Get-ControlInventory
$stream = [IO.File]::Open($target, 'CreateNew', 'Write', 'None')
try {
  $stream.WriteByte(1)
  $stream.Dispose()
  Write-Host "Foreign control writer pwsh PID $PID"
  $added = Get-ControlInventory
  Assert-Rejected $clean $added 'foreign addition'
  [IO.File]::WriteAllBytes($target, [byte[]]@(2))
  $changed = Get-ControlInventory
  Assert-Rejected $added $changed 'same-length replacement'
} finally {
  $stream.Dispose()
  Remove-Item -LiteralPath $target
}
$after = Get-ControlInventory
Assert-Rejected $changed $after 'missing file'
Compare-Belongings $app $clean $after -When 'After probe cleanup'
if ($problems.Count -ne 3) { throw 'Unrelated changes during the control' }
