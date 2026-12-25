# The published update by hand, with official Orca at work beside it: only OrcaVIP may close and start again.
param([string]$OfficialInstaller, [string]$PreviousInstaller, [string[]]$Published)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-app.ps1"
. "$PSScriptRoot/belongings.ps1"
# As on a real PC, with its window in front.
Remove-Item Env:ORCA_BACKGROUND_LAUNCH
$shots = (New-Item -ItemType Directory -Force "$env:RUNNER_TEMP\shots").FullName
function Invoke-Clicks([string]$Part, [string]$Version, [string]$Start) {
  node "$PSScriptRoot/click-update.mjs" $Part $Version $shots $Start | Out-Host
  if ($LASTEXITCODE) { throw "Clicking failed: $Part" }
}
function Get-Asar($App) { (Get-FileHash (Join-Path (Get-AppExe $App).DirectoryName 'resources\app.asar')).Hash }

Step 'Both apps installed and running'
Install-App (Resolve-Path $OfficialInstaller).Path
Install-App (Resolve-Path $PreviousInstaller).Path
Assert-App $OrcaVip
$main = Start-App $OfficialOrca -Seconds 25
$services = @(Get-Process orca-terminal-host -ErrorAction SilentlyContinue | ForEach-Object Id)
$asar = Get-Asar $OfficialOrca
$officialVersion = Get-AppVersion $OfficialOrca

Step 'The offer'
$start = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
Start-App $OrcaVip -Seconds 1 | Out-Null
Invoke-Clicks 'offer' $Published[0] $start

$first = Get-Date
foreach ($next in $Published) {
  Step "Starting it again, then the update to $next"
  Stop-App $OrcaVip
  Start-App $OrcaVip -Seconds 5 | Out-Null
  Invoke-Clicks 'quiet' $next
  $old = @(Get-AppProcesses $OrcaVip).Id
  $asked = Get-Date
  Invoke-Clicks 'install' $next
  Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'orca' } | ForEach-Object { Write-Host "     $($_.CreationDate.ToString('HH:mm:ss')) $($_.ProcessId) $($_.Name)" }
  $deadline = (Get-Date).AddMinutes(6)
  do {
    Start-Sleep -Seconds 1
    $new = @(Get-AppProcesses $OrcaVip | Where-Object { $_.Id -notin $old -and $_.MainWindowHandle -ne 0 })
  } until ($new -or (Get-Date) -gt $deadline)
  Check ([bool]$new) "OrcaVIP opened its window again by itself, $([int]((Get-Date) - $asked).TotalSeconds) s after the click"
  Start-Sleep -Seconds 20
  Check (-not (Get-Process -Id $old -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq 'OrcaVIP' -and $_.StartTime -lt $asked })) 'Nothing of the old OrcaVIP is left running'
  Assert-App $OrcaVip $next
}

Step 'Official Orca meanwhile'
$still = Get-Process -Id $main -ErrorAction SilentlyContinue
Check ($still -and $still.StartTime -lt $first) "The same official Orca is still running (process $main)"
Check ($services -and @(Get-Process -Id $services -ErrorAction SilentlyContinue).Count -eq $services.Count) "Its terminal service too ($($services.Count))"
Check ((Get-Asar $OfficialOrca) -eq $asar -and (Get-AppVersion $OfficialOrca) -eq $officialVersion) "Its program is unchanged ($officialVersion)"
Complete-Proof
