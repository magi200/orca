# Installs the real installer on a throwaway runner and checks that the app starts and stays up.
param([string]$Installer, [string]$Version, [string]$Repo)
$ErrorActionPreference = 'Stop'
$env:ORCA_BACKGROUND_LAUNCH = '1'
$signature = Get-AuthenticodeSignature $Installer
Write-Host "Installer signature: $($signature.Status)"
$setup = Start-Process $Installer -ArgumentList '/S' -PassThru
if (-not $setup.WaitForExit(300000)) { throw 'Installer did not finish in 5 minutes' }
if ($setup.ExitCode -ne 0) { throw "Installer exited with $($setup.ExitCode)" }
$exe = Get-ChildItem "$env:LOCALAPPDATA\Programs", $env:ProgramFiles -Filter Orca.exe -Recurse -Depth 2 -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $exe) { throw 'Orca.exe was not installed' }
$found = $exe.VersionInfo.ProductVersion
Write-Host "Installed $($exe.FullName) $found"
if (-not $found.StartsWith($Version)) { throw "Installed version is $found, expected $Version" }
Get-Content (Join-Path $exe.DirectoryName 'resources\app-update.yml')
Get-Process Orca -ErrorAction SilentlyContinue | Stop-Process -Force
$app = Start-Process $exe.FullName -PassThru
Start-Sleep -Seconds 45
if ($app.HasExited) { throw "Orca exited with $($app.ExitCode)" }
$data = Join-Path $env:APPDATA 'orca'
if (-not (Test-Path $data)) { throw "No data folder at $data" }
Get-ChildItem $data | Select-Object Name, Length | Format-Table | Out-String | Write-Host
Get-ChildItem $data -Recurse -Filter *.log -ErrorAction SilentlyContinue | ForEach-Object { "--- $($_.Name)"; Get-Content $_ -Tail 40 }
Get-Process Orca -ErrorAction SilentlyContinue | Stop-Process -Force
