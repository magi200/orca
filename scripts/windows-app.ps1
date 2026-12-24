# Shared by the Windows proofs. Only for throwaway runners: it installs, starts and kills Orca.
$env:ORCA_BACKGROUND_LAUNCH = '1'
function Get-OrcaExe {
  Get-ChildItem "$env:LOCALAPPDATA\Programs", $env:ProgramFiles -Filter Orca.exe -Recurse -Depth 2 -ErrorAction SilentlyContinue | Select-Object -First 1
}
# The .exe itself always says x.y.0.0; Windows' list of installed apps has the real version.
function Get-OrcaInstalls {
  @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
    Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -like 'Orca*' })
}
function Get-OrcaVersion { (Get-OrcaInstalls | Select-Object -First 1).DisplayVersion }
function Stop-Orca { Get-Process Orca -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue }
function Install-Orca([string]$Installer) {
  Stop-Orca
  $setup = Start-Process $Installer -ArgumentList '/S' -PassThru
  if (-not $setup.WaitForExit(300000)) { throw 'Installer did not finish in 5 minutes' }
  if ($setup.ExitCode -ne 0) { throw "Installer exited with $($setup.ExitCode)" }
  Start-Sleep -Seconds 3
  Stop-Orca
}
function Assert-Orca([string]$Version, [string]$Feed) {
  $exe = Get-OrcaExe
  if (-not $exe) { throw 'Orca.exe is not installed' }
  $installs = @(Get-OrcaInstalls)
  if ($installs.Count -ne 1) { throw "$($installs.Count) Orca installs are registered" }
  $found = Get-OrcaVersion
  $update = Get-Content -Raw (Join-Path $exe.DirectoryName 'resources\app-update.yml')
  if ($found -ne $Version) { throw "Installed version is $found, expected $Version" }
  if ($update -notmatch "(?m)^owner: $Feed\s*$") { throw "Update feed is not ${Feed}:`n$update" }
  Write-Host "OK: $($exe.FullName) $found, updates from $Feed"
}
function Start-Orca([int]$Seconds = 45, [string[]]$Arguments = @()) {
  $exe = Get-OrcaExe
  $app = if ($Arguments) { Start-Process $exe.FullName -ArgumentList $Arguments -PassThru } else { Start-Process $exe.FullName -PassThru }
  Start-Sleep -Seconds $Seconds
  if ($app.HasExited) { throw "Orca exited with $($app.ExitCode)" }
  if (-not (Test-Path "$env:APPDATA\orca")) { throw 'Orca made no data folder' }
}
