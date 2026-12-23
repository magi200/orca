# Shared by the Windows proofs. Only for throwaway runners: it installs, starts and kills Orca.
$env:ORCA_BACKGROUND_LAUNCH = '1'
function Get-OrcaExe {
  Get-ChildItem "$env:LOCALAPPDATA\Programs", $env:ProgramFiles -Filter Orca.exe -Recurse -Depth 2 -ErrorAction SilentlyContinue | Select-Object -First 1
}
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
  $found = $exe.VersionInfo.ProductVersion
  $update = Get-Content -Raw (Join-Path $exe.DirectoryName 'resources\app-update.yml')
  if (-not $found.StartsWith($Version)) { throw "Installed version is $found, expected $Version" }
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
