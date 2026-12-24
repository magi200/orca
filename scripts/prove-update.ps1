# The installed app's own updater, against a stand-in for the release page, while official Orca runs.
param([string]$OfficialInstaller, [string]$VipInstaller)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-app.ps1"
. "$PSScriptRoot/release-page.ps1"
$VipInstaller = (Resolve-Path $VipInstaller).Path
# A private revision is offered the next one, any other build a later release.
$offered = if ((Get-InstallerVersion $VipInstaller) -match '^(.+-vip\.)(\d+)$') { $Matches[1] + (1 + $Matches[2]) } else { '1.4.999' }

Install-App (Resolve-Path $OfficialInstaller).Path
Install-App $VipInstaller
Assert-App $OfficialOrca
Assert-App $OrcaVip
$official = Start-App $OfficialOrca
$officialExe = Get-FileHash (Get-AppExe $OfficialOrca).FullName
$officialVersion = Get-AppVersion $OfficialOrca
Set-Content "$((New-Item -ItemType Directory -Force "$env:APPDATA\orcavip").FullName)\kept-by-update.txt" 'kept'

Initialize-ReleasePage

Write-Host "`n=== A release that would install over official Orca"
$page = Start-ReleasePage 'orca-windows-setup.exe' $VipInstaller $offered
Start-App $OrcaVip -Seconds 20 | Out-Null
node "$PSScriptRoot/devtools.mjs" $OrcaVip.Debug '(void window.api.updater.check(), true)'
for ($i = 0; $i -lt 15; $i++) {
  Start-Sleep -Seconds 2
  $state = node "$PSScriptRoot/devtools.mjs" $OrcaVip.Debug 'await window.api.updater.getStatus()'
  if ($state -match '"state":"(available|downloading|downloaded)"') { throw "It was offered: $state" }
}
Write-Host "OK: not offered: $state"
Stop-Process $page -Force
if (-not (Select-String -Path "$env:RUNNER_TEMP\page-orca-windows-setup.exe.txt" -Pattern '\.yml 200' -Quiet)) { throw 'It never looked at the release, so this proves nothing' }
Stop-App $OrcaVip

Write-Host "`n=== The next OrcaVIP release"
$page = Start-ReleasePage 'orcavip-windows-setup.exe' $VipInstaller $offered
Start-App $OrcaVip -Seconds 20 | Out-Null
Update-OrcaVip $offered
Assert-App $OrcaVip
Get-ChildItem "$env:LOCALAPPDATA\orcavip-updater" -Recurse -File | ForEach-Object { Write-Host "Update cache: $($_.FullName) $($_.Length)" }
if ((Get-Content "$env:APPDATA\orcavip\kept-by-update.txt") -ne 'kept') { throw 'Data was lost' }

if (-not (Get-Process -Id $official -ErrorAction SilentlyContinue)) { throw 'Official Orca was closed by the update' }
Assert-App $OfficialOrca $officialVersion
if ((Get-FileHash (Get-AppExe $OfficialOrca).FullName).Hash -ne $officialExe.Hash) { throw 'Official Orca was changed' }
Write-Host "OK: OrcaVIP updated itself and restarted; official Orca $officialVersion kept running as process $official"
Stop-Process $page -Force
