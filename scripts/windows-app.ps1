# Shared by the Windows proofs. Only for throwaway runners: it installs, starts and kills these apps.
$env:ORCA_BACKGROUND_LAUNCH = '1'
$OfficialOrca = @{ Name = 'Orca'; Slug = 'orca'; Prefix = 'ORCA'; Port = 6768; Debug = 9334; Feed = 'stablyai' }
$OrcaVip = @{ Name = 'OrcaVIP'; Slug = 'orcavip'; Prefix = 'ORCAVIP'; Port = 6868; Debug = 9333; Feed = $env:GITHUB_REPOSITORY_OWNER }

function Get-AppExe($App) {
  Get-ChildItem "$env:LOCALAPPDATA\Programs", $env:ProgramFiles -Filter "$($App.Name).exe" -Recurse -Depth 2 -ErrorAction SilentlyContinue | Select-Object -First 1
}
# The .exe itself always says x.y.0.0; Windows' list of installed apps has the real version.
function Get-AppInstalls($App) {
  @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
    Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -match "^$($App.Name)( \d|$)" })
}
function Get-AppVersion($App) { (Get-AppInstalls $App | Select-Object -First 1).DisplayVersion }
function Get-AppProcesses($App) { @(Get-Process $App.Name -ErrorAction SilentlyContinue) }
function Stop-App($App) {
  Get-Process $App.Name, "$($App.Slug)-terminal-daemon" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
}
function Install-App([string]$Installer, [string[]]$Arguments = @('/S')) {
  $setup = Start-Process $Installer -ArgumentList $Arguments -PassThru
  if (-not $setup.WaitForExit(300000)) { throw 'Installer did not finish in 5 minutes' }
  if ($setup.ExitCode -ne 0) { throw "Installer exited with $($setup.ExitCode)" }
  Start-Sleep -Seconds 3
}
function Assert-App($App, [string]$Version) {
  $exe = Get-AppExe $App
  if (-not $exe) { throw "$($App.Name).exe is not installed" }
  $installs = @(Get-AppInstalls $App)
  if ($installs.Count -ne 1) { throw "$($installs.Count) installs of $($App.Name) are registered" }
  $found = $installs[0].DisplayVersion
  $update = Get-Content -Raw (Join-Path $exe.DirectoryName 'resources\app-update.yml')
  if ($Version -and $found -ne $Version) { throw "Installed version is $found, expected $Version" }
  if ($update -notmatch "(?m)^owner: $($App.Feed)\s*$") { throw "Update feed is not $($App.Feed):`n$update" }
  Write-Host "OK: $($exe.FullName) $found, updates from $($App.Feed)"
}
function Start-App($App, [int]$Seconds = 30) {
  $process = Start-Process (Get-AppExe $App).FullName -ArgumentList "--remote-debugging-port=$($App.Debug)" -PassThru
  Start-Sleep -Seconds $Seconds
  if ($process.HasExited) { throw "$($App.Name) exited with $($process.ExitCode)" }
  if (-not (Test-Path "$env:APPDATA\$($App.Slug)")) { throw "$($App.Name) made no data folder" }
  $process.Id
}
# The manifest the updater reads lies beside every built installer.
function Get-InstallerVersion([string]$Installer) {
  if ((Get-Content -Raw (Join-Path (Split-Path $Installer) 'latest.yml')) -notmatch '(?m)^version: (\S+)') { throw "No version beside $Installer" }
  $Matches[1]
}
function Get-Bin($App) { Join-Path (Get-AppExe $App).DirectoryName "resources\bin\$($App.Slug).exe" }
function Invoke-Cli($App, [string[]]$Arguments) {
  $text = & (Get-Bin $App) @Arguments '--json' 2>&1 | Out-String
  try { $text | ConvertFrom-Json } catch { throw "$($App.Slug) $($Arguments -join ' '): $text" }
}
