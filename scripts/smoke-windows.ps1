# Installs the real installer on a throwaway runner and checks that the app starts and stays up.
param([string]$Installer, [string]$Version)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-app.ps1"
Write-Host "Installer signature: $((Get-AuthenticodeSignature $Installer).Status)"
Install-App $Installer
Stop-App $OrcaVip
Assert-App $OrcaVip $Version
if (Get-AppExe $OfficialOrca) { throw 'It also installed an Orca.exe' }
Start-App $OrcaVip -Seconds 45 | Out-Null
node "$PSScriptRoot/smoke-phone-page.mjs"
if ($LASTEXITCODE) { throw 'The installed app does not serve a working phone page' }
$webLogin = node "$PSScriptRoot/devtools.mjs" $OrcaVip.Debug '(({ enabled, running }) => ({ enabled, running }))(await window.api.webLogin.get())'
if ($webLogin -ne '{"enabled":false,"running":false}') { throw "The web sign-in is missing or not off: $webLogin" }
if (Get-NetTCPConnection -State Listen -LocalPort 6880 -ErrorAction SilentlyContinue) { throw 'Port 6880 is open although the web sign-in is off' }
Get-ChildItem "$env:APPDATA\orcavip" | Select-Object Name, Length | Format-Table | Out-String | Write-Host
foreach ($shared in "$env:APPDATA\orca", "$env:LOCALAPPDATA\Orca", "$env:USERPROFILE\.orca", 'HKCU:\Software\Classes\orca') {
  if (Test-Path $shared) { throw "OrcaVIP made $shared, which belongs to official Orca" }
}
Stop-App $OrcaVip
