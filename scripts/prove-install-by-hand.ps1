# Official Orca with a live terminal service, replaced by scripts/install-by-hand.ps1, then its data put back.
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-app.ps1"
$data = "$env:APPDATA\orca"
$daemons = { @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like "$env:LOCALAPPDATA\Orca\daemon-host*" }).ProcessId }
Install-Orca (Resolve-Path official/orca-windows-setup.exe)
Start-Orca
$before = & $daemons
Write-Host "Terminal service: $before"
$own = (New-Item -ItemType Directory "$env:USERPROFILE\own-folder").FullName
Set-Content "$own\precious.txt" 'mine'
New-Item -ItemType Directory "$data\claude-profiles\p" -Force | Out-Null
New-Item -ItemType Junction "$data\claude-profiles\p\skills" -Target $own | Out-Null
Set-Content "$data\marker.txt" 'before'

$installer = (Resolve-Path new/orca-windows-setup.exe).Path
$hash = (Get-FileHash $installer -Algorithm SHA512).Hash
$script = "$PSScriptRoot\install-by-hand.ps1"
$run = Start-Process powershell -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $script, '-Installer', $installer, '-Sha512', $hash, '-BackupRoot', 'D:\orca-backup' -PassThru -NoNewWindow
Start-Sleep -Seconds 20
if ($run.HasExited -or (Test-Path 'D:\orca-backup\orca-*')) { throw 'It did not wait for Orca to close' }
# Quit as a person would; the terminal service has to stay.
$exe = (Get-OrcaExe).FullName
Get-Process Orca | Where-Object { $_.Path -eq $exe -and $_.MainWindowHandle -ne 0 } | ForEach-Object { [void]$_.CloseMainWindow() }
Start-Sleep -Seconds 15
$left = @(Get-Process Orca -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe })
Write-Host "Closed by its window: $($left.Count -eq 0)"
$left | Stop-Process -Force -ErrorAction SilentlyContinue
if (-not $run.WaitForExit(900000)) { throw 'The script did not finish' }
$run.WaitForExit()

$backup = @(Get-ChildItem 'D:\orca-backup\orca-*')
if ($backup.Count -ne 1 -or -not (Test-Path "$($backup.FullName)\backup-checked.txt")) { throw 'No checked backup' }
if ((Get-Item "$($backup.FullName)\data\claude-profiles\p\skills").LinkType -ne 'Junction') { throw 'The junction was copied as a folder' }
Assert-Orca (Get-OrcaVersion) $env:GITHUB_REPOSITORY_OWNER
$after = & $daemons
Write-Host "Terminal service before: $before; after: $after"
if ($before -and -not ($before | Where-Object { $after -contains $_ })) { Write-Host 'NOTE: the idle terminal service was replaced' }
if ((Invoke-WebRequest 'http://127.0.0.1:6768/mobile-web' -UseBasicParsing).StatusCode -ne 200) { throw 'No phone page' }

Set-Content "$data\marker.txt" 'after'
Get-Process Orca, orca-* -ErrorAction SilentlyContinue | Stop-Process -Force
powershell -NoProfile -ExecutionPolicy Bypass -File $script -Restore $backup.FullName
if ($LASTEXITCODE) { throw 'Restore failed' }
if ((Get-Content "$data\marker.txt") -ne 'before') { throw 'The data was not put back' }
if ((Get-Content "$own\precious.txt") -ne 'mine') { throw 'The restore touched files behind a junction' }
Start-Sleep -Seconds 20
if (-not (Get-Process Orca -ErrorAction SilentlyContinue)) { throw 'Orca did not start on the restored data' }
Stop-Orca
Write-Host 'OK: waited, backed up, installed, started, and put the data back'
