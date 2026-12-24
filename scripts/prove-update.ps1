# The installed app's own updater, against a stand-in for the release page, while official Orca runs.
param([string]$OfficialInstaller, [string]$VipInstaller)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-app.ps1"
$VipInstaller = (Resolve-Path $VipInstaller).Path
$offered = '1.4.999'

function Start-ReleasePage([string]$AssetName) {
  $log = "$env:RUNNER_TEMP\page-$AssetName.txt"
  $page = Start-Process node -ArgumentList "$PSScriptRoot/fake-release-page.mjs", $env:GITHUB_REPOSITORY, $offered, $VipInstaller, $AssetName, $pfx, 'proof' -RedirectStandardOutput $log -PassThru -WindowStyle Hidden
  Start-Sleep -Seconds 4
  if ($page.HasExited) { throw 'The stand-in release page did not start' }
  $page
}

Install-App (Resolve-Path $OfficialInstaller).Path
Install-App $VipInstaller
Assert-App $OfficialOrca
Assert-App $OrcaVip
$official = Start-App $OfficialOrca
$officialExe = Get-FileHash (Get-AppExe $OfficialOrca).FullName
$officialVersion = Get-AppVersion $OfficialOrca
Set-Content "$((New-Item -ItemType Directory -Force "$env:APPDATA\orcavip").FullName)\kept-by-update.txt" 'kept'

$certificate = New-SelfSignedCertificate -DnsName github.com -CertStoreLocation Cert:\LocalMachine\My
$pfx = "$env:RUNNER_TEMP\page.pfx"
Export-PfxCertificate -Cert $certificate -FilePath $pfx -Password (ConvertTo-SecureString 'proof' -AsPlainText -Force) | Out-Null
Export-Certificate -Cert $certificate -FilePath "$env:RUNNER_TEMP\page.cer" | Out-Null
Import-Certificate "$env:RUNNER_TEMP\page.cer" -CertStoreLocation Cert:\LocalMachine\Root | Out-Null
Add-Content "$env:SystemRoot\System32\drivers\etc\hosts" "`n127.0.0.1 github.com"
ipconfig /flushdns | Out-Null

Write-Host "`n=== A release that would install over official Orca"
$page = Start-ReleasePage 'orca-windows-setup.exe'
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
$page = Start-ReleasePage 'orcavip-windows-setup.exe'
Start-App $OrcaVip -Seconds 20 | Out-Null
$planted = "$((Get-AppExe $OrcaVip).DirectoryName)\resources\old-install.txt"
Set-Content $planted 'an installer replaces this folder'
$asked = Get-Date
node "$PSScriptRoot/drive-update.mjs" $offered
if ($LASTEXITCODE) { Get-Content "$env:RUNNER_TEMP\page-orcavip-windows-setup.exe.txt"; throw 'The update did not install' }
$deadline = (Get-Date).AddMinutes(6)
do {
  Start-Sleep -Seconds 5
  $restarted = @(Get-AppProcesses $OrcaVip | Where-Object { $_.StartTime -gt $asked.AddSeconds(5) })
  $installing = @(Get-Process | Where-Object { $_.Path -like '*orcavip-updater*' -or $_.Path -like '*orcavip-windows-setup*' })
} until (($restarted -and -not $installing) -or (Get-Date) -gt $deadline)
Start-Sleep -Seconds 20
if (Test-Path $planted) { throw 'The installer never replaced the program folder' }
if (-not $restarted) { throw 'OrcaVIP did not start again after its update' }
Assert-App $OrcaVip
Get-ChildItem "$env:LOCALAPPDATA\orcavip-updater" -Recurse -File | ForEach-Object { Write-Host "Update cache: $($_.FullName) $($_.Length)" }
if ((Get-Content "$env:APPDATA\orcavip\kept-by-update.txt") -ne 'kept') { throw 'Data was lost' }

if (-not (Get-Process -Id $official -ErrorAction SilentlyContinue)) { throw 'Official Orca was closed by the update' }
Assert-App $OfficialOrca $officialVersion
if ((Get-FileHash (Get-AppExe $OfficialOrca).FullName).Hash -ne $officialExe.Hash) { throw 'Official Orca was changed' }
Write-Host "OK: OrcaVIP updated itself and restarted; official Orca $officialVersion kept running as process $official"
Stop-Process $page -Force
